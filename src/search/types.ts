/**
 * Search/indexing shared types.
 *
 * These types keep the database, embedding provider and source indexers
 * independent. `/ask` was restored on `feature/ask-command`; the retrieval
 * contracts live here so the command, providers and store stay testable.
 */

export const SEARCH_SOURCE_TYPES = ['github', 'discord', 'meeting', 'miro'] as const;

export type SearchSourceType = (typeof SEARCH_SOURCE_TYPES)[number];

export interface SearchChunkInput {
  sourceType: SearchSourceType;
  sourceId: string;
  chunkIndex: number;
  sourceUrl: string;
  channelId?: string | null;
  channelName?: string | null;
  authorId?: string | null;
  authorName?: string | null;
  repositoryFullName?: string | null;
  content: string;
  contentHash?: string;
  embedding?: readonly number[] | null;
  indexedAt?: string;
}

export interface ChunkIdentity {
  sourceType: SearchSourceType;
  sourceId: string;
  chunkIndex: number;
  contentHash: string;
}

export interface ScoredSearchChunk extends SearchChunkInput {
  id?: string;
  /** Calibrated relevance in 0..1. Higher is more relevant. */
  score: number;
}

export interface SearchStore {
  upsertChunks(chunks: readonly SearchChunkInput[]): Promise<void>;
  /** Returns the subset of identities already stored with the same content hash. */
  unchangedKeys?(identities: readonly ChunkIdentity[]): Promise<Set<string>>;
  /** Finds stored vectors by content hash, allowing duplicate content to reuse embeddings. */
  cachedEmbeddings?(contentHashes: readonly string[]): Promise<Map<string, readonly number[]>>;
  /** Atomically reserves estimated daily embedding units; returns a retry time when deferred. */
  reserveEmbeddingBudget?(units: number, dailyLimit: number): Promise<Date | null>;
  /** Persist provider quota deferral so other workers stop sending embedding requests. */
  deferEmbeddingUntil?(resumeAt: Date): Promise<void>;
  /** Remove every indexed chunk for a Discord author. Returns rows affected. */
  deleteDiscordAuthor(authorId: string): Promise<number>;
  /** Remove deleted/obsolete chunks after a complete Miro board sync. */
  reconcileMiroBoard?(
    boardId: string,
    activeSources: readonly MiroSourceChunkCount[],
  ): Promise<number>;
  /** Look up chunks for source ids named explicitly by the question. */
  findBySourceIds?(sourceIds: readonly string[]): Promise<ScoredSearchChunk[]>;
  /** Vector nearest-neighbour search. */
  vectorSearch?(
    embedding: readonly number[],
    limit: number,
    repositoryFullName?: string,
  ): Promise<ScoredSearchChunk[]>;
  /** PostgreSQL full-text search. */
  fullTextSearch?(
    query: string,
    limit: number,
    repositoryFullName?: string,
  ): Promise<ScoredSearchChunk[]>;
  /** Contributor logins and contribution counts already indexed for a repository. */
  listContributors?(
    repositoryFullName: string,
  ): Promise<Array<{ login: string; contributions: number }>>;
}

export interface EmbeddingClient {
  /** Embed documents for indexing. Query instructions must not be added here. */
  embed(texts: readonly string[]): Promise<number[][]>;
  /**
   * Embed a user question. Providers that are instruction-aware (Qwen3) add
   * their retrieval prefix here and only here.
   */
  embedQuery?(text: string): Promise<number[]>;
}

export interface AnswerGenerator {
  generate(prompt: string): Promise<string>;
}

export interface RerankCandidate {
  id: string;
  text: string;
}

export interface RerankResult {
  id: string;
  score: number;
}

export interface Reranker {
  /**
   * Reorder candidates for a query. Returns `null` when the reranker is
   * unavailable or exceeded its budget, so callers can fall back to RRF order.
   */
  rerank(
    query: string,
    candidates: readonly RerankCandidate[],
    topN: number,
    timeoutMs?: number,
  ): Promise<RerankResult[] | null>;
}

export interface IndexGitHubIssue {
  repositoryFullName: string;
  issueNumber: number;
  title: string;
  body: string | null;
  state: string;
  htmlUrl: string;
}

export interface IndexGitHubPullRequest {
  repositoryFullName: string;
  number: number;
  title: string;
  body: string | null;
  state: string;
  htmlUrl: string;
  mergedAt?: string | null;
}

export interface IndexGitHubCommit {
  repositoryFullName: string;
  sha: string;
  message: string;
  htmlUrl: string;
  date?: string | null;
}

export interface IndexGitHubReadme {
  repositoryFullName: string;
  path: string;
  content: string;
  htmlUrl: string;
  description?: string | null;
}

export interface IndexGitHubFile {
  repositoryFullName: string;
  path: string;
  content: string;
  htmlUrl: string;
}

export interface IndexGitHubContributor {
  repositoryFullName: string;
  login: string;
  contributions: number;
  sourceUrl: string;
}

export interface IndexMiroDocument {
  sourceId: string;
  sourceUrl: string;
  content: string;
}

export interface SourceIndexer {
  beginEmbeddingRun?(): void;
  indexDiscordRecords(
    records: readonly import('../discord/types').DiscordIndexRecord[],
  ): Promise<void>;
  removeDiscordAuthor(authorId: string): Promise<number>;
  indexGitHubIssue(issue: IndexGitHubIssue): Promise<void>;
  indexGitHubPullRequest(pullRequest: IndexGitHubPullRequest): Promise<void>;
  indexGitHubCommit(commit: IndexGitHubCommit): Promise<void>;
  indexGitHubReadme(readme: IndexGitHubReadme): Promise<void>;
  indexGitHubFile(file: IndexGitHubFile): Promise<void>;
  indexGitHubFiles(files: readonly IndexGitHubFile[]): Promise<void>;
  indexGitHubContributor(contributor: IndexGitHubContributor): Promise<void>;
  indexMiroDocuments(
    boardId: string,
    documents: readonly IndexMiroDocument[],
  ): Promise<void>;
}

export interface MiroSourceChunkCount {
  sourceId: string;
  chunkCount: number;
}
