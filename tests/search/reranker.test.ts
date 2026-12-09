import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpReranker } from '../../src/search/reranker';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const CANDIDATES = [
  { id: 'a', text: 'alpha' },
  { id: 'b', text: 'beta' },
  { id: 'c', text: 'gamma' },
];

test('reranker returns candidates ordered by relevance score', async () => {
  const reranker = new HttpReranker({
    url: 'http://reranker/rerank',
    fetchImpl: (async () =>
      jsonResponse({
        results: [
          { index: 0, relevance_score: 0.1 },
          { index: 1, relevance_score: 0.9 },
          { index: 2, relevance_score: 0.4 },
        ],
      })) as typeof fetch,
  });

  const results = await reranker.rerank('query', CANDIDATES, 2);

  assert.deepEqual(results, [
    { id: 'b', score: 0.9 },
    { id: 'c', score: 0.4 },
  ]);
});

test('reranker failure returns null so callers keep RRF order', async () => {
  const reranker = new HttpReranker({
    url: 'http://reranker/rerank',
    fetchImpl: (async () => jsonResponse({ error: 'down' }, 503)) as typeof fetch,
  });

  assert.equal(await reranker.rerank('query', CANDIDATES, 2), null);
});

test('an aborted reranker request returns null instead of throwing', async () => {
  const reranker = new HttpReranker({
    url: 'http://reranker/rerank',
    timeoutMs: 1,
    fetchImpl: ((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      })) as typeof fetch,
  });

  assert.equal(await reranker.rerank('query', CANDIDATES, 2), null);
});
