import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMiroBoardDocuments,
  indexMiroBoard,
} from '../../src/miro/indexer';
import type { MiroBoard, MiroConnector, MiroItem } from '../../src/miro/reader';
import type { IndexMiroDocument } from '../../src/search/types';

const BOARD_ID = 'uXjVEBI9cmg=';
const BOARD: MiroBoard = {
  id: BOARD_ID,
  name: 'DevNation planning',
  viewLink: `https://miro.com/app/board/${BOARD_ID}/`,
};

const ITEMS: MiroItem[] = [
  {
    id: 'frame-1',
    type: 'frame',
    boardId: BOARD_ID,
    data: { title: 'Meeting decisions' },
    parentId: null,
  },
  {
    id: 'sticky-1',
    type: 'sticky_note',
    boardId: BOARD_ID,
    data: { content: '<p>Choose Pluto as the community knowledge assistant.</p>' },
    parentId: 'frame-1',
  },
  {
    id: 'text-1',
    type: 'text',
    boardId: BOARD_ID,
    data: { content: 'Next: import approved Miro board content.' },
    parentId: 'frame-1',
  },
  {
    id: 'ink-1',
    type: 'image',
    boardId: BOARD_ID,
    data: {},
    parentId: 'frame-1',
  },
];

const CONNECTORS: MiroConnector[] = [{
  id: 'connector-1',
  startItemId: 'sticky-1',
  endItemId: 'text-1',
  captions: ['follow up'],
}];

test('board documents group frame notes and relationships without indexing empty media', () => {
  const documents = buildMiroBoardDocuments(BOARD, ITEMS, CONNECTORS);

  assert.equal(documents.length, 2); // frame document with its notes, and connector document
  const frame = documents.find((document) => document.sourceId.endsWith('frame:frame-1'));
  assert.ok(frame);
  assert.match(frame.content, /Frame: Meeting decisions/);
  assert.match(frame.content, /Choose Pluto as the community knowledge assistant\./);
  assert.match(frame.content, /Next: import approved Miro board content\./);
  assert.match(frame.content, /Connector label: follow up/);
  assert.match(frame.sourceUrl, /^https:\/\/miro\.com\/app\/board\//);
  assert.equal(documents.some((document) => document.sourceId.endsWith('item:ink-1')), false);

  const connector = documents.find((document) => document.sourceId.endsWith('connector:connector-1'));
  assert.ok(connector);
  assert.match(connector.content, /From: Choose Pluto as the community knowledge assistant\./);
  assert.match(connector.content, /To: Next: import approved Miro board content\./);
});

test('card documents retain assignee and due-date fields', () => {
  const documents = buildMiroBoardDocuments(BOARD, [{
    id: 'card-1',
    type: 'card',
    boardId: BOARD_ID,
    data: {
      title: 'Send meeting summary',
      description: 'Post the final decisions.',
      assigneeId: 'miro-user-42',
      dueDate: '2026-12-20T09:00:00Z',
    },
    parentId: null,
  }], []);

  assert.match(documents[0].content, /Assignee ID: miro-user-42/);
  assert.match(documents[0].content, /Due date: 2026-12-20T09:00:00Z/);
});

test('board documents use the approved share URL for citations when configured', () => {
  const shareUrl = 'https://miro.com/app/board/uXjVEBI9cmg=/?share_link_id=829488504117';
  const documents = buildMiroBoardDocuments(BOARD, ITEMS.slice(0, 1), [], shareUrl);

  assert.equal(documents[0].sourceUrl, shareUrl);
});

test('board sync reads only the configured board and passes searchable documents to the indexer', async () => {
  let indexedBoardId = '';
  let indexedDocuments: readonly IndexMiroDocument[] = [];
  const result = await indexMiroBoard(
    {
      async getBoard(boardId) {
        assert.equal(boardId, BOARD_ID);
        return BOARD;
      },
      async listBoardItems(boardId) {
        assert.equal(boardId, BOARD_ID);
        return ITEMS;
      },
      async listBoardConnectors(boardId) {
        assert.equal(boardId, BOARD_ID);
        return CONNECTORS;
      },
    },
    {
      async indexMiroDocuments(boardId, documents) {
        indexedBoardId = boardId;
        indexedDocuments = documents;
      },
    },
    BOARD_ID,
  );

  assert.equal(result.itemsRead, 4);
  assert.equal(result.connectorsRead, 1);
  assert.equal(result.documentsIndexed, 2);
  assert.equal(indexedBoardId, BOARD_ID);
  assert.equal(indexedDocuments.length, 2);
});

test('board sync rejects unexpected board and item identities', async () => {
  await assert.rejects(
    () => indexMiroBoard({
      async getBoard() { return { ...BOARD, id: 'other-board' }; },
      async listBoardItems() { return []; },
      async listBoardConnectors() { return []; },
    }, { async indexMiroDocuments() {} }, BOARD_ID),
    /returned board other-board/,
  );

  await assert.rejects(
    () => indexMiroBoard({
      async getBoard() { return BOARD; },
      async listBoardItems() { return [{ ...ITEMS[0], boardId: 'other-board' }]; },
      async listBoardConnectors() { return []; },
    }, { async indexMiroDocuments() {} }, BOARD_ID),
    /outside approved board/,
  );
});
