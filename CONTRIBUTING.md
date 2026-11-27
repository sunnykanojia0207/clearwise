# Contributing to Clearwise

Thanks for helping. Clearwise deletes files and changes system settings, so every change is held to a few firm rules.

## Setup

```bash
git clone https://github.com/sunnykanojia0207/clearwise.git
cd clearwise
npm install
npm run dev
```

Requirements: Windows 10 (1809+) or 11, Node.js 22+.

## Before opening a pull request

```bash
npm run typecheck
npm test
npm run build
```

All three must pass. If you touched Windows integration, also run the read-only probes:

```bash
PROBE=1 npx vitest run tests/probe.system.test.ts
```

## Safety rules (non-negotiable)

1. **Every delete goes through `electron/lib/safety.ts#assertDeletable`.** Never add a path-based delete that skips it. Add a test in `tests/safety.test.ts` for any new allowed location.
2. **The renderer sends IDs, never paths,** for anything destructive. The main process keeps the scan results and maps IDs to paths.
3. **No string interpolation into PowerShell.** Pass inputs through `$Data` (base64 JSON) using `runPS` / `runElevated`.
4. **New cleanup locations** go in `electron/features/junkCatalog.ts`, with an entry in `junkNotes.ts` explaining what writes the files and whether they are needed again. Anything that could be someone's only copy is `risk: 'review'` and `defaultSelected: false`.
5. **No snake oil.** Registry cleaners, RAM boosters, prefetch clearing and similar "tweaks" will not be accepted.
6. **Validate IPC input** in `electron/main.ts` for every new handler.

## Code style

- TypeScript strict mode; no `any` without a reason in a comment.
- UI values come from the tokens in `src/renderer/styles.css`, documented in `DESIGN.md`. Change the token, not the instance.
- Copy is short, specific and understandable without technical knowledge: say what is wrong, why it matters and what the button does. No em dashes.
- Every data view needs idle, loading, empty, error and success states.

## Commit messages

Use the imperative mood and explain why, not only what:

```
Add Steam shader cache cleanup

Users report shader caches of 60 GB across Steam libraries. Caches are
rebuilt on first launch, so they are safe to remove.
```

## Reporting bugs

Open an issue with your Windows version, what you clicked, what you expected and what happened. For security problems, follow [SECURITY.md](SECURITY.md) instead.
