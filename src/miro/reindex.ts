#!/usr/bin/env tsx
import dotenv from 'dotenv';
dotenv.config();

import { EmbeddingDeferredError } from '../search/embedding-errors';
import { createSearchRuntimeFromEnv } from '../search/runtime';
import { indexConfiguredMiroBoard } from './indexer';

export async function main(): Promise<void> {
  const runtime = createSearchRuntimeFromEnv();
  if (!runtime) {
    throw new Error(
      'Search is not configured; set DATABASE_URL and OLLAMA_BASE_URL before indexing Miro',
    );
  }

  runtime.indexer.beginEmbeddingRun();
  const result = await indexConfiguredMiroBoard(runtime.indexer);
  if (!result) {
    throw new Error('Set MIRO_ACCESS_TOKEN and MIRO_BOARD_ID to index the approved Miro board');
  }

  console.log(
    `Miro indexing complete for board ${result.boardId}: ` +
      `${result.itemsRead} items, ${result.connectorsRead} connectors, ` +
      `${result.documentsIndexed} searchable documents`,
  );
}

if (typeof require !== 'undefined' && require.main === module) {
  main().catch((error: unknown) => {
    if (error instanceof EmbeddingDeferredError) {
      console.warn(
        `Miro indexing paused (${error.reason}); progress is saved and can resume after ${error.resumeAt.toISOString()}.`,
      );
      return;
    }
    console.error('Miro indexing failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
