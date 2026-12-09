/**
 * Hybrid retrieval for `/ask`.
 *
 * Order follows the approved search contract:
 * embed → vector top-N + full-text top-N → RRF fusion → optional rerank →
 * evidence gate.
 *
 * Channel and opt-out filtering happen before the gate so an excluded chunk can
 * never become evidence or a citation.
 *
 * The reranker is an optimisation only. When it is slow or unavailable the
 * fused RRF order is used unchanged, which keeps `/ask` inside its latency
 * budget on CPU-only hosts.
 */

import type { OptOutStore } from '../discord/types';
import { gateEvidence, type EvidenceResult } from '../guardrails/evidence';
import {
  EmbeddingQuotaExceededError,
  EmbeddingTimeoutError,
} from './embedding-errors';
import { dedupeChunksByContent, sourceReferencesFromQuestion } from './query';
import type {
  EmbeddingClient,
  Reranker,
  ScoredSearchChunk,
  SearchStore,
  SearchSourceType,
} from './types';

export const DEFAULT_CANDIDATE_LIMIT = 30;
export const DEFAULT_RERANK_CANDIDATES = 12;
export const DEFAULT_RRF_K = 60;

export interface RetrievalDependencies {
  embeddingClient: EmbeddingClient;
  searchStore: SearchStore;
  optOutStore?: Pick<OptOutStore, 'isOptedOut'>;
  guildId: string;
  minScore: number;
  /** The Discord ingestion allowlist; non-listed channels are never evidence. */
  allowedChannelIds?: readonly string[];
  blockedChannelIds?: readonly string[];
  candidateLimit?: number;
  /** How many fused candidates are sent to the reranker. */
  rerankCandidates?: number;
  reranker?: Reranker;
  rerankTimeoutMs?: number;
  /** GitHub organization name, used to remove it from full-text queries. */
  organizationName?: string;
}

function chunkKey(chunk: ScoredSearchChunk): string {
  return `${chunk.sourceType}:${chunk.sourceId}:${chunk.chunkIndex}`;
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Reciprocal Rank Fusion. Rank-based fusion is robust to the fact that cosine
 * relevance and `ts_rank_cd` are not on comparable scales.
 */
export function reciprocalRankFusion(
  lists: ReadonlyArray<readonly ScoredSearchChunk[]>,
  k: number = DEFAULT_RRF_K,
): ScoredSearchChunk[] {
  const fused = new Map<
    string,
    { chunk: ScoredSearchChunk; rrf: number }
  >();

  for (const list of lists) {
    list.forEach((candidate, rank) => {
      if (!Number.isFinite(candidate.score)) return;
      const key = chunkKey(candidate);
      const contribution = 1 / (k + rank + 1);
      const existing = fused.get(key);
      if (existing) {
        existing.rrf += contribution;
        // Keep the strongest calibrated relevance for the evidence gate.
        if (candidate.score > existing.chunk.score) {
          existing.chunk = { ...candidate };
        }
        return;
      }
      fused.set(key, { chunk: { ...candidate }, rrf: contribution });
    });
  }

  return [...fused.values()]
    .sort((left, right) => right.rrf - left.rrf)
    .map((entry) => entry.chunk);
}

/**
 * Apply reranker order while preserving every fused candidate. The reranker
 * returns only the candidates it scored; unreported candidates keep their RRF
 * order after the reranked head.
 */
export function applyRerankOrder(
  fused: readonly ScoredSearchChunk[],
  reranked: ReadonlyArray<{ id: string; score: number }> | null,
): ScoredSearchChunk[] {
  if (!reranked || reranked.length === 0) return [...fused];

  const byKey = new Map(fused.map((chunk) => [chunkKey(chunk), chunk]));
  const ordered: ScoredSearchChunk[] = [];
  const seen = new Set<string>();

  for (const result of reranked) {
    const chunk = byKey.get(result.id);
    if (!chunk || seen.has(result.id)) continue;
    seen.add(result.id);
    ordered.push(chunk);
  }
  for (const chunk of fused) {
    const key = chunkKey(chunk);
    if (seen.has(key)) continue;
    seen.add(key);
    ordered.push(chunk);
  }
  return ordered;
}

function channelFromUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/^\/channels\/\d+\/(\d+)\/\d+$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function filterRetrievedChunks(
  chunks: readonly ScoredSearchChunk[],
  dependencies: Pick<
    RetrievalDependencies,
    'optOutStore' | 'guildId' | 'allowedChannelIds' | 'blockedChannelIds'
  >,
): Promise<ScoredSearchChunk[]> {
  const blocked = new Set(dependencies.blockedChannelIds ?? []);
  const allowed = dependencies.allowedChannelIds
    ? new Set(dependencies.allowedChannelIds)
    : null;
  const optOutCache = new Map<string, boolean>();
  const filtered: ScoredSearchChunk[] = [];

  for (const chunk of chunks) {
    if (!isHttpUrl(chunk.sourceUrl)) {
      continue;
    }

    const channelId = chunk.channelId ?? channelFromUrl(chunk.sourceUrl);
    if (
      chunk.sourceType === 'discord' &&
      allowed &&
      (!channelId || !allowed.has(channelId))
    ) {
      continue;
    }
    if (channelId && blocked.has(channelId)) {
      continue;
    }

    if (
      chunk.sourceType === 'discord' &&
      chunk.authorId &&
      dependencies.optOutStore
    ) {
      let optedOut = optOutCache.get(chunk.authorId);
      if (optedOut === undefined) {
        optedOut = await dependencies.optOutStore.isOptedOut(
          dependencies.guildId,
          chunk.authorId,
        );
        optOutCache.set(chunk.authorId, optedOut);
      }
      if (optedOut) {
        continue;
      }
    }

    filtered.push(chunk);
  }

  return filtered;
}

export class RetrievalService {
  constructor(private readonly dependencies: RetrievalDependencies) {}

  /** Embed a query with the provider's instruction prefix when available. */
  private async embedQuery(query: string): Promise<number[] | null> {
    const client = this.dependencies.embeddingClient;
    if (client.embedQuery) {
      return client.embedQuery(query);
    }
    const [embedding] = await client.embed([query]);
    return embedding ?? null;
  }

  async retrieve(
    question: string,
    repositoryFullName?: string,
  ): Promise<EvidenceResult<ScoredSearchChunk>> {
    const query = question.trim();
    if (!query) {
      return gateEvidence([], this.dependencies.minScore);
    }

    // A question that names an issue/PR is a structured lookup, not a
    // similarity problem. The exact source id is authoritative; if it is
    // absent from the index, say so instead of substituting a loosely related
    // chunk from the same repository.
    const sourceIds = sourceReferencesFromQuestion(query, repositoryFullName);
    if (sourceIds.length > 0 && this.dependencies.searchStore.findBySourceIds) {
      const exact = await this.dependencies.searchStore.findBySourceIds(sourceIds);
      if (exact.length === 0) {
        return gateEvidence([], this.dependencies.minScore);
      }
      // Filter first: if two identical chunks exist and the higher-scoring copy
      // is blocked/opted out, the allowed copy must survive dedupe.
      const filtered = await filterRetrievedChunks(exact, this.dependencies);
      return gateEvidence(dedupeChunksByContent(filtered), this.dependencies.minScore);
    }

    const limit = this.dependencies.candidateLimit ?? DEFAULT_CANDIDATE_LIMIT;

    // Query embedding can be slow while the local CPU model is busy indexing.
    // Fall back to full-text retrieval instead of failing the whole answer;
    // RRF keeps the calibrated full-text score for the evidence gate.
    let embedding: readonly number[] | null = null;
    try {
      embedding = await this.embedQuery(query);
    } catch (error) {
      if (
        !(error instanceof EmbeddingTimeoutError) &&
        !(error instanceof EmbeddingQuotaExceededError)
      ) {
        throw error;
      }
    }
    if (!embedding) {
      const keywordCandidates = this.dependencies.searchStore.fullTextSearch
        ? await this.dependencies.searchStore.fullTextSearch(query, limit, repositoryFullName)
        : [];
      const filteredKeyword = await filterRetrievedChunks(keywordCandidates, this.dependencies);
      return gateEvidence(
        dedupeChunksByContent(filteredKeyword),
        this.dependencies.minScore,
      );
    }

    const [vectorCandidates, fullTextCandidates] = await Promise.all([
      this.dependencies.searchStore.vectorSearch
        ? this.dependencies.searchStore.vectorSearch(embedding, limit, repositoryFullName)
        : Promise.resolve([]),
      this.dependencies.searchStore.fullTextSearch
        ? this.dependencies.searchStore.fullTextSearch(query, limit, repositoryFullName)
        : Promise.resolve([]),
    ]);

    // Filter before dedupe. Deduping first can keep a blocked/opted-out copy and
    // discard the allowed duplicate before the filter runs.
    const filteredVector = await filterRetrievedChunks(
      vectorCandidates,
      this.dependencies,
    );
    const filteredFullText = await filterRetrievedChunks(
      fullTextCandidates,
      this.dependencies,
    );
    const fused = dedupeChunksByContent(
      reciprocalRankFusion([filteredVector, filteredFullText]),
    );

    let ordered = fused;
    if (this.dependencies.reranker && fused.length > 0) {
      const rerankLimit = Math.min(
        fused.length,
        this.dependencies.rerankCandidates ?? DEFAULT_RERANK_CANDIDATES,
      );
      const candidates = fused.slice(0, rerankLimit).map((chunk) => ({
        id: chunkKey(chunk),
        text: chunk.content,
      }));
      const reranked = await this.dependencies.reranker.rerank(
        query,
        candidates,
        Math.min(limit, candidates.length),
        this.dependencies.rerankTimeoutMs,
      );
      ordered = applyRerankOrder(fused, reranked);
    }

    return gateEvidence(ordered.slice(0, limit), this.dependencies.minScore);
  }
}

export function chunkSourceLabel(sourceType: SearchSourceType): string {
  switch (sourceType) {
    case 'github':
      return 'GitHub';
    case 'discord':
      return 'Discord message';
    case 'meeting':
      return 'Meeting transcript';
    case 'miro':
      return 'Miro board';
  }
}
