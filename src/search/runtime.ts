/**
 * Runtime composition for indexing and `/ask`.
 *
 * Search is optional at the module level (unit tests never need credentials),
 * but if any part of the configuration is present, all required parts must be
 * present. A partially configured search backend must not silently disable
 * `/ask`.
 *
 * Embeddings and generation run locally through Ollama (Qwen3 models);
 * reranking uses an optional `infinity_emb` sidecar and falls back to RRF order
 * when it is unavailable. The answer path has no hosted-model dependency.
 */

import { createDb, type Db } from '../db/index';
import { repositories } from '../db/schema';
import {
  getDiscordGuildId,
  getDiscordOutputChannelId,
  getIndexedChannels,
  getGitHubOrg,
} from '../config';
import type { DiscordIndexRecord } from '../discord/types';
import {
  createDefaultStore,
  type JsonDiscordStore,
} from '../discord/store';
import { evidenceThresholdFromEnv } from '../guardrails/evidence';
import { AskService, repositoryScopesFromQuestion } from './ask';
import { DeterministicFacts } from './facts';
import { SearchBackedDiscordStore, SearchIndexer } from './indexer';
import { OllamaAnswerGenerator, OllamaEmbeddingClient } from './ollama';
import { CloudflareAnswerGenerator } from './cloudflare';
import { PostgresSearchStore } from './postgres';
import { DEFAULT_RERANKER_URL, HttpReranker } from './reranker';
import { RetrievalService } from './retrieval';
import { PostgresFactsStore } from '../db/facts';
import { createGitHubReader, type GitHubReader } from '../github/reader';
import { createGitHubTokenProvider } from '../github/app';

export const DEFAULT_EVIDENCE_MIN_SCORE = 0.4;

export interface SearchRuntime {
  db: Db;
  store: SearchBackedDiscordStore;
  baseStore: JsonDiscordStore;
  searchStore: PostgresSearchStore;
  indexer: SearchIndexer;
  askService: AskService;
  /** Index records already persisted by P1 before `search_chunks` existed. */
  syncDiscord(records: readonly DiscordIndexRecord[]): Promise<void>;
}

function resolveMinScore(env: NodeJS.ProcessEnv): number {
  if (!env.EVIDENCE_MIN_SCORE?.trim()) {
    return DEFAULT_EVIDENCE_MIN_SCORE;
  }
  return evidenceThresholdFromEnv(env);
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function createSearchRuntimeFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): SearchRuntime | null {
  const databaseUrl = env.DATABASE_URL?.trim();
  const ollamaUrl = env.OLLAMA_BASE_URL?.trim();

  if (!databaseUrl && !ollamaUrl) {
    return null;
  }
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required when search is configured');
  }

  const db = createDb(databaseUrl);
  const searchStore = new PostgresSearchStore(db, {
    organizationName: getGitHubOrg(),
    hnswEfSearch: positiveInteger(env.HNSW_EF_SEARCH, 100),
  });
  const embeddingClient = new OllamaEmbeddingClient({
    baseUrl: ollamaUrl,
    model: env.EMBEDDING_MODEL,
    dimensions: positiveInteger(env.EMBEDDING_DIMENSIONS, 768),
    queryInstruction: env.EMBEDDING_QUERY_INSTRUCTION,
    timeoutMs: positiveInteger(env.EMBEDDING_INDEX_TIMEOUT_MS, 120_000),
    queryTimeoutMs: positiveInteger(env.EMBEDDING_TIMEOUT_MS, 3_000),
  });
  const answerProvider = (env.ANSWER_PROVIDER?.trim().toLowerCase() || 'ollama');
  if (answerProvider !== 'ollama' && answerProvider !== 'cloudflare') {
    throw new Error(`Unsupported ANSWER_PROVIDER: ${answerProvider}`);
  }
  const generator = answerProvider === 'cloudflare'
    ? new CloudflareAnswerGenerator({
        accountId: env.CLOUDFLARE_ACCOUNT_ID ?? '',
        token: env.CLOUDFLARE_AI_TOKEN ?? '',
        model: env.CLOUDFLARE_ANSWER_MODEL,
        timeoutMs: positiveInteger(env.CLOUDFLARE_ANSWER_TIMEOUT_MS, 20_000),
        maxTokens: positiveInteger(env.OLLAMA_CHAT_MAX_TOKENS, 120),
      })
    : new OllamaAnswerGenerator({
        baseUrl: ollamaUrl,
        model: env.OLLAMA_CHAT_MODEL,
        timeoutMs: positiveInteger(env.OLLAMA_CHAT_TIMEOUT_MS, 4_500),
        maxTokens: positiveInteger(env.OLLAMA_CHAT_MAX_TOKENS, 120),
      });
  const rerankerUrl = env.RERANKER_URL === undefined
    ? DEFAULT_RERANKER_URL
    : env.RERANKER_URL.trim();
  const reranker = rerankerUrl
    ? new HttpReranker({
        url: rerankerUrl,
        model: env.RERANKER_MODEL,
        timeoutMs: positiveInteger(env.RERANKER_TIMEOUT_MS, 1_200),
      })
    : undefined;

  const baseStore = createDefaultStore(env);
  const indexer = new SearchIndexer(searchStore, embeddingClient, {
    // Embeddings run locally through Ollama; there is no provider quota to
    // meter, so the ledger would only split a reindex across several days.
    enforceBudget: false,
  });
  const store = new SearchBackedDiscordStore(baseStore, indexer);
  const outputChannelId = getDiscordOutputChannelId();
  const factsStore = new PostgresFactsStore(db);
  // Branch lookups need GitHub credentials, but answers from the indexed
  // database should still work when only DATABASE_URL is configured.
  const branchReader: GitHubReader | null = (() => {
    try {
      return createGitHubReader({ tokenProvider: createGitHubTokenProvider() });
    } catch {
      return null;
    }
  })();

  const mapCommits = (
    commits: Awaited<ReturnType<GitHubReader['listCommits']>>,
  ): Array<{
    title: string;
    message: string;
    url: string;
    sha: string;
    author: string | null;
    date: string | null;
  }> =>
    commits.map((commit) => ({
      title: commit.message.split(/\r?\n/)[0]?.trim() ?? '',
      message: commit.message,
      url: commit.htmlUrl,
      sha: commit.sha,
      author: commit.author,
      date: commit.date,
    }));

  const retrieval = new RetrievalService({
    embeddingClient,
    searchStore,
    optOutStore: baseStore,
    guildId: getDiscordGuildId(),
    minScore: resolveMinScore(env),
    allowedChannelIds: Object.values(getIndexedChannels()),
    blockedChannelIds: [outputChannelId],
    candidateLimit: positiveInteger(env.ASK_CANDIDATE_LIMIT, 30),
    rerankCandidates: positiveInteger(env.ASK_RERANK_CANDIDATES, 12),
    reranker,
    rerankTimeoutMs: positiveInteger(env.RERANKER_TIMEOUT_MS, 1_200),
    organizationName: getGitHubOrg(),
  });

  const askService = new AskService({
    retrieval,
    generator,
    facts: new DeterministicFacts({
      store: factsStore,
      branches: branchReader
        ? async (repositoryFullName) => {
            const [owner, name] = repositoryFullName.split('/');
            if (!owner || !name || !branchReader.listBranches) return [];
            const branches = await branchReader.listBranches(owner, name);
            return branches.map((branch) => branch.name);
          }
        : undefined,
      pullRequestCommits: branchReader
        ? async (repositoryFullName, number) => {
            const [owner, name] = repositoryFullName.split('/');
            if (!owner || !name || !branchReader.listPullRequestCommits) return [];
            return mapCommits(
              await branchReader.listPullRequestCommits(owner, name, number),
            );
          }
        : undefined,
      branchCommits: branchReader
        ? async (repositoryFullName, branch) => {
            const [owner, name] = repositoryFullName.split('/');
            if (!owner || !name || !branchReader.listCommitsForRef) return [];
            return mapCommits(
              await branchReader.listCommitsForRef(owner, name, branch),
            );
          }
        : undefined,
    }),
    githubOrg: getGitHubOrg(),
    async resolveRepositoryScopes(question) {
      const knownRepositories = await db
        .select({ fullName: repositories.fullName })
        .from(repositories);
      return repositoryScopesFromQuestion(
        question,
        getGitHubOrg(),
        knownRepositories.map((repository) => repository.fullName),
      );
    },
    blockedChannelIds: [outputChannelId],
  });

  return {
    db,
    store,
    baseStore,
    searchStore,
    indexer,
    askService,
    async syncDiscord(records) {
      await indexer.indexDiscordRecords(records);
    },
  };
}
