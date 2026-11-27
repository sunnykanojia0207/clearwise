# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.2.0] - 2026-11-27

### Added
- **Windows updates** page: pending Windows and driver updates from Windows' own update service, install in one step, and recent history with failures explained.
- **Tray icon and alerts**: optional; warns when the drive is almost full, the PC stays very hot, or memory stays full. Quick actions: open, Check my PC, quick clean.
- **Cleanup history**: every cleanup is logged with the space it freed; total shown on Home and in Settings.
- **Save a PC report**: a self-contained HTML report of hardware, health and findings, from Home or Hardware.
- **Search (Ctrl+K)**: type what you need and jump to it.
- **Settings** page: theme, tray, start with Windows, alerts, history.

## [1.1.0] - 2026-11-27

### Added
- **Hardware** section: live processor, temperature, GPU, battery and memory gauges with history; detailed cards for processor, memory (per-slot sticks), storage (health, usage, admin-only temperature and wear), displays, motherboard and BIOS, battery, input, audio and camera, network and Bluetooth, USB devices and Windows.
- Hardware inventory is read once in the background after launch, so the page opens instantly.

## [1.0.0] - 2026-11-27

### Added
- **Check my PC**: one scan with plain-language problems and suggestions, Fix buttons and *Fix recommended*.
- **Storage**: system-drive breakdown, fast folder drill-down, OneDrive free-up, restore-point limit, automatic page file.
- **Junk files**: about 30 cleanup locations with per-folder details, file ages and "will you need it" notes; weekly automatic cleaning.
- **Big files**, **Duplicate files** (content hash, empty folders, broken shortcuts) and **Apps** (uninstall, bloatware flags, winget updates).
- **Developer files** (Advanced): project build folders and package-manager caches.
- **What's running**: grouped processes with CPU, memory and disk use, explanations, End process and a locked-file finder.
- **Graphics**: Intel, NVIDIA and AMD GPUs, NVIDIA temperature and power, driver age, per-app GPU preference.
- **Startup apps**, **Internet** tools and **Speed & health** (boot time, drive and battery health, antivirus, update errors, drivers, maintenance and fixes by symptom).
- **Privacy**: 13 switches, activity-trace clearing and a browser check.
- Simple mode by default with an Advanced tools switch; light and dark themes; Windows 11 Mica.
- Safety guard on every delete, ID-only destructive IPC, sandboxed renderer.
- 43 unit tests and opt-in read-only system probes.
