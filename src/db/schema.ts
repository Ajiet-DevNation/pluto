import {
  bigint,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  vector,
} from 'drizzle-orm/pg-core';

const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tsvector';
  },
});

export const repositories = pgTable('repositories', {
  id: serial('id').primaryKey(),
  githubId: bigint('github_id', { mode: 'number' }).notNull().unique(),
  name: varchar('name', { length: 255 }).notNull(),
  fullName: varchar('full_name', { length: 255 }).notNull(),
  owner: varchar('owner', { length: 255 }).notNull(),
  htmlUrl: text('html_url').notNull(),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).defaultNow(),
});

export const issues = pgTable('issues', {
  id: serial('id').primaryKey(),
  githubId: bigint('github_id', { mode: 'number' }).notNull().unique(),
  repositoryId: integer('repository_id').references(() => repositories.id, { onDelete: 'cascade' }).notNull(),
  number: integer('number').notNull(),
  title: varchar('title', { length: 500 }).notNull(),
  body: text('body'),
  state: varchar('state', { length: 50 }).notNull(),
  htmlUrl: text('html_url').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).defaultNow(),
}, (table) => ({
  repoIdx: index('issues_repository_id_idx').on(table.repositoryId),
  repoStateIdx: index('issues_repository_id_state_idx').on(table.repositoryId, table.state),
  repoCreatedIdx: index('issues_repository_id_created_at_idx').on(table.repositoryId, table.createdAt),
}));

export const pullRequests = pgTable('pull_requests', {
  id: serial('id').primaryKey(),
  githubId: bigint('github_id', { mode: 'number' }).notNull().unique(),
  repositoryId: integer('repository_id').references(() => repositories.id, { onDelete: 'cascade' }).notNull(),
  number: integer('number').notNull(),
  title: varchar('title', { length: 500 }).notNull(),
  body: text('body'),
  state: varchar('state', { length: 50 }).notNull(),
  authorLogin: varchar('author_login', { length: 255 }),
  htmlUrl: text('html_url').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  mergedAt: timestamp('merged_at', { withTimezone: true }),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).defaultNow(),
}, (table) => ({
  repoNumberUnique: uniqueIndex('pull_requests_repository_id_number_idx').on(
    table.repositoryId,
    table.number,
  ),
  repoStateIdx: index('pull_requests_repository_id_state_idx').on(table.repositoryId, table.state),
  repoCreatedIdx: index('pull_requests_repository_id_created_at_idx').on(
    table.repositoryId,
    table.createdAt,
  ),
}));

export const commits = pgTable('commits', {
  id: serial('id').primaryKey(),
  repositoryId: integer('repository_id').references(() => repositories.id, { onDelete: 'cascade' }).notNull(),
  sha: varchar('sha', { length: 64 }).notNull(),
  message: text('message').notNull(),
  authorName: varchar('author_name', { length: 255 }),
  committedAt: timestamp('committed_at', { withTimezone: true }),
  htmlUrl: text('html_url').notNull(),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).defaultNow(),
}, (table) => ({
  repoShaUnique: uniqueIndex('commits_repository_id_sha_idx').on(table.repositoryId, table.sha),
  repoCommittedIdx: index('commits_repository_id_committed_at_idx').on(
    table.repositoryId,
    table.committedAt,
  ),
}));

export const contributors = pgTable('contributors', {
  id: serial('id').primaryKey(),
  repositoryId: integer('repository_id').references(() => repositories.id, { onDelete: 'cascade' }).notNull(),
  login: varchar('login', { length: 255 }).notNull(),
  contributions: integer('contributions').notNull().default(0),
  htmlUrl: text('html_url'),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).defaultNow(),
}, (table) => ({
  repoLoginUnique: uniqueIndex('contributors_repository_id_login_idx').on(
    table.repositoryId,
    table.login,
  ),
}));

export const repositoryStats = pgTable('repository_stats', {
  id: serial('id').primaryKey(),
  repositoryId: integer('repository_id')
    .references(() => repositories.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  description: text('description'),
  defaultBranch: varchar('default_branch', { length: 255 }),
  languages: jsonb('languages').$type<Record<string, number>>().notNull().default({}),
  techStack: jsonb('tech_stack').$type<string[]>().notNull().default([]),
  stars: integer('stars').notNull().default(0),
  forks: integer('forks').notNull().default(0),
  openIssues: integer('open_issues').notNull().default(0),
  totalIssues: integer('total_issues').notNull().default(0),
  closedIssues: integer('closed_issues').notNull().default(0),
  openPrs: integer('open_prs').notNull().default(0),
  totalPrs: integer('total_prs').notNull().default(0),
  mergedPrs: integer('merged_prs').notNull().default(0),
  totalCommits: integer('total_commits').notNull().default(0),
  contributorCount: integer('contributor_count').notNull().default(0),
  asOf: timestamp('as_of', { withTimezone: true }).notNull().defaultNow(),
});

export const meetingTranscripts = pgTable('meeting_transcripts', {
  id: uuid('id').defaultRandom().primaryKey(),
  title: varchar('title', { length: 500 }).notNull(),
  content: text('content').notNull(),
  source: varchar('source', { length: 255 }).notNull(),
  sourceUrl: text('source_url'),
  audioFilename: varchar('audio_filename', { length: 500 }),
  audioDurationSeconds: integer('audio_duration_seconds'),
  language: varchar('language', { length: 50 }),
  transcribedAt: timestamp('transcribed_at', { withTimezone: true }).notNull(),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).defaultNow(),
}, (table) => ({
  titleIdx: index('meeting_transcripts_title_idx').on(table.title),
  sourceIdx: index('meeting_transcripts_source_idx').on(table.source),
  transcribedAtIdx: index('meeting_transcripts_transcribed_at_idx').on(table.transcribedAt),
}));

/**
 * The unit of retrieval and citation. `search_vector` is generated by the
 * migration; callers only write `content` and `embedding`.
 */
export const searchChunks = pgTable('search_chunks', {
  id: uuid('id').defaultRandom().primaryKey(),
  sourceType: varchar('source_type', { length: 50 }).notNull(),
  sourceId: varchar('source_id', { length: 255 }).notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  sourceUrl: text('source_url'),
  channelId: varchar('channel_id', { length: 255 }),
  channelName: varchar('channel_name', { length: 255 }),
  authorId: varchar('author_id', { length: 255 }),
  authorName: varchar('author_name', { length: 255 }),
  repositoryFullName: varchar('repository_full_name', { length: 255 }),
  content: text('content').notNull(),
  contentHash: text('content_hash'),
  embedding: vector('embedding', { dimensions: 768 }),
  searchVector: tsvector('search_vector'),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  sourceChunkUnique: uniqueIndex('search_chunks_source_type_source_id_chunk_idx').on(
    table.sourceType,
    table.sourceId,
    table.chunkIndex,
  ),
  authorIdx: index('search_chunks_author_id_idx').on(table.authorId),
  repositoryIdx: index('search_chunks_repository_full_name_idx').on(table.repositoryFullName),
}));
