<div align="center">

<img src="build/icon.png" alt="Clearwise icon" width="96" height="96" />

# Clearwise

**A calm, safe cleaner and tune-up app for Windows 10 and 11.**
One button checks your PC, explains what is wrong in plain words, and fixes it with your permission.

[![License: MIT](https://img.shields.io/badge/license-MIT-2b66e4.svg)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0f1013.svg)
![Electron](https://img.shields.io/badge/Electron-45-47848f.svg)
![React](https://img.shields.io/badge/React-19-149eca.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)
![Tests](https://img.shields.io/badge/tests-46%20passing-22a559.svg)

[Features](#features) · [Screenshots](#screenshots) · [Getting started](#getting-started) · [Safety](#safety-model) · [Architecture](#architecture) · [Contributing](#contributing)

</div>

---

## Why Clearwise

Most PC cleaners either do too little, or do risky things (registry "cleaning", RAM "boosting") behind a wall of jargon. Clearwise is built around three ideas:

- **Plain language.** Every finding says what is wrong, why it matters, and what the button will do. Technical tools stay hidden behind an *Advanced tools* switch.
- **Measured, not promised.** It only claims what it can measure on your PC: bytes found, seconds of boot time, the processes using your memory.
- **Safe by design.** Nothing is deleted without a scan, a review and a confirmation. Every delete passes a guard that refuses system and personal folders.

## Screenshots

<p align="center">
  <img src="docs/screenshots/check-results.png" alt="Check my PC results in plain language" width="880" />
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/storage.png" alt="Storage breakdown" /><p align="center"><sub>Storage: where your space actually goes</sub></p></td>
    <td width="50%"><img src="docs/screenshots/graphics.png" alt="Graphics page with Intel and NVIDIA GPUs" /><p align="center"><sub>Graphics: integrated and dedicated GPUs, per-app GPU choice</sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/home.png" alt="Home with Check my PC" /><p align="center"><sub>Home: one button to check everything</sub></p></td>
    <td width="50%"><img src="docs/screenshots/privacy.png" alt="Privacy switches" /><p align="center"><sub>Privacy: ads, tracking and browser checks</sub></p></td>
  </tr>
</table>

## Features

### Check my PC
A single scan covers junk files, free space, memory, startup apps, power settings, internet, drive and battery health, graphics drivers, unwanted apps, browsers, app updates and privacy. Results are sorted into **problems** and **suggestions**, each with a reason and a **Fix** button. *Fix recommended* applies only the safe fixes.

### Clean up
| Area | What it does |
|---|---|
| **Storage** | Settings-style breakdown of the system drive (your folders, apps, app data, page file, hibernation, OneDrive, restore points, search index) and a fast folder drill-down. Frees OneDrive space (online-only files), limits restore-point storage, restores an automatic page file. |
| **Junk files** | About 30 locations: temp files, Windows Update downloads, Delivery Optimization, thumbnails, shader caches, crash dumps, old logs and installers, Recycle Bin, browser caches, app caches (VS Code, Discord, Slack, Teams, Spotify, Steam, Epic, Telegram, WhatsApp) and iPhone backups. Each row expands to show the folders, sizes, file ages, what uses them and whether you will need them. Optional weekly automatic cleaning with a low-disk notification. |
| **Big files** | Files over 100 MB, 500 MB or 1 GB, with a file-type breakdown. |
| **Duplicate files** | Identical files by content (SHA-256, hard links skipped), empty folders and broken shortcuts. Duplicates go to the Recycle Bin. |
| **Apps** | Uninstall desktop and Microsoft Store apps, flag trialware and bloatware, and update apps through winget. |
| **Developer files** *(Advanced)* | `node_modules`, build output and virtual environments by project, plus npm, Yarn, pnpm, Bun, pip/uv, NuGet, Go, Cargo, Gradle, Playwright, JetBrains and Hugging Face caches. |

### Speed up
| Area | What it does |
|---|---|
| **What's running** | Every program grouped, with live CPU, memory and disk use, plain explanations of well-known processes, a memory breakdown, and **End process** (Windows-critical processes are protected). Finds which app is locking a file that won't delete. |
| **Graphics** | Intel, NVIDIA and AMD GPUs: live usage, video memory, NVIDIA temperature, power and clock, driver age with official driver links, and a per-app choice of power-saving or high-performance GPU. |
| **Startup apps** | Turn startup programs on or off with the same reversible switch Task Manager uses. |
| **Internet** | Connection details, speed and latency test, one-click *Fix internet problems*, Wi-Fi power-saving fix, and a hosts/proxy safety check. Advanced: DNS benchmark and switch, TCP auto-tuning, network reset. |
| **Speed & health** | Boot time, drive health and wear, battery capacity, antivirus status, failed updates explained, driver problems, pending restart, reliability score, power plans, hibernation, deep Windows cleanup (Windows.old, update leftovers), fixes by symptom (Windows Update stuck, Store broken, print queue, drive errors, search index), reduced animations. |

### Everyday helpers
| Area | What it does |
|---|---|
| **Windows updates** | Pending Windows and driver updates from Windows' own update service, installed in one step, with recent history and failures explained in plain words. |
| **Tray and alerts** | Optional tray icon with quick actions, and notifications when the drive is almost full, the PC stays very hot, or memory stays full. |
| **Cleanup history** | Every cleanup is logged with the space it freed. |
| **PC report** | Saves a self-contained HTML report of hardware, health and findings to share with someone helping you. |
| **Search** | Press Ctrl+K and type what you need, like "battery" or "uninstall". |
| **Settings** | Theme, tray, start with Windows, alerts and history. |

### Your PC
| Area | What it does |
|---|---|
| **Hardware** | Every component with live readings: processor usage, real clock speed per thread, power draw (CPU, cores, built-in graphics, RAM) and whether it is slowed by heat or power limits; system and GPU temperatures as gauges with history; battery voltage, current, power and health; memory sticks per slot (brand, part number, speed, channel); drives with health, usage and, with one admin prompt, temperature, wear and power-on hours; displays, motherboard and BIOS, keyboard and pointing devices, audio, camera, network, Bluetooth and USB. On ASUS laptops, live fan speeds (RPM) from the ASUS firmware, the same values Armoury Crate shows, plus the graphics card's memory clock and power state. **Laptop controls**: performance mode, battery charge limit and keyboard light on ASUS laptops, and screen refresh rate (with automatic low rate on battery) on any PC. Readings a PC does not expose are labelled as not reported, never estimated. |

### Protect
| Area | What it does |
|---|---|
| **Privacy** | 13 switches using Windows' own settings (advertising ID, suggestions, tips, lock-screen ads, Bing in Start, activity history, Recall, diagnostic data, feedback prompts, app-launch tracking, update sharing), clearing recent files, typed history and clipboard history, and a browser check for extensions, notification-spam sites and policy hijacks. |

### What Clearwise deliberately does not do
Registry cleaning, RAM "boosting", prefetch clearing, TCP "optimizers" and driver updaters are left out: they do not make a PC measurably faster and can break things. No app can make an internet plan faster; the network tools fix the common causes of a slow connection.

## Getting started

### Requirements
- Windows 10 (1809 or later) or Windows 11
- [Node.js](https://nodejs.org/) 22 or later
- Git

### Run from source
```bash
git clone https://github.com/sunnykanojia0207/clearwise.git
cd clearwise
npm install
npm run dev
```

The app runs as a normal user. Actions that need administrator rights ask for permission through one Windows (UAC) prompt each.

### Scripts
| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite and Electron with hot reload |
| `npm test` | Run the unit tests (Vitest) |
| `npm run typecheck` | Type-check the whole project |
| `npm run build` | Build the renderer and main process into `dist/` and `dist-electron/` |
| `npm run dist` | Package a Windows installer and portable build into `release/` |

Read-only checks against the real Windows APIs on your machine:
```bash
PROBE=1 npx vitest run tests/probe.system.test.ts
```

## Safety model

- **Review first.** Nothing is deleted without a scan, a review and a confirmation sheet. Risky items (Recycle Bin, iPhone backups, WhatsApp files) are off by default and marked *Review*.
- **IDs, not paths.** The interface sends the IDs of items the system layer found. It cannot ask for an arbitrary path to be deleted.
- **A guard on every delete.** `assertDeletable` refuses drive roots, personal folders themselves, Program Files (except Steam's cache folders), `.git` folders, and anything in `C:\Windows` except temp, update downloads, dumps and logs.
- **Careful deletion.** Files are removed one by one. Links and junctions are removed without touching their targets, and files in use are skipped and counted.
- **Reversible where possible.** Startup, privacy, GPU and visual-effect changes use Windows' own switches and can be turned back. Duplicates and broken shortcuts go to the Recycle Bin.
- **No data collection.** Clearwise has no account, no telemetry and no server. The only network use is the speed test (anonymous test bytes to Cloudflare), the DNS benchmark and winget updates.

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.

## Architecture

```
┌──────────────────────────────┐   IPC (validated, IDs only)   ┌──────────────────────────────┐
│ Renderer (React 19)          │ ─────────────────────────────▶ │ Main process (Node, Electron)│
│ pages, components, store     │ ◀───────────────────────────── │ features, safety, PowerShell │
└──────────────────────────────┘     contextBridge API          └──────────────┬───────────────┘
        sandboxed, no Node                                                       │
                                                                 Windows APIs: file system, registry,
                                                                 CIM/WMI, performance counters,
                                                                 Restart Manager, winget, nvidia-smi
```

- **Renderer** is sandboxed with context isolation and a strict Content-Security-Policy. It talks to the system only through a narrow, typed API.
- **Main process** validates every IPC argument, keeps the results of each scan, and runs system work through feature modules.
- **PowerShell** calls never interpolate data into script text: inputs are passed as base64-encoded JSON. Administrator steps run through a single UAC prompt per action.
- **Fast sizing** of very large folders uses a small compiled helper around `FindFirstFileEx`, about ten times faster than per-file calls.

### Project structure
```
electron/
  main.ts, preload.ts     window, IPC handlers, contextBridge API
  lib/                    safety guard, file sizing and deletion, PowerShell runner, fast sizing
  features/               junk catalog, storage, apps, processes, GPU, network, health, privacy, ...
src/
  shared/                 types (the UI and system contract) and formatting
  renderer/               React UI: pages, components, store, hooks, styles
tests/                    unit tests and opt-in system probes
docs/                     design notes, progress log, user-issues audit, screenshots
DESIGN.md                 design system (tokens, type, components, motion)
```

### Tech stack
Electron 45 · React 19 · TypeScript 7 (strict) · Vite 8 · Vitest 5 · Geist and Geist Mono · Phosphor Icons · Motion · Sonner · cmdk · NumberFlow · electron-builder

## Design

The interface follows a documented design system ([DESIGN.md](DESIGN.md)): cool neutrals with one cobalt accent, Geist type, a single radius system, skeleton loading states, and motion that switches off when Windows is set to reduce motion. Light and dark themes follow the system setting, and the sidebar uses Windows 11 Mica.

## Roadmap

- Code-signed installer and automatic updates
- Sleep and battery-drain report
- Store apps that start with Windows
- Scheduled duplicate and large-file reminders
- Localization

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, coding conventions and the safety rules every change must follow.

## Acknowledgements

Feature research drew on public documentation and feature lists of CCleaner, BleachBit, Wise Care 365, Glary Utilities, PrivaZer, Windows Disk Cleanup and Storage Sense, Chris Titus WinUtil, O&O ShutUp10++, Bulk Crap Uninstaller, WizTree, Czkawka and CleanMyMac, and on user reports in Microsoft Q&A, Microsoft Tech Community and Windows community forums. See [docs/USER-ISSUES-AUDIT.md](docs/USER-ISSUES-AUDIT.md). Clearwise is an independent project and is not affiliated with any of them.

## Disclaimer

Clearwise changes files and system settings at your request. Create a restore point (available in *Speed & health*) before larger changes. The software is provided "as is", without warranty of any kind; see the [license](LICENSE).

## License

[MIT](LICENSE) © 2026 Sunny Kanojia
