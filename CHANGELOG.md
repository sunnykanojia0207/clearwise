# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [1.4.0] - 2026-12-04

### Added
- **Recover files**: get back deleted files, by category (Pictures, Videos, Documents, Music, Archives, Other) with search and sorting.
  - *Recycle Bin*: everything in the Recycle Bin on every drive, read straight from its index files; *Restore* puts items back where they were deleted from (a same-name file gets "(restored)" added). No administrator rights.
  - *Deleted permanently*: one **full scan** combines the three methods dedicated recovery tools use, behind a single administrator prompt, with results appearing live and a Stop button that keeps what was found:
    1. **File table** (NTFS master file table): recently deleted files with their real names and original folders, plus an honest chance for each (good, partly overwritten, overwritten) from the drive's free-space map.
    2. **Restore points** (Volume Shadow Copies): intact earlier copies of files that are gone now, with the date of the copy.
    3. **Deep signature scan** (file carving, as in PhotoRec and Windows File Recovery's signature mode): reads the drive's free space for JPEG, PNG, GIF, BMP, WebP, HEIC/AVIF, PDF, Word/Excel/PowerPoint, ZIP, 7z, MP4/MOV/3GP/M4A, MKV/WebM, AVI, WAV and MP3, working out each file's exact length from its own structure. Finds files whose table entry is gone, after a quick format, and on FAT/exFAT USB drives and memory cards. Photos are dated and named from their camera date.
  - **Search filters before scanning**, so a scan looks only for what you need: file types (Pictures, Videos, Documents, Music, Archives, plus extra extensions such as psd or dwg), when the file was deleted or changed (last 24 hours, 7 days, 30 days, a year, or a custom range) and part of the name. Filters run inside the scan engines; the signature scan uses photos' camera dates and shows files without a date as "date unknown".
  - **Honest recovery chance**: every file found in the file table is checked by reading its first bytes. Blank data is marked *Erased by drive* (SSDs wipe deleted data with TRIM) and a known type with the wrong header is marked *Overwritten*, so only files that can really come back are offered. Drive cards show SSD or Hard disk, with a warning before scanning an SSD.
  - A quick scan (file table only) is available for speed. Results can be filtered by type and by how they were found. Recovery copies files to a folder on a different drive (kept apart by method); the scanned drive is only ever read. SSDs are flagged, since TRIM erases deleted data.
  - Signature carving and recovery are tested against a disk image with real files at known offsets: every file is found with its exact size and recovered byte-for-byte.

### Changed
- **Pages open much faster.** PowerShell work now runs in two long-lived background processes instead of a new process per request (each start cost 0.5-1 s), and helper code stays compiled between calls. Slow page data (Startup apps, Internet, Apps, Speed & health, Graphics, Privacy, Storage and more) is fetched quietly in the background after launch, so most pages open with their data ready. Measured on a test PC: first-open data times went from 3-64 s to near-instant after a minute in the app.
- Internet status reads adapters through .NET instead of WMI (13 s to 0.5 s); the weekly-clean check uses schtasks (2.5 s to 0.1 s); What's running reuses its previous CPU sample (about 4 s to under 1 s per refresh).
- Program icons load in parallel and are saved between launches.
- **The window opens faster**: only Home is in the startup code; every other page and the search palette load on first use and are fetched in the background right after the window paints (startup JavaScript 810 KB to 405 KB; first paint about 20% sooner on a test PC). The animation library was replaced with CSS for the same effects (dialogs and search pop in and fade out; switch thumbs glide). Home's secondary cards start just after the first paint, and two cards no longer load their data twice.
- The app package is far smaller: build-only libraries are no longer shipped (app code 41.6 MB to 1.8 MB) and only English Chromium resources are included (48 MB less for the portable version to unpack). The portable version shows a splash screen while it unpacks.

## [1.3.1] - 2026-11-30

### Changed
- **New logo**: a processor chip (your PC) with a health pulse (monitoring and tune-up) and a small sparkle (cleaning) cut out of it, on a deep blue tile. Original artwork, used for the app icon, installer, taskbar, tray and sidebar. A simplified version is drawn for 16-24 px so the tray and small taskbar icons stay legible. Icons are generated from `build/logo.svg` and `build/logo-small.svg` by `scripts/make-icons.cjs` and `scripts/make-ico.py`.
- **README** rewritten: shorter, no screenshots, with a download section.

## [1.3.0] - 2026-11-30

### Changed
- **Redesigned interface**: Apple-style large page titles that shrink into a frosted top bar as you scroll, neutral greys with a single blue accent, softer cards that lift under the pointer, and a greeting on Home.
- **Smooth motion throughout**: the sidebar highlight glides between pages, page sections cascade in, dialogs and search spring open and closed, the theme switch slides, and live numbers on Home roll as they change. All of it turns off when Windows' "Animation effects" setting is off.
- **Notifications** now use Sonner (frosted, stacked, top-right under the title bar).
- **Search (Ctrl+K)** rebuilt on cmdk: fuzzy matching and results grouped by page.
- **Big files and Duplicate files are much faster**: sizes come straight from Windows directory listings, every chosen location is searched at the same time, and developer dependency folders (node_modules, Python virtual environments and similar) are skipped. A timer shows how long a search has been running.
- **Apps**: the update list shows the first 6 with “Show all”, so the uninstall list is no longer a long scroll away.
- **Fan speeds on ASUS laptops**: Hardware shows each fan's live RPM (processor, graphics, and the middle fan where present) with a spinning icon that follows the real speed, read from the same ASUS firmware values Armoury Crate uses. Read-only; no administrator rights needed.
- **A fuller Home dashboard**: quick actions (one-click safe Quick clean, internet speed, Windows updates, save a PC report); three more live tiles (temperature with fan speed, battery charge and health, graphics card); a Drives card with free space on every drive; the programs using the most memory right now; recent activity with time since the last restart (and a nudge after a week); and Quick controls for performance mode, charge limit and refresh rate.
- **Laptop controls** (Hardware): performance mode (Silent, Balanced, Turbo: the firmware's own modes, same as Armoury Crate), battery charge limit (60%, 80%, 100%; set again each time Clearwise starts because many ASUS laptops forget it after a restart), keyboard light brightness, screen refresh rate, and an option to drop to the lowest refresh rate on battery and go back up when plugged in. Only the controls a laptop supports are shown; firmware writes are limited to a fixed allow-list of settings and values.
- The battery-wear suggestion in Check my PC now points to the charge limit.
- **Processor power, throttling and thread speeds** (no admin, no extra driver): live CPU power from the processor's own meters (whole CPU, cores, built-in graphics, RAM) in a new Power use card; a plain-words line saying whether the processor is running at full speed or is being slowed by heat or power limits; one bar per thread showing its current clock; and screen brightness.
- **More graphics card readings**: memory clock and power state (idle, medium, full speed) alongside temperature, power and clock.
- **The window remembers its size and position** (and whether it was maximised) between launches.

### Fixed
- Switching to another page while Check my PC, a scan or a search was running threw the work away, and it started from scratch when you came back. Pages now stay alive once opened (and keep their scroll position); live refreshes pause while a page is hidden so they cost nothing in the background.
- Big files and Duplicate files could take more than 5 minutes on large drives, walking through every file in dependency folders. The fast listing now uses plain tab-separated output: Windows PowerShell 5.1 turned long JSON lists into a different shape, which made the duplicate search fall back to the slow walk.
- Big files never lists Windows profile files (NTUSER.DAT, UsrClass.dat).
- Duplicate files read cloud-only OneDrive files to compare them, which made Windows download them; cloud-only files are now skipped. Big files no longer lists them either (deleting one frees no space on this PC).
- When Clearwise was not the active window, the dark sidebar washed out to light grey with faint labels.
- Notifications appeared bottom-right, on top of the Clean and Install buttons; they now appear top-right.
- The memory tile on Home wrapped onto three lines.
- The intro line under each page title was cut in half at the top of the page.
- Clearwise could start with no window when Windows never reported the window as ready; it now always appears within 4 seconds.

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
