/**
 * Legacy token-budget helpers for metered embedding/generation providers.
 *
 * The active `/ask` runtime uses local Ollama models and opts out of this
 * ledger. It remains available for legacy consumers and test doubles that use
 * a metered provider. Units are estimates, not provider metering.
 */

export const DEFAULT_TOTAL_DAILY_UNITS = 1_000_000;
export const DEFAULT_INDEXING_DAILY_UNITS = 700_000;
export const DEFAULT_INDEXING_RUN_UNITS = 150_000;
export const DEFAULT_ANSWER_QUESTION_UNITS = 3_000;

function positiveIntegerEnv(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = Number(env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export interface BudgetLimits {
  totalDaily: number;
  indexingDaily: number;
  indexingRun: number;
  answerPerQuestion: number;
}

export function budgetLimitsFromEnv(env: NodeJS.ProcessEnv = process.env): BudgetLimits {
  const totalDaily = positiveIntegerEnv(env, 'INDEX_EMBEDDING_DAILY_TOTAL', DEFAULT_TOTAL_DAILY_UNITS);
  const indexingDaily = Math.min(
    positiveIntegerEnv(env, 'INDEX_EMBEDDING_DAILY_BUDGET', DEFAULT_INDEXING_DAILY_UNITS),
    totalDaily,
  );
  return {
    totalDaily,
    indexingDaily,
    indexingRun: positiveIntegerEnv(env, 'INDEX_EMBEDDING_RUN_BUDGET', DEFAULT_INDEXING_RUN_UNITS),
    answerPerQuestion: positiveIntegerEnv(env, 'ANSWER_BUDGET_UNITS', DEFAULT_ANSWER_QUESTION_UNITS),
  };
}
