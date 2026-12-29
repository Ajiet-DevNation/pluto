import { miroBoardUrl } from '../citations/miro';
import type { IndexMiroDocument, SourceIndexer } from '../search/types';
import { createMiroReader } from './reader';
import { miroBoardConfigurationFromEnv } from './config';
import type {
  MiroBoard,
  MiroConnector,
  MiroItem,
  MiroReader,
} from './reader';

export interface MiroBoardIndexResult {
  boardId: string;
  itemsRead: number;
  connectorsRead: number;
  documentsIndexed: number;
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, decimal: string) =>
      String.fromCodePoint(Number(decimal)),
    )
    .replace(/&#x([\da-f]+);/gi, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    );
}

function plainText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return decodeHtmlEntities(
    value
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '- ')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function itemText(item: MiroItem): string {
  const data = item.data;
  const fields: string[] = [];

  if (typeof data.title === 'string') {
    const title = plainText(data.title);
    if (title) fields.push(`Title: ${title}`);
  }
  if (typeof data.content === 'string') {
    const content = plainText(data.content);
    if (content) fields.push(content);
  }
  if (typeof data.description === 'string') {
    const description = plainText(data.description);
    if (description) fields.push(`Description: ${description}`);
  }
  if (typeof data.assigneeId === 'string' && data.assigneeId.trim()) {
    fields.push(`Assignee ID: ${data.assigneeId.trim()}`);
  }
  if (typeof data.dueDate === 'string' && data.dueDate.trim()) {
    fields.push(`Due date: ${data.dueDate.trim()}`);
  }

  return [...new Set(fields)].join('\n');
}

function framePath(
  item: MiroItem,
  itemsById: ReadonlyMap<string, MiroItem>,
  frameTitles: ReadonlyMap<string, string>,
): string[] {
  const path: string[] = [];
  const visited = new Set<string>();
  let parentId = item.parentId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = itemsById.get(parentId);
    if (!parent) break;
    if (parent.type === 'frame') {
      const title = frameTitles.get(parent.id);
      if (title) path.unshift(title);
    }
    parentId = parent.parentId;
  }
  return path;
}

function nearestFrameId(
  item: MiroItem,
  itemsById: ReadonlyMap<string, MiroItem>,
): string | null {
  const visited = new Set<string>();
  let parentId = item.parentId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    const parent = itemsById.get(parentId);
    if (!parent) break;
    if (parent.type === 'frame') return parent.id;
    parentId = parent.parentId;
  }
  return null;
}

function endpointLabel(
  itemId: string | null,
  itemsById: ReadonlyMap<string, MiroItem>,
  textById: ReadonlyMap<string, string>,
): string {
  if (!itemId) return 'unavailable item';
  const item = itemsById.get(itemId);
  const content = textById.get(itemId);
  if (content) {
    const title = content.match(/^Title:\s*(.+)$/m)?.[1];
    if (title) return title;
    const firstLine = content.split('\n').find(Boolean);
    if (firstLine) return firstLine.slice(0, 120);
  }
  return item ? `${item.type} (${item.id})` : `item ${itemId}`;
}

function connectorDescription(
  connector: MiroConnector,
  itemsById: ReadonlyMap<string, MiroItem>,
  textById: ReadonlyMap<string, string>,
): string {
  const label = connector.captions.join('; ');
  const start = endpointLabel(connector.startItemId, itemsById, textById);
  const end = endpointLabel(connector.endItemId, itemsById, textById);
  return [
    label ? `Connector label: ${label}` : 'Board connector',
    `From: ${start}`,
    `To: ${end}`,
  ].join('\n');
}

/** Convert readable typed board content and connector edges into source documents. */
export function buildMiroBoardDocuments(
  board: MiroBoard,
  items: readonly MiroItem[],
  connectors: readonly MiroConnector[],
  boardUrl?: string,
): IndexMiroDocument[] {
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const textById = new Map(
    items.map((item) => [item.id, itemText(item)] as const),
  );
  const frameTitles = new Map(
    items
      .filter((item) => item.type === 'frame')
      .map((item) => [item.id, itemText(item).replace(/^Title:\s*/m, '').trim()] as const),
  );
  const relationsByItem = new Map<string, string[]>();

  for (const connector of connectors) {
    const relation = connectorDescription(connector, itemsById, textById);
    for (const endpointId of [connector.startItemId, connector.endItemId]) {
      if (!endpointId) continue;
      const relations = relationsByItem.get(endpointId) ?? [];
      relations.push(relation);
      relationsByItem.set(endpointId, relations);
    }
  }

  const sourceUrl = boardUrl ?? miroBoardUrl({ kind: 'miro-board', boardId: board.id });
  const documents: IndexMiroDocument[] = [];
  const childrenByFrame = new Map<string, MiroItem[]>();
  const topLevelItems: MiroItem[] = [];

  for (const item of items) {
    if (item.type === 'frame') continue;
    const frameId = nearestFrameId(item, itemsById);
    if (frameId) {
      const children = childrenByFrame.get(frameId) ?? [];
      children.push(item);
      childrenByFrame.set(frameId, children);
    } else {
      topLevelItems.push(item);
    }
  }

  for (const frame of items) {
    if (frame.type !== 'frame') continue;
    const title = frameTitles.get(frame.id) || 'Untitled frame';
    const children = (childrenByFrame.get(frame.id) ?? []).filter(
      (child) => (textById.get(child.id) ?? '').length > 0,
    );
    if (children.length === 0 && !frameTitles.get(frame.id)) continue;
    const frames = framePath(frame, itemsById, frameTitles);
    const notes = children.map(
      (child) => `- ${(textById.get(child.id) ?? '').replace(/\n/g, '\n  ')}`,
    );
    const relations = [
      ...(relationsByItem.get(frame.id) ?? []),
      ...children.flatMap((child) => relationsByItem.get(child.id) ?? []),
    ];
    const content = [
      `Board: ${board.name}`,
      frames.length > 0 ? `Frame path: ${frames.join(' > ')}` : '',
      `Frame: ${title}`,
      notes.length > 0 ? `Notes:\n${notes.join('\n')}` : '',
      ...relations.map((relation) => `Related board connection:\n${relation}`),
    ].filter(Boolean).join('\n\n');
    documents.push({
      sourceId: `${board.id}:frame:${frame.id}`,
      sourceUrl,
      content,
    });
  }

  for (const item of topLevelItems) {
    const text = textById.get(item.id) ?? '';
    if (!text) continue;
    const content = [
      `Board: ${board.name}`,
      `Item type: ${item.type}`,
      text,
      ...(relationsByItem.get(item.id) ?? []).map(
        (relation) => `Related board connection:\n${relation}`,
      ),
    ].filter(Boolean).join('\n\n');
    documents.push({
      sourceId: `${board.id}:item:${item.id}`,
      sourceUrl,
      content,
    });
  }

  for (const connector of connectors) {
    const description = connectorDescription(connector, itemsById, textById);
    documents.push({
      sourceId: `${board.id}:connector:${connector.id}`,
      sourceUrl,
      content: `Board: ${board.name}\n${description}`,
    });
  }

  return documents;
}

export async function indexMiroBoard(
  reader: Pick<MiroReader, 'getBoard' | 'listBoardItems' | 'listBoardConnectors'>,
  indexer: Pick<SourceIndexer, 'indexMiroDocuments'>,
  boardId: string,
  boardUrl?: string,
): Promise<MiroBoardIndexResult> {
  if (!boardId.trim()) throw new Error('MIRO_BOARD_ID must not be empty');
  const board = await reader.getBoard(boardId);
  if (board.id !== boardId) {
    throw new Error(`Miro returned board ${board.id} for requested board ${boardId}`);
  }

  const [items, connectors] = await Promise.all([
    reader.listBoardItems(boardId),
    reader.listBoardConnectors(boardId),
  ]);
  if (items.some((item) => item.boardId !== boardId)) {
    throw new Error(`Miro returned an item outside approved board ${boardId}`);
  }

  const documents = buildMiroBoardDocuments(board, items, connectors, boardUrl);
  await indexer.indexMiroDocuments(boardId, documents);
  return {
    boardId,
    itemsRead: items.length,
    connectorsRead: connectors.length,
    documentsIndexed: documents.length,
  };
}

export async function indexConfiguredMiroBoard(
  indexer: Pick<SourceIndexer, 'indexMiroDocuments'>,
  env: Record<string, string | undefined> = process.env,
): Promise<MiroBoardIndexResult | null> {
  const configuration = miroBoardConfigurationFromEnv(env);
  if (!configuration) return null;
  const reader = createMiroReader({ token: configuration.accessToken });
  return indexMiroBoard(
    reader,
    indexer,
    configuration.boardId,
    configuration.boardUrl ?? undefined,
  );
}
