import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchRuntimeFromEnv } from '../../src/search/runtime';
import { DEFAULT_OLLAMA_CHAT_MODEL } from '../../src/search/ollama';

test('default generation model is a local free Ollama model', () => {
  assert.equal(DEFAULT_OLLAMA_CHAT_MODEL, 'qwen3:4b');
});

test('indexing runtime is optional when no indexing configuration is present', () => {
  assert.equal(createSearchRuntimeFromEnv({}), null);
  assert.equal(
    createSearchRuntimeFromEnv({
      DATABASE_URL: '',
      OLLAMA_BASE_URL: '',
    }),
    null,
  );
});

test('a database alone is enough to compose the local /ask runtime', () => {
  const runtime = createSearchRuntimeFromEnv({
    DATABASE_URL: 'postgresql://localhost:5432/pluto',
  });
  assert.ok(runtime);
  assert.ok(runtime.askService);
  assert.ok(runtime.searchStore);
});

test('partial configuration fails closed', () => {
  assert.throws(
    () =>
      createSearchRuntimeFromEnv({
        OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
      }),
    /DATABASE_URL/,
  );
});
