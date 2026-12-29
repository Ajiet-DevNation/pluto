# Roadmap: Pluto

The **seven** active v1 capabilities are covered across **six** phases. `/ask` and ASK-01 were removed on 2026-11-18 and restored on 2026-12-09 with deterministic SQL/GitHub facts plus grounded retrieval. As of 2026-12-27 `/ask` embeddings use Ollama `qwen3-embedding:0.6b` (768 dimensions) through `OLLAMA_BASE_URL`, and `/ask` answer generation uses Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` on the deployed host (`ANSWER_PROVIDER=cloudflare`); local Ollama `qwen3:4b` remains the local fallback/default. The 2026-11-17 revision removed the transcript upload milestone and the `/decisions` milestone from active v1 delivery, and replaced the transcript-based meeting phase with the Automatic Meeting Announcer (MEET-02). Automatic PR notifications (PRNT-01) were cancelled on 2026-11-15. Deferred work is listed separately and is not part of the v1 critical path. Each phase uses vertical MVP-style delivery — independently testable, end-to-end user value per phase — with **Mode: mvp** set on every phase.

**Deployment status (updated 2026-12-29):** Pluto is deployed on **HeavenCloud Free** (`[hvnclld]pluto`, Node.js 22, Ashburn) with Neon PostgreSQL. The free server requires manual `!server renew` every 7 days. `/ask` embeddings and Miro refresh currently depend on local Ollama reached through a temporary Cloudflare tunnel; an always-on Ollama VPS is pending, and closing the laptop breaks those paths. GitHub credentials are configured on the host using the read-only fine-grained PAT (`GITHUB_AUTH_MODE=pat`), so scheduled GitHub indexing no longer fails with missing-credentials errors; GitHub App live verification and a full public-corpus reindex remain pending.

## Phase 1: Foundation & GitHub Repository Indexing
**Goal:** Set up the Pluto backend scaffold and index the first public Ajiet-DevNation GitHub repository (read-only).
**Mode:** mvp
**Depends on:** —
**Owner:** Khushi (K1) with Likhith (L1 database/jobs)
**Success Criteria:**
1. TypeScript/Express/Discord.js backend scaffold runs locally (Node 22); deployment to heavencloud plan is Phase 6
2. Neon Postgres (pgvector, tsvector, Drizzle) database is provisioned and connected
3. pg-boss job queue is configured for background indexing jobs
4. Read-only GitHub credential can access Ajiet-DevNation public repos (App pending org owner; read-only PAT verified and configured on HeavenCloud)
5. Read-only Miro access can read the approved board's items, frames, typed text and connectors (REST client implemented; configured board `uXjVEBI9cmg=` live-verified 2026-12-27)
6. First public repository's commits, PRs, and issues are indexed and searchable
7. Miro board content is indexed and searchable alongside GitHub content (approved board live-indexed: 11 frame documents from 873 items; handwritten ink skipped)
8. No write operations are performed on GitHub or Miro (read-only guard and static scan verified)
**Requirements:** INDEX-01, INDEX-03
**Status (2026-12-29):** Partial — 7/8. GitHub indexing code and migrations are in place, existing GitHub chunks remain in Neon, and host GitHub credentials are configured via the read-only PAT; App-backed live verification and a full reindex are pending. Miro read-only indexing is implemented and live-synced for the single approved board `uXjVEBI9cmg=`; background refresh runs every 6 hours, and current refresh depends on the temporary local Ollama tunnel for embeddings.

## Phase 2: Discord Channel Indexing & Opt-Out
**Goal:** Connect Discord, index the five allowlisted channels, and implement `/optout`.
**Mode:** mvp
**Depends on:** Phase 1
**Owner:** Pragathi (P1)
**Success Criteria:**
1. Discord bot (discord.js v14) connects and joins the DevNation server
2. Exactly the five configured channels are indexed; non-selected channels are not, and `#pluto` is never indexed
3. `/optout` excludes a member's messages from indexing
4. Opted-out members' content does not appear in search or answers
**Requirements:** INDEX-02, OPTO-01
**Status (2026-11-17):** Complete — P1 merged and live-verified (PR #9). `#decisions` was added to the allowlist on 2026-11-15 and remains indexed.

## Phase 3: /ask Q&A with Citations
**Goal:** Answer questions through `/ask` with citations to original sources.
**Mode:** mvp
**Depends on:** Phases 1–2
**Owner:** Pragathi (P2)
**Success Criteria:**
1. /ask returns answers grounded in indexed content
2. Each answer displays one best supporting source (GitHub commit/PR URL, Discord message link, or Miro board URL)
3. When no relevant evidence exists, /ask explicitly states so
4. No unsupported general knowledge is used in answers
5. Contributor questions use the read-only contributors API and never guess names
**Requirements:** ASK-01
**Status (2026-12-27):** ✅ Restored, merged and deployed. The `/ask` command, answer runtime, retrieval modules, fact store and ask-specific tests are active in `#pluto`. Deterministic facts answer counts, lists, issue/PR/commit/branch details, contributors, tech stack and latest merged PRs; prose uses hybrid retrieval with an evidence gate. Embeddings use Ollama `qwen3-embedding:0.6b` (768 dimensions) through `OLLAMA_BASE_URL`; answer generation uses Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` on the deployed host (`ANSWER_PROVIDER=cloudflare`), with local Ollama `qwen3:4b` as fallback/default. Replies use clean bullet formatting; Miro fallback notes render as bold frame headings plus bullet notes. Build and typecheck pass; 382 tests pass. P2 implementation (PR #10) and the retrieval audit (PR #14) remain merged historically.

## Phase 4: Project Activity & Event Awareness
**Goal:** Provide on-demand project activity snapshots and simple upcoming-event awareness without AI-written summaries or a weekly scheduler.
**Mode:** mvp
**Depends on:** Phase 3 (indexed retrieval) and Phase 5's `meeting_events` schema for `/upcoming meetings`; not dependent on transcripts.
**Owner:** Pragathi (P3)
**Success Criteria:**
1. `/digest days:N` returns a deterministic activity snapshot for 1–30 days (default 7).
2. `/upcoming meetings` lists confirmed future meetings from `meeting_events`.
3. `/upcoming events` lists scheduled future or ongoing manual events from `events`.
4. `/event add` is guild-scoped and available to every member, validates strict date/time input, saves the event, sends an ephemeral confirmation, and posts a public record in `#events`; `/event cancel` lets creators cancel their own events and Manage Events cancel any event, updates the row without deleting it, and posts a public cancellation notice.
5. `/help` lists the available commands.
6. Digest and event output is grounded in indexed records; empty periods are handled honestly.
7. Opt-out, privacy, bot-author, and existing-command rules are preserved.
**Requirements:** DIGE-01
**Status (2026-12-27):** ✅ Complete, merged and deployed — P3. `/digest`, `/upcoming meetings`, `/upcoming events`, `/event add`, `/event cancel`, and `/help` are implemented with unit and database integration coverage; 382 tests pass, build clean. Migration `0009_events` is recorded. Live Discord acceptance passed for all P3 flows, public replies, and the 12-hour display. `/digest` output now reports GitHub issues created, upcoming meetings/events, and recent GitHub issues; Discord-message/`#decisions` activity lines and the old PR/commit footer were removed (2026-12-27).

## Phase 5: Automatic Meeting Announcer
**Goal:** Detect eligible meeting announcements in `#meeting-plans`, deterministically parse the date/time, persist the event, and deliver one reminder in `#pluto` one hour before the meeting. Valid future announcements are auto-scheduled; no confirmation or slash command is used.
**Mode:** mvp
**Depends on:** Phases 1–2 (database/jobs and Discord intake); **not** dependent on transcript uploads, `/ask`, or activity/event commands
**Owner:** Likhith (L3)
**Success Criteria:**
1. Only human-authored messages in the configured `#meeting-plans` channel are considered
2. Detection requires an actual Discord `@everyone`/`@here` mention (metadata, not text matching) plus meeting-related language
3. Supported date/time expressions are parsed deterministically in `Asia/Kolkata`; ambiguity asks the announcer to clarify
4. Ambiguous or invalid date/time input receives a clarification; valid future events are auto-scheduled without a confirmation step
5. Events are stored in `meeting_events` with a unique source announcement identity and event version
6. Reminder jobs are durable through pg-boss; a real worker is registered and startup reconciliation recovers missing jobs
7. One reminder is delivered to `#pluto` one hour before the meeting without repeating `@everyone`/`@here`
8. Duplicate announcements and concurrent delivery are controlled; the at-least-once delivery guarantee is documented honestly
9. Failures are logged safely and recovered where possible
10. Existing `/optout` and Discord indexing behavior is unaffected
11. Unit and integration tests pass
**Requirements:** MEET-02
**Status (2026-12-27):** Implemented, integrated, deployed and test-guild verified. A real Discord announcement was persisted and its pg-boss reminder delivered to the test server; the reminder did not repeat a mass mention. Late reminder jobs now skip delivery, and events are marked completed after reminder delivery or meeting start. TypeScript/build pass; 382 tests pass (0 fail, 0 skip). Production command smoke tests passed; full production announcer acceptance and contract approvals remain pending. Planned natural-language parser improvements (`25th jan`) and public event-record cleanup are not implemented.

## Phase 6: Hardening, Quality Verification & v1 Release
**Goal:** Verify all seven active v1 capabilities, enforce the read-only boundary, and release v1.
**Mode:** mvp
**Depends on:** Phases 1–5
**Owner:** Khushi (K2, K3)
**Success Criteria:**
1. All seven active v1 requirements are implemented and tested
2. Read-only boundary verified: no GitHub writes, no Discord history edits, no Miro writes, no private indexing, no unsupported answers
3. Citations consistently link to original sources
4. Meeting announcer safety verified: no mass mention, no history edits, no voice recording, no duplicate reminders
5. All acceptance criteria across phases pass verification
6. v1 release deployed to HeavenCloud Free (`[hvnclld]pluto`, Node.js 22, weekly manual renewal)
**Requirements:** All active v1 (INDEX-01..03, ASK-01, DIGE-01, MEET-02, OPTO-01)
**Status (2026-12-29):** Partial — 3/6. Deployed on HeavenCloud Free Node.js 22 (`[hvnclld]pluto`); live Discord smoke tests passed for the active commands and host GitHub credentials are configured via the read-only PAT. Remaining: always-on Ollama/embedding endpoint (currently local Ollama via temporary Cloudflare tunnel), GitHub App live verification/full reindex, credential rotation for screenshots that exposed secrets, weekly manual renewal (or paid plan), and pending contract approvals.

---

## Deferred / not a v1 delivery phase

These items are retained in the repository but are **not** active v1 milestones and have no active assignment:

| Deferred item | Original requirement | Note |
|---------------|----------------------|------|
| Meeting transcript/audio upload and transcription | INDEX-04 | L2 code and `meeting_transcripts` remain; no new upload workflow is active |
| Transcript-derived summaries, action items, `/meeting actions` | MEET-01 | Depends on deferred uploads; do not implement from the old PR plan |
| `/decisions` command | DECI-01 | `#decisions` remains indexed evidence for `/digest` and `/ask` |

## Phase dependencies

| Phase | Depends on | Notes |
|-------|------------|-------|
| 1 | — | Foundation, database, jobs, GitHub/Miro clients |
| 2 | 1 | Discord bot and allowlist intake |
| 3 | 1, 2 | ✅ Restored, merged 2026-12-09 and deployed; `/ask` active in `#pluto` with deterministic facts, Qwen3 embeddings and Cloudflare Workers AI answer generation |
| 4 | 1, 2, 5 | Activity snapshot uses indexed issues/Discord storage; `/upcoming meetings` reads the `meeting_events` schema delivered by Phase 5. No digest scheduler. |
| 5 | 1, 2 | Announcer uses database/jobs and Discord message intake; independent of transcripts and activity commands |
| 6 | 1–5 | Release verification; deployed on HeavenCloud Free with remaining hosting/credential items |

## Coverage Summary

| # | Phase | Requirements | Success Criteria |
|---|-------|--------------|------------------|
| 1 | Foundation & GitHub Repository Indexing | INDEX-01, INDEX-03 | 8 |
| 2 | Discord Channel Indexing & Opt-Out | INDEX-02, OPTO-01 | 4 |
| 3 | /ask Q&A with Citations | ASK-01 | 8 active |
| 4 | Project Activity & Event Awareness | DIGE-01 | 12 |
| 5 | Automatic Meeting Announcer | MEET-02 | 12 |
| 6 | Hardening, Quality Verification & v1 Release | All active v1 | 6 |

**Total:** 6 phases | **7 active v1 requirements** | All active v1 requirements covered ✓

**Deferred:** INDEX-04, MEET-01. **Removed from active v1:** DECI-01. **Cancelled:** PRNT-01.

---

*Last updated: 2026-12-29 — GitHub credentials are configured on the HeavenCloud host using the read-only fine-grained PAT (`GITHUB_AUTH_MODE=pat`), resolving the missing-credentials failure for scheduled GitHub indexing; GitHub App live verification and a full public-corpus reindex remain pending. Pluto is deployed on HeavenCloud Free (`[hvnclld]pluto`, Node.js 22, weekly manual renewal) with Neon PostgreSQL. Miro read-only indexing is live for the single approved board `uXjVEBI9cmg=` (11 searchable frame documents from 873 items; handwritten ink skipped). `/ask` is active in `#pluto`; deterministic facts answer from SQL/GitHub, embeddings use Ollama `qwen3-embedding:0.6b` (768 dimensions) via `OLLAMA_BASE_URL`, and answer generation uses Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` (`ANSWER_PROVIDER=cloudflare`). `/digest` was simplified on 2026-12-27. Build/typecheck pass and 382 tests pass. Pending: always-on Ollama VPS (current embeddings depend on a temporary local tunnel), credential rotation for exposed secrets, planned meeting-parser/public-event cleanup work, full production announcer acceptance, and contract approvals.*
