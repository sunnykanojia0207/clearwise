# Clearwise design system

Feel: **calm, precise, trustworthy, and understandable without technical knowledge**. It should read like a well-made macOS utility running natively on Windows 11: quiet surfaces, one accent, honest numbers, nothing shouting. References for the principles: macOS System Settings (sidebar, inset grouped lists), Apple's product pages (large tabular numerals, generous space). Principles only; no Apple assets, logos or SF fonts are used.

## Layout
- Window: frameless with the Windows caption buttons overlaid top-right (reserve 150 px). Mica material shows through the sidebar.
- Sidebar 236 px, translucent, with the Advanced tools switch at the bottom. Content panel is opaque and scrolls; content max width 960 px, padding 4 px 44 px 56 px.
- Home uses a bento grid (check-up panel, then four live tiles).
- Large titles: each page opens with a 30 px title (Home shows a greeting). The 56 px toolbar floats over the content; once the page scrolls, it frosts (blur + `--toolbar-glass`), gains a hairline, and a compact 14 px title fades in. Page actions sit right. The toolbar is the drag region.

## Colour roles (light / dark)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #f5f5f7 | #0d0d0f | content panel |
| `--surface` | #ffffff | #1b1b1e | grouped lists, cards |
| `--fill` | rgba(0,0,20,.05) | rgba(235,235,245,.06) | tracks, chips, tiles |
| `--text` | #1d1d1f | #f5f5f7 | primary text |
| `--text-2` | #5f5f66 | #a7a7ad | secondary text |
| `--text-3` | #85858c | #7d7d84 | captions, placeholders (never body copy) |
| `--separator` | rgba(0,0,20,.08) | rgba(235,235,245,.08) | hairlines |
| `--accent` | #0a6cdf (blue) | #5b9bff | primary action, selection, focus |
| `--green` | #15803d | #4ade80 | success, fixed |
| `--orange` | #b45309 | #fbbf24 | problems to fix, "review" items |
| `--red` | #c42121 | #f87171 | destructive actions, errors |

One accent only, on neutral Apple-like greys. Semantic colours never carry meaning alone; each pairs with a label or icon. The sidebar uses neutral icons; the accent marks only the selected page and the primary action.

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
- Radius (one system): 8 controls and buttons (10 for large), 14 rows and groups, 18 panels, 20 sheets, 6 badges. Nested corners use the smaller radius.
- Depth: groups use a 0.5 px ring plus a soft shadow (`--shadow-1`); hovered tiles lift 2 px to `--shadow-lift`; sheets, toasts and search use `--shadow-2`. In dark mode shadows give way to hairlines.

## Components
- **Sidebar item**: 30 px row, 17 px neutral icon + label. Selected = one shared surface highlight that glides to the item (spring), accent icon (filled weight).
- **Group**: inset list on `--surface`, title (14/600) above, optional footer (12, `--text-3`) below. Rows ≥ 52 px, separators inset to the text start.
- **Button**: primary (accent), secondary (surface + hairline), plain (accent text), danger-text, destructive (red). Heights 30 / 34 / 42. One primary per view.
- **Checkbox / Switch / Radio**: accent when on; 18 px checkbox, 38×22 switch whose knob stretches while pressed; whole row is the hit target.
- **Segmented control**: the selected thumb slides between options (Motion).
- **Badge**: 6 px radius, caption size; neutral, orange "Fix this"/"Review", blue "Admin", green "Fixed"/"OK".
- **Tile**: 32 px neutral icon square; orange for problems, green for done.
- **Skeleton rows** while lists load; **Sparkline** for live CPU history.
- **Sheet**: centred modal, 440 px, radius 20, springs in and out (Motion), Esc closes, focus trapped and returned.
- **Toast**: Sonner, bottom-right, frosted, stacks up to 3; errors stay 6 s.
- **Search (Ctrl+K)**: cmdk palette, fuzzy matching, results grouped by page, selected row filled with the accent.
- **Live numbers**: NumberFlow rolls digits when values change (Home tiles).

## Motion
200-520 ms, `cubic-bezier(.16,1,.3,1)`; `--ease-spring` (slight overshoot) for the sidebar highlight and switch. Libraries: Motion for overlays and the segmented thumb, NumberFlow for numbers. Used for: page sections cascading in (40 ms apart), rows rising in one after another on first load, bento tiles, check-up steps, progress, switch thumbs, sheets. Skeleton rows instead of spinners while lists load. A fixed 3.5% grain sits over the content area. `prefers-reduced-motion` (Windows "Animation effects" off) disables all of it, including Motion (`MotionConfig reducedMotion="user"`).

## States
Every data view has idle (explains what it will do + one action), loading (progress with what is being looked at), empty ("Nothing to clean"), error (message in words + retry), and success (what changed, how much).

## Copy
Short, specific, plain words a non-technical person understands: say what is wrong, why it matters, and what the button will do. Technical tools live behind the Advanced tools switch. No em dashes. Buttons say what happens ("Clean 4.2 GB", "Turn off", "Use Cloudflare"). Never claim a speed-up the app cannot measure.
