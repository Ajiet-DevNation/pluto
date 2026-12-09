/**
 * Ollama embedding and chat clients.
 *
 * Qwen3-Embedding is instruction-aware: documents are embedded as-is, while a
 * query gets the model's retrieval instruction. Ollama's `/api/embed` accepts a
 * `dimensions` option for Matryoshka models; the client validates the returned
 * length against the configured database dimension rather than guessing.
 */

import type { AnswerGenerator, EmbeddingClient } from './types';
import {
  AnswerQuotaExceededError,
  AnswerTimeoutError,
  EmbeddingTimeoutError,
} from './embedding-errors';

export const DEFAULT_OLLAMA_BASE_URL = 'http://127.0.0.1:11434';
export const DEFAULT_EMBEDDING_MODEL = 'qwen3-embedding:0.6b';
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_OLLAMA_CHAT_MODEL = 'qwen3:4b';
export const DEFAULT_QUERY_INSTRUCTION =
  'Given a web search query, retrieve relevant passages that answer the query';

export class OllamaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OllamaError';
  }
}

export interface OllamaClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function baseUrlOf(options: OllamaClientOptions): string {
  return (options.baseUrl ?? DEFAULT_OLLAMA_BASE_URL).replace(/\/+$/, '');
}

async function fetchJsonWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string,
  context: string,
): Promise<{ response: Response; payload: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
  try {
    const response = await fetchImpl(url, { ...init, signal: controller.signal });
    const payload = await readJson(response, context);
    return { response, payload };
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') {
      throw new EmbeddingTimeoutError(timeoutMessage);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function readJson(response: Response, context: string): Promise<unknown> {
  const body = await response.text();
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new OllamaError(`${context} returned non-JSON (${response.status}): ${body.slice(0, 200)}`);
  }
}

export interface OllamaEmbeddingOptions extends OllamaClientOptions {
  model?: string;
  dimensions?: number;
  queryInstruction?: string;
  /** Document/batch indexing timeout; local CPU batches may take much longer. */
  timeoutMs?: number;
  /** Short, separate timeout for interactive query embedding. */
  queryTimeoutMs?: number;
}

export class OllamaEmbeddingClient implements EmbeddingClient {
  private readonly fetchImpl: typeof fetch;

  private readonly baseUrl: string;

  private readonly model: string;

  private readonly dimensions: number;

  private readonly queryInstruction: string;

  private readonly timeoutMs: number;

  private readonly queryTimeoutMs: number;

  constructor(options: OllamaEmbeddingOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = baseUrlOf(options);
    this.model = options.model?.trim() || DEFAULT_EMBEDDING_MODEL;
    this.dimensions = options.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
    this.queryInstruction = options.queryInstruction?.trim() || DEFAULT_QUERY_INSTRUCTION;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.queryTimeoutMs = options.queryTimeoutMs ?? 2_500;
  }

  /** Documents are embedded without the query instruction. */
  async embed(texts: readonly string[]): Promise<number[][]> {
    return this.embedInputs(texts, this.timeoutMs);
  }

  /** Queries get the Qwen3 retrieval instruction prefix. */
  async embedQuery(text: string): Promise<number[]> {
    if (!text.trim()) {
      throw new OllamaError('Cannot embed an empty query');
    }
    const [vector] = await this.embedInputs(
      [`Instruct: ${this.queryInstruction}\nQuery: ${text.trim()}`],
      this.queryTimeoutMs,
    );
    if (!vector) {
      throw new OllamaError('Ollama returned no query embedding');
    }
    return vector;
  }

  private async embedInputs(
    texts: readonly string[],
    timeoutMs: number,
  ): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    if (texts.some((text) => typeof text !== 'string' || !text.trim())) {
      throw new OllamaError('Cannot embed an empty text');
    }

    const { response, payload } = await fetchJsonWithTimeout(
      this.fetchImpl,
      `${this.baseUrl}/api/embed`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          input: texts,
          dimensions: this.dimensions,
          truncate: true,
          keep_alive: '30m',
        }),
      },
      timeoutMs,
      `Ollama embedding timed out after ${timeoutMs}ms`,
      'Ollama embedding request',
    );

    if (!response.ok) {
      throw new OllamaError(
        `Ollama embedding request failed (${response.status}): ${JSON.stringify(payload).slice(0, 300)}`,
      );
    }

    const embeddings = (payload as { embeddings?: unknown }).embeddings;
    if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
      throw new OllamaError('Ollama embedding response did not contain one vector per input');
    }

    return embeddings.map((vector, index) => {
      if (!Array.isArray(vector) || vector.length !== this.dimensions) {
        const actual = Array.isArray(vector) ? vector.length : 'unknown';
        throw new OllamaError(
          `Ollama embedding ${index} returned ${actual} dimensions; ` +
            `expected ${this.dimensions}. If the model ignored the dimensions option, ` +
            'set EMBEDDING_DIMENSIONS=1024 and run the vector(1024) migration.',
        );
      }
      const numbers = vector.map(Number);
      if (numbers.some((value) => !Number.isFinite(value))) {
        throw new OllamaError(`Ollama embedding ${index} contained a non-finite value`);
      }
      return numbers;
    });
  }
}

export interface OllamaChatOptions extends OllamaClientOptions {
  model?: string;
  timeoutMs?: number;
  maxTokens?: number;
}

export class OllamaAnswerGenerator implements AnswerGenerator {
  private readonly fetchImpl: typeof fetch;

  private readonly baseUrl: string;

  private readonly model: string;

  private readonly timeoutMs: number;

  private readonly maxTokens: number;

  constructor(options: OllamaChatOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.baseUrl = baseUrlOf(options);
    this.model = options.model?.trim() || DEFAULT_OLLAMA_CHAT_MODEL;
    this.timeoutMs = options.timeoutMs ?? 6_000;
    this.maxTokens = options.maxTokens ?? 120;
  }

  async generate(prompt: string): Promise<string> {
    if (!prompt.trim()) {
      throw new OllamaError('Cannot generate an answer from an empty prompt');
    }

    let response: Response;
    let payload: unknown;
    try {
      ({ response, payload } = await fetchJsonWithTimeout(
        this.fetchImpl,
        `${this.baseUrl}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: this.model,
            stream: false,
            think: false,
            keep_alive: '30m',
            messages: [{ role: 'user', content: prompt }],
            options: { temperature: 0, top_p: 0.1, num_predict: this.maxTokens },
          }),
        },
        this.timeoutMs,
        `Ollama generation timed out after ${this.timeoutMs}ms`,
        'Ollama chat request',
      ));
    } catch (error) {
      if (error instanceof EmbeddingTimeoutError) {
        throw new AnswerTimeoutError(error.message);
      }
      throw error;
    }

    if (response.status === 429) {
      throw new AnswerQuotaExceededError(
        new Date(Date.now() + 60_000),
        'Ollama generation is rate-limited',
      );
    }
    if (!response.ok) {
      throw new OllamaError(
        `Ollama chat request failed (${response.status}): ${JSON.stringify(payload).slice(0, 300)}`,
      );
    }

    const message = (payload as { message?: { content?: unknown } }).message;
    const text = message?.content;
    if (typeof text !== 'string' || !text.trim()) {
      throw new OllamaError('Ollama generation response did not contain an answer');
    }
    return text.trim();
  }
}
