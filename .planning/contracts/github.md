# GitHub Integration Contract

**Contract:** #4 — GitHub access and source indexing
**Owner:** Khushi
**Status:** Draft for review as part of the P2 indexing fix; updated 2026-12-29 with deployed-host status
**Applies to:** K1, L1, P2, L3, and GitHub-backed search
**Current deployment note (2026-12-29):** GitHub indexing code and migrations are in place and existing GitHub chunks (~8,433) remain in Neon. GitHub credentials are **configured on the HeavenCloud host** using the read-only fine-grained PAT (`GITHUB_AUTH_MODE=pat`), so scheduled host GitHub indexing no longer fails with missing-credentials errors. GitHub App install/live verification and a full public-corpus reindex remain pending.

## Authentication

- Preferred production credential: the Ajiet-DevNation-owned, read-only GitHub App.
- App ID and installation ID are configuration values; the PEM private key is a
  secret and must be supplied through a protected key file or deployment secret.
- `@octokit/app` issues and refreshes installation tokens. The repository reader
  obtains a current bearer token through an async provider, not a cached static
  token string.
- A read-only fine-grained PAT remains a temporary fallback. `GITHUB_AUTH_MODE`
  selects `app`, `pat`, or `auto`; missing or invalid credentials fail closed.
- The GitHub App's Client ID is for user OAuth and is not needed for
  server-to-server installation-token authentication.

## Permission and repository boundary

- Required repository permissions: Contents, Issues, and Pull requests —
  **Read-only**; Metadata is read-only as required by GitHub.
- The installation is configured for selected repositories; GitHub also makes
  public repositories available read-only. Pluto indexes **public repositories
  only**, with both `type=public` API discovery and a `private === false` check.
- Private repositories must never be indexed, even if credentials later gain
  access to them.
- Webhooks are disabled for v1. PR notification behavior is polling-based.

## Indexed GitHub content

P2's manual reindex discovers all public organization repositories with
pagination, then indexes paginated issues, pull requests, commits, contributor
identities/counts, each repository's README, and eligible text/source files
from its default branch.
File exclusions and size limits are defined in `.planning/contracts/search.md`
and `src/search/github-sources.ts`. The command fails visibly on missing
credentials, API errors, or truncated repository trees rather than claiming a
complete index.

All GitHub source requests are GET-only. GitHub App installation-token creation
is authentication, not a write to a repository. The PAT remains available until
the App path passes live verification.

## Interaction with other sources

GitHub indexing writes only GitHub data (`repositories`, `issues`, and
`search_chunks` rows with `source_type = 'github'`). Non-GitHub sources in
`search_chunks` — Discord, legacy meeting transcripts, and the live single-board
Miro ingestion (11 frame documents) — are separate and must not be pruned,
modified, or replaced by GitHub reindexing. Miro uses the same `search_chunks`
table, not a separate RAG/vector system.
