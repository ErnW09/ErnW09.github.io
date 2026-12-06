# ErnW09.github.io: developer documentation

This is a personal website built as a single, scroll-driven scene. A circuit-board
"world tree" (Yggdrasil) fills the screen: traces fan **in** through the roots,
pass through a chip package in the trunk, and fan **out** into the canopy. Scrolling
zooms the camera from the whole tree down to the chip. Once you are close enough,
the chip's panes turn into dense circuitry that hides the names of the site's pages,
and hovering a pane lights its name up. Clicking it opens that page: a TUI-style window
over the scene (resume, publications, blog) or GitHub in a new tab. Typing `/` and a
page's name (`/resume`) jumps there from anywhere, like vim's command line.

Everything is drawn procedurally on `<canvas>` with vector geometry, so it stays sharp
at every zoom level. The site has no build step and no framework. Besides one web font,
its only dependency is PDF.js, vendored and loaded only when a PDF opens. The pages'
content (PDFs, Markdown posts, and CSV lists of them) lives in `content/` and is read
at runtime.

**Adding a paper or a blog post?** See [pages.md](pages.md#adding-content): drop the file
under `content/` and add one CSV row.

## Quick start

```sh
# from the repository root
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` directly from disk also shows the scene (the scripts are classic,
non-module scripts), but the windows can't load anything from `content/` over `file://`,
so use the server. See [development.md](development.md) for previewing specific states,
taking screenshots and deploying.

## Repository layout

```
index.html          page skeleton: hidden nav, hero section, two canvases, window, statusline, command line
css/style.css       Everforest custom properties, sticky stage, statusline, command line, windows, lists, PDFs, posts
js/theme.js         Ygg.theme: the Everforest palette and font stack for canvases
js/circuit.js       Ygg.buildTree: procedural circuit-tree generator
                    Ygg.rng, Ygg.path: seeded PRNG and polyline helpers
js/chip.js          Ygg.chip: the chip package (panes, leads, usage meters)
js/panes.js         Ygg.panes: dense circuitry inside panes, hidden page names, hover
js/markdown.js      Ygg.markdown: a small Markdown renderer for blog posts
js/pages.js         Ygg.pages: the windows, hash routes, CSV lists, PDF and post views
js/cmdline.js       Ygg.cmdline: the "/" command line for jumping to a page
js/landing.js       the app: camera, scroll zoom, render loop, signals, hover, clicks, statusline
content/            the pages' content: resume PDF, publications and blog (CSV + files)
vendor/pdfjs/       PDF.js (Mozilla, Apache-2.0), which draws the PDFs; see its README
.nojekyll           tells GitHub Pages to serve files as they are (see development.md)
docs/               this documentation and the original design references
```

Scripts load in that order (`theme → circuit → chip → panes → markdown → pages → cmdline → landing`)
and share one global namespace, `window.Ygg`. See [architecture.md](architecture.md).

## Guides

| Document | Covers |
| --- | --- |
| [architecture.md](architecture.md) | Module structure, coordinate systems, the two-canvas renderer, the frame loop, scroll → zoom mapping, the intro, the meters/circuitry crossfade, hover, resize and performance |
| [circuit-tree.md](circuit-tree.md) | How the tree is generated (octilinear grid, walkers, angular slices, splitting, twigs, mirrored roots), every tuning parameter, the data `buildTree` returns, and the fan-in → fan-out signal pulses |
| [chip-package.md](chip-package.md) | The package layout (with coordinates), TUI pane anatomy, leads, the usage meters and the activity model, and the `Ygg.chip` API |
| [nav-panes.md](nav-panes.md) | The dense pane circuitry, the 3×5 stroke font, how page names are camouflaged, pane pulses, the hover reveal, navigation (clicks, taps, keyboard), the `/` command line, and the `Ygg.panes` API |
| [pages.md](pages.md) | The windows: adding content, the CSV formats, hash routes and history, lists, PDFs (PDF.js), Markdown posts and what Markdown is supported, keys |
| [theme.md](theme.md) | The Everforest palette and where each colour is used, typography, TUI visual conventions, and the statusline |
| [development.md](development.md) | Running, previewing and screenshotting, deploying, common recipes, performance notes, known limitations and next steps |

## Design references

- [`Website .png`](Website%20.png) is the layout mockup: "Circuits out" above, the
  chip package in the middle, "Circuits in" below. The package layout (frame,
  substrate, 4 compute dies around an I/O die, 16 HBM stacks) is reproduced from it,
  at about one world unit per mockup pixel.
- The tree's visual style came from a "Yggdrasil circuit tree" stock illustration: a
  round silhouette of octilinear PCB traces with ring pads at every trace end, a thick
  trunk of parallel traces, and roots that sweep out in ribbons. The image itself is not
  kept in the repository, for licensing reasons.

## Glossary

| Term | Meaning |
| --- | --- |
| **world units** | The coordinate space everything is drawn in. The chip package is centred on `(0, 0)` and `y` grows downward. One unit is about one pixel of the mockup. |
| **progress** | Scroll position through the hero section, `0` (top) to `1` (fully zoomed). |
| **s / zoom** | CSS pixels per world unit at the current progress. |
| **canopy / roots** | The upper (fan-out) and lower (fan-in) halves of the tree. |
| **walker** | A growing trace head in the tree generator. |
| **slice** | The interval of fan angles a walker is responsible for covering. |
| **pane** | A bordered TUI box in the chip: `core0–3`, `io`, `m0–m15` (HBM), plus the substrate. |
| **board** | The dense circuit generated inside one pane (`panes.js`). |
| **nav pane** | A pane that hides a page name: `core0` Resume, `core1` GitHub, `core2` Blog, `core3` WIP, `io` Publications. |
| **window** | The floating TUI pane a nav pane opens (`pages.js`), showing a list, a PDF or a post. |
| **route** | The URL hash that names a window, e.g. `#/blog/hello-world`. |
| **command line** | The vim-style `/` prompt below the statusline (`cmdline.js`): `/blog` jumps to the blog. |
| **meters** | The btop-style usage displays shown in panes when zoomed out. |
| **circuitry amount** | `0..1`, how far the panes have turned from meters into boards (driven by progress). |
| **pulse** | A moving signal drawn along a path, in the tree or inside a board. |
| **kick** | An event telling the chip that a signal arrived (`in`) or left (`out`), which drives its meters. |
