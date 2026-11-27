# Progress

## 2026-11-27 (session 1)
**Done**
- Electron + React + TypeScript app scaffolded, design system in `DESIGN.md`.
- System layer: safety guard, file-by-file deletion, PowerShell runner with one-prompt elevation.
- Features: Overview, System Junk (with per-folder details, file ages, "what uses it / will you need it"), Developer, Large Files, Activity (processes, memory breakdown, end process), Startup Apps, Network, Performance.
- 32 unit tests pass; read-only system probes pass on the dev PC; type-check and production build pass.
- Screenshot tour (`CLEARWISE_TOUR=<dir> npx electron .`, dev only) reviewed in dark and light.

**Not verified yet (needs a human click, they change the system)**
- Actual cleaning with the UAC prompt, ending an elevated process, switching DNS, network reset, maintenance tasks, startup toggles for all-users entries.
- Installer build (`npm run dist`) and running the packaged app.

**Next**
- Run `npm run dist`, install, and test the destructive flows on a non-critical machine first.
- Code-sign the installer before sharing it (SmartScreen will warn otherwise).

## 2026-11-27 (session 1, later)
**Done**
- Redesign with the taste skills: Geist + Geist Mono, Phosphor icons, cobalt accent with cool neutrals, one radius system, bento Home, skeleton loaders, staggered entry, grain, sparkline. Lucide and Inter removed.
- Simple by default: Home "Check my PC" with plain-language findings, Fix buttons and "Fix recommended"; plain page names; Advanced tools switch hides Developer files, DNS, TCP and network reset.
- New features from web research: Apps (uninstall desktop/Store, winget updates), Duplicate files (content hash, empty folders, broken shortcuts, Recycle Bin), Privacy (13 switches + clear traces), Health (boot time, drives, battery, pending restart, reliability), deep Windows cleanup (cleanmgr handlers), fixes by symptom (Windows Update, Store, print queue, drive check, search index), reduce animations, internet safety check (hosts/proxy), weekly auto-clean with low-disk notification, file-type breakdown.
- Storage details per cleanup item (folders, sizes, file ages, what uses it, will you need it). Activity page with per-process CPU/RAM, explanations and End process.
- Unit tests: 41 pass. Read-only probes pass on the dev PC.

**Not verified (changes the system, needs a person to click)**
- Uninstalling an app, winget update, privacy switches, Windows fixes, deep cleanup, auto-clean schedule firing on Sunday, End process for elevated processes.

- Graphics page: both GPUs (integrated + dedicated) with live usage, video memory, NVIDIA temperature/power/clock via nvidia-smi, driver age with official driver links, apps using each GPU with per-app Auto / Power saving / High performance (Windows UserGpuPreferences), hardware GPU scheduling (Advanced). Check my PC flags old drivers and hot GPUs.
- Simple mode hides TRIM, component cleanup and DISM/SFC repair behind Advanced tools.

## 2026-11-27 (user-issues pass)
- Audited 30 user-reported issues (docs/USER-ISSUES-AUDIT.md) and added: Storage page with fast sizing (FindFirstFileEx helper, ~10x faster), OneDrive free-up, restore point limit, page file fix, lock finder, browser check, bloatware flags, two-antivirus + gentle Defender scans, disk activity, Wi-Fi power fix, update error explanations, problem devices, HDD/RAM honesty, Steam/Epic/Telegram/WhatsApp/iPhone cleanup items.
- Found on the dev PC: 55 GB hand-set page file, Chrome with 11 notification sites, Intel driver from 2021.
