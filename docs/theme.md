# Theme: Everforest + TUI

[← Docs index](README.md)

The site uses the [Everforest](https://github.com/sainnhe/everforest) colour scheme (dark,
medium contrast) and a terminal-UI look: monospace type, flat colours, bordered panes
with titles in their borders, and a vim-style statusline. There are no gradients, glows
or shadows anywhere.

## Palette

Defined twice, and the two copies must be kept in sync:

- `js/theme.js` → `Ygg.theme`, for everything drawn on canvas;
- `css/style.css` → `:root` custom properties (`--bg0`, `--green`, …), for HTML.

| Name | Hex | Used for |
| --- | --- | --- |
| `bgDim` | `#232A2E` | Pane fills (cores, io, HBM) |
| `bg0` | `#2D353B` | Page / canvas background; pad centres; command line row |
| `bg1` | `#343F44` | Statusline bar; empty meter tracks |
| `bg2` | `#3D484D` | Package frame; graph baseline; command line menu |
| `bg3` | `#475258` | Background dot grid; statusline name/zoom segments |
| `bg4` | `#4F585E` | Block-quote bar in posts |
| `bg5` | `#56635F` | (available) |
| `bgGreen` | `#425047` | Substrate pane fill |
| `bgRed`, `bgYellow`, `bgBlue` | `#514045`, `#4D4C43`, `#3A515D` | (available) |
| `fg` | `#D3C6AA` | Body text; substrate title; intro growth tips; statusline name and zoom segments |
| `green` | `#A7C080` | **Tree traces and pads**, leads, core panes, cool meter level, statusline `NORMAL`; Resume and Blog windows; inline code; the selected command line match and typed letters |
| `yellow` | `#DBBC7F` | Outbound (fan-out) pulses, leaf flashes, HBM panes and layer meters, warm meter level, lit top leads, statusline `ZOOM`; `###` headings |
| `blue` | `#7FBBB3` | Inbound (fan-in) pulses, I/O pane, I/O lanes, lit bottom leads; Publications window; links in posts |
| `aqua` | `#83C092` | I/O throughput graph; hovered links in posts; statusline `COMMAND` |
| `red` | `#E67E80` | Hot core-meter level (> 0.82); `#` headings; window error messages; `E486` in the command line |
| `orange`, `purple` | `#E69875`, `#D699B6` | `##` and `######` headings in posts |
| `grey0` | `#7A8478` | Package frame edge; list column headers; heading `#` markers |
| `grey1` | `#859289` | Substrate border; footer label `ygg-01`; statusline secondary text; window footers; list dates |
| `grey2` | `#9DA9A0` | Block-quote text in posts |

Derived colours: board traces in `panes.js` are the pane accent blended 42% toward
`bgDim` (dim green / blue / yellow). The window backdrop is `bgDim` at 80% opacity.

Markdown heading colours follow Everforest's own vim theme (h1 red, h2 orange, h3
yellow, h4 green, h5 blue, h6 purple), so posts look the way the theme renders
Markdown in an editor.

### Colour semantics

The colours carry meaning:

- **Green** is the board itself: copper, compute.
- **Blue** means data coming **in** (roots → chip, I/O).
- **Yellow** means data going **out** (chip → canopy) and memory.
- Meters go **green → yellow → red** with load, like btop.

## Typography

- **JetBrains Mono** (400, 700, and 400 italic for emphasis in posts) from Google Fonts, falling back to
  `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` (`--mono` /
  `Ygg.theme.font`).
- Canvas text (pane titles, substrate labels) is drawn in the same family. Because canvas
  text doesn't re-render by itself when a web font arrives, `landing.js` waits on
  `document.fonts.load(…)` and then redraws.
- This is the site's only external request. To self-host, download the three faces
  into the repository, replace the Google Fonts `<link>` tags with an `@font-face`
  block, and keep the family name `JetBrains Mono`.

## TUI conventions

Use these when adding UI, so new pieces match:

| Convention | Where it shows up |
| --- | --- |
| Flat fills, no gradients or glow | Everything |
| Rounded single-line borders (`╭─╮`), title set into the top border, optional footer label in the bottom border | Chip panes (`chip.js`, `borderLabel`); windows (`.win-head`, `.win-foot`); code blocks in posts (language in the border) |
| A window takes the accent of the pane that opened it | Windows (`data-accent`) |
| Selection is a highlighted line with an accent bar (`▌`), moved with `j`/`k` or the mouse | Lists in windows |
| Markdown keeps its markup visible where a terminal viewer would (`##` before headings, `-` bullets, `[x]` tasks) | Posts |
| Quantised levels (eighths, like `▁▂▃▄▅▆▇█`) | Core, layer and graph meters |
| Square heads, stepped trails (`█▓▒░`) | Every pulse |
| Square pads in dense areas, ring pads in the open tree | Boards vs tree |
| Lower-case, terse labels (`core0`, `io`, `m12`, `~/resume`) | Pane titles, statusline |
| Mode-coloured status segments | Statusline |
| vim's command line: `/` opens a row under the statusline, with a popup menu of matches above it (Everforest's `Pmenu` `bg2` and `PmenuSel` green) and vim's error codes | Command line ([nav-panes.md](nav-panes.md#command-line)) |
| Respect `prefers-reduced-motion` | Intro, zoom easing, pulse counts |

## Statusline

A fixed bar at the bottom (`--statusline-h: 26px`), styled like lualine with Everforest
colours:

```
 NORMAL  ernw09  ~/yggdrasil                  scroll ↓ · / to jump  1.00x  Top
└──a───┘└──b───┘└────c──────┘                └──────── hint ──────┘└zoom┘└─z─┘
```

| Segment | Element | Style | Content |
| --- | --- | --- | --- |
| a | `#sl-mode` | `green` bg, `bg0` bold text; **yellow** while zooming; **aqua** while the command line is open | `NORMAL` / `ZOOM` / `COMMAND` |
| b | `.sl-name` | `bg3` bg, `fg` text | `ernw09` |
| c | `#sl-path` | `bg1`, `grey1` text | The open window's route (`~/blog/<id>`); else `~/<page>` while hovering a nav pane; else `~/yggdrasil` |
| (fill) | `.sl-fill` | `bg1` | flexible spacer |
| hint | `#sl-hint` | `grey1` | `scroll ↓ · / to jump` (just `scroll ↓` on touch screens); fades out over the first 4% of scroll |
| zoom | `#sl-zoom` | `bg3` bg, `fg` text | current zoom relative to the start, e.g. `2.00x` |
| `/` | `#sl-cmd` | `bg3` bg, `fg` bold; `aqua` while open | Touch screens only: a button that opens the command line |
| z | `#sl-pos` | like segment a | vim-style `Top` / `NN%` / `Bot` |

The mode colour is driven by `body[data-mode]` (`zoom`, `command`), which `landing.js`
sets. Under 560px wide, the path and zoom segments are hidden.

The command line (`cmdline.js`) is a second row of the same height. Opening it moves
the statusline, and any open window, up by one row; on touch screens the row opens
above the statusline instead, so the `/` button doesn't move.

## Layout CSS

| Rule | Purpose |
| --- | --- |
| `.hero { height: 400vh }` | Scroll distance for the zoom (3 viewports). Raise it to make the zoom slower per scroll |
| `.stage { position: sticky; top: 0; height: calc(100dvh − var(--statusline-h)) }` | Pins the canvases while the hero scrolls; framed above the statusline (`100vh` fallback) |
| `.stage canvas { position: absolute; inset: 0 }` | Stacks the base and fx canvases |
