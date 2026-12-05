# The chip package

[← Docs index](README.md)

`js/chip.js` draws the package at the centre of the tree and runs its usage meters. The
dense circuitry that replaces the meters when zoomed in lives in
[`panes.js`](nav-panes.md).

## Layout

The layout reproduces the mockup in [`Website .png`](Website%20.png) at about one
world unit per mockup pixel, centred on `(0, 0)`:

```
                 ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮       15 leads → canopy (signals out)
   ┌─────────────────────────────────────────────┐   package frame
   │ ╭─ ernw09 ────────────────────────────────╮ │   substrate pane
   │ │          [m0 ] [m1 ] [m2 ] [m3 ]        │ │
   │ │   [m15]  [  core0   ] [  core1   ]  [m4]│ │
   │ │   [m14]  [          ] [          ]  [m5]│ │
   │ │          [          io           ]      │ │
   │ │   [m13]  [  core2   ] [  core3   ]  [m6]│ │
   │ │   [m12]  [          ] [          ]  [m7]│ │
   │ │          [m11] [m10] [m9 ] [m8 ]        │ │
   │ ╰──────────────────────────────── ygg-01 ─╯ │
   └─────────────────────────────────────────────┘
                 ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮ ▮       15 leads ← roots (signals in)
```

HBM stacks are numbered **clockwise from the top-left**.

| Element | x range | y range | Notes |
| --- | --- | --- | --- |
| Package frame (`PKG`) | −125 … 125 | −154 … 154 | `Ygg.chip.width` × `height` = 250 × 308; the camera's final framing uses these |
| Substrate (`SUB`) | −115 … 115 | −140 … 140 | Titled `ernw09`, footer `ygg-01` |
| `core0` | −72 … −1.5 | −93 … −26 | Compute die, `die: 0` |
| `core1` | 1.5 … 72 | −93 … −26 | `die: 1` |
| `io` | −72 … 72 | −23 … 23 | I/O die |
| `core2` | −72 … −1.5 | 26 … 93 | `die: 2` |
| `core3` | 1.5 … 72 | 26 … 93 | `die: 3` |
| `m0`–`m3` (top) | −68 … 68, four 31.75-wide | −132 … −96 | `side: 'top'` |
| `m4`–`m7` (right) | 75 … 107 | −93 … 93, four 32-tall | `side: 'right'` |
| `m8`–`m11` (bottom) | 68 … −68, right to left | 96 … 132 | `side: 'bottom'` |
| `m12`–`m15` (left) | −107 … −75 | 93 … −93, bottom to top | `side: 'left'` |

Panes are separated by 3-unit gaps so their borders never merge.

### Leads

One lead per tree pin, top and bottom, at `x = −112 … 112` in steps of 16 (set via
`Ygg.chip.setPins(tree.pinXs)`). Each is a 6.8 × 13 green bar drawn *before* the frame,
so its inner end is tucked under the package edge. The tree's traces start at y = ±160,
the outer end of each lead.

## Pane anatomy (TUI style)

Every pane is drawn by `pane()` the way a terminal UI draws a block:

```
 ┌ pane rect (filled with st.fill) ─────────┐
 │  ╭─ title ─────────────────────╮  ← border line, inset by st.inset, radius st.radius
 │  │                             │
 │  │   content rect (p.content)  │
 │  ╰─────────────────── footer ─╯
 └──────────────────────────────────────────┘
```

- The **fill** covers the whole rect; the **border** is a rounded rectangle inset from it.
- **Titles sit on the border line**. `borderLabel()` paints a backing rectangle in the
  pane's fill colour over the line, then the text. For the backing to stay inside the
  pane, `inset` must be larger than `0.6 × size` (the backing is `1.2 × size` tall,
  centred on the line).
- **Text LOD**: titles are skipped when `size × zoom < 4.5` CSS px, so the zoomed-out
  view has no illegible specks.
- Text uses `700 <size>px JetBrains Mono` (`Ygg.theme.font`).

### Styles

| Kind | Fill | Border / title | Title size | Inset | Radius | Line width |
| --- | --- | --- | --- | --- | --- | --- |
| `sub` (substrate) | `bgGreen` | `grey1` / `fg` | 7 | 4.5 | 4 | 0.9 |
| `core` | `bgDim` | `green` | 5.5 | 3.5 | 3 | 0.8 |
| `io` | `bgDim` | `blue` | 5.5 | 3.5 | 3 | 0.8 |
| `hbm` | `bgDim` | `yellow` | 4.2 | 2.6 | 2.2 | 0.7 |

The package frame itself is a plain `bg2` rectangle with a 1-unit `grey0` edge.

### Content rects

`p.content` is the area inside the border and below the title, where meters (and later
the boards) go. The insets measured from the border line are `top, side, bottom`:

| Kind | Content inset |
| --- | --- |
| `core` | 4.5, 4, 4 |
| `io` | 4.5, 4, 3.5 |
| `hbm` | 3.6, 3, 2.6 |

## Usage meters

All meters are flat rectangles; their empty "track" (`bg1`) is drawn on the base layer
by `draw()`, and their fill is drawn every frame by `drawActivity()`. Fills are
quantised to **eighths**, like the block characters `▁▂▃▄▅▆▇█`.

| Meter | Where | Geometry | Fill |
| --- | --- | --- | --- |
| Cores (`CORES`) | each `core` pane | 3 × 3 cells, 2.5 gaps | Vertical bar from the bottom; colour by level: `green` → `yellow` (> 0.55) → `red` (> 0.82), like btop |
| Lanes (`LANES`) | `io` | 8 top + 8 bottom, 4 tall | Solid `blue` while level > 0.25 |
| Graph (`GRAPH`) | `io`, between lane rows | 32 bars | `aqua` bars; scrolls left one bar every 0.15 s |
| Layers (`LAYERS`) | each `hbm` pane | 4 horizontal bars | `yellow`, filling left to right |
| Leads | top / bottom | over the lead | Top `yellow` (outbound), bottom `blue` (inbound) while level > 0.3 |

### Activity model

Each meter has a level in `0..1` that decays exponentially every frame in `update(dt, idle)`:

| Levels | Decay rate (1/s) |
| --- | --- |
| cores | 1.6 |
| HBM layers | 1.4 |
| lanes | 3.5 |
| leads | 5 |

Levels are raised by **kicks**:

- `kick('in', x)`: a tree pulse reached the bottom lead nearest `x`.
- `kick('out', x)`: a pulse is leaving the top lead nearest `x`.

A kick on side `top` or `bottom`:

1. lights that lead,
2. lights the nearest I/O lane on that side,
3. kicks the nearest HBM stack on that side (one layer to full, sometimes a second partly),
4. kicks 2–4 random cores in the compute die on that side and half (`x < 0` = left die),
5. with 30% chance kicks a random HBM stack anywhere,
6. adds 1 to the I/O throughput accumulator. Every 0.15 s the graph appends
   `min(1, kicks / 2.5 + noise)`.

`update(dt, idle)` also adds a background hum: on average `idle` single-core kicks per
second (`landing.js` passes 2.5, or 0.5 under reduced motion).

### Fading the meters

Both `draw(ctx, s, meters)` and `drawActivity(ctx, meters)` take `meters` in `0..1`.
`landing.js` passes `1 − circuitry(progress)`: meters are fully visible when zoomed out
and gone once zoomed in, where the pane boards take over. Pane fills, borders, titles
and leads are always drawn at full strength; only the meters fade.

## API

```js
Ygg.chip.width            // 250, package width (world units)
Ygg.chip.height           // 308, package height
Ygg.chip.panes            // [{ name, kind, x, y, w, h, content, accent, fill, die?, side? }]
                          //   kind: 'core' | 'io' | 'hbm'; die: 0–3 for cores; side for HBMs
Ygg.chip.setPins(xs)      // lead x positions (call once, before drawing)
Ygg.chip.draw(ctx, s, meters)        // static artwork; ctx must be in world transform
Ygg.chip.drawActivity(ctx, meters)   // meter fills and lit leads (fx layer)
Ygg.chip.update(dt, idle)            // decay + background hum + graph
Ygg.chip.kick('in' | 'out', x)       // signal arrived at / left the lead nearest x
```

`Ygg.chip.panes` is the source of truth for pane geometry; `panes.js` builds its boards
from it, and anything that later needs to hook a pane (navigation, hover states) should
use it rather than duplicating coordinates.

## Recipes

- **Rename a pane title**: the title is the pane's `name`. Changing `name` also
  changes the key used by the `PAGES` map in `landing.js`, so update both.
- **Restyle a kind of pane**: edit `STYLE`. Keep `inset > 0.6 × size`.
- **Move or resize panes**: edit the rectangles in the layout section. Content rects,
  meters and boards are all derived from them. Keep ≥ 3-unit gaps between panes.
- **Change the package size**: edit `PKG` / `SUB`. The camera's final framing reads
  `Ygg.chip.width/height`, so the "2/3 of the screen" rule follows automatically.
  Keep the leads within the new width.
