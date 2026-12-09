import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_QUERY_INSTRUCTION,
  OllamaAnswerGenerator,
  OllamaEmbeddingClient,
  OllamaError,
} from '../../src/search/ollama';
import {
  AnswerTimeoutError,
  EmbeddingTimeoutError,
} from '../../src/search/embedding-errors';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function captureFetch(response: Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return response;
  }) as typeof fetch;
  return { fetchImpl, calls };
}

test('documents are embedded without the query instruction', async () => {
  const { fetchImpl, calls } = captureFetch(
    jsonResponse({ embeddings: [Array.from({ length: 768 }, () => 0.1)] }),
  );
  const client = new OllamaEmbeddingClient({ fetchImpl, dimensions: 768 });

  const vectors = await client.embed(['document text']);

  assert.equal(vectors.length, 1);
  assert.equal(vectors[0].length, 768);
  const body = JSON.parse(String(calls[0].init?.body)) as {
    model: string;
    input: string[];
    dimensions: number;
  };
  assert.equal(body.model, 'qwen3-embedding:0.6b');
  assert.deepEqual(body.input, ['document text']);
  assert.equal(body.dimensions, 768);
  assert.equal(String(calls[0].url).endsWith('/api/embed'), true);
});

test('queries get the Qwen3 retrieval instruction prefix', async () => {
  const { fetchImpl, calls } = captureFetch(
    jsonResponse({ embeddings: [Array.from({ length: 768 }, () => 0.2)] }),
  );
  const client = new OllamaEmbeddingClient({ fetchImpl, dimensions: 768 });

  await client.embedQuery('who maintains pluto?');

  const body = JSON.parse(String(calls[0].init?.body)) as { input: string[] };
  assert.equal(
    body.input[0],
    `Instruct: ${DEFAULT_QUERY_INSTRUCTION}\nQuery: who maintains pluto?`,
  );
});

test('a dimension mismatch fails closed with migration guidance', async () => {
  const { fetchImpl } = captureFetch(
    jsonResponse({ embeddings: [Array.from({ length: 1024 }, () => 0.1)] }),
  );
  const client = new OllamaEmbeddingClient({ fetchImpl, dimensions: 768 });

  await assert.rejects(
    () => client.embed(['text']),
    (error: unknown) =>
      error instanceof OllamaError && /expected 768/.test(error.message),
  );
});

test('query timeout is independent from the longer indexing timeout', async () => {
  const client = new OllamaEmbeddingClient({
    timeoutMs: 120_000,
    queryTimeoutMs: 5,
    fetchImpl: ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as typeof fetch,
  });

  await assert.rejects(
    () => client.embedQuery('slow query'),
    (error: unknown) => error instanceof EmbeddingTimeoutError,
  );
});

test('local generation sends a short deterministic Qwen3 chat request', async () => {
  const { fetchImpl, calls } = captureFetch(
    jsonResponse({ message: { content: 'Pluto indexes DevNation sources.' } }),
  );
  const generator = new OllamaAnswerGenerator({
    model: 'qwen3:4b',
    fetchImpl,
    maxTokens: 200,
  });

  assert.equal(await generator.generate('Answer from evidence.'), 'Pluto indexes DevNation sources.');
  assert.equal(String(calls[0].url).endsWith('/api/chat'), true);
  const body = JSON.parse(String(calls[0].init?.body)) as {
    model: string;
    stream: boolean;
    think: boolean;
    messages: Array<{ role: string; content: string }>;
    options: { temperature: number; num_predict: number };
  };
  assert.equal(body.model, 'qwen3:4b');
  assert.equal(body.stream, false);
  assert.equal(body.think, false);
  assert.equal(body.messages[0].content, 'Answer from evidence.');
  assert.equal(body.options.temperature, 0);
  assert.equal(body.options.num_predict, 200);
});

test('local generation timeout is reported as an answer timeout', async () => {
  const generator = new OllamaAnswerGenerator({
    timeoutMs: 5,
    fetchImpl: ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as typeof fetch,
  });

  await assert.rejects(
    () => generator.generate('Answer from evidence.'),
    (error: unknown) => error instanceof AnswerTimeoutError,
  );
});
