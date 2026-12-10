# SportsData Live shared project instructions

Before making changes, read `SPEC.md` and the repository-root `CLAUDE.md` when present. Follow the project instructions in `CLAUDE.md` for both Codex and Claude Code. Where the older specification differs, use the more recent project decisions in `CLAUDE.md`.

Maintain shared local instructions in `CLAUDE.md` so both tools read the same source. It is intentionally Git-ignored. Keep private project context out of tracked files. On a checkout without that file, use `SPEC.md`, the repository documentation, and the instructions below.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
