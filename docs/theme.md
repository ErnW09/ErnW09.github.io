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
| `bg0` | `#2D353B` | Page / canvas background; pad centres |
| `bg1` | `#343F44` | Statusline bar; empty meter tracks |
| `bg2` | `#3D484D` | Package frame; graph baseline |
| `bg3` | `#475258` | Background dot grid; statusline name/zoom segments |
| `bg4`, `bg5` | `#4F585E`, `#56635F` | (available) |
| `bgGreen` | `#425047` | Substrate pane fill |
| `bgRed`, `bgYellow`, `bgBlue` | `#514045`, `#4D4C43`, `#3A515D` | (available) |
| `fg` | `#D3C6AA` | Body text; substrate title; intro growth tips; statusline name and zoom segments |
| `green` | `#A7C080` | **Tree traces and pads**, leads, core panes, cool meter level, statusline `NORMAL` |
| `yellow` | `#DBBC7F` | Outbound (fan-out) pulses, leaf flashes, HBM panes and layer meters, warm meter level, lit top leads, statusline `ZOOM` |
| `blue` | `#7FBBB3` | Inbound (fan-in) pulses, I/O pane, I/O lanes, lit bottom leads |
| `aqua` | `#83C092` | I/O throughput graph |
| `red` | `#E67E80` | Hot core-meter level (> 0.82) |
| `orange`, `purple` | `#E69875`, `#D699B6` | (available) |
| `grey0` | `#7A8478` | Package frame edge |
| `grey1` | `#859289` | Substrate border; footer label `ygg-01`; statusline secondary text |
| `grey2` | `#9DA9A0` | (available) |

Derived colour: board traces in `panes.js` are the pane accent blended 42% toward
`bgDim` (dim green / blue / yellow).

### Colour semantics

The colours carry meaning:

- **Green** is the board itself: copper, compute.
- **Blue** means data coming **in** (roots → chip, I/O).
- **Yellow** means data going **out** (chip → canopy) and memory.
- Meters go **green → yellow → red** with load, like btop.

## Typography

- **JetBrains Mono** (400 and 700) from Google Fonts, falling back to
  `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` (`--mono` /
  `Ygg.theme.font`).
- Canvas text (pane titles, substrate labels) is drawn in the same family. Because canvas
  text doesn't re-render by itself when a web font arrives, `landing.js` waits on
  `document.fonts.load(…)` and then redraws.
- This is the site's only external request. To self-host, download the two weights
  into the repository, replace the Google Fonts `<link>` tags with an `@font-face`
  block, and keep the family name `JetBrains Mono`.

## TUI conventions

Use these when adding UI, so new pieces match:

| Convention | Where it shows up |
| --- | --- |
| Flat fills, no gradients or glow | Everything |
| Rounded single-line borders (`╭─╮`), title set into the top border, optional footer label in the bottom border | Chip panes (`chip.js`, `borderLabel`) |
| Quantised levels (eighths, like `▁▂▃▄▅▆▇█`) | Core, layer and graph meters |
| Square heads, stepped trails (`█▓▒░`) | Every pulse |
| Square pads in dense areas, ring pads in the open tree | Boards vs tree |
| Lower-case, terse labels (`core0`, `io`, `m12`, `~/resume`) | Pane titles, statusline |
| Mode-coloured status segments | Statusline |
| Respect `prefers-reduced-motion` | Intro, zoom easing, pulse counts |

## Statusline

A fixed bar at the bottom (`--statusline-h: 26px`), styled like lualine with Everforest
colours:

```
 NORMAL  ernw09  ~/yggdrasil                                   scroll ↓  1.00x  Top
└──a───┘└──b───┘└────c──────┘                                 └ hint ┘└zoom┘└─z─┘
```

| Segment | Element | Style | Content |
| --- | --- | --- | --- |
| a | `#sl-mode` | `green` bg, `bg0` bold text; **yellow** while zooming | `NORMAL` / `ZOOM` |
| b | `.sl-name` | `bg3` bg, `fg` text | `ernw09` |
| c | `#sl-path` | `bg1`, `grey1` text | `~/yggdrasil`, or `~/<page>` while hovering a nav pane |
| (fill) | `.sl-fill` | `bg1` | flexible spacer |
| hint | `#sl-hint` | `grey1` | `scroll ↓`; fades out over the first 4% of scroll |
| zoom | `#sl-zoom` | `bg3` bg, `fg` text | current zoom relative to the start, e.g. `2.00x` |
| z | `#sl-pos` | like segment a | vim-style `Top` / `NN%` / `Bot` |

The mode colour is driven by `body[data-mode="zoom"]`, which `landing.js` sets.
Under 560px wide, the path and zoom segments are hidden.

## Layout CSS

| Rule | Purpose |
| --- | --- |
| `.hero { height: 400vh }` | Scroll distance for the zoom (3 viewports). Raise it to make the zoom slower per scroll |
| `.stage { position: sticky; top: 0; height: calc(100dvh − var(--statusline-h)) }` | Pins the canvases while the hero scrolls; framed above the statusline (`100vh` fallback) |
| `.stage canvas { position: absolute; inset: 0 }` | Stacks the base and fx canvases |
