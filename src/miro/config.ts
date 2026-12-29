export interface MiroBoardConfiguration {
  accessToken: string;
  boardId: string;
  boardUrl: string | null;
}

function validateBoardUrl(value: string, boardId: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('MIRO_BOARD_URL must be a valid Miro board URL');
  }
  const expectedPath = `/app/board/${boardId}`;
  if (
    url.protocol !== 'https:' ||
    !['miro.com', 'www.miro.com'].includes(url.hostname) ||
    url.pathname.replace(/\/+$/, '') !== expectedPath ||
    url.username ||
    url.password
  ) {
    throw new Error('MIRO_BOARD_URL must point to the configured Miro board over HTTPS');
  }
  return url.toString();
}

/**
 * Miro indexing is optional, but a partially configured integration must not
 * look like a successful empty board sync.
 */
export function miroBoardConfigurationFromEnv(
  env: Record<string, string | undefined> = process.env,
): MiroBoardConfiguration | null {
  const accessToken = env.MIRO_ACCESS_TOKEN?.trim() ?? '';
  const boardId = env.MIRO_BOARD_ID?.trim() ?? '';
  const rawBoardUrl = env.MIRO_BOARD_URL?.trim() ?? '';
  if (!accessToken && !boardId) return null;
  if (!accessToken || !boardId) {
    throw new Error('Set both MIRO_ACCESS_TOKEN and MIRO_BOARD_ID to enable Miro indexing');
  }
  return {
    accessToken,
    boardId,
    boardUrl: rawBoardUrl ? validateBoardUrl(rawBoardUrl, boardId) : null,
  };
}
