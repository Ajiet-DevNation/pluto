# Pluto website

The DevNation landing page for Pluto. Both `/` and `/orbit` render the same six-section page. HTML remains readable without WebGL; the Three.js scene follows the page while you scroll. The command preview runs locally and never connects to Discord.

## Run locally

Use Node.js 22 or newer. From `website/`:

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. To build the static export:

```bash
npm run format:check
npm run lint
npm run build
```

`npm run build` creates a static export in `out/`. Vercel builds and hosts this
Next.js project; the site does not need a separate application server.

## Deploy to Vercel

The production site is <https://pluto-devnation.vercel.app>. The Vercel project
is connected to this repository with `website/` as its **Root Directory** and
`main` as its production branch. Build with `npm run build` and use Node.js 22.
Set `NEXT_PUBLIC_SITE_URL=https://pluto-devnation.vercel.app` in the Vercel
production environment so canonical URLs and social metadata use the live
domain. No bot credentials or backend environment variables belong in Vercel.

The Discord bot and backend are separate from this site and are intended to be
hosted on Azure from the repository root.

## Where to edit things

- `content/site.ts`: visible page copy and illustrative command replies.
- `app/globals.css`: colors, font sizes, spacing, corner radii and chat preview styles.
- `app/orbit/orbit.module.css`: page composition, responsive styles and CSS mascot fallback.
- `content/site.ts`: page copy and the static commands list.
- `components/orbit-showcase.tsx`: client-side WebGL loader, mascot button and fallback.
- `components/orbit-showcase-engine.ts` and `components/scene/`: the camera, scroll mapping, path and rendering resources.
- `app/layout.tsx`: metadata and font preloads.

## Production notes

Set `NEXT_PUBLIC_SITE_URL=https://YOUR_SITE_DOMAIN` when building for a public domain. This supplies the canonical URL for `/` and `/orbit`, and absolute URLs for the social image. Do not set it to a localhost URL in production.

The original `pluto-walk.png` and `pluto-sit.png` sprites are local-only artwork excluded by `.gitignore`. The static export deliberately removes them with `postbuild`; visitors see the CSS mascot fallback instead. To publish the original pixel-art mascot, first secure permission to distribute its artwork, then update the asset policy, remove that export step and build with `NEXT_PUBLIC_PLUTO_SPRITES=true`. Do not commit those private local files by accident.

Pluto's current v1 commands include `/digest`, `/upcoming meetings`, `/upcoming events`, `/event add`, `/event cancel`, `/help` and `/optout`. The landing page lists these commands and describes the automatic meeting reminder. Miro support requires configuration and the shared workspace has not been verified in production.
