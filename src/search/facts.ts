/**
 * Deterministic facts layer.
 *
 * Counts, contributor lists, raised-issue lists and declared technology stacks
 * are read from PostgreSQL / GitHub, never inferred by a language model. The
 * generator is only used for prose questions that retrieval can ground.
 *
 * The layer is intentionally conservative: if a question does not clearly ask
 * for a deterministic fact, or the requested repository is not indexed, it
 * returns `null` and `/ask` falls back to grounded RAG.
 */

import { limitAnswerLength, type AskResult, type AskSource } from './ask';

export type FactKind =
  | 'repository-list'
  | 'tech-stack'
  | 'issue-list'
  | 'issue-detail'
  | 'pull-request-list'
  | 'pull-request-detail'
  | 'latest-merged-pr'
  | 'latest-merged-prs'
  | 'branch-detail'
  | 'commit-list'
  | 'contributor-list'
  | 'repository-count'
  | 'counts'
  | 'description'
  | 'latest-commit'
  | 'recent-changes'
  | 'branch-count'
  | 'branch-list';

export interface FactListItem {
  number?: number | null;
  title: string;
  body?: string | null;
  message?: string | null;
  url: string;
  state?: string | null;
  date?: string | null;
  mergedAt?: string | null;
  author?: string | null;
  sha?: string | null;
  repositoryFullName?: string | null;
}

export interface RepositoryCounts {
  issues: number;
  openIssues: number;
  closedIssues: number;
  pullRequests: number;
  openPullRequests: number;
  closedPullRequests: number;
  mergedPullRequests: number;
  commits: number;
  contributors: number;
}

export interface RepositoryFacts {
  fullName: string;
  htmlUrl: string;
  description: string | null;
  techStack: string[];
  languages: Record<string, number>;
  counts: RepositoryCounts;
}

export interface ContributorFact {
  login: string;
  contributions: number;
  htmlUrl?: string | null;
}

export interface FactsStore {
  listRepositories(): Promise<Array<{ fullName: string; htmlUrl: string }>>;
  getRepositoryFacts(repositoryFullName: string): Promise<RepositoryFacts | null>;
  listIssues(
    repositoryFullName: string,
    options?: { state?: 'open' | 'closed' | 'all'; limit?: number },
  ): Promise<FactListItem[]>;
  listPullRequests(
    repositoryFullName: string,
    options?: { state?: 'open' | 'closed' | 'merged' | 'all'; limit?: number },
  ): Promise<FactListItem[]>;
  listCommits(
    repositoryFullName: string,
    options?: { limit?: number; since?: Date },
  ): Promise<FactListItem[]>;
  listContributors(repositoryFullName: string): Promise<ContributorFact[]>;
  /** Indexed README text for a repository, when one was indexed. */
  getReadme?(repositoryFullName: string): Promise<string | null>;
  /** One indexed issue by number, for "explain issue #N". */
  getIssue?(
    repositoryFullName: string,
    number: number,
  ): Promise<FactListItem | null>;
  /** One indexed pull request by number, for "explain PR #N". */
  getPullRequest?(
    repositoryFullName: string,
    number: number,
  ): Promise<FactListItem | null>;
  /** One latest merged PR per repository, for cross-repo summaries. */
  listLatestMergedPullRequests?(limit?: number): Promise<FactListItem[]>;
}

export interface DeterministicFactsDependencies {
  store: FactsStore;
  /** Default and maximum number of rows rendered for a list answer. */
  listLimit?: number;
  /** Read-only GitHub lookup used for branch questions. */
  branches?: (repositoryFullName: string) => Promise<string[]>;
  /** Live GitHub commits for a pull request, used when the PR body is thin. */
  pullRequestCommits?: (
    repositoryFullName: string,
    number: number,
  ) => Promise<FactListItem[]>;
  /** Live GitHub commits reachable from a branch. */
  branchCommits?: (
    repositoryFullName: string,
    branch: string,
  ) => Promise<FactListItem[]>;
}

export const DEFAULT_FACT_LIST_LIMIT = 3;

const COUNT_WORDS = /\b(?:how many|number of|count(?:s|ed)?|total)\b/i;
const ISSUE_WORD = /\b(?:issues?|bugs?)\b/i;
const PR_WORD = /\b(?:pull\s+requests?|prs?)\b/i;
const COMMIT_WORD = /\b(?:commits?)\b/i;
const CONTRIBUTOR_WORD =
  /\b(?:contributors?|maintainers?|who (?:has |have )?(?:contributed|contributes|works? on|worked on|built|wrote|maintains?))\b/i;
const REPOSITORY_WORD = /\b(?:repositories|repos)\b/i;
const LIST_WORD = /\b(?:list|show|what|which|name|recent|latest|open|closed|merged|raised|opened|filed|created)\b/i;
const BRANCH_WORD = /\b(?:branches|branch)\b/i;
const RECENT_WINDOW =
  /\b(?:(?:last|past|recent)\s+(?:(\d+)\s*)?(?:hours?|hrs?|days?|weeks?)|recently)\b/i;
const CHANGE_WORD = /\b(?:chang(?:ed|es)|commits?|activity|updated?|updates?)\b/i;
const LATEST_WORD = /\b(?:latest|last|most\s+recent)\b/i;
const EXPLAIN_WORD =
  /\b(?:explain|describe|summari[sz]e|tell\s+me\s+about|what\s+(?:does|did|do)|what\s+was\s+done)\b/i;
const ISSUE_NUMBER = /\b(?:issue|bug)\s*#?\s*(\d+)\b/i;
const PR_NUMBER = /\b(?:pr|pull\s+request)\s*#?\s*(\d+)\b/i;
const BRANCH_NAME =
  /\bbranch\s+(?:[`"']([^`"']+)[`"']|([A-Za-z0-9][A-Za-z0-9._/-]*[._/-][A-Za-z0-9._/-]*)|(main|master|dev|develop|trunk))\b/i;
const ALL_REPOS_WORD = /\b(?:all|across|every|each)\b/i;
const RAISED_ISSUE_WORD =
  /\bwhat\s+(?:issue|bug)\s+(?:was|is|has|did|got)\b/i;
const DESCRIPTION_WORD =
  /\b(?:what\s+(?:does|do)\s+.*\s+do|what(?:'s|\s+is)\s+.*\s+about|tell\s+me\s+about|describe|purpose\s+of|summary\s+of|what\s+is\s+the\s+.*\s+(?:project|repo|repository))\b/i;
const BARE_REPOSITORY_QUESTION =
  /^\s*(?:what(?:'s|\s+is)|describe)\s+(?:the\s+)?[A-Za-z0-9._/-]+\s*\??\s*$/i;
const TECH_STACK_WORD =
  /\b(?:tech(?:nology)?\s+stack|project\s+stack|stack\s+(?:of|for)|technolog(?:y|ies)|frameworks?|libraries|languages?|built\s+(?:with|using)|dependenc(?:y|ies)|what\s+is\s+.*\s+(?:built|made)\s+(?:with|in))\b/i;

/**
 * Classify a question that can be answered deterministically. `null` means
 * "not a fact question" and the caller should use RAG.
 */
export function detectFactKind(question: string): FactKind | null {
  const text = question.trim();
  if (!text) return null;

  const issue = ISSUE_WORD.test(text);
  const pullRequest = PR_WORD.test(text);
  const commit = COMMIT_WORD.test(text);
  const contributor = CONTRIBUTOR_WORD.test(text);
  const repository = REPOSITORY_WORD.test(text);
  const counts = COUNT_WORDS.test(text);
  const branch = BRANCH_WORD.test(text);

  if (branch && counts) {
    return 'branch-count';
  }
  if (branch && (parseBranchName(text) || EXPLAIN_WORD.test(text))) {
    return 'branch-detail';
  }
  if (branch) {
    return 'branch-list';
  }

  // Counts are the most common ambiguous case, so check them first.
  if (counts && repository && !issue && !pullRequest && !commit && !contributor) {
    return 'repository-count';
  }
  if (counts && (issue || pullRequest || commit || contributor || repository)) {
    return 'counts';
  }

  if (TECH_STACK_WORD.test(text)) {
    return 'tech-stack';
  }

  if (CHANGE_WORD.test(text) && RECENT_WINDOW.test(text)) {
    return 'recent-changes';
  }

  if (commit && (LATEST_WORD.test(text) || EXPLAIN_WORD.test(text))) {
    return 'latest-commit';
  }

  if (contributor) {
    return 'contributor-list';
  }

  if (issue && (ISSUE_NUMBER.test(text) || RAISED_ISSUE_WORD.test(text) || (EXPLAIN_WORD.test(text) && !/\bissues\b/i.test(text)))) {
    return 'issue-detail';
  }
  if (issue && LIST_WORD.test(text)) {
    return 'issue-list';
  }
  if (pullRequest && LATEST_WORD.test(text) && /\bmerged\b/i.test(text)) {
    return ALL_REPOS_WORD.test(text) ? 'latest-merged-prs' : 'latest-merged-pr';
  }
  if (pullRequest && (PR_NUMBER.test(text) || EXPLAIN_WORD.test(text))) {
    return 'pull-request-detail';
  }
  if (pullRequest && LIST_WORD.test(text)) {
    return 'pull-request-list';
  }
  if (commit && LIST_WORD.test(text)) {
    return 'commit-list';
  }

  // "Which repositories …" / "list the repos".
  if (repository && /\b(?:list|which|what|name|identify|all)\b/i.test(text)) {
    return 'repository-list';
  }

  if (DESCRIPTION_WORD.test(text) || BARE_REPOSITORY_QUESTION.test(text)) {
    return 'description';
  }

  return null;
}

function shortSha(sha: string | null | undefined): string {
  return (sha ?? '').slice(0, 7);
}

function truncate(value: string, max: number): string {
  const text = value.trim().replace(/\s+/g, ' ');
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function sourceFor(facts: RepositoryFacts): AskSource {
  return { label: facts.fullName, url: facts.htmlUrl, references: [] };
}

function describeCounts(facts: RepositoryFacts): string {
  const { counts, fullName } = facts;
  return `**${fullName}** — **${counts.commits}** commits · ` +
    `**${counts.pullRequests}** PRs (${counts.openPullRequests} open, ${counts.mergedPullRequests} merged) · ` +
    `**${counts.issues}** issues (${counts.openIssues} open) · ` +
    `**${counts.contributors}** contributors.`;
}

function parseTechStackFromReadme(text: string): string[] {
  if (!text) return [];
  const lines = text.split('\n');
  const techSet = new Set<string>();
  const techKeywords = [
    'next.js', 'nextjs', 'react', 'vue', 'angular', 'svelte',
    'node', 'nestjs', 'express', 'fastify',
    'python', 'django', 'flask', 'fastapi',
    'ruby', 'rails', 'java', 'spring', 'spring boot',
    'go', 'gin', 'echo',
    'rust', 'actix', 'rocket',
    'typescript', 'javascript',
    'docker', 'kubernetes',
    'aws', 'gcp', 'azure',
    'postgresql', 'mysql', 'postgres',
    'mongodb', 'redis',
    'graphql', 'rest',
    'tailwind', 'css', 'scss',
    'bootstrap', 'material',
    'laravel', 'django rest framework',
    'prisma', 'typeorm', 'sequelize',
    'nestjs', 'tsoa',
  ];

  // Match patterns like: **TechName** or `TechName` or just TechName on a line
  for (const line of lines) {
    const trimmed = line.trim();
    // Skip markdown headers, code blocks, HTML
    if (/^#+\s/.test(trimmed) || /^```/.test(trimmed) || /^<[^>]+>$/.test(trimmed)) continue;
    // Bold sections like **Auth** | NextAuth.js
    const boldMatches = trimmed.match(/\*\*([^*]+\*\*)/g);
    if (boldMatches) {
      for (const b of boldMatches) {
        const name = b.replace(/\*\*/g, '').trim();
        // Check against known tech keywords (case-insensitive partial match)
        for (const kw of techKeywords) {
          if (name.toLowerCase().includes(kw.toLowerCase())) {
            techSet.add(kw);
          }
        }
      }
    }
    // Inline code like `next.js`
    const inlineMatches = trimmed.match(/`([^`]+)`/g);
    if (inlineMatches) {
      for (const i of inlineMatches) {
        const name = i.replace(/`/g, '').trim();
        for (const kw of techKeywords) {
          if (name.toLowerCase().includes(kw.toLowerCase())) {
            techSet.add(kw);
          }
        }
      }
    }
    // Regular word tokens - check if any tech keyword appears
    const words = trimmed.replace(/[^\w\s-]/g, ' ').split(/\s+/);
    for (const w of words) {
      const lw = w.toLowerCase().replace(/-$/, '');
      for (const kw of techKeywords) {
        if (lw === kw || lw.includes(kw)) {
          techSet.add(kw);
        }
      }
    }
  }

  // Also look for "Tech Stack" or "technologies" section headers
  const headerMatch = text.match(/(?:tech|techno).?stack|technologies|frameworks?/i);
  if (headerMatch) {
    // Find the section after the header and extract tech names
    const idx = text.indexOf(headerMatch[0]);
    if (idx >= 0) {
      const section = text.slice(idx, idx + 500);
      const sectionWords = section.replace(/[^\w\s-]/g, ' ').split(/\s+/);
      for (const w of sectionWords) {
        const lw = w.toLowerCase().replace(/-$/, '');
        for (const kw of techKeywords) {
          if (lw === kw || lw.includes(kw)) {
            techSet.add(kw);
          }
        }
      }
    }
  }

  return Array.from(techSet).sort();
}

/** Package names that add noise but say little about the project's stack. */
const TECH_NOISE_PATTERNS = [
  /^@types\//,
  /^@fontsource/,
  /^@eslint\//,
  /^@typescript-eslint\//,
  /^@biomejs\//,
  /^@radix-ui\//,
  /^@clack\//,
  /^@vitejs\//,
  /^@hookform\//,
  /^@paper-design\//,
  /^(?:eslint|prettier|ts-node|ts-node-dev|tsx|drizzle-kit|husky|lint-staged|knip|postcss|autoprefixer|typescript-eslint|vitest|jest|mockery|phpunit|pint|faker|sail|tinker|laravel-ignition|laravel-vite-plugin|laravel-mix|laravel-debugbar|collision|popper\.js|@popperjs\/core|resolve-url-loader|sass-loader|concurrently|cross-spawn|jsonc-parser|picocolors)$/i,
  /^(?:class-variance-authority|clsx|cmdk|lenis|lucide-react|react-easy-crop|react-icons|tailwind-merge|tw-animate-css|sonner|framer-motion|nanoid|next-themes|globals|date-fns)$/i,
];

function isNoisyTech(name: string): boolean {
  return TECH_NOISE_PATTERNS.some((pattern) => pattern.test(name));
}

/** Significant technologies first, then the rest alphabetically. */
const TECH_PRIORITY = [
  /typescript|javascript|python|golang|^go$|rust|\bphp\b|\bjava\b|\bruby\b/i,
  /next\.js|react|vue|angular|svelte|nuxt|tailwind/i,
  /express|fastify|nestjs|django|flask|fastapi|laravel|spring|hono|rails/i,
  /postgres|mysql|mongo|redis|sqlite|prisma|drizzle|supabase/i,
  /docker|kubernetes|aws|gcp|azure|vercel|cloudflare/i,
  /discord\.js|octokit|pg-boss|three\.js|vite|zod|graphql/i,
];

function techRank(name: string): number {
  const index = TECH_PRIORITY.findIndex((pattern) => pattern.test(name));
  return index === -1 ? TECH_PRIORITY.length : index;
}

/** Turn a README bullet such as "Express 5" into "Express". */
function cleanReadmeTechLine(raw: string): string {
  let text = raw
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/,\s+.*$/, '')
    .trim()
    .replace(/[.;,]+$/, '');
  // Drop a trailing description: "pg-boss for durable jobs" -> "pg-boss".
  text = text.replace(/\s+(?:for|with|on|using)\s+.*$/i, '').trim();
  // Drop trailing version numbers: "Express 5", "discord.js v14".
  text = text.replace(/\s+v?\d+(?:\.\d+)*\+?$/i, '').trim();
  if (!text || text.length > 40) return '';
  if (/^(?:hosting|deployment|license|contributing|prerequisites|getting started)\b/i.test(text)) {
    return '';
  }
  return text;
}

/**
 * Read the bullet list under a README "Tech Stack" / "Technologies" heading so
 * the answer mirrors what maintainers actually wrote.
 */
function parseReadmeTechSection(text: string): string[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const header = lines.findIndex((line) =>
    /^#{1,6}\s*(?:tech(?:nology)?\s*stack|technologies|stack|built\s+with)\b/i.test(line.trim()),
  );
  const found: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string): void => {
    const cleaned = cleanReadmeTechLine(raw);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    found.push(cleaned);
  };

  if (header >= 0) {
    for (let index = header + 1; index < lines.length; index += 1) {
      const line = lines[index].trim();
      if (/^#{1,6}\s/.test(line)) break;
      const bullet = line.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
      if (bullet) push(bullet[1]);
    }
  }

  return found
    .sort((left, right) => techRank(left) - techRank(right) || left.localeCompare(right))
    .slice(0, 8);
}

function describeTechStack(facts: RepositoryFacts, readme?: string | null): string {
  const entries: string[] = [];
  const seen = new Set<string>();
  const add = (name: string): void => {
    const trimmed = name.trim();
    if (!trimmed || isNoisyTech(trimmed)) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    entries.push(trimmed);
  };

  // The README is the maintainers' own description, so prefer it.
  const readmeStack = readme ? parseReadmeTechSection(readme) : [];
  for (const name of readmeStack) add(name);

  if (entries.length === 0) {
    const declared = [...(facts.techStack ?? [])].sort(
      (left, right) => techRank(left) - techRank(right) || left.localeCompare(right),
    );
    for (const name of declared) add(name);
    const languages = Object.entries(facts.languages ?? {})
      .sort((left, right) => right[1] - left[1])
      .map(([name]) => name);
    for (const name of languages) add(name);
  }

  if (entries.length === 0) {
    return `Tech stack for ${facts.fullName} is not yet indexed.`;
  }

  const body = entries.slice(0, 8).map(formatTechEntry).join('\n');
  const origin = readmeStack.length > 0 ? ' (from README)' : '';
  return `**Tech stack for ${facts.fullName}**${origin}\n${body}`;
}

/** Assign a simple category based on tech keyword. */
function getTechCategory(tech: string): string {
  const lower = tech.toLowerCase();
  if (/typescript|javascript|python|golang|\bgo\b|rust|\bphp\b|\bjava\b|\bruby\b/.test(lower)) return 'Language';
  if (/next\.js|react|vue|angular|svelte|nuxt|tailwind|bootstrap|html|css/.test(lower)) return 'Frontend';
  if (/express|fastify|nestjs|django|flask|fastapi|laravel|spring|hono|rails/.test(lower)) return 'Framework';
  if (/postgres|mysql|mongo|redis|sqlite|prisma|drizzle|supabase/.test(lower)) return 'Database';
  if (/docker|kubernetes|aws|gcp|azure|vercel|cloudflare/.test(lower)) return 'Cloud/DevOps';
  if (/discord\.js|octokit|pg-boss|git|npm|vite|three\.js|zod|graphql/.test(lower)) return 'Tool';
  return 'Technology';
}

/** Format a tech stack entry: technology and its category. */
function formatTechEntry(tech: string): string {
  const category = getTechCategory(tech);
  return `• ${tech} — *${category}*`;
}

function describeIssues(
  facts: RepositoryFacts,
  items: readonly FactListItem[],
): string {
  const lines = items.slice(0, 3).map((item) => {
    const number = item.number ? `\`#${item.number}\` ` : '';
    const state = item.state ? ` — *${item.state}*` : '';
    return `• ${number}${truncate(item.title, 55)}${state}`;
  });
  const entries = lines.length > 0 ? lines.join('\n') : '• no indexed issues found';
  return `**Recent issues in ${facts.fullName}**\n${entries}\n` +
    `*${facts.counts.openIssues} open of ${facts.counts.issues} total.*`;
}

function describePullRequests(
  facts: RepositoryFacts,
  items: readonly FactListItem[],
): string {
  const lines = items.slice(0, 3).map((item) => {
    const number = item.number ? `\`#${item.number}\` ` : '';
    const state = item.state ? ` — *${item.state}*` : '';
    return `• ${number}${truncate(item.title, 55)}${state}`;
  });
  const entries = lines.length > 0 ? lines.join('\n') : '• no indexed pull requests found';
  return `**Recent pull requests in ${facts.fullName}**\n${entries}\n` +
    `*${facts.counts.openPullRequests} open of ${facts.counts.pullRequests} total.*`;
}

function describeLatestMergedPullRequest(
  facts: RepositoryFacts,
  items: readonly FactListItem[],
): string {
  const item = items[0];
  if (!item) {
    return `No merged pull requests are indexed for ${facts.fullName} yet.`;
  }
  const number = item.number ? `\`#${item.number}\` ` : '';
  const author = item.author ? ` — *${item.author}*` : '';
  const merged = item.mergedAt ? ` · ${formatDate(item.mergedAt)}` : '';
  return `**Latest merged PR in ${facts.fullName}**\n` +
    `• ${number}"${truncate(item.title, 60)}"${author}${merged}`;
}

function describeCommits(
  facts: RepositoryFacts,
  items: readonly FactListItem[],
): string {
  const lines = items.slice(0, 3).map((item) => {
    const sha = item.sha ? `\`${shortSha(item.sha)}\` ` : '';
    return `• ${sha}${truncate(item.title, 55)}`;
  });
  const entries = lines.length > 0 ? lines.join('\n') : '• no indexed commits found';
  return `**Recent commits in ${facts.fullName}**\n${entries}\n*${facts.counts.commits} commits total.*`;
}

function describeContributors(
  facts: RepositoryFacts,
  contributors: readonly ContributorFact[],
): string {
  const lines = contributors
    .slice(0, 3)
    .map((contributor) => `• ${contributor.login} — ${contributor.contributions} contributions`);
  const summary = lines.length > 0 ? lines.join('\n') : '• none indexed yet';
  return `**Top contributors to ${facts.fullName}**\n${summary}\n` +
    `*${facts.counts.contributors} contributors total.*`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return 'unknown date';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'unknown date';
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`;
}

/** Reduce README markdown to the first two plain sentences, capped at 45 words. */
function summarizeReadme(text: string): string {
  const body = text
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^#{1,6}\s/.test(line) &&
        !/^#\s.*README$/i.test(line) &&
        !/^Path\s*:/i.test(line) &&
        !/^Repository description\s*:/i.test(line) &&
        !/^!\[/.test(line) &&
        !/^\[!\[/.test(line) &&
        !/^<img/i.test(line) &&
        !/^[-=]{3,}$/.test(line),
    )
    .map((line) =>
      line
        .replace(/^#+\s*/, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[*_`>|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((line) => line.length > 0)
    .join(' ');
  const words = body.split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const clipped = words.slice(0, 45).join(' ');
  const sentences = clipped.match(/[^.!?]+[.!?]?/g) ?? [];
  return sentences.slice(0, 2).join(' ').trim();
}

function describeDescription(facts: RepositoryFacts, readme: string | null): string {
  const summary = readme ? summarizeReadme(readme) : '';
  const body = summary || facts.description?.trim() || '';
  if (!body) {
    return `No README description is indexed for ${facts.fullName} yet.`;
  }
  return `**${facts.fullName}** — ${body}`;
}

function describeLatestCommit(
  facts: RepositoryFacts,
  items: readonly FactListItem[],
): string {
  const item = items[0];
  if (!item) return `No commits are indexed for ${facts.fullName} yet.`;
  const head = `**${facts.fullName}** latest commit \`${shortSha(item.sha)}\` ` +
    `"${truncate(item.title, 70)}"`;
  const meta = `by *${item.author ?? 'unknown author'}* on ${formatDate(item.date)}`;
  const body = commitBodySummary(item.message, item.title);
  return body ? `${head}\n${meta}\n**Changes:** ${body}` : `${head}\n${meta}`;
}

function describeIssueDetail(
  facts: RepositoryFacts,
  item: FactListItem | null,
): string {
  if (!item) {
    return `No indexed issue was found in ${facts.fullName}.`;
  }
  const number = item.number ? `#${item.number}` : 'an issue';
  const state = item.state ? ` — *${item.state}*` : '';
  const date = item.date ? ` · ${formatDate(item.date)}` : '';
  const head = `**Issue \`${number}\`** in *${facts.fullName}*\n` +
    `"${truncate(item.title, 70)}"${state}${date}`;
  const body = summarizeBody(item.body, 24);
  return body ? `${head}\n${body}` : head;
}

function describePullRequestDetail(
  facts: RepositoryFacts,
  item: FactListItem | null,
  commits: readonly FactListItem[],
): string {
  if (!item) {
    return `No indexed pull request was found in ${facts.fullName}.`;
  }
  const number = item.number ? `#${item.number}` : 'a pull request';
  const state = item.mergedAt ? 'merged' : item.state ?? 'unknown';
  const author = item.author ? ` · by *${item.author}*` : '';
  const date = item.mergedAt
    ? ` · ${formatDate(item.mergedAt)}`
    : item.date
      ? ` · ${formatDate(item.date)}`
      : '';
  const head = `**PR \`${number}\`** in *${facts.fullName}*\n` +
    `"${truncate(item.title, 70)}" — *${state}*${author}${date}`;
  const body = summarizeBody(item.body, 24);
  if (body) return `${head}\n${body}`;
  if (commits.length > 0) {
    const subjects = commits
      .slice(0, 3)
      .map((commit) => `• \`${shortSha(commit.sha)}\` ${truncate(commit.title, 40)}`)
      .join('\n');
    return `${head}\n${subjects}`;
  }
  return head;
}

function describeBranchDetail(
  facts: RepositoryFacts,
  branch: string,
  commits: readonly FactListItem[],
): string {
  if (commits.length === 0) {
    return `No commits were found for branch ${branch} in ${facts.fullName}.`;
  }
  const subjects = commits
    .slice(0, 3)
    .map((commit) => `• \`${shortSha(commit.sha)}\` ${truncate(commit.title, 40)}`)
    .join('\n');
  return `**Branch \`${branch}\`** in *${facts.fullName}* — ` +
    `${commits.length} recent commits\n${subjects}`;
}

function describeLatestMergedPullRequests(
  items: readonly FactListItem[],
): string {
  if (items.length === 0) {
    return 'No merged pull requests are indexed yet.';
  }
  const lines = items.slice(0, 8).map((item) => {
    const repository = item.repositoryFullName ?? 'unknown repository';
    const number = item.number ? `\`#${item.number}\`` : '';
    const title = truncate(item.title, 55);
    const merged = item.mergedAt ? ` — *${formatDate(item.mergedAt).slice(0, 10)}*` : '';
    return `• **${repository}** ${number} "${title}"${merged}`;
  });
  return `**Latest merged PR per repository**\n${lines.join('\n')}`;
}

function describeRecentChanges(
  facts: RepositoryFacts,
  items: readonly FactListItem[],
  label: string,
): string {
  if (items.length === 0) {
    return `No commits were indexed for ${facts.fullName} in the ${label}.`;
  }
  const entries = items
    .slice(0, 3)
    .map((item) => `• \`${shortSha(item.sha)}\` ${truncate(item.title, 45)}`)
    .join('\n');
  return `**Changes in ${facts.fullName}** (${label})\n${entries}`;
}

function describeBranches(
  facts: RepositoryFacts,
  branches: readonly string[],
  kind: FactKind,
): string {
  if (branches.length === 0) {
    return `No branches were returned for ${facts.fullName}.`;
  }
  if (kind === 'branch-count') {
    return `**${facts.fullName}** has **${branches.length}** branches.`;
  }
  const shown = branches.slice(0, 5).map((branch) => `• ${branch}`).join('\n');
  const remainder = branches.length > 5 ? `\n*…and ${branches.length - 5} more.*` : '';
  return `**Branches in ${facts.fullName}**\n${shown}${remainder}`;
}

function parseRecentWindow(question: string): { hours: number; label: string } {
  const match = question.match(RECENT_WINDOW);
  if (!match) return { hours: 24, label: 'last 24 hours' };
  const parsed = match[1] ? Number.parseInt(match[1], 10) : undefined;
  const unit = match[0].toLowerCase();
  if (/week/.test(unit)) {
    const amount = parsed ?? 1;
    return { hours: amount * 7 * 24, label: `last ${amount} ${amount === 1 ? 'week' : 'weeks'}` };
  }
  if (/day/.test(unit)) {
    const amount = parsed ?? 1;
    return { hours: amount * 24, label: `last ${amount} ${amount === 1 ? 'day' : 'days'}` };
  }
  const amount = parsed ?? 24;
  return { hours: amount, label: `last ${amount} hours` };
}

/** Extract a branch name from "branch feature/login" / "branch `main`". */
function parseBranchName(question: string): string | null {
  const match = question.match(BRANCH_NAME);
  if (!match) return null;
  const name = (match[1] ?? match[2] ?? match[3] ?? '').trim();
  return name.length > 0 ? name : null;
}

function parseIssueNumber(question: string): number | null {
  const match = question.match(ISSUE_NUMBER);
  if (!match) return null;
  const number = Number.parseInt(match[1], 10);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function parsePullRequestNumber(question: string): number | null {
  const match = question.match(PR_NUMBER);
  if (!match) return null;
  const number = Number.parseInt(match[1], 10);
  return Number.isInteger(number) && number > 0 ? number : null;
}

/** Truncate text by word count, preserving a readable sentence fragment. */
function truncateWords(text: string, maxWords: number): string {
  const words = text.replace(/\s+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ').replace(/[,;:]$/, '')}…`;
}

/** Collapse a Markdown body into a short plain-text sentence. */
function summarizeBody(body: string | null | undefined, maxWords: number): string {
  if (!body) return '';
  const text = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_`>#|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  return truncateWords(text, maxWords);
}

/** First meaningful sentence of a commit body, ignoring the subject line. */
function commitBodySummary(
  message: string | null | undefined,
  subject: string | null | undefined,
): string {
  if (!message) return '';
  const lines = message.split(/\r?\n/);
  let index = 0;
  while (index < lines.length && lines[index].trim().length === 0) index += 1;
  if (index < lines.length) index += 1; // drop the subject line
  const rest = lines.slice(index);

  // Merge commits often carry the PR body as a bullet list; those bullets are
  // the clearest description of what the commit actually changed.
  const bullets = rest
    .map((line) => line.match(/^\s*(?:[*+-]|\d+\.)\s+(.+)$/)?.[1]?.trim())
    .filter((value): value is string => typeof value === 'string' && value.length > 0);
  if (bullets.length > 0) {
    return truncateWords(bullets.slice(0, 3).join('; '), 24);
  }

  const body = rest
    .join(' ')
    .replace(/\b(?:Signed-off-by|Co-authored-by|Reviewed-by):.*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!body) return '';
  if (subject && body.toLowerCase() === subject.toLowerCase()) return '';
  return summarizeBody(body, 22);
}

function listOptions(kind: FactKind, question: string, limit: number) {
  if (kind === 'issue-list') {
    const state = /\bopen\b/i.test(question) && !/\bclosed\b/i.test(question)
      ? 'open' as const
      : /\bclosed\b/i.test(question) && !/\bopen\b/i.test(question)
        ? 'closed' as const
        : 'all' as const;
    return { state, limit };
  }
  if (kind === 'pull-request-list') {
    const state = /\bmerged\b/i.test(question)
      ? 'merged' as const
      : /\bopen\b/i.test(question) && !/\bclosed\b/i.test(question)
        ? 'open' as const
        : /\bclosed\b/i.test(question) && !/\bopen\b/i.test(question)
          ? 'closed' as const
        : 'all' as const;
    return { state, limit };
  }
  return { limit };
}

export class DeterministicFacts {
  private readonly listLimit: number;

  constructor(private readonly dependencies: DeterministicFactsDependencies) {
    this.listLimit = Math.max(1, dependencies.listLimit ?? DEFAULT_FACT_LIST_LIMIT);
  }

  async answer(
    question: string,
    repositoryScopes: readonly string[],
  ): Promise<AskResult | null> {
    const kind = detectFactKind(question);
    if (!kind) return null;

    if (kind === 'repository-list') {
      return this.answerRepositoryList();
    }
    if (kind === 'repository-count') {
      return this.answerRepositoryCount();
    }
    if (kind === 'latest-merged-prs') {
      return this.answerLatestMergedPullRequests();
    }

    if (repositoryScopes.length === 0) {
      // "Latest merged PRs" without a named repo means across all repos.
      if (kind === 'latest-merged-pr') {
        return this.answerLatestMergedPullRequests();
      }
      return {
        ok: false,
        message: 'Which DevNation repository should I check?',
        reason: 'no-evidence',
      };
    }

    const facts: RepositoryFacts[] = [];
    for (const scope of repositoryScopes) {
      const entry = await this.dependencies.store.getRepositoryFacts(scope);
      if (entry) facts.push(entry);
    }
    if (facts.length !== repositoryScopes.length) {
      return {
        ok: false,
        message: 'I could not find indexed GitHub facts for every repository named. Check the repository name and try again.',
        reason: 'no-evidence',
      };
    }

    const limit = this.listLimit;
    const sections: string[] = [];
    const sources: AskSource[] = [];

    for (const entry of facts) {
      if (kind === 'counts') {
        sections.push(describeCounts(entry));
      } else if (kind === 'tech-stack') {
        const readme = this.dependencies.store.getReadme
          ? await this.dependencies.store.getReadme(entry.fullName)
          : null;
        sections.push(describeTechStack(entry, readme));
      } else if (kind === 'description') {
        const readme = this.dependencies.store.getReadme
          ? await this.dependencies.store.getReadme(entry.fullName)
          : null;
        sections.push(describeDescription(entry, readme));
      } else if (kind === 'latest-commit') {
        const items = await this.dependencies.store.listCommits(entry.fullName, {
          limit: 1,
        });
        sections.push(describeLatestCommit(entry, items));
      } else if (kind === 'issue-detail') {
        const number = parseIssueNumber(question);
        let item: FactListItem | null = null;
        if (number && this.dependencies.store.getIssue) {
          item = await this.dependencies.store.getIssue(entry.fullName, number);
        }
        if (!item) {
          const recent = await this.dependencies.store.listIssues(entry.fullName, { limit: 1 });
          item = recent[0] ?? null;
        }
        sections.push(describeIssueDetail(entry, item));
        if (item) {
          sources.push({
            label: `${entry.fullName} #${item.number ?? ''}`.trim(),
            url: item.url,
            references: [],
          });
        }
      } else if (kind === 'pull-request-detail') {
        const number = parsePullRequestNumber(question);
        let item: FactListItem | null = null;
        if (number && this.dependencies.store.getPullRequest) {
          item = await this.dependencies.store.getPullRequest(entry.fullName, number);
        }
        if (!item) {
          const recent = await this.dependencies.store.listPullRequests(entry.fullName, { limit: 1 });
          item = recent[0] ?? null;
        }
        let commits: FactListItem[] = [];
        const body = (item?.body ?? '').trim();
        if (
          item?.number &&
          body.length < 20 &&
          this.dependencies.pullRequestCommits
        ) {
          commits = await this.dependencies.pullRequestCommits(entry.fullName, item.number);
        }
        sections.push(describePullRequestDetail(entry, item, commits));
        if (item) {
          sources.push({
            label: `${entry.fullName} PR #${item.number ?? ''}`.trim(),
            url: item.url,
            references: [],
          });
        }
      } else if (kind === 'recent-changes') {
        const window = parseRecentWindow(question);
        const items = await this.dependencies.store.listCommits(entry.fullName, {
          limit: 5,
          since: new Date(Date.now() - window.hours * 60 * 60 * 1000),
        });
        sections.push(describeRecentChanges(entry, items, window.label));
      } else if (kind === 'branch-count' || kind === 'branch-list') {
        const branches = this.dependencies.branches
          ? await this.dependencies.branches(entry.fullName)
          : [];
        sections.push(describeBranches(entry, branches, kind));
      } else if (kind === 'branch-detail') {
        const branch = parseBranchName(question);
        if (!branch) {
          const branches = this.dependencies.branches
            ? await this.dependencies.branches(entry.fullName)
            : [];
          sections.push(describeBranches(entry, branches, 'branch-list'));
        } else {
          const commits = this.dependencies.branchCommits
            ? await this.dependencies.branchCommits(entry.fullName, branch)
            : [];
          sections.push(describeBranchDetail(entry, branch, commits));
        }
      } else if (kind === 'issue-list') {
        const options = listOptions(kind, question, limit) as {
          state?: 'open' | 'closed' | 'all';
          limit: number;
        };
        const items = await this.dependencies.store.listIssues(entry.fullName, options);
        sections.push(describeIssues(entry, items));
      } else if (kind === 'pull-request-list') {
        const options = listOptions(kind, question, limit) as {
          state?: 'open' | 'closed' | 'merged' | 'all';
          limit: number;
        };
        const items = await this.dependencies.store.listPullRequests(
          entry.fullName,
          options,
        );
        sections.push(describePullRequests(entry, items));
      } else if (kind === 'latest-merged-pr') {
        const items = await this.dependencies.store.listPullRequests(entry.fullName, {
          state: 'merged',
          limit: 1,
        });
        sections.push(describeLatestMergedPullRequest(entry, items));
      } else if (kind === 'commit-list') {
        const items = await this.dependencies.store.listCommits(entry.fullName, {
          limit,
        });
        sections.push(describeCommits(entry, items));
      } else if (kind === 'contributor-list') {
        const contributors = await this.dependencies.store.listContributors(entry.fullName);
        sections.push(describeContributors(entry, contributors));
      }
      sources.push(sourceFor(entry));
    }

    // Structured answers keep their one-entry-per-line lists, while prose
    // answers stay within the 3-sentence/60-word cap.
    const structured: ReadonlySet<FactKind> = new Set<FactKind>([
      'tech-stack',
      'issue-list',
      'pull-request-list',
      'commit-list',
      'contributor-list',
      'latest-merged-prs',
      'latest-merged-pr',
      'latest-commit',
      'issue-detail',
      'pull-request-detail',
      'branch-detail',
      'branch-list',
      'recent-changes',
    ]);
    const answer = structured.has(kind)
      ? sections.join('\n\n')
      : limitAnswerLength(sections.join(' '), 3, 60);

    return {
      ok: true,
      answer,
      sources,
      displaySources: sources.slice(0, 3),
      chunks: [],
    };
  }

  private async answerLatestMergedPullRequests(): Promise<AskResult | null> {
    const items = this.dependencies.store.listLatestMergedPullRequests
      ? await this.dependencies.store.listLatestMergedPullRequests(8)
      : [];
    const sources: AskSource[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (!item.repositoryFullName || seen.has(item.repositoryFullName)) continue;
      seen.add(item.repositoryFullName);
      sources.push({ label: item.repositoryFullName, url: item.url, references: [] });
    }
    return {
      ok: true,
      answer: describeLatestMergedPullRequests(items),
      sources,
      displaySources: sources.slice(0, 3),
      chunks: [],
    };
  }

  private async answerRepositoryList(): Promise<AskResult | null> {
    const repositories = await this.dependencies.store.listRepositories();
    if (repositories.length === 0) {
      return {
        ok: true,
        answer: 'There are no indexed public DevNation repositories yet.',
        sources: [],
        displaySources: [],
        chunks: [],
      };
    }
    const names = repositories.slice(0, 5).map((repository) => repository.fullName);
    const remainder = repositories.length - names.length;
    return {
      ok: true,
      answer: limitAnswerLength(
        `Indexed public repositories: ${names.join(', ')}` +
          (remainder > 0 ? `, and ${remainder} more.` : '.'),
        3,
        60,
      ),
      sources: repositories.slice(0, 3).map((repository) => ({
        label: repository.fullName,
        url: repository.htmlUrl,
        references: [],
      })),
      displaySources: repositories.slice(0, 3).map((repository) => ({
        label: repository.fullName,
        url: repository.htmlUrl,
        references: [],
      })),
      chunks: [],
    };
  }

  private async answerRepositoryCount(): Promise<AskResult | null> {
    const repositories = await this.dependencies.store.listRepositories();
    if (repositories.length === 0) {
      return {
        ok: true,
        answer: 'There are 0 indexed public DevNation repositories.',
        sources: [],
        displaySources: [],
        chunks: [],
      };
    }
    const sources = repositories.slice(0, 3).map((repository) => ({
      label: repository.fullName,
      url: repository.htmlUrl,
      references: [],
    }));
    return {
      ok: true,
      answer: `There are ${repositories.length} indexed public DevNation repositories.`,
      sources,
      displaySources: sources,
      chunks: [],
    };
  }
}
