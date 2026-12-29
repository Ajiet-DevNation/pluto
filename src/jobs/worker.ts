import { PgBoss } from 'pg-boss';
import { createJobQueue, ensureJobQueue } from './index.js';
import { indexGitHubIssues } from '../db/index-github-issues.js';
import { indexMeetingTranscript } from '../db/index-meeting-transcripts.js';
import { getGitHubOrg } from '../config.js';
import type { SourceIndexer } from '../search/types.js';
import { createDb } from '../db/index.js';
import { refreshGithubCorpus } from '../search/corpus-refresh.js';
import { EmbeddingDeferredError } from '../search/embedding-errors.js';
import { MEETING_REMINDER_QUEUE } from '../meetings/scheduling.js';
import { indexConfiguredMiroBoard } from '../miro/indexer.js';

const GITHUB_ISSUES_QUEUE = 'index-github-issues';
const TRANSCRIPT_INDEX_QUEUE = 'index-transcript';
const SCHEDULE_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
const CORPUS_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours: whole public corpus
const MIRO_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;
let isRefreshingCorpus = false;
let isRefreshingMiro = false;

// Singleton locks: prevents overlapping runs within this process.
let isIndexingGitHubIssues = false;
let isIndexingTranscript = false;

/**
 * Start background jobs for the Pluto backend.
 *
 * Called once at process startup. Connects to pg-boss in polling mode,
 * creates both queues, runs an initial GitHub issues indexing pass, then
 * reschedules every 30 minutes.
 */
export async function startBackgroundJobs(
  connectionString: string,
  searchIndexer?: SourceIndexer,
): Promise<PgBoss> {
  const boss = createJobQueue(connectionString);
  await ensureJobQueue(boss);

  await boss.createQueue(GITHUB_ISSUES_QUEUE, {
    retryLimit: 3,
    retryBackoff: true,
  });
  await boss.createQueue(TRANSCRIPT_INDEX_QUEUE, {
    retryLimit: 3,
    retryBackoff: true,
  });

  void runGitHubIssuesJob(boss, connectionString, searchIndexer);
  setInterval(() => {
    void runGitHubIssuesJob(boss, connectionString, searchIndexer);
  }, SCHEDULE_INTERVAL_MS);

  if (searchIndexer) {
    setInterval(() => {
      void runCorpusRefreshJob(connectionString, searchIndexer);
    }, CORPUS_REFRESH_INTERVAL_MS);

    if (process.env.MIRO_ACCESS_TOKEN?.trim() || process.env.MIRO_BOARD_ID?.trim()) {
      void runMiroBoardRefreshJob(searchIndexer);
      setInterval(() => {
        void runMiroBoardRefreshJob(searchIndexer);
      }, MIRO_REFRESH_INTERVAL_MS);
    }
  }

  // The pg-boss handle is returned so startup can register feature-owned
  // workers (for example the meeting reminder) on the same queue instance.
  return boss;
}

/**
 * Create the meeting reminder queue.
 *
 * Queues must exist before `boss.send`/`boss.work` is used. The worker itself
 * is registered by `startMeetingAnnouncer`, which owns the announcer lifecycle.
 */
export async function ensureMeetingReminderQueue(boss: PgBoss): Promise<void> {
  await boss.createQueue(MEETING_REMINDER_QUEUE, {
    retryLimit: 3,
    retryBackoff: true,
  });
}

async function runMiroBoardRefreshJob(indexer: SourceIndexer): Promise<void> {
  if (isRefreshingMiro) {
    console.log('Miro board indexing already running, skipping (singleton).');
    return;
  }
  isRefreshingMiro = true;
  try {
    indexer.beginEmbeddingRun?.();
    const result = await indexConfiguredMiroBoard(indexer);
    if (result) {
      console.log(
        `Miro board refresh: ${result.itemsRead} items, ${result.connectorsRead} connectors, ` +
          `${result.documentsIndexed} searchable documents from board ${result.boardId}`,
      );
    }
  } catch (error) {
    if (error instanceof EmbeddingDeferredError) {
      console.warn(`Miro indexing paused (${error.reason}); resumes after ${error.resumeAt.toISOString()}.`);
    } else {
      console.error('Miro board indexing failed:', error);
    }
  } finally {
    isRefreshingMiro = false;
  }
}

async function runCorpusRefreshJob(
  connectionString: string,
  indexer: SourceIndexer,
): Promise<void> {
  if (isRefreshingCorpus) {
    console.log('Corpus refresh already running, skipping (singleton).');
    return;
  }
  isRefreshingCorpus = true;
  try {
    const result = await refreshGithubCorpus({
      connectionString,
      db: createDb(connectionString),
      indexer,
    });
    console.log(
      `Corpus refresh: ${result.sources.repositories} repos, ${result.issuesRefreshed} issues, ` +
        `${result.sources.readmes} READMEs, ${result.sources.repositoryFiles} files, ` +
        `${result.sources.contributors} contributors, ${result.sources.pullRequests} PRs, ` +
        `${result.sources.commits} commits`,
    );
  } catch (error) {
    if (error instanceof EmbeddingDeferredError) {
      console.warn(`Corpus refresh paused (${error.reason}); resumes after ${error.resumeAt.toISOString()}.`);
    } else {
      console.error('Corpus refresh failed:', error);
    }
  } finally {
    isRefreshingCorpus = false;
  }
}

async function runGitHubIssuesJob(
  boss: PgBoss,
  connectionString: string,
  searchIndexer?: Pick<SourceIndexer, 'indexGitHubIssue' | 'beginEmbeddingRun'>,
): Promise<void> {
  if (isIndexingGitHubIssues) {
    console.log('GitHub issues indexing already running, skipping (singleton).');
    return;
  }

  isIndexingGitHubIssues = true;
  try {
    searchIndexer?.beginEmbeddingRun?.();
    const org = getGitHubOrg();
    const results = await indexGitHubIssues(connectionString, { org, searchIndexer });
    console.log(`Background job: indexed ${results.length} issues from ${org}`);
  } catch (error) {
    if (error instanceof EmbeddingDeferredError) {
      console.warn(`GitHub issue indexing paused (${error.reason}); resumes after ${error.resumeAt.toISOString()}.`);
    } else {
      console.error('Background GitHub issues indexing job failed:', error);
    }
  } finally {
    isIndexingGitHubIssues = false;
  }
}

/**
 * Process a transcript indexing job: chunk, embed, store chunks in search_chunks.
 * Payload: { meetingId, title, content, source, sourceUrl?, audioFilename?, audioDurationSeconds?, language?, transcribedAt? }
 */
export async function processIndexTranscriptJob(
  boss: PgBoss,
  payload: {
    meetingId: string;
    title: string;
    content: string;
    source: string;
    sourceUrl?: string;
    audioFilename?: string;
    audioDurationSeconds?: number;
    language?: string;
    transcribedAt?: Date;
  },
): Promise<void> {
  if (isIndexingTranscript) {
    console.log('Transcript indexing already running, skipping (singleton).');
    return;
  }

  isIndexingTranscript = true;
  try {
    const result = await indexMeetingTranscript({
      title: payload.title,
      content: payload.content,
      source: payload.source,
      sourceUrl: payload.sourceUrl,
      audioFilename: payload.audioFilename,
      audioDurationSeconds: payload.audioDurationSeconds,
      language: payload.language,
      transcribedAt: payload.transcribedAt,
    });
    console.log(`Background job: indexed ${result.chunks} chunks from meeting "${result.title}"`);
  } catch (error) {
    console.error('Background transcript indexing job failed:', error);
    throw error;
  } finally {
    isIndexingTranscript = false;
  }
}
