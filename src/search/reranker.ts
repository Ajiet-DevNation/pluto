/**
 * HTTP reranker client for an `infinity_emb`-style sidecar.
 *
 * The reranker is an optimisation, never a hard dependency: a timeout, a
 * non-2xx response or a malformed payload returns `null` and retrieval falls
 * back to its RRF ordering. This is what keeps `/ask` inside the latency budget
 * on a CPU-only host.
 */

import type { RerankCandidate, RerankResult, Reranker } from './types';

export const DEFAULT_RERANKER_URL = 'http://127.0.0.1:8001/rerank';
export const DEFAULT_RERANKER_MODEL = 'Qwen/Qwen3-Reranker-0.6B';

export class RerankerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RerankerError';
  }
}

export interface HttpRerankerOptions {
  url?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  apiKey?: string;
}

interface ParsedResult {
  index: number;
  score: number;
}

function parseResults(payload: unknown): ParsedResult[] | null {
  const body = payload as {
    results?: unknown;
    data?: unknown;
  };
  const raw = body?.results ?? body?.data;
  if (!Array.isArray(raw)) return null;

  const parsed: ParsedResult[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as {
      index?: unknown;
      relevance_score?: unknown;
      score?: unknown;
    };
    const index = Number(record.index);
    const score = Number(record.relevance_score ?? record.score);
    if (!Number.isInteger(index) || !Number.isFinite(score)) continue;
    parsed.push({ index, score });
  }
  return parsed;
}

export class HttpReranker implements Reranker {
  private readonly fetchImpl: typeof fetch;

  private readonly url: string;

  private readonly model: string;

  private readonly timeoutMs: number;

  private readonly apiKey?: string;

  constructor(options: HttpRerankerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.url = options.url?.trim() || DEFAULT_RERANKER_URL;
    this.model = options.model?.trim() || DEFAULT_RERANKER_MODEL;
    this.timeoutMs = options.timeoutMs ?? 3_000;
    this.apiKey = options.apiKey?.trim() || undefined;
  }

  async rerank(
    query: string,
    candidates: readonly RerankCandidate[],
    topN: number,
    timeoutMs?: number,
  ): Promise<RerankResult[] | null> {
    if (candidates.length === 0 || !query.trim()) {
      return [];
    }

    const controller = new AbortController();
    const budget = Math.max(1, timeoutMs ?? this.timeoutMs);
    const timer = setTimeout(() => controller.abort(), budget);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;

      const response = await this.fetchImpl(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: this.model,
          query,
          documents: candidates.map((candidate) => candidate.text),
          top_n: Math.min(topN, candidates.length),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        return null;
      }

      const payload: unknown = await response.json();
      const parsed = parseResults(payload);
      if (!parsed || parsed.length === 0) {
        return null;
      }

      const results: RerankResult[] = [];
      for (const entry of parsed) {
        const candidate = candidates[entry.index];
        if (!candidate) continue;
        results.push({ id: candidate.id, score: entry.score });
      }
      if (results.length === 0) return null;
      return results.sort((left, right) => right.score - left.score).slice(0, topN);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
