# Security Contract

**Contract:** #9 — Security
**Owner:** Khushi
**Status:** Active (approved for K2); updated 2026-12-27 with Miro live verification for the single approved board `uXjVEBI9cmg=`
**Applies to:** all PRs (K, P, L)
**Source:** `.planning/PR-PLAN.md` contract #9

---

## 1. Read-only boundary

### GitHub
- Only `GET` endpoints may be called.
- Allowed: repositories, issues, pull requests, commits, contents, metadata.
- Forbidden: creating, updating or deleting issues, PRs, comments, reviews, refs, files, releases, webhooks, or repository settings.

### Miro
- Only read operations: GET requests for the single configured approved board (board items, frames, typed text, connectors).
- Forbidden: creating, updating or deleting boards, items, or comments.
- Only the configured board `uXjVEBI9cmg=` (`https://miro.com/app/board/uXjVEBI9cmg=/?share_link_id=829488504117`) is indexed. Miro content is ingested into the existing `search_chunks` store (`pgvector` + `tsvector`), not a separate RAG/vector system. Handwritten ink is not OCR'd.

### Discord
- No edits or deletions of existing messages or history.
- Posting new messages (answers, notifications, digests) is permitted.
- No indexing of channels outside the configured allowlist.
- The meeting announcer reads only `#meeting-plans`, posts only to `#pluto`, and never edits or deletes the original announcement.

### Scope
- Only public Ajiet-DevNation repositories are indexed.
- Only admin-selected Discord channels are indexed.
- Private repositories and private channels are never indexed.

## 2. Enforcement — two independent layers

The boundary holds only if both layers hold. Neither is sufficient alone.

### Layer 1 — code guard
- GitHub and Miro access is exposed through narrow interfaces (`GitHubReader`, `MiroReader`) containing read methods only.
- `src/guardrails/read-only.ts` wraps each client in a Proxy that throws `ReadOnlyViolation` for any property not on the read allowlist, and for any `set`, `deleteProperty` or `defineProperty` operation.
- The request helpers take **no HTTP method parameter**. `GET` is hardcoded, so a write cannot be expressed.
- Raw clients are not exported outside `src/github/**` and `src/miro/**`.

### Layer 2 — credential scope
- The GitHub credential used by the bot must be read-only: a fine-grained PAT with `Public repositories (read-only)`, or a GitHub App with Metadata/Contents/Issues/Pull requests set to Read.
- The developer `gh` CLI token (`repo` scope, write-capable) must never be used by the bot.
- Missing credentials **throw**. A client must never return an empty result when unconfigured, because that is indistinguishable from "configured, found nothing".

### Tests
- Unit tests assert that write methods and unknown properties throw.
- A static scan asserts no write verbs appear in `src/github/**` or `src/miro/**`.
- Live verification records the read and write HTTP status codes.

## 3. Opt-out

- `/optout` excludes a member's messages from indexing and retrieval.
- Enforced as a filter at retrieval time and skipped at index time.
- Source messages are never deleted or modified.
- Opted-out content must not appear in `/digest` output or citations. The same filter applies to `/ask` answers.

## 4. Evidence-only answers

> ASK-01 and the `/ask` command, answer runtime and retrieval modules were removed from active v1 on 2026-11-18 and restored on 2026-12-09. The evidence-only and citation rules below remain active security requirements for `/ask` in `#pluto`.

- `/ask` answers only from retrieved indexed chunks.
- If retrieval returns no chunk above the relevance threshold, respond with the standard no-evidence message.
- The model must never fall back to general knowledge.
- `#decisions` messages are ordinary indexed evidence for `/digest` and `/ask`; there is no `/decisions` command.
- Meeting transcript chunks are legacy/deferred. The standard no-evidence message text is unchanged because legacy transcript rows may still exist; no new transcript ingestion is active in v1.

Standard no-evidence message:

> I couldn't find evidence for that in the indexed sources (GitHub, Discord, Miro, meeting transcripts).

## 5. Citations

- Product decision 2026-11-16 (superseding the 2026-11-14 answer-only decision): `/ask` displays **one best supporting source** below the answer. The search layer retains full internal evidence for grounding, audit, opt-out and blocked-channel filtering. The model must not write URLs or citation markers into the answer text.
- Supported formats:
  - GitHub: commit, pull request, or issue URL
  - Discord: `https://discord.com/channels/{guild}/{channel}/{message}`
  - Miro: board URL
  - Meeting transcript: link to the stored transcript (legacy/deferred data only)
- The bot's own output channel (`#pluto`) and prior bot answers are never used as citations. This is enforced in code by `CitationPolicy.blockedChannelIds`, not by convention.
- **Bot-authored messages are never indexed or cited, in any channel.** The rule is about authorship, not location. `#pluto` is blocked because it contains only bot output; other channels are filtered by `author.bot` at index time.
- `#pluto-bot` is excluded from v1 retrieval as an operational log channel. Revisit post-v1 with a bot-author filter if its human discussion proves worth searching.
- The meeting announcer posts only a new reminder in `#pluto`. It never edits or deletes the original announcement, never becomes a citation source, and never repeats `@everyone`/`@here`.

## 6. Secrets

- Tokens and keys live only in environment variables.
- Never committed, never logged, never echoed in error messages or thrown exception text.
- `.env` stays gitignored; `.gitignore` covers `.env*` with an exception for `.env.example`.
- `.env.example` contains placeholders only.

## 7. Configuration, not code

- The channel allowlist, output channel, repository allowlist and board allowlist are configuration.
- Changing them must not require a code change.

## 8. Verification

- Unit tests cover the read-only guard and citation builders.
- Static check confirms no write verbs in `src/github/**` or `src/miro/**`.
- Live GitHub verification: `GET /repos/Ajiet-DevNation/pluto` returns `200`; `POST /repos/Ajiet-DevNation/pluto/issues` returns `403`.
- Live Miro verification **passed 2026-12-27** for the approved board `uXjVEBI9cmg=` with read-only GET (`boards:read`): 873 items, 0 connectors, 11 searchable frame documents persisted to Neon. Handwritten ink is skipped. Miro citations use the configured visitor share URL. The background refresh depends on the temporary local Ollama tunnel for embeddings.

---

## Open items

| Item | Status |
|------|--------|
| Miro access | **resolved/live-verified (2026-12-27)** — read-only GET against the single approved board `uXjVEBI9cmg=`; 873 items, 11 frame documents in Neon; handwritten ink not OCR'd. |
| GitHub App | `pending` — requires Ajiet-DevNation org owner. The read-only fine-grained PAT is configured on the HeavenCloud host (`GITHUB_AUTH_MODE=pat`), so scheduled GitHub indexing no longer fails with missing-credentials errors; GitHub App live verification and full public-corpus reindex remain pending, and existing chunks remain in Neon. |
| Deployment | HeavenCloud Free Node.js 22 `[hvnclld]pluto` (356 MB RAM, 20% CPU, 715 MB disk, Ashburn); weekly manual `!server renew` required. `/ask` embeddings and Miro refresh currently use local Ollama via a temporary Cloudflare tunnel. |
| Exposed credentials | Earlier screenshots exposed real Discord, Neon, Miro and tunnel credentials; rotate them and never document secret values. |
| Discord indexing method (webhooks vs polling) | **resolved** — discord.js gateway `MessageCreate` + one startup backfill per allowlisted channel; no webhooks (`contracts/discord.md`). |
| Cloudflare Workers AI credential owner | **resolved** — provisioned by Khushi, 2026-11-13. Workers AI: Read token, verified against live API. Details in `config.json`. |
| Cloudflare R2 audio storage | **not used** — L2 transcript-only flow is legacy/deferred; the audio buffer is discarded and no R2 persistence exists. |
