import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ASK_REPOSITORY_CREATED_AFTER,
  EXCLUDED_ASK_REPOSITORIES,
  isAskRepository,
} from '../../src/github/repository-policy';

test('the /ask corpus includes public repositories created in 2024 or later', () => {
  assert.equal(ASK_REPOSITORY_CREATED_AFTER, '2024-01-01T00:00:00.000Z');
  assert.equal(
    isAskRepository({ private: false, createdAt: '2024-01-01T00:00:00Z' }),
    true,
  );
  assert.equal(
    isAskRepository({ private: false, createdAt: '2025-08-20T12:00:00Z' }),
    true,
  );
  assert.equal(
    isAskRepository({ private: false, createdAt: '2023-12-31T23:59:59Z' }),
    false,
  );
});

test('private repositories are excluded regardless of creation date', () => {
  assert.equal(
    isAskRepository({ private: true, createdAt: '2025-08-20T12:00:00Z' }),
    false,
  );
});

test('requested old or out-of-scope repositories are excluded', () => {
  for (const fullName of EXCLUDED_ASK_REPOSITORIES) {
    assert.equal(
      isAskRepository({
        private: false,
        fullName,
        createdAt: '2025-01-01T00:00:00Z',
      }),
      false,
    );
  }
});

test('missing creation dates remain eligible for structural readers', () => {
  assert.equal(isAskRepository({ private: false }), true);
});
