import test from 'node:test';
import assert from 'node:assert/strict';
import { miroBoardConfigurationFromEnv } from '../../src/miro/config';

test('Miro integration is disabled when neither setting is configured', () => {
  assert.equal(miroBoardConfigurationFromEnv({}), null);
});

test('Miro integration requires both a token and a single approved board id', () => {
  assert.deepEqual(
    miroBoardConfigurationFromEnv({
      MIRO_ACCESS_TOKEN: ' token ',
      MIRO_BOARD_ID: ' uXjVEBI9cmg= ',
    }),
    { accessToken: 'token', boardId: 'uXjVEBI9cmg=', boardUrl: null },
  );
  assert.throws(
    () => miroBoardConfigurationFromEnv({ MIRO_BOARD_ID: 'uXjVEBI9cmg=' }),
    /Set both MIRO_ACCESS_TOKEN and MIRO_BOARD_ID/,
  );
});

test('Miro share URLs must match the configured board and use HTTPS', () => {
  const sharedUrl = 'https://miro.com/app/board/uXjVEBI9cmg=/?share_link_id=829488504117';
  assert.equal(
    miroBoardConfigurationFromEnv({
      MIRO_ACCESS_TOKEN: 'token',
      MIRO_BOARD_ID: 'uXjVEBI9cmg=',
      MIRO_BOARD_URL: sharedUrl,
    })?.boardUrl,
    sharedUrl,
  );
  assert.throws(
    () => miroBoardConfigurationFromEnv({
      MIRO_ACCESS_TOKEN: 'token',
      MIRO_BOARD_ID: 'uXjVEBI9cmg=',
      MIRO_BOARD_URL: 'https://miro.com/app/board/some-other-board/',
    }),
    /must point to the configured Miro board/,
  );
});
