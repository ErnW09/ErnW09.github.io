# Pane circuitry and hidden page names

[← Docs index](README.md)

`js/panes.js` fills every pane of the chip with a dense circuit ("board") once the
camera is close enough. Five of them are **navigation panes**: each board hides the
name of a page, routed in the same traces as the circuit around it.

## Behaviour

| Zoom (progress) | Panes show |
| --- | --- |
| 0 – 35% | Usage meters only ([chip-package.md](chip-package.md#usage-meters)) |
| 35 – 70% | Crossfade: meters fade out, boards fade in |
| 70 – 100% | Boards only, with small pulses running through them |

Once boards are more than 60% faded in:

- **Hovering** a nav pane (anywhere in its rectangle) lights its page name up with a
  left-to-right sweep. The rest of the board dims so the name reads cleanly, the cursor
  becomes a pointer, and the statusline path shows `~/<page>`.
- **Clicking** it follows its link (see [Navigation](#navigation)).
- On touch screens, a **tap** does the same as hovering, and the name stays lit until
  the next tap elsewhere. A second tap on the lit pane follows its link.
- Without hovering, the name is camouflaged. Occasional pulses run along the name's
  traces with a longer trail, which gives a rough hint.

The memory panes (`m0–m15`) get boards and pulses too, but no name and no hover.

### Page mapping

Defined in one place, `landing.js`:

```js
const PAGES = {
  core0: { label: 'Resume', href: '#/resume' },
  core1: { label: 'GitHub', href: 'https://github.com/ErnW09' },
  core2: { label: 'Blog', href: '#/blog' },
  core3: { label: 'WIP' },
  io: { label: 'Publications', href: '#/publications' },
};
```

Keys are pane names from `Ygg.chip.panes`. `label` is routed into the board (upper-cased)
and shown, lower-cased, in the statusline. `href` is where a click goes:

- a route (`#/…`) opens a window ([pages.md](pages.md));
- anything else opens in a new tab;
- no `href` (WIP, for now): the name still lights up on hover, but the pane is not a
  link and keeps the normal cursor.

## Board generation

`buildBoard(pane, label)` runs once per pane at load, seeded from a hash of the pane
name, so each board is identical on every visit and independent of the others.

### Grid and spacing

- Pitch `G = 1.6` world units, centred in the pane's `content` rect. A core pane is
  35 × 33 nodes, the I/O pane 81 × 20, and an HBM pane roughly 13 × 15.
- `owner[node]` records which trace occupies each node: `0` for the name, `1…` for
  filler traces, `−1` for free.
- **Clearance rule**: a node may only be added if none of its eight neighbours belongs to
  another trace. Exempt are the node it grows from, and for the first node of a
  branch, the neighbours of the branch point along its own trace. This keeps every
  pair of traces at least two grid steps apart and makes crossings impossible.
- `adj` stores each node's neighbours along its trace. It is used for exemptions and to
  find the name's loose ends.

### The stroke font

Names are written in a tiny octilinear stroke font: each glyph is a list of polylines on
a lattice 3 wide (`x 0…2`) and 5 tall (`y 0…4`), using only 0°/45°/90° segments so
they look like traces:

```
 R            E            S            U            M            E
 ●──●         ●──●            ●──●      ●     ●      ●     ●      ●──●
 │  │         │              ╱          │     │      │╲   ╱│      │
 ●──●         ●─●           ●           │     │      │ ● ● │      ●─●
 │ ╲          │              ╲          │     │      │     │      │
 ●  ●         ●──●         ●──●         ●─────●      ●     ●      ●──●
```

(The sketch is schematic; see `FONT` in `panes.js` for exact coordinates.)

Supported letters: **A B C E G H I L M N O P R S T U W**, the ones the current page
names need.

**Scale**: the lattice unit `k` (in grid steps) starts at 4 and shrinks to fit:

```js
while (k > 2 && (units·k > nx − 3 || 4k > ny · 0.62)) k--     // units = 3·letters − 1
```

The minimum is `k = 2`, which puts parallel strokes exactly two grid steps apart and so
respects the clearance rule. At `k = 2` the name is used even if it slightly exceeds the
`nx − 3` margin. Results: RESUME, GITHUB, BLOG and PUBLICATIONS use `k = 2`; WIP uses
`k = 4`. Letters advance by 3 lattice units (2 for the glyph, 1 gap)
and the name is centred in the board.

Each stroke is rasterised node by node into `owner = 0`, and kept as a measured path
(`letterPaths`) with `x`, its horizontal position across the name (0…1), which is used
for the sweep.

### Camouflage

A name drawn in the same colour as its surroundings is still easy to read if its
strokes stand apart. These steps tie the letters into the network:

| Step | What it does | Knob |
| --- | --- | --- |
| Carry loose ends on | 90% of the name's stroke ends continue as filler traces (outward, then ±45°, then ±90°), so letters don't end in tell-tale pads | `rand() < 0.9` |
| Branch off strokes | 45% of the name's mid-stroke nodes sprout a filler branch | `rand() > 0.45` |
| Straight filler | 40% of filler traces turn rarely (6% per step) and run long and straight like letter strokes; the rest wander (22%) | `pTurn` |
| Dense fill | `2 × nodes` attempts; 35% branch off existing nodes (any node with ≤ 2 neighbours), the rest start fresh traces | attempt count, branch share |
| Same ink | name and filler are one `Path2D`, one colour, one width | (n/a) |

Filler traces are 3–22 steps (fresh) or 3–14 (branches). They turn ±45° with
probability `pTurn`, and ±90° with probability 0.04. Fresh traces get a square pad at
both ends, branches at their free end.

## Drawing

### Static (base canvas): `drawStatic(ctx, s, amount)`

- All boards' traces are stroked at `globalAlpha × amount`, in a **dim** version of the
  pane's accent colour (`blend(accent, bgDim, 0.42)`).
- Line width `max(0.5, 0.85 / s)` world units (never under ~0.85 CSS px).
- Pads are small filled squares in the same dim colour; at this density, rings would
  not read.

### Pulses (fx canvas)

| | Nav pane | HBM pane |
| --- | --- | --- |
| Target concurrent pulses | 9 | 2 |
| Share on the name's strokes | 22% | none |
| Speed (world units/s) | name 12–18, filler 18–32 | filler 18–32 |
| Trail length | name 11, filler 3.5 | 3.5 |

- Direction is random per pulse. Colour is the pane's full accent.
- The trail fades in four steps (`[1, 0.55, 0.3, 0.12]`) behind a square head.
- The long, slow trails on the name's strokes are the intended hint.
- `update` spawns pulses only while below target, at a rate proportional to the target.
  Nothing runs while `amount` is 0.

### Hover light

Per board, `lit = { alpha, draw }`:

- **Hover on**: `alpha` rises to 1 in 0.12 s; `draw` rises to 1 in 0.6 s.
- **Hover off**: `alpha` falls to 0 in 0.35 s, then `draw` resets, so the next hover
  sweeps again.

While `alpha > 0`, `drawFx`:

1. **Hushes** the board: fills the content rect with the pane fill at 50% × `alpha`,
   dimming the pattern underneath.
2. Draws the pane's pulses.
3. Draws every letter stroke from its start up to fraction `f` of its length,
   `f = clamp(draw × 1.7 − x × 0.7)`. Strokes further right start later, which gives the
   left-to-right sweep. Each stroke gets two passes:
   - a **knockout** in the pane fill (`4.2 × lw`), which clears neighbouring filler away
     from the letters;
   - the **lit stroke** in the full accent colour (`1.8 × lw`).

## API

```js
Ygg.panes.build(pages)               // pages: { paneName: 'Label' }; builds a board for every pane
Ygg.panes.drawStatic(ctx, s, amount) // base layer; ctx in world transform
Ygg.panes.update(dt, amount)         // pulses + hover animation
Ygg.panes.drawFx(ctx, s, amount)     // fx layer: hush, pulses, lit name
Ygg.panes.hit(x, y)                  // world point → labelled board under it, or null
Ygg.panes.board(name)                // the board of the pane with that name, or null
Ygg.panes.setHover(board | null)     // the hovered board (null clears)
```

A board exposes `pane` (the `Ygg.chip.panes` entry), `label`, `letterPaths`,
`tracePaths`, `pulses`, `hover` and `lit`.

## Recipes

- **Rename a page**: change its `label` in `PAGES`. Use only the supported letters, or
  add glyphs first (below). The label must fit at `k = 2`, which takes `2 × (3n − 1)`
  grid steps for `n` letters: at most **6 letters in a core pane** (34 steps across 35
  nodes; this is already edge to edge) and **13 in the I/O pane** (76 steps across 81).
  Longer labels overflow the board.
- **Add a glyph**: add an entry to `FONT` with polylines on the 3 × 5 lattice. Rules:
  - integer coordinates only;
  - each segment horizontal, vertical or exactly 45°;
  - parallel strokes at least one lattice unit apart.
  A T-junction is fine: start a stroke on a node of another stroke.
- **Make a pane navigable**: add its pane name to `PAGES` with a `label` and an `href`
  (any pane works, memory panes included). Small panes only fit very short labels.
- **Give WIP a destination**: add an `href` to `core3` (a URL, or a route after adding a
  section in `pages.js`, see [pages.md](pages.md#recipes)).
- **Make names easier to see**: lower the carry-on and branch-off probabilities, raise
  the share of pulses on the name (`0.22` in `spawn`) or their trail (`11`), or draw the
  name a little brighter than the filler in `drawStatic`.
- **Make names harder to see**: the reverse. Also lower the knockout width only if the
  lit name must stay legible.
- **Change when boards appear**: edit `circuitry()` in `landing.js` (currently 35% → 70%),
  and the `> 0.6` hover threshold in `updateHover`.

## Navigation

All in `landing.js`:

- **Real links.** At load, every page with an `href` gets a visually hidden
  `<a data-pane="…">` in `<nav id="nav">`. External links get `target="_blank"
  rel="noopener"`. These are what keyboards, screen readers and crawlers see.
- **Mouse.** A `click` on the stage hit-tests with `boardAt` (the same test hover uses,
  so only once boards are > 60% in) and calls `.click()` on that pane's link. A route
  link is then handled by `pages.js`; an external one opens a tab.
- **Touch.** The first tap only reveals the name, like hovering. `pointerdown` records
  which board was lit before the press (`downLit`), and the click only follows the link
  if it lands on that same board, i.e. on a second tap.
- **Keyboard.** Focusing a link sets `focused`, which `updateHover` lights when nothing
  is under the pointer. If the camera isn't zoomed in yet, focusing also scrolls to the
  end of the hero (smoothly, unless reduced motion), so the lit pane is visible. That
  makes it the focus indicator. The nav is `position: fixed`, so the browser's own
  focus scrolling never fights this. Enter follows the link.
- **Typing.** `/` then a page's name, from anywhere: see [Command line](#command-line).

## Command line

`js/cmdline.js` (`Ygg.cmdline`) is a vim-style command line for jumping straight to a
page, without zooming in to its pane:

```
 blog            ~/blog                ← the matches, best first (vim's popup menu)
 github          github.com/ErnW09 ↗
 publications    ~/publications
 COMMAND  ernw09  ~/blog                                       3.76x  Bot
/b█                                                            ← the command line row
```

- **`/`** anywhere (outside a text field) opens a row below the statusline, as in vim,
  and the mode reads `COMMAND`. Type a page's name and press **Enter**: `/resume`,
  `/github`, `/publications`, `/blog`. GitHub opens in a new tab, the others open their
  window, from the landing page or from inside another window.
- **Matching** is forgiving and case-blind: the start of a name is enough (`/pub`), else
  any part of it (`/hub`), else its letters in order (`/gh`). Ties keep pane order.
- **A route can follow** a section's name: `/blog/hello-world` opens that post,
  `/pub/my-paper` that paper ([routes](pages.md#routes)).
- **The matches** are listed above the statusline, best first, with the typed letters
  in green and where each goes on the right. The best one is highlighted, and its pane
  lights up on the chip as you type (once zoomed in), like vim's incremental search.
- **Tab** completes the highlighted name; Tab again, Shift-Tab or ↑↓ pick another.
  The mouse can click one.
- **Esc**, Ctrl-C, Ctrl-[ or Backspace on an empty line cancel and give focus back.
  Ctrl-U clears the line. A click outside closes it too.
- **No match**: Enter shows vim's `E486: Pattern not found: …` in red in the command
  line row, until the next key, click or 3 seconds.
- **Touch screens** (no hover) get a `/` button in the statusline instead. A tap opens
  the list without the on-screen keyboard (tap the row to type), and a page is one tap
  away. There the row opens *above* the statusline, so the button stays under the finger
  and a second tap closes it.

The pages are the nav panes that have an `href`, in pane order, named by their
lower-cased label. `landing.js` publishes them as `Ygg.landing.pages`, so a new pane
link is a new command with no change here. `Ygg.landing.preview(pane)` lights a pane for
the incremental search (`updateHover` treats it like keyboard focus), and
`Ygg.pages.open(hash)` opens a route. The statusline shows `COMMAND` while
`Ygg.cmdline.active()` is true.

The input is an ARIA combobox (`aria-activedescendant` names the highlighted option),
and its keys never reach the windows' own key handler, so typing `q` or `h` doesn't
close a window. Browsers reserve some shortcuts: Ctrl-W still closes the tab and Ctrl-N
opens a window.
