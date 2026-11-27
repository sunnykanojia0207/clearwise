# Clearwise agent rules

Follow the toolkit operating rules in `C:\Users\ASUS\.skpowers\AGENTS.md`. Read `docs/PROGRESS.md` first, then `docs/PROJECT_BRIEF.md` and `DESIGN.md`.

## Project commands
- Install: `npm install`
- Lint / format: none configured yet (TypeScript strict mode is the gate)
- Type check: `npm run typecheck`
- Unit tests: `npm test`
- System probes (read-only, Windows): `PROBE=1 npx vitest run tests/probe.system.test.ts`
- E2E / visual: `npm run build:main && CLEARWISE_TOUR=<folder> npx electron .` (screenshots every page; never presses clean/delete/change buttons)
- Build: `npm run build`
- Installer: `npm run dist`
- Database migration: n/a

## Project rules
- Every delete goes through `electron/lib/safety.ts#assertDeletable`. Never add a path-based delete that skips it.
- The renderer sends IDs, never paths, for anything destructive.
- New cleanup locations go in `electron/features/junkCatalog.ts` with a note in `junkNotes.ts` (what uses it, will it be needed).
- Data passed to PowerShell goes through `$Data` (base64 JSON), never string interpolation.
- UI values come from the tokens in `styles.css` / `DESIGN.md`.
