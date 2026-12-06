# Development

[← Docs index](README.md)

## Running locally

No install or build is needed:

```sh
python3 -m http.server 8000      # from the repository root, then open http://localhost:8000
```

Use the server: the windows (resume, publications, blog) `fetch` their CSVs and posts,
and browsers block `fetch` from `file://`. Opening `index.html` straight from disk still
shows the scene, since all scripts are classic scripts. A window then says that the site
needs to be served over http. Without network access, the page falls back to the
system monospace font.

## Deploying

This is a GitHub Pages user site (`ErnW09.github.io`). Pushing to `main` publishes the
repository root; `index.html` is the landing page.

The empty `.nojekyll` file at the root turns off GitHub Pages' default Jekyll build, so
every file is served exactly as it is in the repository. **Keep it.** Jekyll converts
Markdown files to HTML and does not publish the `.md` files themselves, so without
`.nojekyll` every blog post would 404 in production. It would also choke on Liquid
syntax in posts (double curly braces, or a curly brace followed by a percent sign),
which is common in code samples.

Everything in the repository is published, including this `docs/` folder (served as
raw Markdown) and the reference images. To keep a folder out of the site, it has to
live outside the repository (or in another branch).

## Code conventions

- One module per file, wrapped in an IIFE with `'use strict'`, attaching its public API
  to `window.Ygg`. Script order in `index.html` follows dependencies
  (see [architecture.md](architecture.md#modules)).
- Geometry is in **world units** (chip centred at the origin, `y` down). Convert to screen
  space only at the edges (pointer input, the camera transform).
- Generated content is seeded (`Ygg.rng`) so it is deterministic. Purely cosmetic runtime
  randomness (pulse choice, meter kicks) uses `Math.random`.
- Colours come from `Ygg.theme` / CSS custom properties, never hard-coded hex values in
  drawing code.
- JS: 2-space indent, single quotes, semicolons. HTML/CSS: 4-space indent.
- Each file starts with a header comment saying what it owns. Comments explain *why*, or
  describe non-obvious geometry.

## Previewing specific states

| Want to see | How |
| --- | --- |
| Skip the intro | Before the scripts load, set `window.YggOptions = { intro: false }` (e.g. in a test copy of `index.html`) |
| Reduced-motion behaviour | DevTools → Rendering → *Emulate CSS media feature prefers-reduced-motion* |
| Final zoom | Scroll to the bottom; the statusline shows `Bot` |
| Boards and hover | Scroll past ~70% (statusline position ≥ `70%`) and hover a core or I/O pane |
| Mobile | DevTools device mode; tap a pane to light it, tap again to open it |
| A window | Open the page with its route, e.g. `http://localhost:8000/#/blog` or `#/publications/<id>` ([pages.md](pages.md#routes)), or type `/blog` |
| The command line on touch | DevTools device mode (with touch): the `/` button appears in the statusline |
| The PDF fallback (no PDF.js) | In a test copy, rename `vendor/pdfjs/pdf.min.mjs`, then open a PDF window: the browser's own viewer appears. Add `Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', { get: () => false })` in the console first to see the "open ↗" link instead |

### Headless screenshots

Headless Firefox can render the page for visual checks:

```sh
firefox --headless --no-remote --profile /tmp/ygg-profile \
  --window-size=1440,900 --screenshot /tmp/shot.png file:///path/to/test.html
```

Things to know:

- `--screenshot` captures the **top of the document**, ignoring scroll position, and it
  fires right after `load`. So instead of scrolling, **stub `window.scrollY`** in a test
  copy of `index.html`, before the deferred scripts run:

  ```html
  <script>
    window.YggOptions = { intro: false };
    const P = 1; // progress 0..1
    Object.defineProperty(window, 'scrollY', { get: () => P * 3 * innerHeight });
  </script>
  ```

  Because the stage is shorter than the viewport by the statusline height, `P = 1` reads
  as ~99% rather than `Bot`. This doesn't matter for checking visuals.
- Only the synchronous first frame is guaranteed to be in the shot. To capture
  animated state (pulses, meters, hover), use a copy of `landing.js` in which the final
  `frame(performance.now())` is replaced by a loop that calls `draw(t0 + i * 16.7)` a few
  hundred times. To simulate a hover, dispatch
  `new PointerEvent('pointermove', { clientX, clientY, bubbles: true })` on `.stage` first.
- Use absolute paths for `--screenshot` and `--profile`.
- PDFs render after `load`, so they miss the shot. To capture one, delay `load` in a
  test copy, e.g. with an `<img>` served by a local endpoint that answers after a few
  seconds.

Headless Chrome, driven through the DevTools protocol, can test interaction (keys,
clicks, taps). It reports `(hover: none)` like a phone, so key hints hide and the `/`
button shows. Start it with
`--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4`
to get a desktop.

## Common tasks

| Task | Where | Notes |
| --- | --- | --- |
| Change scroll length of the zoom | `.hero { height }` in `css/style.css` | 400vh = 3 viewports of scrolling |
| Change the final framing ("2/3 of the screen") | `zoomAt` → `s1` in `landing.js` | Uses `Ygg.chip.width/height` |
| Change when boards replace meters | `circuitry()` in `landing.js` | Currently 35% → 70% of progress |
| Different tree / density | Seeds and parameters in `landing.js` | [circuit-tree.md](circuit-tree.md#parameter-reference) |
| Add a paper / post, update the resume | `content/` | One CSV row per entry: [pages.md](pages.md#adding-content) |
| Rename / add a page, change a link | `PAGES` in `landing.js` | Letter set and length limits: [nav-panes.md](nav-panes.md#recipes). The command line picks it up too |
| Move content folders, add a section | `SECTIONS` in `pages.js` | [pages.md](pages.md#recipes) |
| Restyle windows, lists or posts | "windows" and below in `css/style.css` | [pages.md](pages.md#the-window) |
| Update PDF.js | `vendor/pdfjs/` | Steps in its README |
| Restyle panes | `STYLE` in `chip.js` | [chip-package.md](chip-package.md#styles) |
| Change colours | `js/theme.js` **and** `:root` in `css/style.css` | [theme.md](theme.md#palette) |
| Make names more / less hidden | Camouflage knobs in `panes.js` | [nav-panes.md](nav-panes.md#camouflage) |
| Intro timing | `INTRO` in `landing.js` | `chipIn`, `growStart`, `grow` (seconds) |
| Pulse traffic | `updateSignals` in `landing.js`; `spawn` / `update` in `panes.js` | Rates, caps, speeds |

## Performance checklist

When adding drawing code:

- Static things go on the **base** canvas, drawn in `renderBase`, so they cost nothing
  while idle. Set `dirty = true` when they need a redraw.
- Animated things go on the **fx** canvas, which is cleared and redrawn every frame. Keep
  per-frame work proportional to what is visible, and skip work entirely when its
  opacity is 0 (as `Ygg.panes.update` does).
- Build `Path2D`s once and stroke them many times; cull by bounding box when they can be
  off-screen.
- Skip text that would render below ~4.5 CSS px.
- Never reallocate a canvas unless its size changed (this clears it).

## Known limitations and next steps

- **WIP has no destination.** Its name lights up, but it is not a link until `core3`
  gets an `href` in `PAGES`.
- **PDF.js weight.** The first PDF window downloads about 660 KB (gzipped) of PDF.js; it
  is cached after that. The vendored copy is the legacy build, for older browsers; the
  modern build would save ~70 KB but needs current browsers.
- **No pinch-zoom inside PDFs on phones.** A pinch zooms the whole page, as the browser
  does. Use the footer's `[−]` `[+]` to re-render the pages larger and sharper.
- **PDF text search.** The browser's find in page only sees pages PDF.js has rendered
  (those near the view). There is no PDF-wide search.
- **Markdown subset.** Posts can't use raw HTML, footnotes or math, and code isn't
  syntax-highlighted ([pages.md](pages.md#markdown-support)).
- **Content after the hero.** The page currently ends at the final zoom; new sections
  can follow the `.hero` section in `index.html`.
- **External font.** JetBrains Mono loads from Google Fonts; self-host it if offline use
  or privacy matters (see [theme.md](theme.md#typography)).
- **Board density on phones.** At phone zoom the boards' grid is under 2px, so they
  read as texture; the lit names stay readable. If that matters, scale `G` in
  `panes.js` with the final zoom.
- **Third-party images.** Keep licensed or watermarked reference material out of the
  repository: everything committed here is public, and Pages serves it. The Yggdrasil
  style reference was removed for this reason, but it remains in the history of commit
  `684d64f` unless that history is rewritten.
- **No automated tests.** Visual checks are manual or via headless screenshots. The
  generators are deterministic, so screenshot diffs would be a cheap regression test if
  needed.
