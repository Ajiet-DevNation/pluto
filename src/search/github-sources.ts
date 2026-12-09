/**
 * Index public GitHub repository context as search chunks.
 *
 * L1 stores issues in the `issues` table. README, file, PR, and commit chunks
 * use stable source ids and original GitHub URLs. This path is used by the
 * manual reindex command and can be called by a future scheduled job.
 */

import type { GitHubReader } from '../github/reader';
import { isAskRepository } from '../github/repository-policy';
import type { Db } from '../db/index';
import {
  upsertCommitRow,
  upsertContributorRow,
  upsertPullRequestRow,
  upsertRepositoryRow,
  upsertRepositoryStatsRow,
} from '../db/facts';
import { parseTechStack, type TechStackFile } from './tech-stack';
import type { SourceIndexer } from './types';

export interface GitHubSourceIndexResult {
  repositories: number;
  readmes: number;
  repositoryFiles: number;
  contributors: number;
  pullRequests: number;
  commits: number;
}

export interface GitHubSourcePersistOptions {
  db: Db;
}

const MANIFEST_BASENAMES = new Set([
  'package.json',
  'composer.json',
  'requirements.txt',
  'requirements-dev.txt',
  'pyproject.toml',
  'pipfile',
  'go.mod',
  'cargo.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'gemfile',
]);

function isManifestPath(path: string): boolean {
  const basename = path.replace(/\\/g, '/').split('/').at(-1)?.toLowerCase() ?? '';
  return MANIFEST_BASENAMES.has(basename);
}

export const MAX_INDEXABLE_GITHUB_FILE_BYTES = 128 * 1024;
const GITHUB_FILE_FETCH_BATCH = 8;

const TEXT_EXTENSIONS = new Set([
  '.md', '.mdx', '.markdown', '.rst', '.txt', '.adoc', '.asciidoc',
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs',
  '.java', '.kt', '.kts', '.cs', '.c', '.h', '.cc', '.cpp', '.hpp',
  '.php', '.rb', '.swift', '.sh', '.bash', '.zsh', '.sql', '.html',
  '.css', '.scss', '.sass', '.less', '.vue', '.svelte', '.json', '.jsonc',
  '.yaml', '.yml', '.toml', '.xml', '.gradle', '.tf', '.graphql', '.gql',
]);

const TEXT_BASENAMES = new Set([
  'dockerfile', 'makefile', 'justfile', 'procfile', 'license', 'notice',
  'cmakelists.txt', '.gitignore', '.gitattributes', '.editorconfig',
  'go.mod', 'gemfile', 'pipfile',
]);

const IGNORED_DIRECTORIES = new Set([
  '.git', '.next', '.nuxt', '.venv', 'venv', '__pycache__', 'build',
  'coverage', 'dist', 'generated', 'node_modules', 'out', 'target',
  'third_party', 'vendor', '.terraform', '.cache',
]);

const LOCK_FILES = new Set([
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'cargo.lock',
  'poetry.lock', 'composer.lock', 'gemfile.lock', 'bun.lockb',
]);

/** Conservative path filter for public repository text/code ingestion. */
export function isIndexableGitHubFile(path: string, size: number): boolean {
  if (!Number.isInteger(size) || size <= 0 || size > MAX_INDEXABLE_GITHUB_FILE_BYTES) {
    return false;
  }

  const normalized = path.replace(/\\/g, '/');
  const segments = normalized.split('/');
  const basename = (segments.at(-1) ?? '').toLowerCase();
  if (segments.some((segment) => IGNORED_DIRECTORIES.has(segment.toLowerCase()))) {
    return false;
  }
  if (segments.some((segment) =>
    /^\.env(?:\.|$)/i.test(segment) ||
    /(^|[-_.])(secret|secrets|credential|credentials)([-_.]|$)/i.test(segment),
  )) {
    return false;
  }
  if (LOCK_FILES.has(basename) || /^readme(?:\.|$)/i.test(basename)) {
    return false;
  }
  if (/^(?:id_rsa|id_ed25519|authorized_keys)$/i.test(basename)) {
    return false;
  }
  if (/\.(?:pem|key|p12|pfx|p7b|p7c|crt|cer|der|jks|keystore)$/i.test(basename)) {
    return false;
  }

  const dot = basename.lastIndexOf('.');
  const extension = dot >= 0 ? basename.slice(dot) : '';
  return TEXT_BASENAMES.has(basename) || TEXT_EXTENSIONS.has(extension);
}

function looksLikeSensitiveContent(content: string): boolean {
  return [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
    /\bAKIA[0-9A-Z]{16}\b/,
  ].some((pattern) => pattern.test(content));
}

function looksLikeText(content: string): boolean {
  if (content.includes('\u0000')) return false;
  const replacements = (content.match(/\uFFFD/g) ?? []).length;
  return replacements / Math.max(content.length, 1) < 0.01;
}

function githubFileUrl(repositoryFullName: string, branch: string, path: string): string {
  const encodedBranch = encodeURIComponent(branch);
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `https://github.com/${repositoryFullName}/blob/${encodedBranch}/${encodedPath}`;
}

export async function indexGithubSearchSources(
  reader: Pick<GitHubReader,
    'listRepos' | 'getReadme' | 'listRepositoryFiles' | 'getFileContent' |
    'listPullRequests' | 'listCommits' | 'listContributors' | 'listLanguages'>,
  org: string,
  indexer: Pick<SourceIndexer,
    'indexGitHubReadme' | 'indexGitHubFiles' | 'indexGitHubContributor' |
    'indexGitHubPullRequest' | 'indexGitHubCommit'>,
  persist?: GitHubSourcePersistOptions,
): Promise<GitHubSourceIndexResult> {
  const repos = (await reader.listRepos(org)).filter(isAskRepository);
  let readmes = 0;
  let repositoryFiles = 0;
  let contributors = 0;
  let pullRequests = 0;
  let commits = 0;

  for (const repo of repos) {
    const [owner, name] = repo.fullName.split('/');
    if (!owner || !name) {
      continue;
    }
    const repositoryId = persist
      ? await upsertRepositoryRow(persist.db, {
          githubId: repo.id,
          name: repo.name,
          fullName: repo.fullName,
          owner,
          htmlUrl: repo.htmlUrl,
          description: repo.description,
          defaultBranch: repo.defaultBranch,
        })
      : null;
    const manifestFiles: TechStackFile[] = [];

    const readme = await reader.getReadme(owner, name);
    if (readme) {
      await indexer.indexGitHubReadme({
        repositoryFullName: repo.fullName,
        path: readme.path,
        content: readme.content,
        htmlUrl: readme.htmlUrl,
        description: repo.description,
      });
      readmes += 1;
    }

    if (repo.defaultBranch) {
      const tree = await reader.listRepositoryFiles(owner, name, repo.defaultBranch);
      const eligibleFiles = tree.filter((file) => isIndexableGitHubFile(file.path, file.size));
      for (let start = 0; start < eligibleFiles.length; start += GITHUB_FILE_FETCH_BATCH) {
        const batch = eligibleFiles.slice(start, start + GITHUB_FILE_FETCH_BATCH);
        const indexedFiles = (await Promise.all(batch.map(async (file) => {
          const content = await reader.getFileContent(owner, name, file.sha);
          if (!looksLikeText(content) || looksLikeSensitiveContent(content)) return null;
          return {
            repositoryFullName: repo.fullName,
            path: file.path,
            content,
            htmlUrl: githubFileUrl(repo.fullName, repo.defaultBranch as string, file.path),
          };
        }))).filter((file): file is NonNullable<typeof file> => file !== null);
        if (indexedFiles.length > 0) {
          await indexer.indexGitHubFiles(indexedFiles);
          repositoryFiles += indexedFiles.length;
          for (const file of indexedFiles) {
            if (isManifestPath(file.path)) {
              manifestFiles.push({ path: file.path, content: file.content });
            }
          }
        }
      }
    }

    for (const contributor of await reader.listContributors(owner, name)) {
      if (!contributor.login || contributor.contributions <= 0) continue;
      if (persist && repositoryId !== null) {
        await upsertContributorRow(persist.db, repositoryId, {
          login: contributor.login,
          contributions: contributor.contributions,
          htmlUrl: contributor.htmlUrl,
        });
      }
      await indexer.indexGitHubContributor({
        repositoryFullName: repo.fullName,
        login: contributor.login,
        contributions: contributor.contributions,
        sourceUrl: `https://github.com/${repo.fullName}/graphs/contributors`,
      });
      contributors += 1;
    }

    for (const pullRequest of await reader.listPullRequests(owner, name)) {
      if (persist && repositoryId !== null) {
        await upsertPullRequestRow(persist.db, repositoryId, {
          githubId: pullRequest.id,
          number: pullRequest.number,
          title: pullRequest.title,
          body: pullRequest.body,
          state: pullRequest.state,
          authorLogin: pullRequest.author,
          htmlUrl: pullRequest.htmlUrl,
          createdAt: pullRequest.createdAt,
          updatedAt: pullRequest.updatedAt,
          mergedAt: pullRequest.mergedAt,
        });
      }
      await indexer.indexGitHubPullRequest({
        repositoryFullName: repo.fullName,
        number: pullRequest.number,
        title: pullRequest.title,
        body: pullRequest.body,
        state: pullRequest.state,
        htmlUrl: pullRequest.htmlUrl,
        mergedAt: pullRequest.mergedAt,
      });
      pullRequests += 1;
    }

    for (const commit of await reader.listCommits(owner, name)) {
      if (persist && repositoryId !== null) {
        await upsertCommitRow(persist.db, repositoryId, {
          sha: commit.sha,
          message: commit.message,
          authorName: commit.author,
          htmlUrl: commit.htmlUrl,
          committedAt: commit.date,
        });
      }
      await indexer.indexGitHubCommit({
        repositoryFullName: repo.fullName,
        sha: commit.sha,
        message: commit.message,
        htmlUrl: commit.htmlUrl,
        date: commit.date,
      });
      commits += 1;
    }

    if (persist && repositoryId !== null) {
      const languages = reader.listLanguages
        ? await reader.listLanguages(owner, name)
        : {};
      await upsertRepositoryStatsRow(persist.db, repositoryId, {
        description: repo.description,
        defaultBranch: repo.defaultBranch,
        techStack: parseTechStack(manifestFiles),
        languages,
      });
    }
  }

  return { repositories: repos.length, readmes, repositoryFiles, contributors, pullRequests, commits };
}
