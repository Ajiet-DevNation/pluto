import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AskService,
  buildEvidenceFallback,
  isReadOnlyRequest,
  renderAnswer,
} from '../../src/search/ask';
import {
  AnswerQuotaExceededError,
  AnswerTimeoutError,
} from '../../src/search/embedding-errors';
import type { ScoredSearchChunk } from '../../src/search/types';

const CHUNK: ScoredSearchChunk = {
  sourceType: 'github',
  sourceId: 'Ajiet-DevNation/pluto#readme',
  chunkIndex: 0,
  sourceUrl: 'https://github.com/Ajiet-DevNation/pluto/blob/main/README.md',
  content: 'Pluto is the DevNation project assistant.',
  score: 0.9,
};

function service(overrides: Partial<ConstructorParameters<typeof AskService>[0]> = {}) {
  const calls = {
    retrieve: 0,
    generate: 0,
    facts: 0,
    contributors: 0,
  };
  const ask = new AskService({
    retrieval: {
      async retrieve() {
        calls.retrieve += 1;
        return { ok: true, chunks: [CHUNK] };
      },
    },
    generator: {
      async generate() {
        calls.generate += 1;
        return 'Pluto is the DevNation project assistant.';
      },
    },
    facts: {
      async answer() {
        calls.facts += 1;
        return null;
      },
    },
    async resolveRepositoryScopes() {
      return [];
    },
    ...overrides,
  });
  return { ask, calls };
}

test('write requests are refused before retrieval or generation', async () => {
  const { ask, calls } = service();
  const result = await ask.ask('delete the repository');

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'read-only');
  assert.equal(calls.retrieve, 0);
  assert.equal(calls.generate, 0);
  assert.equal(isReadOnlyRequest('update me on the search work'), false);
});

test('deterministic facts short-circuit retrieval and generation', async () => {
  const { ask, calls } = service({
    facts: {
      async answer() {
        calls.facts += 1;
        return {
          ok: true,
          answer: 'Issues: 12.',
          sources: [],
          chunks: [],
        };
      },
    },
  });

  const result = await ask.ask('How many issues does pluto have?');

  assert.ok(result.ok);
  assert.equal(result.answer, 'Issues: 12.');
  assert.equal(calls.facts, 1);
  assert.equal(calls.retrieve, 0);
  assert.equal(calls.generate, 0);
});

test('the generator is never called without evidence', async () => {
  const { ask, calls } = service({
    retrieval: {
      async retrieve() {
        calls.retrieve += 1;
        return { ok: false, message: "I couldn't find evidence." } as const;
      },
    },
  });

  const result = await ask.ask('What is the capital of France?');

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, 'no-evidence');
  assert.equal(calls.generate, 0);
});

test('generation quota falls back to grounded evidence excerpts', async () => {
  const { ask, calls } = service({
    generator: {
      async generate() {
        calls.generate += 1;
        throw new AnswerQuotaExceededError(new Date(), 'quota');
      },
    },
  });

  const result = await ask.ask('What is Pluto?');

  assert.ok(result.ok);
  assert.doesNotMatch(result.answer, /couldn't generate/i);
  assert.match(result.answer, /Pluto is the DevNation project assistant/);
});

test('local generation timeout falls back to grounded evidence excerpts', async () => {
  const { ask } = service({
    generator: {
      async generate() {
        throw new AnswerTimeoutError('local model timed out');
      },
    },
  });

  const result = await ask.ask('What is Pluto?');

  assert.ok(result.ok);
  assert.doesNotMatch(result.answer, /couldn't generate/i);
  assert.match(result.answer, /Pluto is the DevNation project assistant/);
});

test('generation provider failure still returns only grounded evidence', async () => {
  const { ask } = service({
    generator: {
      async generate() {
        throw new Error('local Ollama is unavailable');
      },
    },
  });

  const result = await ask.ask('What is Pluto?');

  assert.ok(result.ok);
  assert.doesNotMatch(result.answer, /couldn't generate/i);
  assert.match(result.answer, /Pluto is the DevNation project assistant/);
});

test('generated answers are limited to three sentences and 60 words', () => {
  const answer = renderAnswer(
    'First sentence. Second sentence! Third sentence? Fourth sentence. ' +
      'This sentence should be removed.',
  );
  assert.equal(answer, 'First sentence. Second sentence! Third sentence?');
  assert.ok(answer.split(/(?<=[.!?])\s+/).length <= 3);
});

test('generated bullet answers keep line breaks and bullet formatting', () => {
  const answer = renderAnswer([
    '- Workshops happen in the first two weeks of next semester',
    '- Planned workshops: GitHub/Git, MCP/CLI Tools, Docker and Kubernetes',
    '- All workshops run concurrently',
  ].join('\n'));

  assert.equal(
    answer,
    '• Workshops happen in the first two weeks of next semester\n' +
      '• Planned workshops: GitHub/Git, MCP/CLI Tools, Docker and Kubernetes\n' +
      '• All workshops run concurrently',
  );
});

test('Miro fallback formats a frame heading and bulleted notes without metadata', () => {
  const fallback = buildEvidenceFallback([{
    ...CHUNK,
    sourceType: 'miro',
    sourceId: 'board-1:frame:frame-1',
    sourceUrl: 'https://miro.com/app/board/board-1/',
    content: [
      'Board: DevNation',
      '',
      'Frame: Parallel Workshops',
      '',
      'Notes:',
      '- i) Cache ⇒ Twaha, Iffah, Jiya',
      '- ii) MCPs ⇒ Anirudh, Khushi',
      '- iii) Data Science ⇒ Muaz',
    ].join('\n'),
  }]);

  assert.equal(
    fallback,
    '**Parallel Workshops**\n' +
      '• Cache ⇒ Twaha, Iffah, Jiya\n' +
      '• MCPs ⇒ Anirudh, Khushi\n' +
      '• Data Science ⇒ Muaz',
  );
});

test('Miro fallback normalizes leading arrows and keeps each note on its own line', () => {
  const fallback = buildEvidenceFallback([{
    ...CHUNK,
    sourceType: 'miro',
    sourceId: 'board-1:frame:frame-2',
    sourceUrl: 'https://miro.com/app/board/board-1/',
    content: [
      'Board: DevNation',
      'Frame: 2) Capture The Flag 2.0',
      'Notes:',
      '- → inauguration',
      '- Round 1',
      '- ⇒ Bonus Round',
    ].join('\n'),
  }]);

  assert.equal(
    fallback,
    '**2) Capture The Flag 2.0**\n• Inauguration\n• Round 1\n• Bonus Round',
  );
});

test('timeout fallback uses a short source excerpt instead of dumping chunks', () => {
  const fallback = buildEvidenceFallback([{
    ...CHUNK,
    content: [
      '# Pluto README',
      'Path: README.md',
      'Repository description: short summary.',
      'Pluto is a read-only Discord assistant. It indexes public repositories and selected channels.',
      '| Feature | Reason |',
      '|---|---|',
      '| private | privacy |',
    ].join('\n'),
  }]);

  assert.ok(fallback);
  assert.match(fallback, /Pluto is a read-only Discord assistant/);
  assert.equal(fallback.includes('Path: README.md'), false);
  assert.equal(fallback.includes('| Feature |'), false);
  assert.ok(fallback.split(/(?<=[.!?])\s+/).length <= 3);
});

test('contributor questions use the live GitHub lookup', async () => {
  const { ask, calls } = service({
    async resolveRepositoryScopes() {
      return ['Ajiet-DevNation/pluto'];
    },
    async isContributorRepositoryAllowed() {
      return true;
    },
    async lookupGitHubContributors() {
      calls.contributors += 1;
      return [{ login: 'likhith992', contributions: 42 }];
    },
  });

  const result = await ask.ask('Who contributed to Ajiet-DevNation/pluto?');

  assert.ok(result.ok);
  assert.match(result.answer, /likhith992 \(42 contributions\)/);
  assert.equal(calls.contributors, 1);
  assert.equal(calls.generate, 0);
});
