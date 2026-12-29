import { createReadOnlyGuard } from '../guardrails/read-only';

/**
 * Read-only Miro client.
 *
 * Miro MCP server connection details and a board allowlist do not exist yet, so
 * this module talks to the read-only REST API (`GET` only) and is verified with
 * mocked transport. Live verification is recorded as pending in STATE.md.
 *
 * A missing token throws. Returning an empty list when unconfigured would be
 * indistinguishable from a board with no items.
 */

export class MiroNotConfiguredError extends Error {
  constructor(message = 'Miro access is not configured: set MIRO_ACCESS_TOKEN') {
    super(message);
    this.name = 'MiroNotConfiguredError';
  }
}

export class MiroReadError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'MiroReadError';
    this.status = status;
  }
}

export interface MiroBoard {
  id: string;
  name: string;
  viewLink: string;
}

export interface MiroItem {
  id: string;
  type: string;
  boardId: string;
  data: Record<string, unknown>;
  parentId: string | null;
}

export interface MiroConnector {
  id: string;
  startItemId: string | null;
  endItemId: string | null;
  captions: string[];
}

export interface MiroReader {
  listBoards(): Promise<MiroBoard[]>;
  getBoard(boardId: string): Promise<MiroBoard>;
  listBoardItems(boardId: string): Promise<MiroItem[]>;
  listBoardConnectors(boardId: string): Promise<MiroConnector[]>;
}

export const MIRO_READ_METHODS = [
  'listBoards',
  'getBoard',
  'listBoardItems',
  'listBoardConnectors',
] as const;

export interface MiroReaderOptions {
  token: string;
  /** Override for tests. Defaults to https://api.miro.com */
  baseUrl?: string;
  /** Inject for tests. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  userAgent?: string;
}

interface RawBoard {
  id: string;
  name: string;
  viewLink?: string;
}

interface RawBoardList {
  data?: RawBoard[];
  total?: number;
}

interface RawItem {
  id: string;
  type: string;
  data?: Record<string, unknown>;
  parent?: { id?: string } | null;
}

interface RawConnector {
  id: string;
  startItem?: { id?: string } | null;
  endItem?: { id?: string } | null;
  captions?: Array<{ content?: string }>;
}

function toBoard(raw: RawBoard): MiroBoard {
  return {
    id: raw.id,
    name: raw.name,
    viewLink: raw.viewLink ?? `https://miro.com/app/board/${raw.id}/`,
  };
}

function encodeSegment(value: string, label: string): string {
  if (!value || !value.trim()) {
    throw new MiroReadError(`Invalid ${label}: value is empty`);
  }
  return encodeURIComponent(value.trim());
}

export function createMiroReader(options: MiroReaderOptions): MiroReader {
  const token = options.token?.trim();
  if (!token) {
    throw new MiroNotConfiguredError();
  }

  const baseUrl = (options.baseUrl ?? 'https://api.miro.com').replace(/\/+$/, '');
  const doFetch = options.fetchImpl ?? fetch;
  const userAgent = options.userAgent ?? 'pluto-readonly';

  async function getAllPages<T>(path: string): Promise<T[]> {
    const results: T[] = [];
    let cursor: string | undefined;
    const seenCursors = new Set<string>();
    do {
      const query = new URLSearchParams({ limit: '50' });
      if (cursor) query.set('cursor', cursor);
      const page = await getJson<{ data?: T[]; cursor?: string }>(
        `${path}?${query.toString()}`,
      );
      results.push(...(page.data ?? []));
      const nextCursor = page.cursor || undefined;
      if (nextCursor && seenCursors.has(nextCursor)) {
        throw new MiroReadError(`Miro pagination repeated a cursor for ${path}`);
      }
      if (nextCursor) seenCursors.add(nextCursor);
      cursor = nextCursor;
    } while (cursor);
    return results;
  }

  /**
   * The only outbound call in this module. Method is fixed to GET.
   */
  async function getJson<T>(path: string): Promise<T> {
    const response = await doFetch(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': userAgent,
      },
    });

    if (!response.ok) {
      throw new MiroReadError(
        `Miro read failed: ${path} returned ${response.status}`,
        response.status,
      );
    }

    return (await response.json()) as T;
  }

  const reader: MiroReader = {
    async listBoards(): Promise<MiroBoard[]> {
      const boards: RawBoard[] = [];
      let offset = 0;
      let total: number | undefined;
      while (total === undefined || offset < total) {
        const query = new URLSearchParams({ limit: '50', offset: String(offset) });
        const page = await getJson<RawBoardList>(`/v2/boards?${query.toString()}`);
        const data = page.data ?? [];
        boards.push(...data);
        offset += data.length;
        total = page.total;
        if (data.length < 50) break;
      }
      return boards.map(toBoard);
    },

    async getBoard(boardId: string): Promise<MiroBoard> {
      const path = `/v2/boards/${encodeSegment(boardId, 'boardId')}`;
      return toBoard(await getJson<RawBoard>(path));
    },

    async listBoardItems(boardId: string): Promise<MiroItem[]> {
      const path = `/v2/boards/${encodeSegment(boardId, 'boardId')}/items`;
      const raw = await getAllPages<RawItem>(path);
      return raw.map((item) => ({
        id: item.id,
        type: item.type,
        boardId,
        data: item.data ?? {},
        parentId: item.parent?.id ?? null,
      }));
    },

    async listBoardConnectors(boardId: string): Promise<MiroConnector[]> {
      const path = `/v2/boards/${encodeSegment(boardId, 'boardId')}/connectors`;
      const raw = await getAllPages<RawConnector>(path);
      return raw.map((connector) => ({
        id: connector.id,
        startItemId: connector.startItem?.id ?? null,
        endItemId: connector.endItem?.id ?? null,
        captions: (connector.captions ?? [])
          .map((caption) => caption.content?.trim() ?? '')
          .filter(Boolean),
      }));
    },
  };

  return createReadOnlyGuard<MiroReader>(MIRO_READ_METHODS, {
    context: 'MiroReader',
  })(reader);
}

/**
 * Build a Miro reader from the environment.
 * Throws MiroNotConfiguredError when MIRO_ACCESS_TOKEN is absent.
 */
export function createMiroReaderFromEnv(
  env: Record<string, string | undefined> = process.env,
  overrides: Omit<MiroReaderOptions, 'token'> = {},
): MiroReader {
  return createMiroReader({ token: env.MIRO_ACCESS_TOKEN ?? '', ...overrides });
}
