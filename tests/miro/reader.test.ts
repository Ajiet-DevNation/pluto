import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMiroReader,
  createMiroReaderFromEnv,
  MiroNotConfiguredError,
  MiroReadError,
} from '../../src/miro/reader';
import { ReadOnlyViolation } from '../../src/guardrails/read-only';

const BOARD_ID = 'uXjVEBI9cmg=';

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

test('Miro item and connector reads use GET, bearer auth, and cursor pagination', async () => {
  const calls: Array<{ url: URL; method: string | undefined; authorization: string | null }> = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    calls.push({
      url,
      method: init?.method,
      authorization: headers.get('authorization'),
    });

    if (url.pathname.endsWith('/items')) {
      return url.searchParams.has('cursor')
        ? response({ data: [{ id: 'item-2', type: 'text', data: { content: 'Minutes' }, parent: { id: 'frame-1' } }] })
        : response({ data: [{ id: 'item-1', type: 'sticky_note', data: { content: 'Decision' } }], cursor: 'next-page' });
    }
    if (url.pathname.endsWith('/connectors')) {
      return response({
        data: [{
          id: 'connector-1',
          startItem: { id: 'item-1' },
          endItem: { id: 'item-2' },
          captions: [{ content: 'leads to' }, { content: ' ' }],
        }],
      });
    }
    return response({ id: BOARD_ID, name: 'DevNation', viewLink: `https://miro.com/app/board/${BOARD_ID}/` });
  }) as typeof fetch;
  const reader = createMiroReader({ token: 'test-token', fetchImpl });

  const items = await reader.listBoardItems(BOARD_ID);
  const connectors = await reader.listBoardConnectors(BOARD_ID);

  assert.equal(items.length, 2);
  assert.equal(items[0].data.content, 'Decision');
  assert.equal(items[1].parentId, 'frame-1');
  assert.deepEqual(connectors, [{
    id: 'connector-1',
    startItemId: 'item-1',
    endItemId: 'item-2',
    captions: ['leads to'],
  }]);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.method === 'GET'));
  assert.ok(calls.every((call) => call.authorization === 'Bearer test-token'));
  assert.match(calls[0].url.pathname, /\/v2\/boards\/uXjVEBI9cmg%3D\/items$/);
  assert.equal(calls[1].url.searchParams.get('cursor'), 'next-page');
});

test('Miro board listing uses offset pagination', async () => {
  const urls: URL[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(String(input));
    urls.push(url);
    const offset = Number(url.searchParams.get('offset'));
    return response({
      data: offset === 0
        ? Array.from({ length: 50 }, (_, index) => ({
            id: `board-${index}`,
            name: `Board ${index}`,
          }))
        : [{ id: 'board-final', name: 'Final board' }],
      total: 51,
    });
  }) as typeof fetch;
  const reader = createMiroReader({ token: 'test-token', fetchImpl });

  const boards = await reader.listBoards();

  assert.equal(boards.length, 51);
  assert.equal(urls[0].searchParams.get('offset'), '0');
  assert.equal(urls[1].searchParams.get('offset'), '50');
});

test('getBoard encodes the board id and the environment builder requires a token', async () => {
  const urls: URL[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    urls.push(new URL(String(input)));
    return response({ id: BOARD_ID, name: 'DevNation' });
  }) as typeof fetch;
  const reader = createMiroReader({ token: 'test-token', fetchImpl });

  assert.equal((await reader.getBoard(BOARD_ID)).name, 'DevNation');
  assert.match(urls[0].pathname, /\/v2\/boards\/uXjVEBI9cmg%3D$/);
  assert.throws(() => createMiroReaderFromEnv({}), MiroNotConfiguredError);
});

test('Miro read failures retain the HTTP status and missing credentials throw', async () => {
  const reader = createMiroReader({
    token: 'test-token',
    fetchImpl: (async () => response({}, 403)) as typeof fetch,
  });

  await assert.rejects(() => reader.getBoard(BOARD_ID), (error: unknown) => {
    assert.ok(error instanceof MiroReadError);
    assert.equal(error.status, 403);
    return true;
  });
  assert.throws(() => createMiroReader({ token: '' }), MiroNotConfiguredError);
});

test('Miro reader rejects access to write methods', () => {
  const reader = createMiroReader({
    token: 'test-token',
    fetchImpl: (async () => response({})) as typeof fetch,
  });

  assert.throws(
    () => (reader as unknown as Record<string, unknown>).createItem,
    ReadOnlyViolation,
  );
});
