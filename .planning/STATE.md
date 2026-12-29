# Pluto — Project State

## Project Reference
See: .planning/PROJECT.md (updated 2026-12-27 with the current status)

**Core value:** Make community information easier to find, understand, and manage — with answers based only on actual project records (GitHub, Discord, Miro), always cited to their original source, and never generated from unsupported general knowledge.

**Current focus:** v1 is deployed and operating on **HeavenCloud Free** (`[hvnclld]pluto`, Node.js 22, Ashburn; 356 MB RAM / 20% CPU / 715 MB disk, weekly manual renewal). See **Current Status (2026-12-27)** below for the live architecture and remaining items.

### Current Status (2026-12-27)

- **Deployment:** HeavenCloud Free Node.js 22 container `[hvnclld]pluto`; bot is online and live Discord tests passed for `/help`, `/upcoming meetings`, `/upcoming events`, `/event add`, `/ask`, and `/event cancel`/`/digest` where exercised. Free hosting requires `!server renew` every 7 days or the server is suspended/deleted.
- **Miro indexing:** implemented and live-synced on the approved read-only board `uXjVEBI9cmg=` (`https://miro.com/app/board/uXjVEBI9cmg=/?share_link_id=829488504117`). Current board sync: 873 items, 0 connectors, **11 searchable frame documents**; sticky notes/frames are grouped by frame, handwritten ink is skipped. `npm run index:miro` and the 6-hour background refresh use the single configured board.
- **Search/data:** Neon PostgreSQL `search_chunks` currently holds approximately 11 Miro frame documents, 77 Discord chunks, and 8,433 GitHub chunks. Miro citations use the visitor share URL.
- **`/ask`:** deterministic SQL/GitHub facts plus hybrid retrieval. Embeddings remain `qwen3-embedding:0.6b` (768 dimensions) via `OLLAMA_BASE_URL`; answer generation uses Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` when `ANSWER_PROVIDER=cloudflare`. Local `qwen3:4b` remains the Ollama fallback/local default. All generated/fallback `/ask` replies use clean bullet formatting; Miro fallback notes render as bold frame headings + bullet notes.
- **Current live dependency:** Ollama embeddings are still served by local Ollama through a temporary Cloudflare tunnel/proxy on the laptop (`OLLAMA_BASE_URL` points to that tunnel). Moving embeddings to an always-on VPS is pending; closing the laptop breaks `/ask` retrieval embeddings and Miro refresh.
- **`/digest`:** deterministic output now shows GitHub issues created, upcoming meetings/events, and recent GitHub issues. Discord-message/`#decisions` activity lines and the old pull-request/commit footer were removed from the reply.
- **GitHub:** existing GitHub indexed chunks (~8,433) remain in Neon. GitHub credentials are configured on HeavenCloud using the read-only fine-grained PAT (`GITHUB_AUTH_MODE=pat`), so scheduled GitHub indexing no longer fails with missing-credentials errors. GitHub App live verification and a full public-corpus reindex remain pending.
- **Tests/build:** **382 tests pass**, build clean.
- **Active v1 scope:** seven capabilities: INDEX-01, INDEX-02, INDEX-03, DIGE-01, MEET-02 (Automatic Meeting Announcer), OPTO-01 and ASK-01. `/ask` is active in `#pluto`: deterministic SQL/GitHub facts answer counts, lists, issue/PR/commit/branch details, contributors, tech stack and latest merged PRs; prose uses hybrid retrieval, Ollama `qwen3-embedding:0.6b` (768 dimensions) via `OLLAMA_BASE_URL`, and Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` answer generation (`ANSWER_PROVIDER=cloudflare`), with local Ollama `qwen3:4b` fallback/default. Replies use clean bullet formatting. The `/decisions` command and transcript-based meeting pipeline (upload, transcription, summaries, action items, `/meeting actions`) are removed from active v1; `#decisions` remains in the five-channel allowlist and is indexed evidence for `/digest` and `/ask`; legacy L2 code/tables are retained.
- **L3 / meeting announcer:** implemented, integrated, deployed and test-guild verified. A real Discord message in `#meeting-plans` was detected and persisted in `meeting_events`, and its pg-boss reminder delivered to test `#pluto` with no mass mention. Late jobs skip delivery and events complete after delivery or meeting start. Migration `0008_meeting_events.sql` is recorded. Full production announcer acceptance and meeting/database contract approvals remain pending.
- **P3 / activity & events:** complete, merged and deployed. `/digest days:N`, `/upcoming meetings`, `/upcoming events`, `/event add`, `/event cancel`, and `/help` are implemented with unit/database integration coverage, migration `0009_events.sql` recorded, guild registration verified and live Discord acceptance passed. On 2026-12-27 `/digest` was simplified to omit Discord/`#decisions` activity counts and the PR/commit footer.
- **P2 / P1 / L1:** P2 `/ask` is merged, restored (PR #23, #24) and deployed; P1 is merged and live-verified (PR #9); L1 is complete; L2 is historically merged but deferred from active v1.
- **Known follow-ups:** move Ollama to an always-on VPS; verify the GitHub App auth path and run a full public-corpus reindex; rotate credentials exposed in earlier screenshots; renew weekly or move to a paid plan; implement the planned natural-language meeting parser (`25th jan`) and remove event ID/Added-by from public event records (not yet implemented); optional reranker is not hosted on HeavenCloud (RRF fallback); contract approvals pending.

## Team
- Project Lead: Khushi
- Bot Development: Pragathi, Likhith
- UI & Showcase: Two additional members — joining after the bot is completed (status: pending)

## Technical Stack (hosted on HeavenCloud Free)
- Backend: TypeScript, Node.js 22, Express.js, Discord.js v14
- Database: Neon PostgreSQL (pgvector, tsvector, Drizzle ORM)
- Job Queue: pg-boss
- GitHub Integration: Read-only GitHub App via Octokit App auth (code in place; App live verification/full reindex pending); host uses the configured read-only fine-grained PAT (`GITHUB_AUTH_MODE=pat`)
- Miro Integration: Read-only Miro REST v2, GET only, `boards:read`; approved board `uXjVEBI9cmg=`; typed board content/frames/sticky notes are live-indexed (11 frame documents), connectors supported but none currently on the board; hand-drawn ink is not readable text. MCP and OCR are dropped.
- AI & Embeddings: Ollama `qwen3-embedding:0.6b` (768-dim) for `/ask` and Miro embeddings (currently reached via a temporary local tunnel); Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` for `/ask` answer generation when `ANSWER_PROVIDER=cloudflare`; local Ollama `qwen3:4b` remains the local fallback/default; optional `infinity_emb` Qwen3 reranker with RRF fallback. Cloudflare Workers AI `bge-base-en-v1.5` remains for legacy indexing paths; Whisper code is retained for legacy L2, not an active v1 workflow
- Audio Storage: None in v1. The legacy L2 upload path discards audio after transcription; no active upload workflow
- Meeting Announcer: deterministic date/time parsing in `Asia/Kolkata`; durable reminders through pg-boss

## Read-Only Boundary
- No writes to GitHub repositories
- No writes/edits to Discord history
- No indexing of private repositories or channels
- No unsupported general knowledge in answers
- Posting new Discord messages (answers, notifications, digests) is permitted

## Progress
| Phase | Status | Requirements | Progress |
|-------|--------|--------------|----------|
| Phase 1: Foundation & GitHub & Miro Indexing | ◐ Partial (GitHub code in place with read-only PAT configured on HeavenCloud; App auth live check and full reindex pending; Miro implemented and live-indexed on approved board `uXjVEBI9cmg=`) | INDEX-01, INDEX-03 | 7/8 |
| Phase 2: Discord Indexing & Opt-Out | ✅ Complete (P1 merged and live-verified) | INDEX-02, OPTO-01 | 4/4 |
| Phase 3: /ask Q&A with Citations | ✅ Restored, merged and deployed (`/ask` active in `#pluto`; deterministic facts + Qwen3 embeddings + Cloudflare Workers AI answer generation; 382 tests pass) | ASK-01 | 8/8 |
| Phase 4: Project Activity & Event Awareness | ✅ Complete and merged (implementation, tests and live Discord acceptance; `/digest` output simplified 2026-12-27) | DIGE-01 | 12/12 implemented and live-verified; cancellation and approved additions included |
| Phase 5: Automatic Meeting Announcer | ◐ Implemented, integrated, test-guild verified and deployed | MEET-02 | Shared startup/worker wiring complete; migration 0008 recorded; 382 tests pass (0 fail, 0 skip); typecheck/build pass; real Discord test-guild message detected and reminder delivered by pg-boss; late jobs skip delivery and events complete. Production acceptance and contract approvals pending. |
| Phase 6: Hardening & v1 Release | ◐ Partial (deployed on HeavenCloud Free; live command smoke tests passed and host GitHub PAT configured; always-on Ollama/embeddings, credential rotation, weekly renewal, App verification/full reindex and contract approvals still pending) | All active v1 (7) | 3/6 |

**Deferred / not active v1 phases:** transcript upload and ingestion (INDEX-04), transcript summaries/action items/`/meeting actions` (MEET-01), and the `/decisions` command (DECI-01). L2's upload code remains in the repository but is not in the v1 critical path.

## `/ask` Retrieval Audit (2026-11-16)

> Historical note (2026-11-18; superseded 2026-12-09): the `/ask` command and
> answer/retrieval engine were briefly removed from active v1 and restored on
> 2026-12-09. This audit is retained as project history; the chunk schema and
> indexing pipeline remain active.

Branch: `feature/phase-2-retrieval` (no commits, no merges, no pushes made).

### Confirmed problems

1. **IVFFlat was effectively missing most of the corpus.** The live index was
   created with no explicit `lists` option, and `ivfflat.probes` was left at the
   PostgreSQL default `1`. Against exact sequential-scan ground truth, Recall@5
   was **0.311** and Recall@10 **0.322** on the 18 curated questions. A 60-vector
   sample scored 0.517 / 0.440. Repository-scoped queries returned zero rows for
   2 of 14 questions because the filter is applied after the approximate scan.
2. **Full-text search was dead for real questions.** `plainto_tsquery` ANDs every
   term. Repository qualifiers tokenise into `ajiet-devn & ajiet & devnat &
   /pluto`, which no chunk satisfies. It returned zero rows for 15/18 curated
   questions and every repository-scoped question.
3. **Repository scope parsing kept sentence punctuation.** `Ajiet-DevNation/
   pluto.` became a repository name, so the scoped query searched a non-existent
   repository.
4. **No exact lookup for issue/PR numbers.** "What does pull request #12
   change?" relied on similarity search and returned no evidence even though the
   PR was indexed.
5. **Lexical scoring admitted one common word.** Any non-zero `ts_rank_cd`
   received at least 0.4, so a chunk matching only "capital" or "notifications"
   could become evidence.
6. **No duplicate-content removal.** Identical files from several repositories
   could consume the answer context.
7. **Visible URL leak.** The model repeated a health-check URL from the README;
   the answer-only contract says no URLs.
8. **Unsupported facts slipped through.** The model invented "TypeScript 4" and
   "an educated guess"; the post-checks only normalised explicit no-evidence
   phrasing.
9. **Contributor fallback could guess.** With no indexed contributor rows, the
   request fell through to top-N retrieval and the model named the org owner.
10. **Corpus gaps.** `dn-orbit` has no indexed README or `package.json`; `pluto`
    has no `package.json`; `pluto` contributor rows are absent. All 7,880 rows
    have `content_hash = NULL`.

### Fixes

- `src/search/postgres.ts`: run vector search in a transaction and set
  `ivfflat.probes` with `set_config(..., true)`; default `IVFFLAT_PROBES=100`;
  **do not force `enable_seqscan=off`**; add exact `findBySourceIds`; rebuild the FTS SQL
  around strict/broad tsqueries and IDF-weighted coverage with zero-DF terms
  excluded from the denominator.
- `src/search/query.ts` (new): stopword/repository/organization cleanup, safe
  term expansion, issue/PR/commit reference parsing, duplicate-content removal.
- `src/search/retrieval.ts`: exact source lookup for named issues/PRs (and no
  evidence when absent), **filter before content dedupe**, so a blocked
  high-scoring duplicate cannot discard the allowed copy.
- `src/search/relevance.ts`: FTS calibration now uses IDF-weighted coverage and
  caps broad-only single terms below the gate.
- `src/search/ask.ts`: trailing-punctuation and multi-repository scope fixes,
  URL stripping with dangling-prose cleanup, richer evidence labels, conflict/
  uncertainty prompt rules, repository-list and multi-repository retrieval,
  speculative/version guards (major-only version support), on-demand contributor
  detection for "who has contributed", display-source selection, comparison
  purpose filtering, prompt-leakage cleanup, and mixed-answer cleanup.
- `src/search/cloudflare.ts`: system prompt now forbids URLs, citation markers,
  guesses and speculation, and requires the standard no-evidence reply.
- `src/search/runtime.ts`: pass probes and organization name to the store;
  resolve every named repository scope.
- `tests/eval/questions.json`, `scripts/eval-ask.ts`,
  `scripts/eval-retrieval.ts`: add `must_include_all`, `uncertainty`,
  `expect_structured_contributors`, `required_source_any`; remove the
  `contributor-dn-orbit` and `dependency-pluto-typescript` false passes; keep
  the stale-evidence test as an explicit uncertainty case.
- `.env.example`: document `IVFFLAT_PROBES=100`.

### Remediation round (post-review, 2026-11-16)

The independent review confirmed additional defects, now fixed:

1. Dedupe ran before blocked-channel/opt-out filtering, so a blocked
   high-scoring duplicate could discard the allowed copy. Filtering now runs
   first; regression test added.
2. Version validation rejected valid major claims (`Next.js 16` vs `16.4.2`)
   and missed unnamed claims (`The version is 9`). It now compares major
   components and checks unnamed claims; regression tests cover all named cases.
3. Contributor detection missed “who has contributed”; it now uses the
   structured index and returns no evidence when rows are absent.
4. Evaluation expectations allowed false passes (`TypeScript 4` passed the
   `typescript`-only check; empty contributor expectations passed any answer).
   Added `must_include_all`, `uncertainty`, `expect_structured_contributors`
   and `required_source_any`; no expectation was weakened. The stale-evidence
   entry now uses the explicit `uncertainty` expectation (standard no-evidence
   or disclosed uncertainty), preserving the conflict/uncertainty test instead
   of silently accepting any answer.
5. `enable_seqscan=off` was removed. It did not force IVFFlat for scoped
   queries, and forcing an index can become approximate after a rebuild.
6. Zero-document-frequency terms no longer inflate the IDF denominator.
7. Guards no longer suppress grounded negative/partial answers or “I cannot
   speculate”, and no longer strip code arrays like `[1, 2]`. A mixed
   partial/no-evidence answer is cleaned without discarding the supported part.
8. Explicit multi-repository questions now retrieve from every named scope and
   tell the model when a scope has no evidence. The six-source cap was raised
   dynamically (hard cap 12) so a seven-repository comparison includes all
   seven; beyond 12, omitted repos are disclosed in the prompt.
9. Evaluation uncertainty is now semantic: a confident current-version claim
   that merely mentions commit history fails; explicit uncertainty or a
   historical-vs-current distinction passes.
10. Version expectations are version-aware: TypeScript 7 and 7.0.2 satisfy
    major 7; TypeScript 4 and “TypeScript 4, not 7” do not.

### Measurements (real local database, 7,880 chunks)

| Metric | Before | After |
|--------|--------|-------|
| ANN Recall@5, 18 curated questions | 0.311 | 1.000 |
| ANN Recall@10, 18 curated questions | 0.322 | 1.000 |
| ANN Recall@5, 20-vector sample (after planner-choice change) | 0.517 (60-sample baseline) | 1.000 |
| ANN Recall@10, 20-vector sample (after planner-choice change) | 0.440 (60-sample baseline) | 1.000 |
| Scoped zero-result rate | 2/14 (starvation) | 2/19, both deliberate (unknown issue, private repo) |
| FTS plainto zero-hit | 15/18 | n/a (replaced) |
| Verified `/ask` eval gate | n/a | 9/9 |
| Whole eval set (23 entries) | 11/18 on old 18-entry set | 18/23 on the last evaluation-integrity run; verified gate 9/9; failures are four corpus gaps plus one model-variance no-evidence case |

Exact vs approximate, probe sweep, latency, and source-hit methodology were in the removed `/ask` evaluation contract (retained in Git history only). Approximate retrieval reached exact-set recall at probes=100; no index was rebuilt.

### `/ask` follow-up improvements (2026-11-16)

Four targeted changes were implemented on `feature/phase-2-retrieval` without
schema, indexing, Discord-gateway, command-registration, environment, or GitHub
permission changes:

1. **On-demand contributor lookup.** `src/search/runtime.ts` builds a read-only
   `GitHubReader` lazily on the first contributor question and calls the existing
   `listContributors()` endpoint. Anonymous entries become an anonymous
   contribution count. Missing `owner/repo` asks for clarification; 404,
   rate-limit, empty, and network failures return honest messages and never fall
   back to commits, PRs, or guesses. Ordinary questions do not call GitHub.
2. **One visible source.** `AskService` now returns `displaySources` while
   keeping full internal `sources`/`chunks`. `src/ask/command.ts` appends one
   supporting source by default, the exact PR/issue for direct questions,
   README/docs for general questions, and one per represented repository for
   comparisons. This supersedes the 2026-11-14 answer-only product decision.
3. **Prompt-leakage cleanup.** Shared prompt text lives in
   `src/search/prompt.ts`; `stripInternalPromptLeakage()` removes echoed ask and
   system instructions before guards run. Regression tests cover the observed
   `The evidence was retrieved for this question` leak and system-prompt text.
4. **Comparison honesty.** Purpose questions use only authoritative current
   README/documentation evidence. Comparisons retrieve every named repository as
   before, but disclose repositories that have only historical commit/PR
   evidence and forbid inferring overall purpose from those snippets.

Files changed: `src/search/ask.ts`, `src/search/runtime.ts`,
`src/search/cloudflare.ts`, `src/search/contributors.ts` (new),
`src/search/prompt.ts` (new), `src/ask/command.ts`,
`tests/search/ask.test.ts`, `tests/ask/command.test.ts`,
`.planning/contracts/search.md`, `.planning/contracts/evaluation.md`,
`.planning/REQUIREMENTS.md`, `.planning/STATE.md`.

### Pre-smoke hardening (2026-11-16)

Three residual issues were addressed before live smoke testing:

1. **Discord length.** `formatAskReply()` keeps answer plus footer within the
   2,000-character limit. It truncates the answer at a safe word/code-point
   boundary with a visible `[truncated]` marker while preserving the source
   link; if the source block cannot fit, it preserves the answer and says the
   link was omitted instead of emitting a broken URL.
2. **GitHub 403 distinction.** `GitHubReadError` now records `rateLimited`,
   classified from `x-ratelimit-remaining`, `retry-after`, GitHub's error
   message, and status 429. Contributor lookup maps non-rate-limit 403s to an
   honest access-denied message instead of claiming rate limiting. Retry policy
   and GitHub permissions are unchanged.
3. **Contributor cache disclosure.** Contributor answers use the existing answer
   cache (default 15 minutes) and now state that GitHub contributor data may be
   reused for identical questions and can lag recent changes. The note is only
   added when answer caching is enabled.

Files changed in this hardening pass: `src/ask/command.ts`,
`src/github/reader.ts`, `src/search/ask.ts`, `src/search/contributors.ts`,
`src/search/runtime.ts`, `tests/ask/command.test.ts`,
`tests/github/reader.test.ts`, `tests/search/ask.test.ts`,
`.planning/contracts/search.md`, `.planning/STATE.md`.

### Validation

- `npm test`: **273 pass, 0 fail** (267 before the pre-smoke hardening pass).
- `npm run build`: clean.
- `git diff --check`: clean.
- `npm run eval:retrieval -- --samples=20`: questions ANN Recall@5 1.000,
  Recall@10 1.000; sample 1.000 / 1.000 after letting the planner choose exact
  scans; expected-source hit rate 0.867 (13/15); required README-source hit 0
  for the missing `dn-orbit` README; zero-result rate 2/23, both deliberate
  (unknown issue and private repo).
- Live answer evaluation: last run 18/23, verified gate 9/9. Unverified failures
  are four corpus gaps plus one model-variance no-evidence on
  `readme-pluto-purpose`; `dependency-pluto-typescript` no longer false-passes
  on historical `typescript@7`, and `contributor-dn-orbit` no longer false-passes
  through commit/PR retrieval.

### Still requires manual approval

- Full GitHub App-backed reindex (writes `search_chunks`, spends embedding
  quota). This is required to index the missing README/package files.
- One-time `content_hash` backfill (production data write); SQL is prepared in
  `contracts/database.md`. Without it, the next reindex re-embeds all 7,880
  chunks.
- Any IVFFlat index rebuild. No rebuild was performed; runtime probes are the
  fix. If a rebuild is approved, use `CREATE INDEX CONCURRENTLY` outside a
  transaction and re-run `npm run eval:retrieval`.

### Remaining limitations

- The corpus is incomplete for several evaluated questions. Missing indexed
  contributor rows no longer block `/ask` contributor questions, which use the
  on-demand GitHub API instead.
- Non-version unsupported factual statements can still pass; the post-generation
  checks are heuristics, not a full entailment verifier.
- Answer quality is model-dependent; the eval set is small and the live model is
  nondeterministic.
- No reranking or cross-encoder; no BGE-M3 migration (explicitly out of Phase 2).
- FTS uses the `english` configuration; non-English meeting content is handled
  by vector search only.

## P3 Activity & Event Awareness (2026-11-18)

Branch `feat/p3-activity-events`. No commits, pushes or merges were made.

Implemented modules:

- `src/digest/**` — on-demand deterministic `/digest` with a 1–30 day rolling
  window (default 7), GitHub issue counts/links, indexed Discord message counts,
  a `#decisions` subset, and upcoming meeting/event counts. Pull requests and
  commits are explicitly not reported because reliable occurrence dates are not
  stored.
- `src/upcoming/**` — `/upcoming meetings` (confirmed future `meeting_events`)
  and `/upcoming events` (scheduled future or ongoing `events`).
- `src/events/**` — `events` Drizzle schema and repository, strict
  `YYYY-MM-DD` plus 12-hour/24-hour time validation in Asia/Kolkata, 12-hour IST
  display, every-member `/event add`, `/event cancel` (creator or Manage
  Events), ephemeral confirmations, one public `#events` record/notice with
  `allowedMentions.parse = []`, and keep-the-row behaviour when a public post
  fails.
- `src/help/**` — guild-scoped `/help` listing the five active commands with examples.
- `drizzle/migrations/0009_events.sql` — manual event table, status/timezone/
  end-after-start checks and the `(guild_id, start_at)` index.

Shared integration (minimal, single-registry rule preserved):

- `src/discord/commands.ts` registers `/digest`, `/upcoming`, `/event`, `/help`
  alongside `/optout` and `/ask` in `#pluto`; no global application commands.
- `src/discord/bot.ts` routes the four new interactions, validates `#events`
  access at startup, and sends the public event record with mass mentions
  disabled.
- `src/discord/policy.ts` reads `events_channel_id` and refuses to index it.
- `src/cmd/pluto/index.ts` composes the P3 services from the shared database
  handle; P3 adds no worker or scheduler.

Validation performed locally:

- Historical P3 validation (2026-11-18): **318 pass, 0 fail, 0 skip** at that time; current full suite is **382 tests pass** after `/ask` restoration and later changes.
- `npm run build`: clean.
- `npm run migrate`: applied `0009_events.sql` and recorded it in
  `schema_migrations` on the dev database.
- Real-database checks: `events` migration applies, the event repository
  round-trips, upcoming meeting/event queries filter correctly, and the digest
  issue query counts only in-window rows.
- A read-only dry run of the digest and upcoming services against the dev
  database produced the expected empty-period output.
- A full `/event add` handler run against the dev database saved one temporary
  event, produced the ephemeral confirmation and public record, appeared in
  `/upcoming events`, and was cleaned up afterwards.

Verification completed:

- `/digest`, `/upcoming`, `/event add`, `/event cancel`, `/help`, public replies, and the approved 12-hour input/display are live-verified in the guild.
- `#events` remains outside the five-channel allowlist and has zero `search_chunks` rows.
- `/ask` is active and deployed, registered only in `#pluto`; its command, answer runtime, retrieval modules and tests are active. Deterministic facts answer counts, lists, issues, PRs, commits, branches, contributors and tech stack from SQL/GitHub; prose uses hybrid retrieval, Ollama Qwen3 embeddings via `OLLAMA_BASE_URL`, and Cloudflare Workers AI answer generation on the host (`ANSWER_PROVIDER=cloudflare`).
- Known interaction: L3 marks a meeting `completed` after its one-hour reminder
  is delivered, so `/upcoming meetings` stops listing it in that final hour. This
  follows the P3 contract's `confirmed`-only wording; changing it needs a
  contract decision.

## Package Status

| Package | Owner | Status | Notes |
|---------|-------|--------|-------|
| K1 | Khushi | ✅ Merged (PR #1, #2) | Scaffold, Node 22, backend. PAT read access was verified. GitHub App is now installed; App auth code/live verification is still pending. |
| K2 | Khushi | ✅ Code merged (PR #3, #7); Miro live-verified (2026-12-27) | Read-only guards, citations, evidence gate, and tests are merged. Miro REST token and approved board `uXjVEBI9cmg=` are configured; read-only GET sync is live (873 items, 11 searchable frame documents). |
| K3 | Khushi | ◐ Partial — deployed on HeavenCloud Free; live command smoke tests passed and host GitHub PAT configured; pending always-on Ollama VPS, GitHub App verification/full reindex, credential rotation, weekly renewal and contract approvals | Depends on K2, P3, L3. |
| L1 | Likhith | ✅ Complete (PR #4 + #8, migration fix #12) | Neon/Drizzle, pg-boss, public issue indexing, scheduled worker, idempotent migrations, tests, `vector(768)`/`tsvector` migration. Latest `main` tests/build pass. |
| L2 | Likhith | ✅ Merged historically (PR #11, #12); ⏸ **deferred from active v1** | Upload endpoint, Whisper transcription, `meeting_transcripts` storage and transcript chunk indexing exist in the repository. No new upload/transcription user workflow is active in v1. The code and tables must not be deleted; L2 is not a prerequisite for L3 or P3. |
| L3 | Likhith (feature implementation); Khushi (shared integration) | ◐ Implemented, integrated, deployed & test-guild verified | **Automatic Meeting Announcer, MVP.** Detects real @everyone/@here mentions plus meeting language in configured #meeting-plans; deterministic Asia/Kolkata parsing anchored to message createdAt; persists valid events; schedules durable pg-boss reminders; registers worker and runs startup reconciliation. Late jobs are skipped; delivered or started meetings are marked completed. Integration wired through `src/cmd/pluto/index.ts` and `src/jobs/worker.ts`; safe listener error boundary and shutdown. Migration `0008_meeting_events.sql` is recorded in the dev DB. 382 tests pass, 0 fail, 0 skip; typecheck/build pass. A real Discord test-guild message was detected, persisted, and delivered to test #pluto by pg-boss; the sent message had no mass mention. No `/meeting` slash command, confirmation, cancel, or reschedule controls in MVP. Remaining: full production announcer acceptance and Khushi approval of meeting/database contracts; planned natural-language parser/public-event cleanup not implemented. |
| P1 | Pragathi | ✅ Merged and live-verified (PR #9) | Discord allowlist intake, startup backfill, bot-author exclusion, guild-scoped `/optout`; live verification passed. |
| P2 | Pragathi / Khushi takeover fix | ✅ Merged, restored and deployed (PR #10 `298e557`, PR #14 `2ff2871`, PR #23 `67f1efc`, PR #24 `303e9f7`) | `/ask` implementation and retrieval audit were merged, briefly removed on 2026-11-18, and restored on 2026-12-09. The command, answer runtime, retrieval modules, fact store and ask-specific tests are active; deterministic facts answer counts, lists, issue/PR/commit/branch details, contributors and tech stack from SQL/GitHub. Prose retrieval uses `qwen3-embedding:0.6b` (768) through `OLLAMA_BASE_URL` and Cloudflare Workers AI `llama-4-scout` answer generation (`ANSWER_PROVIDER=cloudflare`). Replies use clean bullet formatting; 382 tests pass. |
| P3 | Pragathi | ✅ Complete and merged (implementation, tests and live acceptance) | **On-demand activity and event awareness.** `/digest days:N` returns a deterministic 1–30 day snapshot (default 7). As of 2026-12-27 the reply reports only GitHub issues created, upcoming meetings/events, and recent GitHub issues; Discord-message/`#decisions` activity lines and the PR/commit footer were removed. `/upcoming meetings` reads confirmed future `meeting_events`; `/upcoming events` lists scheduled future/ongoing events with IDs; `/event add` and `/event cancel` are available to every member with creator/Manage Events cancellation; `/help` lists commands. Migration `0009_events.sql` is recorded; commands are registered through the single guild registry. 382 tests pass; build/typecheck pass; live Discord acceptance passed. ASK-01 and `/ask` are restored and registered in `#pluto`. |

### Credentials inventory

Values are never recorded here — only existence, owner, scope and expiry.

| Credential | Status | Owner | Scope | Expiry |
|------------|--------|-------|-------|--------|
| Discord bot token | ✅ Active | Khushi | Bot, Message Content Intent | — |
| GitHub App | ✅ Created and installed; auth code/verification pending (not used on host yet) | Khushi | Ajiet-DevNation installation, read-only repo permissions; public repos | — |
| GitHub PAT (interim) | ✅ Active on HeavenCloud (`GITHUB_AUTH_MODE=pat`) | Khushi | Fine-grained, public repos, read-only | Expires 2027-02-11 |
| Neon `DATABASE_URL` | ✅ Active | Likhith | Dev database, pgvector | — |
| Miro access token | ✅ Active (live-verified 2026-12-27) | Khushi | Board read (`boards:read`), single approved board `uXjVEBI9cmg=` | — |
| Ollama local endpoint | ✅ Active via temporary Cloudflare tunnel | Khushi | `qwen3-embedding:0.6b` (768) and `qwen3:4b` local fallback | Tunnel is temporary; VPS pending |
| Cloudflare Workers AI | ✅ Active | Khushi | Workers AI: Read (account-wide); `@cf/meta/llama-4-scout-17b-16e-instruct` answer generation on host; legacy bge-base-en-v1.5, llama-3.1-8b-instruct, whisper-large-v3-turbo | Token has no TTL — roll quarterly; exposed screenshot credentials need rotation |
| Cloudflare R2 | ⛔ Not used in v1 | — | Legacy L2 transcript-only flow; no audio persistence | — |

## Discord Channel Policy

| Role | Channel | ID |
|------|---------|-----|
| Bot output + commands | `#pluto` | `1570721649538502686` |
| Manual event log (not indexed) | `#events` | `1572348309509644289` |
| Indexed | `#project-stack` | `1423323863093088407` |
| Indexed | `#resources` | `1422593926367547487` |
| Indexed | `#announcements` | `1422593926367547486` |
| Indexed | `#meeting-plans` (created 2026-11-14, under Projects) | `1570872485933752502` |
| Indexed | `#decisions` (created 2026-11-15, Information) | `1571564343995277492` |
| Excluded | `#pluto`, `#pluto-bot`, `#general` (text + media), `#off-topic`, `#assets`, `#welcome-and-rules`, `#takoyaki`, voice channels | — |
| Not in policy | `#core-general`, `#code-wars`, `#event-ideation`, `#core-secrets`, `#dn-orbit-website`, `#server-hub`, `#bumblebee` — the bot can see them, but they are **not** indexed | — |

**Indexing is allowlist-only.** Index exactly the 5 channels in `config.json → discord.indexed_channels`. Never infer from `excluded_channels`: that list is documentation and is not exhaustive. Verified against the live channel list on 2026-11-16 — the bot sees 29 channels, 5 of which are indexed.

`#pluto` is never indexed: the bot must not cite its own answers.

## Fresh-Session Workflow
At the start of each development session:

1. Read `.planning/PROJECT.md` for core value, constraints, and key decisions.
2. Read `.planning/STATE.md` for current focus, phase status, and team context.
3. Read `.planning/ROADMAP.md` for the active phase's goal, success criteria, and requirements.
4. Read `.planning/REQUIREMENTS.md` for the acceptance criteria of requirements in the active phase.
5. Confirm the active phase and next task before writing code.
6. After completing a task, update `STATE.md` progress and mark requirements complete when verified.

## Repository-Based Handoff Requirements
- All planning documents (`.planning/`) live in this repository and are the source of truth.
- Each phase's work must be committed to this repository before handoff.
- `STATE.md` must be updated at the end of each session to reflect current phase, completed requirements, and pending items.
- The next session resumes by reading `PROJECT.md`, `STATE.md`, `ROADMAP.md`, and `REQUIREMENTS.md` — no out-of-band context required.
- Cross-session handoff is complete when: (a) code is committed, (b) `STATE.md` is updated, (c) acceptance criteria for completed requirements are verified and marked.
- Pending/unresolved decisions are marked `"pending"` in `PROJECT.md` Key Decisions and `config.json`, and are not assumed resolved across sessions.

## Unresolved / Pending Items
- **L3 full production announcer acceptance — pending.** A real Discord test-guild message and reminder were verified and the bot is deployed on HeavenCloud Free; full production announcer lifecycle acceptance and contract approvals remain pending.
- **P3 live Discord acceptance — complete.** `/digest`, `/upcoming meetings`, `/upcoming events`, `/event add`, `/event cancel`, `/help`, public replies, and 12-hour display were live-verified in the guild; command registration and `0009_events` are verified. `/digest` output simplified 2026-12-27.
- **ASK-01 / `/ask` — active and deployed (restored 2026-12-09).** The slash command, `src/ask` handler, answer runtime, retrieval modules and ask-specific tests are active and merged to `main`. Answers use deterministic SQL/GitHub facts, Ollama `qwen3-embedding:0.6b` embeddings via `OLLAMA_BASE_URL`, and Cloudflare Workers AI `llama-4-scout` generation on the deployed host (`ANSWER_PROVIDER=cloudflare`). `#decisions` remains indexed evidence for `/digest` and `/ask`.
- **P3 — complete, merged and deployed.** Branch `feat/p3-activity-events`; implementation, 382 tests, live acceptance and `0009_events` are verified.
- **P3 every-member `/event add` — approved.** Khushi approved open event creation on 2026-11-18; the old Manage Events gate is removed. Any member can create an event and post a public `#events` record.
- **P3 `/event cancel` — approved, implemented and live-verified.** Khushi approved cancellation on 2026-11-18. Creators can cancel their own events; Manage Events can cancel any event. Cancellation sets `status = 'cancelled'`, posts one public notice, never edits/deletes the original record, and does not remove the row.
- **P3 12-hour time format — approved.** Khushi approved the 12-hour input/display change on 2026-11-18. 12-hour display is implemented across digest/upcoming/event output, and `/event add` accepts both 12-hour and 24-hour input. `contracts/discord.md` §8.3 records the approved behavior.
- **P3 public replies — approved.** Khushi approved public replies for `/digest`, `/upcoming`, and `/help` on 2026-11-18; implementation is complete. `/optout`, the `/event add`/`/event cancel` confirmations, and wrong-guild/error messages remain ephemeral.
- P2 full-corpus live reindex using the GitHub App; verify all public repos are enumerated and private repos/files remain excluded
- `content_hash` backfill for the 7,880 pre-migration rows (production write; SQL prepared in `contracts/database.md`)
- IVFFlat index rebuild — not required for the runtime fix; any rebuild needs manual approval and `CREATE INDEX CONCURRENTLY` outside a transaction
- GitHub App live read-only verification and full public-corpus reindex — pending. The read-only fine-grained PAT is configured on HeavenCloud (`GITHUB_AUTH_MODE=pat`), so host GitHub indexing no longer fails with missing-credentials errors; ~8,433 existing GitHub chunks remain in Neon.
- Miro REST access token and approved board `uXjVEBI9cmg=` — **live-verified 2026-12-27**; 873 items, 0 connectors, 11 frame documents; handwritten ink skipped; Miro contract #5 live-verified (formal approval still pending)
- Always-on Ollama VPS — **pending**; `/ask` embeddings and Miro refresh currently use local Ollama through a temporary Cloudflare tunnel, so closing the laptop breaks those paths
- Credential rotation — earlier screenshots exposed real Discord, Neon, Miro and tunnel credentials; rotate them and avoid documenting secret values
- HeavenCloud weekly renewal — free server requires manual `!server renew` every 7 days or it is suspended/deleted
- Planned meeting enhancements — simple-English parser (`10:00am on 25th jan`), posting meeting summaries in `#events`, removing Event ID/“Added by” from public event records, and removing bold from `/upcoming` titles/dates — **not implemented**
- Team/mentor agreement on posting five lines of meeting notes in `#meeting-plans` after each meeting — **pending**
- Cleanup PR #13 (`fix/pre-l3-cleanup`) — merged to `main` (`f335152`)
- API contract #2 — pending; Miro contract #5 — live-verified, formal approval pending
- Meeting contract #8 — drafted in `contracts/meeting.md` on 2026-11-17; revised for MVP (no confirmation/cancel/reschedule); **Khushi approval pending**
- Database contract #1 approval status — pending confirmation by Khushi; `meeting_events` definition added 2026-11-17
- Audio storage — **legacy L2 only**: no active v1 upload workflow; retained code discards the audio buffer and stores no R2/disk audio
- CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_AI_TOKEN — verified working via Live API check; need values in each .env for local runs
- UPLOAD_TOKEN — only needed if the legacy L2 upload route is run; not part of active v1 acceptance
- UI & showcase team members — joining after bot completion (pending)
- Legacy L2 disposition (keep vs. eventually remove) — post-v1 decision; do not delete as part of the announcer work
- Reintroducing `/decisions`, transcript uploads or transcript summaries — post-v1 decision; not committed

### Known discrepancies (documented, not fixed)

- `.planning/config.json` still contains `planning.timeline.all_ten_capabilities_in_v1: true` and `planning.credentials.cloudflare_r2: "pending decision — audio storage"`. Both are stale relative to the seven-capability scope and the deferred transcript workflow. They were intentionally **not** edited because this task forbids changing `config.json`; Khushi must approve a config update. Channel IDs and the five-channel allowlist in that file are correct and unchanged.
- The existing `index-github-issues` and `index-transcript` queues are created without a registered `boss.work` processor; GitHub indexing currently runs through a 30-minute in-process interval. This is pre-existing and is recorded in `contracts/background-jobs.md`. The new `send-meeting-reminder` queue must register a real worker rather than copying that gap.
- The legacy L2 upload route exists as an HTTP endpoint; there is no Discord `/meeting upload` command and no active upload workflow. This is why L2 is documented as legacy/deferred rather than an active v1 capability.

## Decisions (2026-11-13)

| Decision | Value | Recorded in |
|----------|-------|-------------|
| Background job worker placement | Same process as the Discord bot | `contracts/background-jobs.md` |
| GitHub indexing cadence | On startup + every 30 minutes | `contracts/background-jobs.md` |
| pg-boss mode | Polling (`useListenNotify: false`) — deliberate, because `DATABASE_URL` uses the Neon pooler | `contracts/background-jobs.md` |
| Retry policy | 3 attempts, exponential backoff | `contracts/background-jobs.md` |
| Job idempotency | Upsert on `github_id`; singleton jobs, no overlapping runs | `contracts/background-jobs.md` |
| Embedding model + dimension | Current `/ask` + Miro: Ollama `qwen3-embedding:0.6b`, **768** via `OLLAMA_BASE_URL`; legacy indexing: `@cf/baai/bge-base-en-v1.5`, **768** (verified live). Answer generation on host: Cloudflare `@cf/meta/llama-4-scout-17b-16e-instruct` (`ANSWER_PROVIDER=cloudflare`) | `contracts/search.md` |
| Evidence threshold | `EVIDENCE_MIN_SCORE = 0.4` (v1 starting value, tuned after P2) | `contracts/search.md` |
| `#pluto-bot` | Logs-only for v1; never indexed. Revisit post-v1 with a bot-author filter | `config.json` channel policy |
| Cloudflare credential | Provisioned by Khushi; Workers AI Read token | `config.json` credentials |
| `#meeting-plans` | Created 2026-11-14 under Projects, `1570872485933752502`, **indexed** — replaces the unresolved state; `#event-ideation` not used | `config.json` discord.resolved |
| Channel indexing mode | **allowlist only** — never derive indexing from the exclusion list | `config.json` discord.indexing_mode |
| Discord indexing method | Gateway `MessageCreate` + one startup backfill per allowlisted channel (`after=<last_id>`); no webhooks | `contracts/discord.md` |
| Discord command scope | Guild-scoped `guild.commands.set`; global registration forbidden | `contracts/discord.md` |
| Bot-authored messages | Rejected at intake; stored records carry `author_is_bot=false` and are never retrieved or cited | `contracts/discord.md` |
| P1 persistence | Atomic JSON at `PLUTO_DATA_DIR` (default `~/.pluto`); Neon swap at P2 | `contracts/discord.md` |
| `/optout` reversibility | One-way in v1; `/optin` deferred to a later contract change | `contracts/discord.md` |
| Background job queues | `index-github-issues` (startup + 30min), `index-transcript` (legacy), `send-meeting-reminder` (added 2026-11-17); singleton, retryLimit 3, retryBackoff | `contracts/background-jobs.md` |
| Upload auth | Static `UPLOAD_TOKEN` bearer token for the **legacy L2** upload route; no active v1 user workflow | `contracts/database.md` (L2 contract) |
| Transcript storage | **Legacy/deferred:** `meeting_transcripts` table + `search_chunks` chunks with `vector(768)` + `search_vector` tsvector | `contracts/database.md` (L2 contract), `contracts/search.md` |
| Audio persistence | None — legacy audio buffer discarded after Whisper; no R2, no disk; not active v1 | `contracts/database.md` (L2 scope decision) |
| Citation URL for transcripts | **Legacy/deferred:** `sourceUrl` from upload; no new transcript citations in active v1 | `contracts/database.md` (L2 contract) |
| GitHub corpus scope | All public Ajiet-DevNation repos; README, issues, PRs, commits, and eligible text/source files; no private repos; paginated | `contracts/github.md`, `contracts/search.md` |

## Scope decisions (2026-11-15)

| Decision | Value | Recorded in |
|----------|-------|-------------|
| PR notifications (PRNT-01) | **Cancelled for v1.** The Takoyaki bot already posts PR notices in the server; Pluto would duplicate them. PRs stay indexed for `/digest` and `/ask` | `REQUIREMENTS.md`, `PROJECT.md`, `ROADMAP.md` |
| Action items | **Superseded 2026-11-17.** No longer active v1; transcript-derived action items are deferred with L2/MEET-01. The 2026-11-15 P3 ownership decision is historical only. | `PR-PLAN.md`, `PROJECT.md` |
| v1 capability count | **Nine on 2026-11-15; revised to seven on 2026-11-17** | `REQUIREMENTS.md`, `ROADMAP.md` |
| #decisions channel | Created 2026-11-15 in the public Information category; added to the allowlist for decision capture. **The `/decisions` command was removed from active v1 on 2026-11-17; the channel remains indexed evidence.** #core-general and #event-ideation were rejected as private Core Channels | `config.json`, `contracts/discord.md` |

## Scope decisions (2026-11-17)

| Decision | Value | Recorded in |
|----------|-------|-------------|
| `/decisions` command | **Removed from active v1.** `#decisions` remains in the five-channel allowlist; its human-authored messages are evidence for `/digest` and `/ask`. No decisions service module is required. | `REQUIREMENTS.md`, `PROJECT.md`, `ROADMAP.md`, `contracts/search.md` |
| Transcript upload and transcription | **Deferred from active v1.** L2 code, `meeting_transcripts` and existing chunks are retained and must not be deleted. | `PROJECT.md`, `REQUIREMENTS.md`, `contracts/database.md` |
| Meeting summaries, action items and `/meeting actions` | **Deferred (MEET-01).** No active assignment; do not implement from the old PR plan. | `PROJECT.md`, `REQUIREMENTS.md`, `PR-PLAN.md` |
| Voice recording | **Out of scope.** Do not join, listen to, record or index voice channels. | `PROJECT.md`, `contracts/meeting.md`, `contracts/discord.md` |
| Automatic Meeting Announcer | **New MEET-02, implemented by L3 (Likhith), with shared startup integration by Khushi.** Detection, parsing, auto-persistence, scheduling, delivery and tests; no confirmation or slash command in MVP. Deployed and test-guild acceptance passed; full production announcer acceptance pending. | `REQUIREMENTS.md`, `ROADMAP.md`, `PR-PLAN.md`, `contracts/meeting.md` |
| Active v1 capability count (2026-11-17) | **Seven at that time** (was nine). PRNT-01 cancelled; INDEX-04 and MEET-01 deferred; DECI-01 removed from active v1. ASK-01 was removed on 2026-11-18, leaving six. | `REQUIREMENTS.md`, `ROADMAP.md` |
| Meeting timezone | **`Asia/Kolkata`**, with relative dates resolved from the original announcement's `createdAt`. | `contracts/meeting.md` |
| Date/time parsing | **Deterministic, testable parsing.** No new AI provider; ambiguous input asks the announcer to clarify. | `contracts/meeting.md` |
| Reminder delivery | **Durable pg-boss queue `send-meeting-reminder`, at-least-once delivery.** No in-memory `setTimeout`; no exactly-once claim. | `contracts/background-jobs.md`, `contracts/meeting.md` |
| Shared-file integration | **Khushi owns final integration** of `src/discord/bot.ts`, `src/discord/commands.ts`, `src/jobs/worker.ts`, `src/db/schema.ts` and `drizzle/migrations/`. Feature owners supply isolated modules. | `PR-PLAN.md` |
| Channel policy | **Unchanged:** exactly five indexed channels including `#decisions`; `#pluto` is never indexed; no allowlist broadening for the announcer. | `config.json`, `contracts/discord.md` |

## Scope decisions (2026-11-18)

| Decision | Value | Recorded in |
|----------|-------|-------------|
| Weekly digest | **Replaced.** No scheduled AI-written digest. `DIGE-01` is now an on-demand deterministic `/digest days:N` snapshot. | `REQUIREMENTS.md`, `ROADMAP.md`, `PR-PLAN.md` |
| Event awareness | **Added to P3.** `/upcoming meetings` reads `meeting_events`; `/upcoming events` reads the new `events` table; `/event add` stores manual events and posts a public record in `#events` (id `1572348309509644289`). | `REQUIREMENTS.md`, `ROADMAP.md`, `PR-PLAN.md`, `config.json` |
| Help command | **Added.** `/help` lists the available guild-scoped commands. | `REQUIREMENTS.md`, `PR-PLAN.md` |
| `/ask` command / ASK-01 | **Removed from active v1 on 2026-11-18; superseded 2026-12-09 (restored, merged and deployed).** The `/ask` command, handler, answer runtime, retrieval modules, evaluation scripts and ask-specific tests were restored; deterministic SQL/GitHub facts plus hybrid retrieval, Ollama Qwen3 embeddings and Cloudflare Workers AI generation are active in `#pluto`. `#decisions` remains indexed evidence for `/digest` and `/ask`. | `REQUIREMENTS.md`, `ROADMAP.md`, `PR-PLAN.md`, `PROJECT.md`, `contracts/discord.md`, `contracts/search.md`, `STATE.md` |
| Removed P3 ideas | `/resource` and `/upcoming all` are not in v1; no channel scanning, recurring events, or manual-event reminders. | `REQUIREMENTS.md`, `PR-PLAN.md` |

## Citation and channel safety rules
- `#pluto` is never indexed: the bot must not cite its own answers.
- The self-citation rule is about **bot-authored messages in any channel**, not only `#pluto`.
- `#pluto-bot` is excluded from v1 retrieval: operational noise, not project knowledge.

## Meeting-announcer safety rules (2026-11-17)
- Detection reads only `#meeting-plans`; reminders post only to `#pluto`.
- An actual Discord `@everyone`/`@here` mention **and** meeting-related language are required.
- Bot-authored and other-channel messages are ignored.
- Reminders never repeat `@everyone`/`@here`.
- The original announcement is never edited or deleted.
- Events are auto-confirmed when parsing succeeds; no confirmation/cancel/reschedule controls.
- No voice-channel recording or indexing.
- The five-channel indexing allowlist is unchanged; `#pluto` remains excluded.

---

*Last updated: 2026-12-29 — GitHub credentials are configured on the HeavenCloud host using the read-only fine-grained PAT (`GITHUB_AUTH_MODE=pat`), resolving the missing-credentials failure for scheduled GitHub indexing; GitHub App live verification and a full public-corpus reindex remain pending. Pluto remains deployed on HeavenCloud Free (`[hvnclld]pluto`, Node.js 22, Ashburn; 356 MB RAM / 20% CPU / 715 MB disk; weekly manual `!server renew`). Neon PostgreSQL holds ~8,433 GitHub chunks, ~77 Discord chunks and 11 Miro frame documents (873 items, 0 connectors, handwritten ink skipped; single approved board `uXjVEBI9cmg=` cited via its visitor share URL). `/ask` is active and deployed in `#pluto`: deterministic SQL/GitHub facts, Ollama `qwen3-embedding:0.6b` (768 dimensions) via `OLLAMA_BASE_URL`, and Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` answer generation (`ANSWER_PROVIDER=cloudflare`), with local Ollama `qwen3:4b` fallback/default; replies use clean bullet formatting and Miro fallback notes use bold frame headings + bullet notes. `/digest` reporting was simplified on 2026-12-27. Build/typecheck pass and all 382 tests pass; `0009_events` and `0008_meeting_events` are recorded. Active v1 is seven capabilities: INDEX-01/02/03, DIGE-01, MEET-02, OPTO-01 and ASK-01. Pending: always-on Ollama VPS (current embeddings depend on a temporary local tunnel), credential rotation for exposed secrets, full production announcer acceptance, planned meeting-parser/public-event cleanup work, and contract approvals.*
