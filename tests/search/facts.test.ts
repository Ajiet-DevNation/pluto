import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFactKind,
  DeterministicFacts,
  type FactsStore,
  type RepositoryFacts,
} from '../../src/search/facts';

const FACTS: RepositoryFacts = {
  fullName: 'Ajiet-DevNation/pluto',
  htmlUrl: 'https://github.com/Ajiet-DevNation/pluto',
  description: 'DevNation project assistant',
  techStack: ['TypeScript', 'discord.js', 'Drizzle ORM'],
  languages: { TypeScript: 90, JavaScript: 10 },
  counts: {
    issues: 12,
    openIssues: 3,
    closedIssues: 9,
    pullRequests: 8,
    openPullRequests: 2,
    closedPullRequests: 6,
    mergedPullRequests: 6,
    commits: 120,
    contributors: 5,
  },
};

function fakeStore(): FactsStore {
  return {
    async listRepositories() {
      return [{ fullName: FACTS.fullName, htmlUrl: FACTS.htmlUrl }];
    },
    async getRepositoryFacts() {
      return FACTS;
    },
    async listIssues() {
      return [
        {
          number: 7,
          title: 'Index GitHub issues',
          url: 'https://github.com/Ajiet-DevNation/pluto/issues/7',
          state: 'open',
        },
      ];
    },
    async listPullRequests(_fullName, options = {}) {
      if (options.state === 'merged') {
        return [
          {
            number: 9,
            title: 'Merge the retrieval engine',
            url: 'https://github.com/Ajiet-DevNation/pluto/pull/9',
            state: 'closed',
            author: 'likhith992',
            mergedAt: '2026-12-02T10:30:00Z',
          },
        ];
      }
      return [
        {
          number: 8,
          title: 'Add /ask',
          url: 'https://github.com/Ajiet-DevNation/pluto/pull/8',
          state: 'open',
        },
      ];
    },
    async listCommits() {
      return [
        {
          sha: 'abcdef1234567890',
          title: 'feat: add ask',
          message: 'feat: add ask\n\nAdd a retrieval-backed /ask command with Ollama embeddings.',
          url: 'https://github.com/Ajiet-DevNation/pluto/commit/abcdef1',
          date: '2026-12-01T00:00:00Z',
          author: 'likhith992',
        },
      ];
    },
    async listContributors() {
      return [{
        login: 'likhith992',
        contributions: 10,
        htmlUrl: 'https://github.com/likhith992',
      }];
    },
    async getIssue(_fullName, number) {
      if (number !== 7) return null;
      return {
        number: 7,
        title: 'Index GitHub issues',
        body: 'Issues should be indexed with their body so /ask can explain them.',
        url: 'https://github.com/Ajiet-DevNation/pluto/issues/7',
        state: 'open',
        date: '2026-12-01T00:00:00Z',
      };
    },
    async getPullRequest(_fullName, number) {
      if (number !== 8) return null;
      return {
        number: 8,
        title: 'Add /ask',
        body: 'Adds the /ask command and the retrieval runtime.',
        url: 'https://github.com/Ajiet-DevNation/pluto/pull/8',
        state: 'closed',
        author: 'likhith992',
        mergedAt: '2026-12-02T10:30:00Z',
      };
    },
    async listLatestMergedPullRequests() {
      return [
        {
          repositoryFullName: 'Ajiet-DevNation/pluto',
          number: 9,
          title: 'Merge the retrieval engine',
          url: 'https://github.com/Ajiet-DevNation/pluto/pull/9',
          author: 'likhith992',
          mergedAt: '2026-12-02T10:30:00Z',
        },
        {
          repositoryFullName: 'Ajiet-DevNation/dn-orbit',
          number: 103,
          title: 'ctf: qualifier final audit fixes',
          url: 'https://github.com/Ajiet-DevNation/dn-orbit/pull/103',
          author: 'MuazTPM-YT',
          mergedAt: '2026-12-06T08:33:47Z',
        },
      ];
    },
  };
}

test('fact questions are classified without hijacking prose questions', () => {
  assert.equal(detectFactKind('How many issues does pluto have?'), 'counts');
  assert.equal(
    detectFactKind('What was the latest PR merged in pluto?'),
    'latest-merged-pr',
  );
  assert.equal(detectFactKind('What is the tech stack of pluto?'), 'tech-stack');
  assert.equal(detectFactKind('What is the project stack of pluto?'), 'tech-stack');
  assert.equal(detectFactKind('What is the stack of pluto?'), 'tech-stack');
  assert.equal(detectFactKind('List the open issues'), 'issue-list');
  assert.equal(detectFactKind('Show recent pull requests'), 'pull-request-list');
  assert.equal(detectFactKind('Which repositories exist?'), 'repository-list');
  assert.equal(detectFactKind('How many repositories are indexed?'), 'repository-count');
  assert.equal(detectFactKind('Why did we choose pgvector?'), null);
  assert.equal(detectFactKind('What did we decide about embeddings?'), null);
  assert.equal(
    detectFactKind('What was done in the latest commit of pluto?'),
    'latest-commit',
  );
  assert.equal(detectFactKind('Explain issue #7 in pluto'), 'issue-detail');
  assert.equal(detectFactKind('What issue was raised in pluto?'), 'issue-detail');
  assert.equal(detectFactKind('Explain PR #8 in pluto'), 'pull-request-detail');
  assert.equal(
    detectFactKind('Show the latest PRs merged in all repos'),
    'latest-merged-prs',
  );
  assert.equal(
    detectFactKind('Explain branch feature/login in pluto'),
    'branch-detail',
  );
});

test('counts are rendered from SQL facts, not generation', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('How many issues and pull requests does pluto have?', [
    FACTS.fullName,
  ]);

  assert.ok(result?.ok);
  assert.match(result.answer, /\*\*12\*\* issues \(3 open\)/);
  assert.match(result.answer, /\*\*8\*\* PRs \(2 open, 6 merged\)/);
  assert.match(result.answer, /\*\*120\*\* commits/);
  assert.ok(result.answer.split(/(?<=[.!?])\s+/).length <= 3);
  assert.equal(result.chunks.length, 0);
  assert.equal(result.sources[0]?.url, FACTS.htmlUrl);
});

test('tech stack comes from declared manifests and languages', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('What is the tech stack?', [FACTS.fullName]);

  assert.ok(result?.ok);
  // Vertical list format: Technology — Category per entry
  assert.match(result.answer, /• TypeScript — \*Language\*/);
  assert.match(result.answer, /• discord\.js — \*Tool\*/);
  assert.match(result.answer, /• Drizzle ORM — \*Database\*/);
  assert.ok(result.answer.split(/\s+/).length <= 60);
  assert.match(result.answer, /\n/);
});

test('latest merged PR is selected by merge time, not creation time', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer(
    'What was the latest PR merged in pluto?',
    [FACTS.fullName],
  );

  assert.ok(result?.ok);
  assert.match(result.answer, /Merge the retrieval engine/);
  assert.match(result.answer, /likhith992/);
  assert.match(result.answer, /2026-12-02 10:30 UTC/);
});

test('latest commit explains the commit body', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer(
    'What was done in the latest commit of pluto?',
    [FACTS.fullName],
  );

  assert.ok(result?.ok);
  assert.match(result.answer, /feat: add ask/);
  assert.match(result.answer, /Add a retrieval-backed/);
});

test('issue detail explains the indexed issue body', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('Explain issue #7 in pluto', [FACTS.fullName]);

  assert.ok(result?.ok);
  assert.match(result.answer, /\*\*Issue `#7`\*\* in \*Ajiet-DevNation\/pluto\*/);
  assert.match(result.answer, /Issues should be indexed/);
});

test('pull request detail explains the PR body and merge state', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('Explain PR #8 in pluto', [FACTS.fullName]);

  assert.ok(result?.ok);
  assert.match(result.answer, /\*\*PR `#8`\*\* in \*Ajiet-DevNation\/pluto\*/);
  assert.match(result.answer, /Adds the \/ask command/);
  assert.match(result.answer, /\*merged\*/);
});

test('branch detail explains its recent commits', async () => {
  const facts = new DeterministicFacts({
    store: fakeStore(),
    branchCommits: async () => [
      {
        sha: 'abc1234def',
        title: 'feat: add login',
        url: 'https://github.com/Ajiet-DevNation/pluto/commit/abc1234',
        date: '2026-12-01T00:00:00Z',
      },
      {
        sha: 'def5678abc',
        title: 'fix: validate token',
        url: 'https://github.com/Ajiet-DevNation/pluto/commit/def5678',
        date: '2026-12-02T00:00:00Z',
      },
    ],
  });
  const result = await facts.answer(
    'Explain branch feature/login in pluto',
    [FACTS.fullName],
  );

  assert.ok(result?.ok);
  assert.match(result.answer, /\*\*Branch `feature\/login`\*\* in \*Ajiet-DevNation\/pluto\*/);
  assert.match(result.answer, /feat: add login/);
});

test('latest merged PRs are listed across repositories', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('Show the latest PRs merged in all repos', []);

  assert.ok(result?.ok);
  assert.match(result.answer, /\*\*Ajiet-DevNation\/dn-orbit\*\* `#103`/);
  assert.match(result.answer, /\*\*Ajiet-DevNation\/pluto\*\* `#9`/);
  assert.match(result.answer, /\n/);
});

test('issue lists are concise and include the indexed issue', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('List open issues in pluto', [FACTS.fullName]);

  assert.ok(result?.ok);
  assert.match(result.answer, /`#7` Index GitHub issues — \*open\*/);
  assert.match(result.answer, /3 open of 12 total/);
  assert.doesNotMatch(result.answer, /https?:\/\//);
});

test('contributors are rendered concisely from indexed GitHub facts', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('Who contributed to pluto?', [FACTS.fullName]);
  assert.ok(result?.ok);
  assert.match(result.answer, /• likhith992 — 10 contributions/);
  assert.match(result.answer, /5 contributors total/);
  assert.doesNotMatch(result.answer, /https?:\/\//);
});

test('a repository list is rendered without a model', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('Which repositories are indexed?', []);

  assert.ok(result?.ok);
  assert.match(result.answer, /Ajiet-DevNation\/pluto/);
  assert.equal(result.sources.length, 1);
});

test('a repository count comes directly from the indexed repository table', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('How many repositories are indexed?', []);
  assert.ok(result?.ok);
  assert.match(result.answer, /There are 1 indexed public DevNation repositories/);
});

test('a non-fact question returns null so RAG can answer', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  assert.equal(await facts.answer('Why did we choose pgvector?', [FACTS.fullName]), null);
});

test('an unscoped count asks for a repository instead of falling through to RAG', async () => {
  const facts = new DeterministicFacts({ store: fakeStore() });
  const result = await facts.answer('How many issues are open?', []);
  assert.ok(result && !result.ok);
  assert.match(result.message, /Which DevNation repository/);
});
