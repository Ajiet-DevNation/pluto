/**
 * PostgreSQL-backed deterministic facts.
 *
 * Counts come from `COUNT(*)` over the normalized tables rather than from
 * denormalised counters, so they cannot drift from the indexed rows. The
 * `repository_stats` table stores only data that cannot be counted: declared
 * tech stack, languages, description and repository metadata.
 */

import { sql } from 'drizzle-orm';
import type { Db } from './index';
import {
  commits,
  contributors,
  pullRequests,
  repositories,
  repositoryStats,
} from './schema';
import type {
  ContributorFact,
  FactListItem,
  FactsStore,
  RepositoryCounts,
  RepositoryFacts,
} from '../search/facts';

interface RawRow {
  [key: string]: unknown;
}

function rowsOf(result: unknown): RawRow[] {
  if (!result || typeof result !== 'object') return [];
  const rows = (result as { rows?: unknown }).rows;
  return Array.isArray(rows) ? (rows as RawRow[]) : [];
}

/**
 * Remove records for repositories outside the current public `/ask` allowlist.
 * The repository row cascades to normalized facts; search chunks need an
 * explicit delete because they are keyed by source id rather than repository FK.
 */
export async function pruneRepositoriesOutsideAskScope(
  db: Db,
  organization: string,
  includedFullNames: readonly string[],
): Promise<string[]> {
  const included = new Set(includedFullNames.map((name) => name.trim().toLowerCase()));
  const repositoriesInOrg = rowsOf(await db.execute(sql`
    SELECT id, full_name
    FROM repositories
    WHERE lower(owner) = lower(${organization})
  `));
  const removed: string[] = [];

  for (const row of repositoriesInOrg) {
    const fullName = String(row.full_name ?? '');
    if (!fullName || included.has(fullName.toLowerCase())) continue;

    await db.execute(sql`
      DELETE FROM search_chunks
      WHERE source_type = 'github'
        AND (
          lower(repository_full_name) = lower(${fullName})
          OR left(lower(source_id), char_length(lower(${fullName})) + 1) = lower(${fullName}) || '#'
          OR left(lower(source_id), char_length(lower(${fullName})) + 1) = lower(${fullName}) || '@'
        )
    `);
    await db.execute(sql`
      DELETE FROM repositories
      WHERE id = ${numberValue(row.id)}
    `);
    removed.push(fullName);
  }

  return removed;
}

function numberValue(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function dateValue(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' && value.trim() ? value : null;
}

export interface ResolvedRepository {
  id: number;
  fullName: string;
  htmlUrl: string;
}

export async function findRepository(
  db: Db,
  repositoryFullName: string,
): Promise<ResolvedRepository | null> {
  const rows = rowsOf(await db.execute(sql`
    SELECT id, full_name, html_url
    FROM repositories
    WHERE lower(full_name) = lower(${repositoryFullName.trim()})
    LIMIT 1
  `));
  const row = rows[0];
  if (!row) return null;
  return {
    id: numberValue(row.id),
    fullName: String(row.full_name),
    htmlUrl: String(row.html_url),
  };
}

export class PostgresFactsStore implements FactsStore {
  constructor(private readonly db: Db) {}

  async listRepositories(): Promise<Array<{ fullName: string; htmlUrl: string }>> {
    const rows = rowsOf(await this.db.execute(sql`
      SELECT full_name, html_url
      FROM repositories
      ORDER BY lower(full_name)
    `));
    return rows.map((row) => ({
      fullName: String(row.full_name),
      htmlUrl: String(row.html_url),
    }));
  }

  async getRepositoryFacts(
    repositoryFullName: string,
  ): Promise<RepositoryFacts | null> {
    const repository = await findRepository(this.db, repositoryFullName);
    if (!repository) return null;

    const statsRows = rowsOf(await this.db.execute(sql`
      SELECT description, languages, tech_stack
      FROM repository_stats
      WHERE repository_id = ${repository.id}
      LIMIT 1
    `));
    const stats = statsRows[0];

    const countRows = rowsOf(await this.db.execute(sql`
      SELECT
        (SELECT count(*) FROM issues WHERE repository_id = ${repository.id}) AS issues,
        (SELECT count(*) FROM issues WHERE repository_id = ${repository.id} AND lower(state) = 'open') AS open_issues,
        (SELECT count(*) FROM issues WHERE repository_id = ${repository.id} AND lower(state) = 'closed') AS closed_issues,
        (SELECT count(*) FROM pull_requests WHERE repository_id = ${repository.id}) AS pull_requests,
        (SELECT count(*) FROM pull_requests WHERE repository_id = ${repository.id} AND lower(state) = 'open') AS open_pull_requests,
        (SELECT count(*) FROM pull_requests WHERE repository_id = ${repository.id} AND lower(state) = 'closed') AS closed_pull_requests,
        (SELECT count(*) FROM pull_requests WHERE repository_id = ${repository.id} AND merged_at IS NOT NULL) AS merged_pull_requests,
        (SELECT count(*) FROM commits WHERE repository_id = ${repository.id}) AS commits,
        (SELECT count(*) FROM contributors WHERE repository_id = ${repository.id}) AS contributors
    `));
    const counts = countRows[0] ?? {};

    const languages =
      stats && typeof stats.languages === 'object' && stats.languages !== null
        ? (stats.languages as Record<string, number>)
        : {};
    const techStack = stats && Array.isArray(stats.tech_stack)
      ? (stats.tech_stack as string[])
      : [];

    return {
      fullName: repository.fullName,
      htmlUrl: repository.htmlUrl,
      description: stringValue(stats?.description),
      techStack,
      languages,
      counts: {
        issues: numberValue(counts.issues),
        openIssues: numberValue(counts.open_issues),
        closedIssues: numberValue(counts.closed_issues),
        pullRequests: numberValue(counts.pull_requests),
        openPullRequests: numberValue(counts.open_pull_requests),
        closedPullRequests: numberValue(counts.closed_pull_requests),
        mergedPullRequests: numberValue(counts.merged_pull_requests),
        commits: numberValue(counts.commits),
        contributors: numberValue(counts.contributors),
      } satisfies RepositoryCounts,
    };
  }

  async listIssues(
    repositoryFullName: string,
    options: { state?: 'open' | 'closed' | 'all'; limit?: number } = {},
  ): Promise<FactListItem[]> {
    const repository = await findRepository(this.db, repositoryFullName);
    if (!repository) return [];
    const state = options.state ?? 'all';
    const limit = clampLimit(options.limit);
    const rows = rowsOf(await this.db.execute(sql`
      SELECT number, title, html_url, state, created_at
      FROM issues
      WHERE repository_id = ${repository.id}
        AND (${state} = 'all' OR lower(state) = ${state})
      ORDER BY created_at DESC NULLS LAST, number DESC
      LIMIT ${limit}
    `));
    return rows.map((row) => ({
      number: numberValue(row.number),
      title: String(row.title),
      url: String(row.html_url),
      state: stringValue(row.state),
      date: dateValue(row.created_at),
    }));
  }

  async listPullRequests(
    repositoryFullName: string,
    options: { state?: 'open' | 'closed' | 'merged' | 'all'; limit?: number } = {},
  ): Promise<FactListItem[]> {
    const repository = await findRepository(this.db, repositoryFullName);
    if (!repository) return [];
    const state = options.state ?? 'all';
    const limit = clampLimit(options.limit);
    const orderBy = state === 'merged'
      ? sql`ORDER BY merged_at DESC NULLS LAST, number DESC`
      : sql`ORDER BY created_at DESC NULLS LAST, number DESC`;
    const rows = rowsOf(await this.db.execute(sql`
      SELECT number, title, html_url, state, author_login, created_at, merged_at
      FROM pull_requests
      WHERE repository_id = ${repository.id}
        AND (
          ${state} = 'all'
          OR (${state} = 'open' AND lower(state) = 'open')
          OR (${state} = 'closed' AND lower(state) = 'closed')
          OR (${state} = 'merged' AND merged_at IS NOT NULL)
        )
      ${orderBy}
      LIMIT ${limit}
    `));
    return rows.map((row) => ({
      number: numberValue(row.number),
      title: String(row.title),
      url: String(row.html_url),
      state: stringValue(row.state),
      author: stringValue(row.author_login),
      date: dateValue(row.created_at),
      mergedAt: dateValue(row.merged_at),
    }));
  }

  async listCommits(
    repositoryFullName: string,
    options: { limit?: number; since?: Date } = {},
  ): Promise<FactListItem[]> {
    const repository = await findRepository(this.db, repositoryFullName);
    if (!repository) return [];
    const limit = clampLimit(options.limit);
    const sinceClause = options.since
      ? sql`AND committed_at >= ${options.since.toISOString()}`
      : sql``;
    const rows = rowsOf(await this.db.execute(sql`
      SELECT sha, message, html_url, author_name, committed_at
      FROM commits
      WHERE repository_id = ${repository.id}
        ${sinceClause}
      ORDER BY committed_at DESC NULLS LAST, sha
      LIMIT ${limit}
    `));
    return rows.map((row) => ({
      title: firstLine(String(row.message)),
      message: String(row.message),
      url: String(row.html_url),
      sha: stringValue(row.sha),
      author: stringValue(row.author_name),
      date: dateValue(row.committed_at),
    }));
  }

  async getIssue(
    repositoryFullName: string,
    number: number,
  ): Promise<FactListItem | null> {
    const repository = await findRepository(this.db, repositoryFullName);
    if (!repository) return null;
    const rows = rowsOf(await this.db.execute(sql`
      SELECT number, title, body, state, html_url, created_at
      FROM issues
      WHERE repository_id = ${repository.id} AND number = ${number}
      LIMIT 1
    `));
    const row = rows[0];
    if (!row) return null;
    return {
      number: numberValue(row.number),
      title: String(row.title),
      body: stringValue(row.body),
      url: String(row.html_url),
      state: stringValue(row.state),
      date: dateValue(row.created_at),
    };
  }

  async getPullRequest(
    repositoryFullName: string,
    number: number,
  ): Promise<FactListItem | null> {
    const repository = await findRepository(this.db, repositoryFullName);
    if (!repository) return null;
    const rows = rowsOf(await this.db.execute(sql`
      SELECT number, title, body, state, author_login, html_url, created_at, merged_at
      FROM pull_requests
      WHERE repository_id = ${repository.id} AND number = ${number}
      LIMIT 1
    `));
    const row = rows[0];
    if (!row) return null;
    return {
      number: numberValue(row.number),
      title: String(row.title),
      body: stringValue(row.body),
      url: String(row.html_url),
      state: stringValue(row.state),
      author: stringValue(row.author_login),
      date: dateValue(row.created_at),
      mergedAt: dateValue(row.merged_at),
    };
  }

  /**
   * One most-recently-merged pull request per repository, newest first. Used by
   * "latest merged PRs across all repos" questions.
   */
  async listLatestMergedPullRequests(limit = 8): Promise<FactListItem[]> {
    const bounded = clampLimit(limit);
    const rows = rowsOf(await this.db.execute(sql`
      SELECT repository_full_name, number, title, author_login, html_url, merged_at
      FROM (
        SELECT DISTINCT ON (p.repository_id)
          r.full_name AS repository_full_name,
          p.number,
          p.title,
          p.author_login,
          p.html_url,
          p.merged_at
        FROM pull_requests p
        JOIN repositories r ON r.id = p.repository_id
        WHERE p.merged_at IS NOT NULL
        ORDER BY p.repository_id, p.merged_at DESC
      ) latest
      ORDER BY merged_at DESC NULLS LAST
      LIMIT ${bounded}
    `));
    return rows.map((row) => ({
      repositoryFullName: String(row.repository_full_name),
      number: numberValue(row.number),
      title: String(row.title),
      url: String(row.html_url),
      author: stringValue(row.author_login),
      mergedAt: dateValue(row.merged_at),
    }));
  }

  async getReadme(repositoryFullName: string): Promise<string | null> {
    const sourceId = `${repositoryFullName.trim()}#readme`;
    const rows = rowsOf(await this.db.execute(sql`
      SELECT content
      FROM search_chunks
      WHERE source_type = 'github'
        AND lower(source_id) = lower(${sourceId})
      ORDER BY chunk_index ASC
      LIMIT 2
    `));
    if (rows.length === 0) return null;
    const text = rows
      .map((row) => String(row.content ?? ''))
      .join('\n\n')
      .trim();
    return text || null;
  }

  async listContributors(
    repositoryFullName: string,
  ): Promise<ContributorFact[]> {
    const repository = await findRepository(this.db, repositoryFullName);
    if (!repository) return [];
    const rows = rowsOf(await this.db.execute(sql`
      SELECT login, contributions, html_url
      FROM contributors
      WHERE repository_id = ${repository.id}
      ORDER BY contributions DESC, login ASC
    `));
    return rows.map((row) => ({
      login: String(row.login),
      contributions: numberValue(row.contributions),
      htmlUrl: stringValue(row.html_url),
    }));
  }
}

function clampLimit(value: number | undefined): number {
  if (!Number.isSafeInteger(value) || (value ?? 0) <= 0) return 10;
  return Math.min(50, value as number);
}

function firstLine(message: string): string {
  return message.split(/\r?\n/)[0]?.trim() || message.trim().slice(0, 120);
}

/**
 * Indexing writers. These are called from the GitHub corpus refresh so the
 * facts tables stay in sync with `search_chunks` and the `issues` table.
 */
export interface RepositoryRecord {
  githubId: number;
  name: string;
  fullName: string;
  owner: string;
  htmlUrl: string;
  description?: string | null;
  defaultBranch?: string | null;
}

export async function upsertRepositoryRow(
  db: Db,
  repository: RepositoryRecord,
): Promise<number> {
  const [row] = await db
    .insert(repositories)
    .values({
      githubId: repository.githubId,
      name: repository.name,
      fullName: repository.fullName,
      owner: repository.owner,
      htmlUrl: repository.htmlUrl,
    })
    .onConflictDoUpdate({
      target: repositories.githubId,
      set: {
        name: repository.name,
        fullName: repository.fullName,
        owner: repository.owner,
        htmlUrl: repository.htmlUrl,
      },
    })
    .returning({ id: repositories.id });
  return row?.id ?? 0;
}

export interface PullRequestRecord {
  githubId: number;
  number: number;
  title: string;
  body: string | null;
  state: string;
  authorLogin: string | null;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
}

export async function upsertPullRequestRow(
  db: Db,
  repositoryId: number,
  pullRequest: PullRequestRecord,
): Promise<void> {
  await db
    .insert(pullRequests)
    .values({
      githubId: pullRequest.githubId,
      repositoryId,
      number: pullRequest.number,
      title: pullRequest.title,
      body: pullRequest.body,
      state: pullRequest.state,
      authorLogin: pullRequest.authorLogin,
      htmlUrl: pullRequest.htmlUrl,
      createdAt: new Date(pullRequest.createdAt),
      updatedAt: new Date(pullRequest.updatedAt),
      mergedAt: pullRequest.mergedAt ? new Date(pullRequest.mergedAt) : null,
    })
    .onConflictDoUpdate({
      target: pullRequests.githubId,
      set: {
        title: pullRequest.title,
        body: pullRequest.body,
        state: pullRequest.state,
        authorLogin: pullRequest.authorLogin,
        updatedAt: new Date(pullRequest.updatedAt),
        mergedAt: pullRequest.mergedAt ? new Date(pullRequest.mergedAt) : null,
      },
    });
}

export interface CommitRecord {
  sha: string;
  message: string;
  authorName: string | null;
  htmlUrl: string;
  committedAt: string | null;
}

export async function upsertCommitRow(
  db: Db,
  repositoryId: number,
  commit: CommitRecord,
): Promise<void> {
  await db
    .insert(commits)
    .values({
      repositoryId,
      sha: commit.sha,
      message: commit.message,
      authorName: commit.authorName,
      committedAt: commit.committedAt ? new Date(commit.committedAt) : null,
      htmlUrl: commit.htmlUrl,
    })
    .onConflictDoUpdate({
      target: [commits.repositoryId, commits.sha],
      set: {
        message: commit.message,
        authorName: commit.authorName,
        committedAt: commit.committedAt ? new Date(commit.committedAt) : null,
        htmlUrl: commit.htmlUrl,
      },
    });
}

export interface ContributorRecord {
  login: string;
  contributions: number;
  htmlUrl: string | null;
}

export async function upsertContributorRow(
  db: Db,
  repositoryId: number,
  contributor: ContributorRecord,
): Promise<void> {
  await db
    .insert(contributors)
    .values({
      repositoryId,
      login: contributor.login,
      contributions: contributor.contributions,
      htmlUrl: contributor.htmlUrl,
    })
    .onConflictDoUpdate({
      target: [contributors.repositoryId, contributors.login],
      set: {
        contributions: contributor.contributions,
        htmlUrl: contributor.htmlUrl,
      },
    });
}

export interface RepositoryStatsRecord {
  description: string | null;
  defaultBranch: string | null;
  techStack: string[];
  languages?: Record<string, number>;
}

export async function upsertRepositoryStatsRow(
  db: Db,
  repositoryId: number,
  stats: RepositoryStatsRecord,
): Promise<void> {
  await db
    .insert(repositoryStats)
    .values({
      repositoryId,
      description: stats.description,
      defaultBranch: stats.defaultBranch,
      techStack: stats.techStack,
      languages: stats.languages ?? {},
      asOf: new Date(),
    })
    .onConflictDoUpdate({
      target: repositoryStats.repositoryId,
      set: {
        description: stats.description,
        defaultBranch: stats.defaultBranch,
        techStack: stats.techStack,
        languages: stats.languages ?? {},
        asOf: new Date(),
      },
    });
}
