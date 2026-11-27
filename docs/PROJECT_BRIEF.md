# Project brief: Clearwise

**One sentence:** A Windows desktop utility that safely frees disk space (caches, temp files, developer junk, large files) and removes common causes of a slow PC and slow internet, with a polished Apple-style interface.

- **App type:** desktop utility (app-blueprints: desktop/CLI/extension). Single user, local only, no accounts, no server, no telemetry.
- **Industry / compliance:** none regulated. Processes only data on the user's own PC; nothing leaves the machine except anonymous speed-test bytes to Cloudflare and DNS queries during the benchmark.
- **Platforms:** [x] Windows desktop (Windows 10 1809+ / 11). [ ] web [ ] mobile [ ] API.
- **Stack (user-approved 2026-11-27):** Electron 45, React 19, TypeScript 7, Vite 8, Vitest 5, electron-builder 26, lucide-react, Inter (bundled).
- **Deletion policy (user-approved):** permanent deletion after a scan preview; nothing deleted without explicit selection and confirmation.

## Users and journeys
1. **Free space:** Scan → review sizes, folders and file ages → clean → see freed amount. *Accept:* sizes match disk, locked files skipped and counted, nothing outside the catalogue is touched.
2. **Developer cleanup:** find node_modules/build folders in chosen roots → filter by age → delete. *Accept:* only folders proven by a sibling marker; source never touched.
3. **Why is my PC slow:** Activity shows CPU/RAM per program with explanations → end a process. *Accept:* critical Windows processes cannot be ended; elevated processes ask for UAC.
4. **Speed up:** startup toggles, power plan, hibernation, DNS, network repair. *Accept:* every change is reversible or confirmed.

## MVP vs later
- **MVP (built):** all of the above.
- **Later:** scheduled automatic cleaning, duplicate file finder, uninstaller with leftover cleanup, code-signed installer and auto-update, per-app network usage.

## Non-goals
Registry "cleaning", RAM "boosters", driver updaters, or any claim of speed-ups the app cannot measure.
