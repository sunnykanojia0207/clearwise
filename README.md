<div align="center">

<img src="build/logo.svg" alt="Clearwise logo" width="104" height="104" />

# Clearwise

**Clean, speed up and understand your Windows PC: safely, and in plain language.**

[![Latest release](https://img.shields.io/github/v/release/sunnykanojia0207/clearwise?label=release&color=1f6fe8)](https://github.com/sunnykanojia0207/clearwise/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-1f6fe8.svg)](LICENSE)
![Platform](https://img.shields.io/badge/Windows-10%20%7C%2011-1f6fe8.svg)
![No telemetry](https://img.shields.io/badge/telemetry-none-1f6fe8.svg)

[Download](#download) · [Highlights](#highlights) · [Features](#features) · [File recovery](#file-recovery) · [Safety and privacy](#safety-and-privacy) · [FAQ](#faq) · [Build](#build-from-source)

</div>

---

Clearwise is a free, open-source desktop app that finds what is slowing a Windows PC down, explains each problem in plain words, and fixes it only with your permission. It also recovers deleted files and shows every part of your hardware, live.

## Highlights

- **One check, plain answers.** *Check my PC* looks at storage, memory, startup, internet, drives, battery, drivers, apps and privacy, then lists problems and suggestions with a reason and a fix for each.
- **Cleans what is safe to clean.** Temporary files, caches, update leftovers, big and duplicate files, unused apps and developer build folders, each with where it is, how old it is and whether you will need it.
- **Recovers deleted files.** Restore from the Recycle Bin, or bring back permanently deleted files using the methods dedicated recovery tools combine.
- **Knows your hardware.** Live processor, graphics, temperature, fan, battery and power readings, plus laptop controls on supported models.
- **Safe by design.** Every delete passes a guard that refuses system and personal folders, and nothing happens without a review and a confirmation.
- **Fast and private.** Opens in about a second, runs no background services, has no account and sends no telemetry.

## Download

Get the latest version from the [Releases page](https://github.com/sunnykanojia0207/clearwise/releases/latest).

| File | Best for |
|---|---|
| `Clearwise.Setup.<version>.exe` | Most people. Installs Clearwise and opens in about a second. |
| `Clearwise-<version>-portable.exe` | Running without installing, e.g. from a USB drive. Unpacks itself on each launch, so it starts in several seconds. |
| `SHA256SUMS.txt` | Checking that a download is intact. |

### Requirements

| | |
|---|---|
| Operating system | Windows 10 (version 1809 or later) or Windows 11, 64-bit |
| Disk space | About 320 MB installed |
| Permissions | Runs as a normal user; asks once per action for anything that needs administrator rights |

## Features

### Clean up

| Area | What it does |
|---|---|
| **Storage** | Shows where the system drive's space goes (your folders, apps, app data, page file, hibernation, OneDrive, restore points) with a fast folder drill-down |
| **Junk files** | About 30 locations: temp files, Windows Update leftovers, crash dumps, browser and app caches, old installers. Optional weekly automatic clean |
| **Big and duplicate files** | Fast search across folders and drives; duplicates are compared by content and go to the Recycle Bin |
| **Apps** | Uninstall apps, spot bloatware and trialware, and update apps through winget |
| **Developer files** | `node_modules`, build output, virtual environments and package caches *(advanced)* |

### Speed up

| Area | What it does |
|---|---|
| **What's running** | Every program with live CPU, memory and disk use, plain explanations, and *End process* (Windows-critical processes protected) |
| **Startup apps** | Turn programs that start with Windows on or off, reversibly |
| **Windows updates** | Pending updates and drivers installed in one step, with failures explained |
| **Graphics** | Integrated and dedicated GPUs, driver age, and a per-app choice of power-saving or high-performance GPU |
| **Internet** | Speed and latency test, one-click fixes, Wi-Fi power-saving fix, DNS choice and a safety check for hijacked settings |
| **Speed & health** | Boot time, drive and battery health, power plans, hibernation, deep Windows cleanup and fixes by symptom |

### Your PC

| Area | What it does |
|---|---|
| **Live sensors** | Processor load, clock per thread and power draw, with a plain note when heat or power limits slow it down; temperatures; graphics card temperature, power and clocks; battery voltage, current and health |
| **Fans and laptop controls** | Live fan speeds, performance modes, battery charge limit and keyboard light on ASUS laptops; screen refresh rate with an automatic low rate on battery on any PC |
| **Components** | Memory modules per slot, drives with health and wear, displays, motherboard and BIOS, network, audio, camera, Bluetooth and USB devices |
| **PC report** | A self-contained report of hardware, health and findings to share with someone helping you |

### Everyday

| Area | What it does |
|---|---|
| **Home dashboard** | Quick actions, live tiles, free space on every drive, the programs using the most memory, recent activity and quick controls |
| **Privacy** | Windows' own switches for ads, suggestions, tracking and diagnostic data, plus a browser check for unwanted extensions and notification spam |
| **Tray and alerts** | Optional tray icon with alerts for a nearly full drive, overheating or memory staying full |
| **Search** | Press Ctrl+K and type what you need, such as "battery" or "uninstall" |

### Deliberately left out

Registry cleaning, RAM "boosting", prefetch clearing, network "optimizers" and driver updaters. They do not make a PC measurably faster and can cause problems.

## File recovery

**Recycle Bin.** Everything in the Recycle Bin on every drive, sorted by type, restored to where it was deleted from in one click.

**Deleted permanently.** Set what you are looking for first (file types, extra extensions, a date range and part of the name), then one scan runs three methods behind a single administrator prompt, with results appearing as they are found:

| Method | Finds | Keeps names |
|---|---|---|
| **File table** | Recently deleted files on NTFS drives | Yes, with original folders |
| **Restore points** | Intact earlier copies Windows kept in shadow copies | Yes |
| **Signature scan** | Files in free space by their content (photos, videos, documents, music, archives), including after a quick format and on USB drives and memory cards | No; photos are named by camera date |

Each file is checked before it is offered: blank data is marked *Erased by drive* and mismatched data *Overwritten*, so only files that can really come back are listed. Recovered files are always written to a **different** drive, and the scanned drive is only read.

> **SSD note.** SSDs erase deleted files' data within minutes (TRIM). Recovery works best on hard disks, USB drives and memory cards; for SSDs, restore points or a backup are the best hope.

## Safety and privacy

- **Review before anything changes.** Every clean and recovery shows exactly what will happen and asks for confirmation. Risky items are never selected for you.
- **A guard on every delete.** Drive roots, personal folders, program folders, `.git` folders and Windows system folders are refused, no matter what.
- **IDs, not paths.** The interface can only refer to items a scan found; it cannot ask the system layer to delete an arbitrary path.
- **Reversible where possible.** Startup, privacy, graphics and laptop settings use Windows' or the firmware's own switches and can be turned back.
- **Allow-listed hardware control.** Laptop controls can only send a fixed set of settings and values.
- **No data leaves your PC.** No account, no telemetry, no server. The only network use is the speed test, the DNS benchmark and app updates through winget.

Please report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Performance

Clearwise is built to stay out of the way:

- The window opens in about a second; pages load on demand and are prepared in the background.
- System queries run in two long-lived background workers instead of starting a new process each time.
- When minimized to the tray, it checks disk, memory and temperature every two minutes and does nothing else.

## FAQ

**Windows SmartScreen warns me when I open it.**
Clearwise is not code-signed yet, so Windows does not recognise the publisher. Choose *More info*, then *Run anyway*. You can verify the download against `SHA256SUMS.txt`.

**Why does it ask for administrator permission sometimes?**
Only for actions that need it, such as cleaning Windows system caches, reading a drive directly for file recovery, or reading drive temperatures. Each action asks once; everything else runs as a normal user.

**Will it delete something important?**
Every delete passes a guard that refuses system and personal folders, items that need judgement are never pre-selected, and you confirm before anything is removed.

**Can it recover a file I deleted from my SSD?**
Often not: SSDs erase deleted data automatically. Clearwise checks each file's data and says so honestly instead of recovering an empty file.

## Build from source

Requires Windows 10 or 11, [Node.js](https://nodejs.org/) 22 or later and Git.

```bash
git clone https://github.com/sunnykanojia0207/clearwise.git
cd clearwise
npm install
npm run dev
```

| Command | Purpose |
|---|---|
| `npm run dev` | Start the app with hot reload |
| `npm test` | Unit tests |
| `npm run typecheck` | Type-check the project |
| `npm run build` | Production build |
| `npm run dist` | Installer and portable build in `release/` |

**Architecture.** An Electron app with a sandboxed React interface and a Node main process. The interface has no direct system access and talks to the main process through a small, typed API; the main process validates every request and does the system work through PowerShell (inputs passed as encoded data, never as script text) and small compiled helpers for fast file listing, firmware reads and file recovery.

```
electron/      main process: window, IPC, safety guard, feature modules
src/renderer/  React interface: pages, components, styles
src/shared/    types shared by both sides
tests/         unit tests and opt-in system probes
build/         logo, icons and installer artwork
```

Design notes are in [DESIGN.md](DESIGN.md) and the version history in [CHANGELOG.md](CHANGELOG.md).

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, coding conventions and the safety rules every change must follow.

## License

[MIT](LICENSE) © 2026 Sunny Kanojia.

Clearwise is an independent project and is not affiliated with Microsoft, ASUS or any other hardware or software vendor. It changes files and settings at your request and is provided without warranty; creating a restore point before larger changes is recommended.
