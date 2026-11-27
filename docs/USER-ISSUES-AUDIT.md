# User-reported issues audit (2026-11-27)

Sources: Microsoft Q&A, Microsoft Tech Community, ElevenForum, Steam, Apple and HP community threads and tech articles (2024-2026). Reddit could not be fetched by the research tool. Frequency is a synthesis across sources, not a measured count.

| # | What users report | Before | Now in Clearwise |
|---|---|---|---|
| 1-2 | "C: is full, I didn't put anything there" / "System & reserved is huge" | Partial | Storage page: your folders, apps, app data, page file, hibernation, OneDrive, restore points, search index, reserved storage, folder drill-down |
| 3 | PC slow in general | Covered | Check my PC, startup, what's running |
| 4 | 100% disk | Partial | Disk busy % and per-program disk use; plain HDD explanation |
| 5 | RAM 70-90% at idle | Covered | Plus "this is normal" explanation |
| 6 | Antimalware Service Executable CPU | Partial | Two-antivirus detection, "Make scans gentler" (Defender CPU 30%, idle only) |
| 7-8 | Slow after update / update failing with a code | Partial | Recent updates, failed updates with plain-language error meaning, Store "in use" retries filtered out |
| 9 | Slow boot | Covered | Boot time, startup apps |
| 10 | McAfee/Norton pop-ups, bloatware | Missing | "Often unwanted" flag and filter in Apps, Check my PC finding |
| 11-12 | Fan loud, battery drain | Partial | Battery wear, GPU temperature (sleep-study analysis not added) |
| 13 | Wi-Fi keeps dropping | Partial | Detects Wi-Fi power saving, "Keep Wi-Fi on" fix |
| 14 | Browser hijack / fake virus notifications | Missing | Browser check: extensions, notification sites, policy-forced extensions/search |
| 15 | Temporary files never go down (8.6 GB) | Covered | Explained as a known Windows display bug |
| 16 | OneDrive filling C: | Missing | Local vs cloud size, "Free up space" (online-only) |
| 17 | "File is open in another program" | Missing | Lock finder (Restart Manager), close the holding app |
| 18 | Which folder is huge? | Partial | Folder drill-down with fast sizing |
| 19 | System Volume Information huge | Missing | Restore point usage and 3/5/8% limit |
| 21 | iPhone backups | Missing | Cleanup item (review, off by default, strong warning) |
| 22 | WhatsApp / Telegram media | Missing | Cleanup items (review, off by default) |
| 23 | Search index huge | Partial | Index size shown; rebuild exists |
| 24 | Steam shader cache | Partial | Shader caches in every Steam library, dumps, logs, Epic web cache |
| 26 | Driver problems | Partial | Devices with errors listed |
| 27 | Page file set by hand | Missing | Detected, "Let Windows manage it" |
| HW | HDD system drive, low RAM | Not fixable | Detected and explained honestly |

Not added (reason): Outlook OST deletion (data-loss risk), WSL/Docker VHDX compaction (unreliable results, admin + diskpart), Store app startup tasks (registry location unverified), sleep/standby drain report (needs further verification).
