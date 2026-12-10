# AGENTS.md

LooK is a Node.js (ES modules) CLI and web editor that turns a website URL into a product demo video. Entry point: `bin/repovideo.js` (commands `look` and `repovideo`). Read [README.md](README.md) first.

## Setup

```bash
npm install
npx playwright install chromium   # recording needs Chromium
```

Node.js 22.20+ or 24.5+ (see `engines` in package.json) and FFmpeg on PATH. AI steps need `OPENAI_API_KEY`; `GROQ_API_KEY` is optional. Copy `.env.example` to `.env` for the hosted server settings. Never print or commit keys.

The package name `look-demo` on npm belongs to a different project. Do not tell users to `npm install -g look-demo` or `npx look-demo`.

## Commands

```bash
npm test                  # vitest run (tests/unit, tests/integration)
npm run lint              # eslint src/ bin/ (warnings only today)
npm run typecheck         # tsc --noEmit
npm run build:ui          # builds ui/ into ui/dist
node bin/repovideo.js serve --no-open   # web editor on http://localhost:3847
node bin/repovideo.js quick https://example.com
```

Some unit tests need the native `better-sqlite3` build, so do not install with `--ignore-scripts` if you want the whole suite green.

## Layout

- `bin/repovideo.js`: CLI entry point (commander); heavy modules are imported inside each command
- `src/v2/`: pipeline (recorder, auto zoom, cursor and click effects, captions, batch, post-process, server)
- `src/v2/server.js`: Express server behind `look serve`; serves `ui/dist` and falls back to `ui/` when unbuilt; any unknown GET returns `index.html`
- `src/auth`, `src/billing`, `src/db`: accounts, Stripe billing, SQLite (`src/db/schema.sql`)
- `ui/`: Vite web editor. Static files for the hosted site (robots.txt, sitemap.xml, llms.txt, og.png) live in `ui/public/` and are copied to `ui/dist`
- `docs/`: MkDocs sources, published separately at https://look-docs.modelcontextprotocol.name
- `plugins/look-demo-video/`: Claude Code plugin with the `make-demo-video` skill
- `tests/`: Vitest suites

## Rules

- ES modules only; prefer async/await; add JSDoc to public functions.
- `ui/dist` is build output and is gitignored. Edit `ui/index.html`, `ui/src/` and `ui/public/`, never `ui/dist`.
- Keep README commands true: check flags against `bin/repovideo.js` before documenting them.
- Write a failing test first for a bug fix, next to the existing tests.
- Only record sites you own or have permission to record; page content is sent to OpenAI.
- Deploy: the hosted server runs on Cloud Run; see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Terminal handling

- Run commands in background terminals and close them when they finish.
- In GitHub Codespaces agent-spawned terminals may be hidden; that does not mean they are broken. If one hangs, kill it and start a new one.
