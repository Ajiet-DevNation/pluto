# Pluto

Pluto is a read-only Discord knowledge assistant for the DevNation community at AJIET. It indexes public GitHub repositories, selected Discord channels, and the single approved Miro board, then exposes that information through deterministic activity digests, upcoming-event awareness, and an automatic meeting announcer.

Pluto is intentionally not a general-purpose chatbot. Its output is grounded in indexed project records, and it never writes to the sources it reads.

> **Current v1 scope:** indexing, Discord intake and opt-out, activity/event awareness, the Automatic Meeting Announcer, and the grounded `/ask` command.

## Features

- **Discord intake** — indexes only the five configured channels.
- **GitHub indexing** — public Ajiet-DevNation repositories, issues, pull requests, commits, READMEs, contributors, and eligible source files.
- **Miro indexing** — read-only text, sticky notes, cards, frame context, and connector relationships from one explicitly configured board.
- **Activity digest** — deterministic counts and links for a selected period; no AI-written narrative.
- **Upcoming awareness** — confirmed meetings and manually added club events.
- **Automatic meeting announcer** — detects eligible `#meeting-plans` announcements and posts one reminder in `#pluto` one hour before the meeting.
- **Opt-out** — members can exclude their Discord messages from indexing.
- **Read-only boundary** — no GitHub writes, Discord history edits, or Miro writes.

## Commands

All commands are guild-scoped and registered with `guild.commands.set`.

| Command | Description |
|---------|-------------|
| `/digest [days]` | Deterministic activity snapshot for 1–30 days (default 7). |
| `/upcoming meetings` | Confirmed upcoming meetings from the meeting announcer. |
| `/upcoming events` | Scheduled upcoming club events. |
| `/event add` | Add a club event: `title`, `date` (`YYYY-MM-DD`), `time` (12-hour or 24-hour IST), optional `end`, optional `description`. |
| `/event cancel` | Cancel an event by ID. Creators can cancel their own events; members with Manage Events can cancel any event. |
| `/help` | List the available commands and examples. |
| `/ask <question>` | Grounded Q&A over indexed GitHub, Discord, and Miro records, with one supporting source. Works only in `#pluto`. |
| `/optout` | Opt out of Pluto indexing your Discord messages. |

`/event add` is available to every member. It saves the event, sends an ephemeral confirmation, and posts one public record in the configured `#events` channel. `#events` is not indexed.

### `/ask` examples

`/ask` answers deterministic facts directly from the index and uses grounded retrieval for prose questions. It works only in `#pluto`. Answers use clean bullet formatting, including Miro frame notes.

- Counts and lists: `How many PRs does dn-orbit have?`, `List open issues in pluto`
- Latest work: `What was done in the latest commit of dn-orbit?`, `What was the latest PR merged in pluto?`
- Details: `Explain issue #79 in dn-orbit`, `Explain PR #103 in dn-orbit`, `Explain branch feat/team-shortlisting in dn-orbit`
- Across repositories: `Show the latest PRs merged in all repos`
- Repository facts: `What is the tech stack of pluto?`, `Who contributed to Symphoria?`

## Automatic Meeting Announcer

The announcer works without a slash command.

It monitors only the configured `#meeting-plans` channel and requires:

- a human author,
- an actual Discord `@everyone` or `@here` mention,
- meeting-related language,
- a parseable future date/time in `Asia/Kolkata`.

A valid announcement creates a row in `meeting_events` and schedules a durable pg-boss reminder for `start_at - 1 hour`. Meetings less than one hour away are reminded immediately. Reminders are posted only in `#pluto`, never repeat a mass mention, and use at-least-once delivery.

## Tech Stack

- TypeScript on Node.js 22+
- Express 5
- discord.js v14
- Neon PostgreSQL with `pgvector` and `tsvector`
- Drizzle ORM
- pg-boss for durable jobs
- Ollama `qwen3-embedding:0.6b` for `/ask` and Miro embeddings (768 dimensions) via `OLLAMA_BASE_URL`; Cloudflare Workers AI `bge-base-en-v1.5` remains for legacy indexing paths
- Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` for grounded `/ask` answer generation when `ANSWER_PROVIDER=cloudflare`; local Ollama `qwen3:4b` remains the local/default fallback when `ANSWER_PROVIDER=ollama`; optional `infinity_emb` Qwen3 reranker with RRF fallback
- Octokit for read-only GitHub App/PAT access
- Miro REST v2, read-only
- Hosting: website on Vercel; Discord bot/backend currently on HeavenCloud Free (Node.js 22, weekly manual renewal) with Neon PostgreSQL; local Ollama embeddings currently require an always-on endpoint (a VPS is pending)

## Project Structure

```text
src/cmd/pluto/   server entry point and startup composition
src/discord/     Discord client, intake, policy, commands, interactions
src/search/      indexing, embeddings, retrieval support, corpus storage
src/digest/      on-demand activity snapshot
src/upcoming/    upcoming meetings and events
src/events/      manual club-event storage and commands
src/meetings/    meeting detection, parsing, scheduling and reminders
src/optout/      member opt-out command
src/github/      read-only GitHub client
src/miro/        read-only Miro client
src/guardrails/  read-only enforcement
src/jobs/        pg-boss workers and indexing jobs
src/db/          database schema and migrations support
drizzle/         SQL migrations
tests/           unit and integration tests
scripts/         migration, test and verification scripts
.planning/       requirements, roadmap, contracts and project state
```

## Hosting

The website and bot/backend are deployed separately:

- **Website:** The Next.js site in `website/` is hosted on Vercel at
  <https://pluto-devnation.vercel.app>. The Vercel project uses `website/` as
  its root directory and deploys from `main`. Set
  `NEXT_PUBLIC_SITE_URL=https://pluto-devnation.vercel.app` in the Vercel
  production environment for canonical and social metadata.
- **Bot/backend:** The long-running Discord bot and API currently run on
  **HeavenCloud Free** in the Node.js 22 Pterodactyl container `[hvnclld]pluto`
  (`356 MB RAM`, `20% CPU`, `715 MB disk`, Ashburn). The free server must be
  renewed manually every 7 days with `!server renew` (or from the panel) or it
  is suspended/deleted. Configure the variables from `.env.example` in the
  server environment, apply database migrations, and keep the service running.
  The live `/ask` path uses Cloudflare Workers AI for answer generation and an
  Ollama embedding endpoint via `OLLAMA_BASE_URL`; moving that embedding
  endpoint to an always-on VPS is pending. Bot credentials are not needed by the
  Vercel website. The earlier Azure hosting plan is not currently in use.

## Setup

### Prerequisites

- Node.js 22 or newer
- npm
- A Neon PostgreSQL database with `pgvector`
- A Discord bot application
- A read-only GitHub App or fine-grained PAT
- Cloudflare Workers AI credentials for answer generation (and legacy embeddings)
- An Ollama endpoint serving `qwen3-embedding:0.6b` for `/ask` and Miro embeddings
- A Miro read-only token (`boards:read`) if Miro indexing is enabled

### Install

```bash
git clone https://github.com/Ajiet-DevNation/pluto.git
cd pluto
npm ci
cp .env.example .env
```

Fill in `.env` with the required credentials. Never commit `.env`.

### Database

Apply the SQL migrations:

```bash
npm run migrate
```

The migration runner is idempotent and records applied files in `schema_migrations`.

### Build and run

```bash
npm run build
npm start
```

For development:

```bash
npm run dev
```

Health check:

```bash
curl http://localhost:3000/health
# {"status":"ok","service":"pluto-backend"}
```

## Configuration

Environment variables are read from `.env`; see `.env.example` for the full list.

| Category | Variables |
|----------|-----------|
| Discord | `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `DISCORD_OUTPUT_CHANNEL_ID` |
| Database | `DATABASE_URL` |
| GitHub | `GITHUB_AUTH_MODE`, `GITHUB_TOKEN`, or `GITHUB_APP_ID` + `GITHUB_INSTALLATION_ID` + `GITHUB_PRIVATE_KEY_PATH` |
| Cloudflare | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN`; `ANSWER_PROVIDER` (`cloudflare` on the current host, `ollama` default), optional `CLOUDFLARE_ANSWER_MODEL`, `CLOUDFLARE_ANSWER_TIMEOUT_MS` |
| Ollama | `OLLAMA_BASE_URL` (embedding endpoint; local default `http://127.0.0.1:11434`), `EMBEDDING_MODEL`, `EMBEDDING_DIMENSIONS`, `EMBEDDING_TIMEOUT_MS`, `OLLAMA_CHAT_MODEL` (local fallback only) |
| Miro | `MIRO_ACCESS_TOKEN` + `MIRO_BOARD_ID` (required together); optional `MIRO_BOARD_URL` preserves the share link in citations |
| Server | `PORT`, `NODE_ENV` |

Channel IDs and the Discord guild are configured in `.planning/config.json`, not hardcoded in application code.
Miro indexing is restricted to the single board identified by `MIRO_BOARD_ID`; Pluto requires a read-only Miro token and never writes to the board. The token must be set in the runtime secret store or local `.env`, not committed to the repository. Handwritten ink is not indexed.

The approved DevNation board link is `https://miro.com/app/board/uXjVEBI9cmg=/?share_link_id=829488504117`. Set `MIRO_BOARD_ID=uXjVEBI9cmg=` and, if desired, `MIRO_BOARD_URL` to that full link so citations preserve visitor access.

Discord setup requirements:

- **Message Content Intent** enabled in the Developer Portal.
- View Channel and Read Message History on the five indexed channels.
- View Channel and Send Messages in `#pluto`.
- View Channel and Send Messages in `#events`.
- Use Application Commands in the guild.

The five indexed channels are `#project-stack`, `#resources`, `#announcements`, `#meeting-plans`, and `#decisions`. `#pluto` and `#events` are never indexed.

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server |
| `npm run dev` | Start in watch mode with tsx |
| `npm run migrate` | Apply pending SQL migrations |
| `npm test` | Run the test suite through `scripts/test.sh` |
| `npm run index:github` | Run the GitHub indexing entry point |
| `npm run index:search` | Re-run search indexing |
| `npm run index:miro` | Index only the configured Miro board |

`npm run index:search` also refreshes the configured Miro board. The backend refreshes Miro every six hours when both Miro settings are present.

## Testing

```bash
npm test
```

On Windows, `npm test` requires a Bash shell that supports `pipefail`. If that is unavailable, run the tests directly from PowerShell:

```powershell
$files = Get-ChildItem -Path tests -Recurse -Filter *.test.ts | ForEach-Object { $_.FullName }
node --import tsx --test $files
```

The test suite includes mock-based unit tests and database integration tests. Tests that require `DATABASE_URL` skip only when it is absent.

## Read-Only Boundary

Enforced at two independent layers:

1. **Code** — `src/guardrails/` wraps GitHub and Miro clients in a Proxy that throws `ReadOnlyViolation` for methods outside the read allowlist. Request helpers hardcode `GET`.
2. **Credentials** — GitHub access uses a read-only App/PAT. Miro access is read-only.

Pluto never:

- writes to GitHub repositories,
- edits or deletes Discord history,
- writes to Miro boards,
- indexes private repositories or private channels,
- records or indexes voice channels,
- cites its own output channel as a source.

Posting new Discord messages — replies, reminders, digests, and event records — is permitted.

## Project Status

Current deployed status (2026-12-27):

- **Deployed:** HeavenCloud Free Node.js 22 container `[hvnclld]pluto`; weekly manual renewal required.
- **Live Discord commands verified:** `/help`, `/upcoming meetings`, `/upcoming events`, `/event add`, `/ask`, `/digest` deployment; commands reply in `#pluto` and event records post in `#events`.
- **Miro indexing:** implemented and live-synced for the approved read-only board `uXjVEBI9cmg=` (`https://miro.com/app/board/uXjVEBI9cmg=/?share_link_id=829488504117`). The current board returns **11 searchable frame documents** grouped by frame from 873 items (no connectors); typed sticky notes and frames are indexed, handwritten ink is skipped. Background refresh runs every 6 hours.
- **`/ask`:** deterministic SQL/GitHub facts plus hybrid retrieval. Embeddings use `qwen3-embedding:0.6b` (768 dimensions) via `OLLAMA_BASE_URL`; answer generation uses Cloudflare Workers AI `@cf/meta/llama-4-scout-17b-16e-instruct` (`ANSWER_PROVIDER=cloudflare`). Replies use clean bullet formatting; Miro raw fallback notes are formatted as bold frame headings + bullet notes.
- **`/digest`:** deterministic output shows GitHub issues created, upcoming meetings/events, and recent GitHub issues; Discord-message/`#decisions` activity counts and the old PR/commit footer were removed from the reply.
- **Tests/build:** **382 tests pass**, build clean.
- **Known current limitations:** `/ask` embeddings and Miro indexing still depend on local Ollama through a temporary Cloudflare tunnel because the always-on Ollama VPS is pending; closing the laptop breaks those paths. GitHub credentials are now configured on HeavenCloud using the read-only fine-grained PAT (`GITHUB_AUTH_MODE=pat`), so host GitHub indexing no longer fails with missing-credentials errors; the GitHub App live verification and full public-corpus reindex remain pending. Local reranker is not hosted on HeavenCloud (RRF fallback). Free HeavenCloud requires weekly renewal. Credentials exposed in earlier screenshots should be rotated.
- **Pending enhancements:** move Ollama to an always-on VPS; verify the GitHub App auth path and run a full public-corpus reindex; rotate exposed credentials; implement the planned natural-language meeting parser (`10:00am on 25th jan`), posting meeting summaries in `#events`, removing Event ID/“Added by” from public event records, and removing bold from `/upcoming` titles/dates — these are planned but **not implemented**. Automatic weekly HeavenCloud renewal is also not implemented; renew manually.

Active v1 work covers GitHub, Discord, and Miro indexing, Discord opt-out, on-demand activity digests, upcoming meetings and club events, the Automatic Meeting Announcer, and `/ask`. The transcript upload/summary pipeline, `/meeting actions`, and the `/decisions` command are deferred or removed from active v1; legacy code and tables are retained.

The planning documents in `.planning/` are the source of truth. Read `.planning/STATE.md` first when starting a session.
