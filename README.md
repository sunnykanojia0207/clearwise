# Clearwise

A calm, safe cleaner and tune-up utility for Windows 10/11, built with Electron, React and TypeScript.

## What it does
| Section | What you get |
|---|---|
| **Home** | One **Check my PC** button runs every check (junk, free space, memory, startup, power, internet, drive and battery health, app updates, privacy) and explains each finding in plain words, with **Fix** buttons and a safe **Fix recommended**. Live processor, memory, free space and internet tiles. |
| **Junk files** | ~25 locations (temp, Windows Update, Delivery Optimization, thumbnails, shader caches, crash dumps, logs, old installers, Recycle Bin, browser and app caches). Expand a row to see which folders hold the space, how old the files are, what uses them and whether you'll need them. **Weekly automatic cleaning** with a low-disk notification. |
| **Big files** | Files over 100 MB / 500 MB / 1 GB with a file-type breakdown. |
| **Duplicate files** | Identical files by content (SHA-256, hard links skipped), empty folders, broken shortcuts. Duplicates go to the Recycle Bin. |
| **Apps** | Uninstall desktop and Store apps (size, publisher, install date, icon). App updates through winget, one by one or all at once. |
| **What's running** | Every program grouped, live CPU and memory, what each well-known process does, a plain memory breakdown, **End / End all** (Windows-critical processes protected). |
| **Startup apps** | Real icons and publishers; reversible on/off (same switch as Task Manager). |
| **Internet** | Signal, speed test, ping/jitter/loss, **Fix internet problems** button, safety check for hosts-file redirects and proxies. Advanced: DNS benchmark and switch, TCP auto-tuning, network reset. |
| **Speed & health** | Health (boot time, drive health and wear, battery capacity, pending restart, reliability), power plans, deep Windows cleanup (Windows.old, update leftovers, old drivers), hibernation, TRIM, component cleanup, system file repair, restore point, **fixes by symptom** (Windows Update stuck, Store broken, print queue, drive errors, search), reduce animations. |
| **Privacy** | 13 switches (advertising ID, suggestions, tips, lock-screen ads, Bing in Start, activity history, Recall, diagnostic data, feedback prompts, app-launch tracking, sharing updates with other PCs) and clearing recent files, typed history and clipboard history. |
| **Developer files** *(Advanced tools)* | node_modules/build folders by project with age filter; npm, Yarn, pnpm, Bun, pip/uv, NuGet, Go, Cargo, Gradle, Playwright, JetBrains, Hugging Face caches. |

An honest note: no app can make an internet plan faster. The network tools fix the common causes of a slow connection. Snake-oil features are deliberately left out: registry cleaners, RAM boosters, prefetch clearing, TCP "optimizers" and driver updaters.

## Safety model
- Nothing is deleted without a scan, a review, and a confirmation sheet.
- The UI sends **IDs** of items the system layer found, never paths, so it cannot ask for an arbitrary path to be deleted.
- Every delete passes `assertDeletable`: refuses drive roots, user folders themselves, Program Files, `.git`, and anything in `C:\Windows` except Temp, update downloads, dumps and logs.
- Deletion goes file by file: links and junctions are removed without touching their targets, and locked files are skipped and counted.
- Admin tasks run through **one UAC prompt per action**; the app itself runs as a normal user.
- Only caches are cleaned from browsers and apps: no cookies, history, passwords or documents.

## Commands
```bash
npm install
npm run dev        # Vite + Electron with hot reload
npm test           # unit tests (vitest)
npm run typecheck
npm run build      # renderer + main into dist/ and dist-electron/
npm run dist       # Windows installer + portable exe into release/
PROBE=1 npx vitest run tests/probe.system.test.ts   # read-only checks against real Windows APIs
```

## Structure
```
electron/            main process (system access)
  lib/               safety guard, file sizing/deletion, PowerShell runner (incl. elevation)
  features/          junk catalog + notes, projects, large files, processes, startup, network, system
  main.ts preload.ts IPC with input validation; narrow contextBridge API
src/shared/          types (the UI ↔ system contract) and formatting
src/renderer/        React UI: components/, pages/, lib/ (store, hooks), styles.css (tokens from DESIGN.md)
tests/               vitest unit tests + opt-in system probes
```
