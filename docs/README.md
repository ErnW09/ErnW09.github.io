# ErnW09.github.io: developer documentation

This is a personal website built as a single, scroll-driven scene. A circuit-board
"world tree" (Yggdrasil) fills the screen: traces fan **in** through the roots,
pass through a chip package in the trunk, and fan **out** into the canopy. Scrolling
zooms the camera from the whole tree down to the chip. Once you are close enough,
the chip's panes turn into dense circuitry that hides the names of the site's pages,
and hovering a pane lights its name up.

Everything is drawn procedurally on `<canvas>` with vector geometry, so it stays sharp
at every zoom level. The site has no build step, no framework and no runtime
dependencies besides one web font.

## Quick start

```sh
# from the repository root
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` directly from disk also works: the scripts are classic
(non-module) scripts, so no server is required. See [development.md](development.md)
for previewing specific states, taking screenshots and deploying.

## Repository layout

```
index.html          page skeleton: hero section, two canvases, statusline
css/style.css       Everforest custom properties, sticky stage, statusline
js/theme.js         Ygg.theme: the Everforest palette and font stack for canvases
js/circuit.js       Ygg.buildTree: procedural circuit-tree generator
                    Ygg.rng, Ygg.path: seeded PRNG and polyline helpers
js/chip.js          Ygg.chip: the chip package (panes, leads, usage meters)
js/panes.js         Ygg.panes: dense circuitry inside panes, hidden page names, hover
js/landing.js       the app: camera, scroll zoom, render loop, signals, hover, statusline
docs/               this documentation and the original design references
```

Scripts load in that order (`theme → circuit → chip → panes → landing`) and share one
global namespace, `window.Ygg`. See [architecture.md](architecture.md).

## Guides

| Document | Covers |
| --- | --- |
| [architecture.md](architecture.md) | Module structure, coordinate systems, the two-canvas renderer, the frame loop, scroll → zoom mapping, the intro, the meters/circuitry crossfade, hover, resize and performance |
| [circuit-tree.md](circuit-tree.md) | How the tree is generated (octilinear grid, walkers, angular slices, splitting, twigs, mirrored roots), every tuning parameter, the data `buildTree` returns, and the fan-in → fan-out signal pulses |
| [chip-package.md](chip-package.md) | The package layout (with coordinates), TUI pane anatomy, leads, the usage meters and the activity model, and the `Ygg.chip` API |
| [nav-panes.md](nav-panes.md) | The dense pane circuitry, the 3×5 stroke font, how page names are camouflaged, pane pulses, the hover reveal, and the `Ygg.panes` API |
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
| **meters** | The btop-style usage displays shown in panes when zoomed out. |
| **circuitry amount** | `0..1`, how far the panes have turned from meters into boards (driven by progress). |
| **pulse** | A moving signal drawn along a path, in the tree or inside a board. |
| **kick** | An event telling the chip that a signal arrived (`in`) or left (`out`), which drives its meters. |
