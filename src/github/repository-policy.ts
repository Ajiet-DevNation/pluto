import type { GitHubRepo } from './reader';

/** Repositories created before 2024 are outside the current /ask corpus. */
export const ASK_REPOSITORY_CREATED_AFTER = '2024-01-01T00:00:00.000Z';

/** Public repositories intentionally omitted from the `/ask` corpus. */
export const EXCLUDED_ASK_REPOSITORIES = new Set([
  'ajiet-devnation/aakar2025',
  'ajiet-devnation/your-github-id',
  'ajiet-devnation/cert-gen',
  'ajiet-devnation/ezorder',
  // Low-value hackathon/event repos; remove an entry to index it again.
  'ajiet-devnation/yoojak',
  'ajiet-devnation/aakar-2022',
  'ajiet-devnation/aakar-2023',
  'ajiet-devnation/docker-workshop',
  'ajiet-devnation/enigma-bootstrap-starter',
  // Temporarily skipped at the user's request; remove this entry to index it.
  'ajiet-devnation/akira',
  'ajiet-devnation/aakar-26',
]);

/**
 * The `/ask` corpus contains public repositories created on or after 2024-01-01.
 * GitHub always returns `created_at`; the missing/invalid fallback keeps
 * structural test readers backward-compatible without accidentally excluding
 * an otherwise public repository.
 */
export function isAskRepository(
  repo: Pick<GitHubRepo, 'private' | 'createdAt'> & Partial<Pick<GitHubRepo, 'fullName'>>,
): boolean {
  if (repo.private) return false;
  if (
    repo.fullName &&
    EXCLUDED_ASK_REPOSITORIES.has(repo.fullName.trim().toLowerCase())
  ) {
    return false;
  }
  if (!repo.createdAt) return true;

  const createdAt = Date.parse(repo.createdAt);
  if (!Number.isFinite(createdAt)) return true;
  return createdAt >= Date.parse(ASK_REPOSITORY_CREATED_AFTER);
}
