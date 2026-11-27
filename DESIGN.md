# Clearwise design system

Feel: **calm, precise, trustworthy, and understandable without technical knowledge**. It should read like a well-made macOS utility running natively on Windows 11: quiet surfaces, one accent, honest numbers, nothing shouting. References for the principles: macOS System Settings (sidebar, inset grouped lists), Apple's product pages (large tabular numerals, generous space). Principles only; no Apple assets, logos or SF fonts are used.

## Layout
- Window: frameless with the Windows caption buttons overlaid top-right (reserve 150 px). Mica material shows through the sidebar.
- Sidebar 236 px, translucent, with the Advanced tools switch at the bottom. Content panel is opaque and scrolls; content max width 960 px, padding 4 px 44 px 56 px.
- Home uses a bento grid (check-up panel, then four live tiles).
- Toolbar 56 px: page title left, page actions right. The toolbar is the drag region.

## Colour roles (light / dark)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #f3f4f6 | #0f1013 | content panel |
| `--surface` | #ffffff | #17191d | grouped lists, cards |
| `--fill` | rgba(15,23,42,.055) | rgba(226,232,240,.06) | tracks, chips, tiles |
| `--text` | #15171c | #ecedf0 | primary text |
| `--text-2` | #5b626e | #a2a7b1 | secondary text |
| `--text-3` | #868c97 | #7c828d | captions, placeholders (never body copy) |
| `--separator` | rgba(15,23,42,.075) | rgba(226,232,240,.07) | hairlines |
| `--accent` | #2b66e4 (cobalt) | #5b8cff | primary action, selection, focus |
| `--green` | #15803d | #4ade80 | success, fixed |
| `--orange` | #b45309 | #fbbf24 | problems to fix, "review" items |
| `--red` | #c42121 | #f87171 | destructive actions, errors |

One accent only (neutrals are tinted cool to match it). Semantic colours never carry meaning alone; each pairs with a label or icon. The sidebar uses neutral icons; the accent marks only the selected page and the primary action.

## Type
Geist Variable (bundled, offline) for text, Geist Mono for file paths. Tabular numerals for every size and count. Icons: Phosphor, regular weight, one family.

| Role | Size / line | Weight | Tracking |
|---|---|---|---|
| display | 52 / 52 | 640 | -0.045em |
| title-1 | 28 / 32 | 620 | -0.035em |
| title-2 | 20 / 26 | 600 | -0.025em |
| title-3 | 16 / 22 | 600 | -0.015em |
| headline | 13 / 18 | 580 | 0 |
| body | 13 / 19 | 400 | 0 |
| callout | 12 / 17 | 400 | 0 |
| caption | 11 / 14 | 500 | 0 |

## Spacing, radius, depth
- Spacing scale (px): 2, 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Radius (one system): 8 controls and buttons (10 for large), 12 rows and groups, 16 panels and sheets, 6 badges. Nested corners use the smaller radius.
- Depth: groups use a hairline ring plus a 1 px soft shadow; sheets and toasts use `--shadow-2`. In dark mode shadows give way to hairlines.

## Components
- **Sidebar item**: 34 px row, 17 px neutral icon + label. Selected = surface fill with hairline, accent icon (filled weight).
- **Group**: inset list on `--surface`, title (14/600) above, optional footer (12, `--text-3`) below. Rows ≥ 52 px, separators inset to the text start.
- **Button**: primary (accent), secondary (surface + hairline), plain (accent text), danger-text, destructive (red). Heights 30 / 34 / 42. One primary per view.
- **Checkbox / Switch / Radio**: accent when on; 18 px checkbox, 38×22 switch; whole row is the hit target.
- **Badge**: 6 px radius, caption size; neutral, orange "Fix this"/"Review", blue "Admin", green "Fixed"/"OK".
- **Tile**: 32 px neutral icon square; orange for problems, green for done.
- **Skeleton rows** while lists load; **Sparkline** for live CPU history.
- **Sheet**: centred modal, 440 px, radius 16, Esc closes, focus trapped and returned.
- **Toast**: bottom-centre, auto-dismiss 3.8 s, announced to screen readers.

## Motion
200-460 ms, `cubic-bezier(.16,1,.3,1)`. Used for: page entrance (rise), rows rising in one after another on first load, bento tiles, check-up steps, progress, switch thumbs, sheets. Skeleton rows instead of spinners while lists load. A fixed 3.5% grain sits over the content area. `prefers-reduced-motion` disables all of it.

## States
Every data view has idle (explains what it will do + one action), loading (progress with what is being looked at), empty ("Nothing to clean"), error (message in words + retry), and success (what changed, how much).

## Copy
Short, specific, plain words a non-technical person understands: say what is wrong, why it matters, and what the button will do. Technical tools live behind the Advanced tools switch. No em dashes. Buttons say what happens ("Clean 4.2 GB", "Turn off", "Use Cloudflare"). Never claim a speed-up the app cannot measure.
