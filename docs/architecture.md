# Architecture

[← Docs index](README.md)

## At a glance

- **No build step.** Plain HTML, CSS and eight classic scripts loaded with `defer`.
- **One shared namespace.** Every module attaches to `window.Ygg`; no imports, no bundler.
  Classic scripts (rather than ES modules) also keep `file://` previews of the scene
  working (the windows' content needs http, see [pages.md](pages.md)).
- **One dependency, on demand.** PDF.js is vendored in `vendor/pdfjs/` and imported
  (as ES modules, with dynamic `import()`) only when a PDF window first opens.
- **Content is data.** Pages read PDFs, Markdown and CSV lists from `content/` at
  runtime, so adding a paper or post needs no code change.
- **Procedural and deterministic.** The tree and the pane circuits are generated at
  page load from fixed seeds (~20 ms), so every visitor sees the same artwork and no
  geometry is shipped as data or images.
- **Vector all the way down.** All drawing happens on 2D canvases using world-space
  geometry and a camera transform. Each redraw happens at the current zoom and device
  pixel ratio, so nothing is ever a scaled bitmap.

## Modules

| File | Namespace | Responsibility | Uses |
| --- | --- | --- | --- |
| `js/theme.js` | `Ygg.theme` | Everforest palette + font stack | none |
| `js/circuit.js` | `Ygg.buildTree`, `Ygg.rng`, `Ygg.path` | Tree generator; seeded PRNG; polyline measuring / stroking | none |
| `js/chip.js` | `Ygg.chip` | Package geometry, pane styling, leads, usage meters, activity | `Ygg.theme` |
| `js/panes.js` | `Ygg.panes` | Dense circuitry in panes, hidden names, pane pulses, hover light | `Ygg.theme`, `Ygg.rng`, `Ygg.path`, `Ygg.chip.panes` |
| `js/markdown.js` | `Ygg.markdown` | Markdown → HTML for blog posts | none |
| `js/pages.js` | `Ygg.pages` | Windows over the scene: hash routes, CSV lists, PDF and post views | `Ygg.markdown`; PDF.js, loaded on demand |
| `js/cmdline.js` | `Ygg.cmdline` | The `/` command line: matching, completion menu, jumping to a page | `Ygg.pages.open`, `Ygg.landing` (at runtime) |
| `js/landing.js` | `Ygg.landing` | Builds everything, owns the canvases, camera, loop, tree signals, hover, clicks, statusline; publishes the page list and the hover preview for the command line | all of the above |

```mermaid
graph LR
  theme[theme.js<br/>Ygg.theme] --> chip[chip.js<br/>Ygg.chip]
  theme --> panes[panes.js<br/>Ygg.panes]
  circuit[circuit.js<br/>Ygg.buildTree / rng / path] --> panes
  chip --> panes
  circuit --> landing[landing.js]
  chip --> landing
  panes --> landing
  theme --> landing
  markdown[markdown.js<br/>Ygg.markdown] --> pages[pages.js<br/>Ygg.pages]
  pdfjs[(vendor/pdfjs<br/>on demand)] -.-> pages
  pages --> landing
  pages --> cmdline[cmdline.js<br/>Ygg.cmdline]
  cmdline <-.-> landing
```

The script order in `index.html` must respect these arrows: `theme`, `circuit`,
`chip`, `panes`, `markdown`, `pages`, `cmdline`, `landing`. The dotted arrows are
runtime-only: `landing` asks `Ygg.cmdline.active()` each frame, and `cmdline` reads
`Ygg.landing` when it first opens, so either order would work between those two.

## Page structure

```html
<main>                                       <!-- made inert while a window is open -->
  <nav class="nav" id="nav"></nav>           <!-- hidden links behind the nav panes (landing.js) -->
  <section class="hero" id="hero">          <!-- 400vh tall: provides the scroll distance -->
    <div class="stage">                      <!-- position: sticky; fills the viewport -->
      <canvas id="circuit"></canvas>         <!-- base layer: static artwork -->
      <canvas id="signals"></canvas>         <!-- fx layer: everything animated -->
    </div>
  </section>
</main>
<div class="overlay" id="overlay" hidden>    <!-- the window (pages.js), above the stage -->
  <section class="win" role="dialog">…</section>
</div>
<footer class="statusline">…</footer>       <!-- fixed, vim/lualine style -->
<div class="cmdline" id="cmdline">…</div>    <!-- the "/" command line row and its menu (cmdline.js) -->
```

The stage is `100dvh` minus the statusline height (`--statusline-h`, 26px), so the
scene is framed in the area above the statusline. While the hero scrolls past, the
sticky stage stays pinned, and scroll position becomes camera zoom.

## Coordinate systems

| Space | Unit | Origin / orientation | Used by |
| --- | --- | --- | --- |
| **World** | ≈ 1px of `Website .png` | Chip centre at `(0, 0)`, `y` down | All geometry |
| **Tree grid** | `G = 16` world units | Node `(i, j)` is at world `(16i, 16j)` | `circuit.js` |
| **Pane grid** | `G = 1.6` world units | Centred in each pane's content rect | `panes.js` |
| **Screen** | CSS px | Stage top-left | Pointer events, statusline |
| **Canvas** | device px | Canvas top-left | Backing store |

The camera always looks at the world origin (the chip is the centre of the tree), so
the only camera parameter is the zoom `s` (CSS px per world unit):

```
screen = (stageWidth / 2, stageHeight / 2) + world · s
ctx.setTransform(s·dpr, 0, 0, s·dpr, canvasWidth / 2, canvasHeight / 2)   // worldTransform()
world  = (screen − stageCentre) / s                                       // hover hit-testing
```

Line widths are expressed in world units, so they scale with the zoom like real copper
traces, with a floor in screen pixels so nothing becomes thinner than ~1px when zoomed
out (`traceWidth(s) = max(2.4, 1.1 / s)` for the tree, `max(0.5, 0.85 / s)` in panes).

## Two-canvas renderer

| Canvas | Contents | Redrawn |
| --- | --- | --- |
| `#circuit` (base) | Background dot grid, tree traces and pads, chip package, pane boards | Only when `dirty`: the camera moved, the canvas resized, a font loaded, or the intro is playing |
| `#signals` (fx) | Tree pulses, leaf flashes, chip meters/activity, pane pulses, hover light, intro growth tips | Every frame (cleared first) |

Keeping the expensive static artwork on its own layer means an idle page only pays
for the small amount of animated drawing. While scrolling, both layers redraw every
frame.

`renderBase(s, intro)` draws, in order:

1. Fill with `bg0`, then switch to the world transform.
2. `drawGrid`: faint dots every 64 world units, only across the visible rect.
3. The tree: `drawGrowing` during the intro, otherwise `drawSettled` (culled tiles,
   one stroke per tile, cached pad paths).
4. `Ygg.chip.draw(ctx, s, 1 − c)`: the package, with empty meters at opacity `1 − c`.
5. `Ygg.panes.drawStatic(ctx, s, c)`: the pane boards at opacity `c`.

Where `c = circuitry(progress)`. The chip and boards are drawn with
`globalAlpha = intro.chip` so they fade in during the intro.

`renderFx(s, dt, now, intro)` draws:

- **During the intro**, only the growth tips (small `fg` squares at the growing ends).
- **Afterwards:**
  1. `Ygg.chip.update` advances meter decay and the I/O graph.
  2. `updateSignals` spawns, moves and retires tree pulses.
  3. The tree pulses, then the leaf flashes.
  4. `Ygg.chip.drawActivity(ctx, 1 − c)` draws the meters.
  5. `Ygg.panes.update(dt, c)` then `Ygg.panes.drawFx(ctx, s, c)`: board pulses and the hover light.

## The frame loop

`frame(now)` calls `draw(now)` and schedules itself with `requestAnimationFrame`.
`draw(now)`:

```mermaid
flowchart TD
  A[dt = clamp now − last, 0..50ms] --> B[target = scrollTarget]
  B --> C{progress far from target?}
  C -- yes --> D[ease progress toward target<br/>1 − e^−9·dt; mark dirty]
  C -- no --> E[snap progress = target]
  D --> F[intro = introState now]
  E --> F
  F --> G{intro playing or just ended?}
  G -- yes --> H[mark dirty]
  G -- no --> I
  H --> I[s = zoomAt progress]
  I --> J{dirty?}
  J -- yes --> K[renderBase s, intro]
  J -- no --> L
  K --> L[updateHover s]
  L --> M[renderFx s, dt, now, intro]
  M --> N[updateStatus target, s]
```

`dt` is clamped to 50 ms so a backgrounded tab doesn't teleport pulses when it returns.
The very first frame is drawn synchronously at load, so the canvas is never blank.

## Scroll → progress → zoom

`.hero` is `400vh` tall and the stage is one viewport tall, so there are three viewports
of scrolling.

```js
progress target = clamp((scrollY − hero.offsetTop) / (hero.offsetHeight − stage.offsetHeight), 0, 1)
```

The displayed `progress` follows the target with exponential smoothing (rate 9/s),
which gives the zoom a little inertia. Under `prefers-reduced-motion` it snaps
instead.

`zoomAt(p)` interpolates the zoom **logarithmically** between two framings, eased with
smoothstep:

```js
s0 = min(stageW, stageH) · 0.94 / (2R + 2G)                       // whole tree fits, with margin
s1 = (2/3) · min(stageW / 250, stageH / 308)                       // package = 2/3 of the screen
s  = s0 · (s1 / s0) ^ smoothstep(p)
```

Interpolating in log space makes each scroll step feel like the same relative zoom.
The package is `250 × 308` world units, so on landscape screens it ends at 2/3 of the
height, and on portrait phones at 2/3 of the width. Typical end zoom is about 3.8× on a
1440×900 desktop.

## Intro

Plays once per page load unless disabled (`window.YggOptions = { intro: false }`, set
before `landing.js` runs) or the user prefers reduced motion.

| Time (s) | What happens |
| --- | --- |
| 0 → 0.55 | Chip package fades in (`intro.chip`) |
| 0.35 → 2.95 | Traces grow outward from the leads, ease-out `1 − (1 − g)^2.2` |

Growth is driven by distance-from-pin: `circuit.js` records each node's path length
`d` from its pin, and `drawGrowing` draws every edge whose start is within the current
`reveal` distance, cutting the edge that is still growing at `reveal`. Pads pop in as
the growth front reaches them. Tree pulses and chip activity start when the intro ends.

## Meters ↔ circuitry crossfade

```js
circuitry(p) = smoothstep(clamp((p − 0.35) / 0.35, 0, 1))   // 0 until 35%, 1 from 70%
```

- `1 − c` scales the usage meters (`chip.js`).
- `c` scales the pane boards and their pulses (`panes.js`). `Ygg.panes.update` does nothing
  while `c = 0`, so boards cost nothing when zoomed out.
- Hover is only enabled once `c > 0.6`, when the boards are legible.

## Hover pipeline

1. `pointermove` and `pointerdown` on the stage store the last client position. A mouse
   `pointerleave` clears it; touch pointers keep it, so a **tap** lights a pane until
   the next tap elsewhere.
2. Each frame `updateHover(s)` converts the pointer to world space and asks
   `Ygg.panes.hit(x, y)` for the nav pane under it (whole pane rectangle).
3. If no pane is under the pointer but a nav link has keyboard focus, that link's pane
   is used instead; failing that, the pane of the command line's best match
   (`Ygg.landing.preview`), so typing `/res` lights Resume.
4. On change it calls `Ygg.panes.setHover(board)`, and toggles `cursor: pointer` for
   panes that have an `href`.
5. `updateStatus` shows `~/<page>` in the statusline path while a pane is hovered.

Because hit-testing runs every frame against the current camera, hover stays correct
while the page is zooming under a stationary mouse.

A `click` on the stage hit-tests the same way (`boardAt`) and clicks the pane's hidden
link; on touch, only a tap on the already lit pane does. See
[nav-panes.md](nav-panes.md#navigation).

## Statusline

`updateStatus` writes only when a value changes (`setText` caches the last text):

| Segment | Content |
| --- | --- |
| `#sl-mode` | `COMMAND` while the command line is open (`Ygg.cmdline.active()`), else `ZOOM` while progress is still easing toward the scroll target, else `NORMAL`; also sets `body[data-mode]`, which recolours mode + position green / yellow / aqua |
| `#sl-path` | The open window's route (`~/blog/hello-world`, from `Ygg.pages.path()`); else `~/resume`, `~/github`, … while a nav pane is hovered; else `~/yggdrasil` |
| `#sl-hint` | `scroll ↓ · / to jump`, fades out over the first 4% of progress |
| `#sl-zoom` | `s / s0`, e.g. `1.00x` → `3.76x` |
| `#sl-pos` | vim-style `Top` / `NN%` / `Bot` |

## Resize, DPR and fonts

- `resize()` sizes both backing stores to `stage size × dpr`, with `dpr` capped at 2 and
  the total capped at 9 MP per canvas for very large displays. It only reallocates
  when the size actually changes, because reallocating clears the canvas.
- A `ResizeObserver` on the stage calls `resize()` and, if it reallocated, redraws
  **synchronously** inside the observer callback (before paint), so resizing never
  flashes blank.
- Pane titles are canvas text in JetBrains Mono. When `document.fonts.load` resolves,
  the base layer is marked dirty and redrawn with the real font.

## Performance notes

- **Generation**: tree ≈ 13 ms, all 21 pane boards ≈ 5–8 ms, once at load (measured in Firefox).
- **Tree culling**: polylines are bucketed into 160-unit tiles, each a cached `Path2D`
  with a bounding box. Only tiles intersecting the view are stroked. Pad paths are
  cached per tile and rebuilt only when the pad radius changes (zoomed far out on
  small screens).
- **Text LOD**: pane titles are skipped when smaller than 4.5 CSS px.
- **Idle cost**: one fx-layer redraw per frame (≈ 22 tree pulses, chip meters, and
  once zoomed in ~75 short board pulses). The base layer is untouched.
- **Scrolling cost**: base layer redraws every frame (tree strokes for visible tiles,
  chip, boards). This is the heaviest path. If it ever becomes a problem on low-end
  devices, the first lever is lowering the `dpr` cap.

## Accessibility

- Both canvases are `aria-hidden`; the hero section has a descriptive `aria-label`.
- `prefers-reduced-motion`: no intro, no zoom easing (the camera follows the scroll
  directly), far fewer tree pulses (1.4/s, at most 6), and a quieter chip.
- Each nav pane is backed by a real, visually hidden link in `<nav id="nav">`, so the
  pages are reachable by keyboard, screen readers and crawlers. Focusing one zooms the
  camera in and lights its pane, which is the visible focus indicator.
- Windows are `role="dialog"` with `aria-modal`; while one is open the page behind it
  is `inert`, Esc closes it, and focus returns to where it was. See
  [pages.md](pages.md#the-window).
- The command line's input is a `combobox` over a `listbox` of matches, with
  `aria-activedescendant` on the highlighted one; its messages are a `status` region.
  Closing it returns focus to where it was.
