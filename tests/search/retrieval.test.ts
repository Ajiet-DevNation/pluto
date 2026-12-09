import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRerankOrder,
  reciprocalRankFusion,
  RetrievalService,
} from '../../src/search/retrieval';
import { EmbeddingTimeoutError } from '../../src/search/embedding-errors';
import type {
  EmbeddingClient,
  Reranker,
  ScoredSearchChunk,
  SearchStore,
} from '../../src/search/types';

function chunk(
  sourceId: string,
  score: number,
  overrides: Partial<ScoredSearchChunk> = {},
): ScoredSearchChunk {
  return {
    sourceType: 'github',
    sourceId,
    chunkIndex: 0,
    sourceUrl: `https://github.com/Ajiet-DevNation/pluto/issues/${sourceId}`,
    content: `content ${sourceId}`,
    score,
    ...overrides,
  };
}

test('RRF fuses two ranked lists by rank, not raw score', () => {
  const fused = reciprocalRankFusion([
    [chunk('a', 0.9), chunk('b', 0.8)],
    [chunk('b', 0.3), chunk('c', 0.2)],
  ]);

  assert.deepEqual(fused.map((entry) => entry.sourceId), ['b', 'a', 'c']);
});

test('rerank order is applied without dropping candidates', () => {
  const fused = [chunk('a', 0.9), chunk('b', 0.8), chunk('c', 0.7)];
  const ordered = applyRerankOrder(fused, [
    { id: 'github:c:0', score: 0.9 },
    { id: 'github:a:0', score: 0.8 },
  ]);

  assert.deepEqual(ordered.map((entry) => entry.sourceId), ['c', 'a', 'b']);
});

test('exact issue references bypass similarity search', async () => {
  let embedCalls = 0;
  const store: SearchStore = {
    async upsertChunks() {},
    async deleteDiscordAuthor() {
      return 0;
    },
    async findBySourceIds(ids) {
      assert.deepEqual(ids, ['Ajiet-DevNation/pluto#7']);
      return [chunk('7', 0.9)];
    },
    async vectorSearch() {
      throw new Error('vector search must not run for an exact issue id');
    },
    async fullTextSearch() {
      throw new Error('full-text search must not run for an exact issue id');
    },
  };
  const embeddingClient: EmbeddingClient = {
    async embed() {
      embedCalls += 1;
      return [];
    },
  };
  const retrieval = new RetrievalService({
    embeddingClient,
    searchStore: store,
    guildId: 'guild',
    minScore: 0.4,
  });

  const result = await retrieval.retrieve(
    'what does issue #7 say?',
    'Ajiet-DevNation/pluto',
  );

  assert.ok(result.ok);
  assert.equal(embedCalls, 0);
  assert.equal(result.chunks[0].sourceId, '7');
});

test('the reranker can reorder fused candidates', async () => {
  const store: SearchStore = {
    async upsertChunks() {},
    async deleteDiscordAuthor() {
      return 0;
    },
    async vectorSearch() {
      return [chunk('a', 0.9), chunk('b', 0.7)];
    },
    async fullTextSearch() {
      return [chunk('b', 0.5), chunk('c', 0.6)];
    },
  };
  const embeddingClient: EmbeddingClient = {
    async embed() {
      return [];
    },
    async embedQuery() {
      return Array.from({ length: 768 }, () => 0.1);
    },
  };
  const reranker: Reranker = {
    async rerank(_query, candidates, topN) {
      assert.equal(candidates.length, 3);
      assert.equal(topN, 3);
      return [
        { id: 'github:c:0', score: 0.99 },
        { id: 'github:a:0', score: 0.5 },
      ];
    },
  };
  const retrieval = new RetrievalService({
    embeddingClient,
    searchStore: store,
    guildId: 'guild',
    minScore: 0.4,
    reranker,
  });

  const result = await retrieval.retrieve('what changed?');
  assert.ok(result.ok);
  assert.deepEqual(result.chunks.map((entry) => entry.sourceId), ['c', 'a', 'b']);
});

test('blocked output-channel chunks never become evidence', async () => {
  const store: SearchStore = {
    async upsertChunks() {},
    async deleteDiscordAuthor() {
      return 0;
    },
    async vectorSearch() {
      return [
        chunk('blocked', 0.9, {
          sourceType: 'discord',
          sourceUrl: 'https://discord.com/channels/1/999/2',
          channelId: '999',
        }),
        chunk('allowed', 0.8, {
          sourceType: 'discord',
          sourceUrl: 'https://discord.com/channels/1/111/2',
          channelId: '111',
        }),
      ];
    },
    async fullTextSearch() {
      return [];
    },
  };
  const retrieval = new RetrievalService({
    embeddingClient: {
      async embed() {
        return [];
      },
      async embedQuery() {
        return [1];
      },
    },
    searchStore: store,
    guildId: 'guild',
    minScore: 0.4,
    allowedChannelIds: ['111'],
    blockedChannelIds: ['999'],
  });

  const result = await retrieval.retrieve('discord decision?');
  assert.ok(result.ok);
  assert.deepEqual(result.chunks.map((entry) => entry.sourceId), ['allowed']);
});

test('a slow query embedding falls back to full-text retrieval instead of failing', async () => {
  let vectorCalls = 0;
  const store: SearchStore = {
    async upsertChunks() {},
    async deleteDiscordAuthor() {
      return 0;
    },
    async vectorSearch() {
      vectorCalls += 1;
      return [];
    },
    async fullTextSearch() {
      return [chunk('keyword', 0.8)];
    },
  };
  const retrieval = new RetrievalService({
    embeddingClient: {
      async embed() {
        return [];
      },
      async embedQuery() {
        throw new EmbeddingTimeoutError('Ollama embedding timed out after 3000ms');
      },
    },
    searchStore: store,
    guildId: 'guild',
    minScore: 0.4,
  });

  const result = await retrieval.retrieve('what is dn-orbit?');

  assert.ok(result.ok);
  assert.equal(vectorCalls, 0);
  assert.deepEqual(result.chunks.map((entry) => entry.sourceId), ['keyword']);
});
