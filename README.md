<div align="center">

<img src="build/logo.svg" alt="Clearwise" width="112" height="112" />

# Clearwise

**A calm, safe PC cleaner and tune-up app for Windows 10 and 11.**

One check finds what is slowing your PC down, explains it in plain words, and fixes it with your permission.

[![Latest release](https://img.shields.io/github/v/release/sunnykanojia0207/clearwise?label=release&color=1f6fe8)](https://github.com/sunnykanojia0207/clearwise/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-1f6fe8.svg)](LICENSE)
![Windows 10 | 11](https://img.shields.io/badge/Windows-10%20%7C%2011-1f6fe8.svg)

[Download](#download) · [Features](#features) · [Safety](#safety) · [Build from source](#build-from-source) · [Architecture](#architecture)

</div>

---

## Why Clearwise

- **Plain language.** Every finding says what is wrong, why it matters and what the button will do. Technical tools stay behind an *Advanced tools* switch.
- **Measured, not promised.** Clearwise only reports what it can measure on your PC: bytes found, boot time, the programs using your memory, real sensor readings.
- **Safe by design.** Nothing is deleted without a scan, a review and a confirmation, and every delete passes a guard that refuses system and personal folders.
- **Private.** No account, no telemetry, no server.

## Download

Get the latest version from the [Releases page](https://github.com/sunnykanojia0207/clearwise/releases/latest):

| File | Use |
|---|---|
| `Clearwise.Setup.<version>.exe` | Installer (recommended) |
| `Clearwise-<version>-portable.exe` | Runs without installing |
| `SHA256SUMS.txt` | Checksums to verify the downloads |

Requires Windows 10 (1809 or later) or Windows 11, 64-bit. The installer version opens in about a second; the portable version unpacks itself on each launch, which takes several seconds. The app is not code-signed yet, so Windows SmartScreen may ask you to confirm the first time (*More info*, then *Run anyway*).

## Features

### Check my PC
One scan covers junk files, free space, memory, startup apps, power settings, internet, drive and battery health, graphics drivers, unwanted apps, browsers, app updates and privacy. Results are sorted into problems and suggestions, each with a reason and a fix. *Fix recommended* applies only the safe fixes.

### Home dashboard
- Quick actions: one-click safe clean, internet speed test, Windows updates, PC report
- Live tiles for processor, memory, free space, temperature and fans, battery, graphics card and internet
- Free space on every drive, the programs using the most memory, recent activity
- Quick controls for performance mode, battery charge limit and refresh rate

### Clean up
- **Storage**: where the system drive's space goes (folders, apps, app data, page file, hibernation, OneDrive, restore points) with a fast folder drill-down
- **Junk files**: about 30 locations, including temp files, update leftovers, caches, crash dumps, browser and app caches. Each item shows where it is, how old it is and whether you will need it. Optional weekly automatic cleaning
- **Big files** and **duplicate files**: fast search across your folders and drives; duplicates go to the Recycle Bin
- **Apps**: uninstall, spot bloatware and trialware, update through winget
- **Developer files** *(advanced)*: `node_modules`, build output, virtual environments and package caches

### Speed up
- **What's running**: every program with live CPU, memory and disk use, plain explanations, and *End process* (Windows-critical processes protected)
- **Graphics**: integrated and dedicated GPUs, driver age, and a per-app choice of power-saving or high-performance GPU
- **Windows updates**: pending updates and drivers, installed in one step, with failures explained
- **Startup apps**, **Internet** (speed and latency test, one-click fixes, DNS) and **Speed & health** (boot time, drive and battery health, power plans, deep Windows cleanup, fixes by symptom)

### Your PC
- **Live sensors**: processor load, clock per thread, power draw and whether it is slowed by heat; temperatures; graphics card temperature, power and clocks; battery voltage, current and health; memory use
- **Fan speeds** on ASUS laptops, read from the same firmware values the manufacturer's app uses
- **Laptop controls**: performance mode, battery charge limit and keyboard light (ASUS), and screen refresh rate with an automatic low rate on battery (any PC)
- **Every component**: memory sticks per slot, drives with health and wear, displays, motherboard and BIOS, network, audio, camera, Bluetooth and USB

### Protect and everyday helpers
- **Recover files**: restore from the Recycle Bin, or recover permanently deleted files with one full scan that combines the file table (real names and folders), Windows restore points (intact earlier copies) and a deep signature scan of free space (works after a format and on USB drives and memory cards). Results stream in by category with an honest recovery chance, and files are recovered to another drive
- **Privacy**: Windows' own switches for ads, suggestions, tracking and diagnostic data, plus a browser check for unwanted extensions and notification spam
- **Tray and alerts** for a full drive, overheating or full memory; **cleanup history**; a shareable **PC report**; **search** with Ctrl+K

### Deliberately left out
Registry cleaning, RAM "boosting", prefetch clearing, network "optimizers" and driver updaters. They do not make a PC measurably faster and can break things.

## Safety

- **Review first.** Risky items (Recycle Bin, phone backups, chat media) are never selected for you.
- **IDs, not paths.** The interface can only refer to items a scan found; it cannot ask for an arbitrary path to be deleted.
- **A guard on every delete.** Drive roots, personal folders, program folders, `.git` folders and Windows system folders are refused.
- **Careful deletion.** Files are removed one by one; links are removed without touching their targets; files in use are skipped.
- **Reversible where possible.** Startup, privacy, GPU and laptop settings use Windows' or the firmware's own switches and can be turned back.
- **Allow-listed hardware control.** Laptop controls can only send a fixed set of settings and values.

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Build from source

Requirements: Windows 10 or 11, [Node.js](https://nodejs.org/) 22 or later, Git.

```bash
git clone https://github.com/sunnykanojia0207/clearwise.git
cd clearwise
npm install
npm run dev
```

| Command | Purpose |
|---|---|
| `npm run dev` | Start the app with hot reload |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | Type-check the project |
| `npm run build` | Production build |
| `npm run dist` | Installer and portable build in `release/` |

## Architecture

Clearwise is an Electron app with a sandboxed React interface and a Node main process.

- The **interface** has no direct system access. It calls a small, typed API through Electron's context bridge.
- The **main process** validates every request, keeps the results of each scan, and does the system work in feature modules.
- **Windows access** goes through PowerShell with inputs passed as encoded data, never as script text, plus small compiled helpers for fast folder sizing and firmware reads. Administrator steps ask through one Windows prompt per action.

```
electron/     main process: window, IPC, safety guard, features
src/renderer/ React interface: pages, components, styles
src/shared/   types shared by both sides
tests/        unit tests and opt-in system probes
build/        logo and app icons
```

Built with Electron, React, TypeScript, Vite and Vitest. Pages are split into their own chunks and loaded on demand, so the window opens quickly. Design notes are in [DESIGN.md](DESIGN.md).

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, conventions and the safety rules every change must follow.

## License

[MIT](LICENSE) © 2026 Sunny Kanojia. Clearwise is an independent project and is not affiliated with any hardware or software vendor. It changes files and settings at your request and is provided without warranty; creating a restore point before larger changes is recommended.
