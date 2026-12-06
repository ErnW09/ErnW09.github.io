# Pages: windows, content and routes

[← Docs index](README.md)

Clicking a lit navigation pane follows its link (see [nav-panes.md](nav-panes.md#navigation)),
and so does typing `/` and its name anywhere on the site ([the command line](nav-panes.md#command-line)).
GitHub opens in a new tab; Resume, Publications and Blog open a **window**: a TUI pane
floating over the scene. `js/pages.js` owns the windows, `js/markdown.js` renders blog
posts, PDF.js (vendored in `vendor/pdfjs/`) draws PDFs, and everything they show comes
from files under `content/`, so adding a paper or a post never needs a code change.

## Adding content

```
content/
  resume/resume.pdf                  the resume
  publications/publications.csv      one row per paper
  publications/…                     the papers' PDFs, anywhere (paths are relative to the CSV)
  blog/blog.csv                      one row per post
  blog/…                             the posts' Markdown files (and their images)
```

| To… | Do |
| --- | --- |
| Set the resume | Put the PDF at `content/resume/resume.pdf` (replace it to update) |
| Add a paper | Put its PDF under `content/publications/` and add a row to `publications.csv` |
| Add a post | Put its `.md` under `content/blog/` and add a row to `blog.csv` |

New rows show up the next time someone opens the window: lists are fetched again (with
`cache: 'no-cache'`, a cheap revalidation) every time a window is opened from the
landing page.

### CSV format

```csv
# Lines starting with # are comments.
date,title,venue,pdf
2026-06-01,"A Paper Title, With a Comma",ISCA 2026,papers/a-paper-title.pdf
```

```csv
date,title,markdown
2026-12-05,Hello world,posts/hello-world.md
```

- **Columns are positional**: publications are `date, title, venue, pdf`; the blog is
  `date, title, markdown`. A first row whose first cell is `date` is a header and is
  skipped.
- **Quoting** is standard CSV (RFC 4180): wrap a field in `"…"` if it contains a comma
  or a line break, and write a literal `"` as `""`. Surrounding spaces are trimmed;
  blank lines are ignored.
- **Dates** should be `YYYY-MM-DD`, `YYYY-MM` or `YYYY` (`/` or `.` separators also
  work). The list shows the date exactly as written and sorts newest first; rows with
  the same date keep their CSV order. Anything else is sorted by what `Date.parse`
  makes of it, or last if it can't be parsed.
- **File paths** are relative to the CSV (`papers/x.pdf` → `content/publications/papers/x.pdf`).
  A paper with an empty path is listed greyed out and can't be opened (useful for
  "to appear").
- **Entry ids** (the last part of the URL, `#/blog/<id>`) come from the file name
  without its extension, lower-cased, with other characters turned into `-`:
  `posts/Hello_World.md` → `hello-world`. Renaming a file changes its link. Two files
  with the same name get `-2`, `-3`, … in CSV order.

## Routes

Windows are addressed by the URL hash, so each one has a link that can be shared and
the browser's back button closes it:

| Hash | Window |
| --- | --- |
| (none) | none: the landing page |
| `#/resume` | the resume PDF |
| `#/publications` | the list of papers |
| `#/publications/<id>` | one paper's PDF |
| `#/blog` | the list of posts |
| `#/blog/<id>` | one post |

Any `<a href="#/…">` on the page opens a window (a document-level click handler in
`pages.js` turns it into `history.pushState`), so a Markdown post can link to another
window too. The command line takes the same paths: `/blog/hello-world`. Unknown sections
are ignored; an unknown id shows a "nothing called …" message.

### History

- Opening a window from the page, or a list entry from a list, **pushes** a history
  entry that records where it came from (`history.state = { ygg: true, from }`).
- **Return** (the button, Esc, `q` or `h`) goes up one level: entry → list → closed. If
  the current entry came from its parent, that is just `history.back()`, so history
  doesn't fill up with windows. Otherwise, for example after arriving through a shared
  link, the current entry is **replaced** with the parent instead.
- **Browser back / forward** (`popstate`) and hand-edited hashes (`hashchange`) re-render
  whatever the hash says.

## The window

```
 ┌ .win: flat bg-dim fill ───────────────────────────────────────────┐
 │ ╭─[←]─ publications › Paper title ────────────────────────────╮   │  .win-head on the border
 │ │                                                             │   │
 │ │  .win-body: list, PDF pages, post or message (scrolls)      │   │
 │ │                                                             │   │
 │ ╰───── ISCA 2026 · 2026-03 ─ p 1/3 [−] 120% [+] ─ open x.pdf ↗╯   │  .win-foot on the border
 └───────────────────────────────────────────────────────────────────┘
```

The markup lives in `index.html` (`#overlay` → `.win` → `.win-frame`), and its anatomy is
the same as a chip pane in `chip.js`. The fill is the outer box, the border is inset
from it, and labels sit on the border line on a patch of the fill colour
(`borderLabel`). The return button is boxed so it reads as a button; on hover or keyboard
focus it inverts to the accent colour.

| Part | Content |
| --- | --- |
| Title | Section, then `›` and the entry's title; ellipsised when long |
| Footer | List: count and key hints. PDF: venue · date (papers), page and zoom (`p 1/3 [−] 120% [+]`), an "open … ↗" link to the raw file and key hints. Post: key hints. Key hints are hidden on devices without hover and under 720px; under 560px the venue and file name go too ("open ↗") |
| Accent | The colour of the pane it came from: green for Resume and Blog (cores), blue for Publications (`io`) |
| Statusline | `#sl-path` shows the route as a path, e.g. `~/blog/hello-world` (`Ygg.pages.path()`) |

While a window is open:

- the overlay covers everything above the statusline, with the scene dimmed behind it;
- `<html class="win-open">` sets `overflow: hidden`, so the page can't scroll (and so the
  camera can't zoom);
- `<main>` is `inert`, so focus stays in the window;
- focus moves into the window: to the selected row in a list, the scrolling area of a
  post or PDF, and the return button for messages. On close it goes back to whatever
  had it before, such as a nav link.

### Lists

A TUI picker: a header row (`date  title  venue`) and one row per entry. Every row is a
real link (`<a href="#/publications/<id>">`), so middle-click and "copy link" work. The
columns share one CSS grid (`subgrid`), so they line up across rows. Under 640px each row
becomes two lines: date and venue, then the title.

The selection is simply the focused row (`a.row:focus`: `bg1` background, an accent `▌`
bar, accent title). Moving the mouse over a row focuses it, so there is only ever one
highlight. Opening a list selects the newest entry, or the one you just came back from.

### PDFs

PDFs are drawn by [PDF.js](https://github.com/mozilla/pdf.js) (Mozilla, Apache-2.0),
vendored in `vendor/pdfjs/`; its README there gives the version and how to update it.
The pages sit straight on the window's fill, a gap apart, and look the same in every
browser and on phones. Text stays selectable and links stay clickable.

- **Loaded on first use.** The first PDF window fetches the library, its worker and its
  stylesheet (about 660 KB gzipped in all), so the landing page never pays for them. The
  stylesheet goes in before `css/style.css`, so the site's rules win. One worker serves
  every document.
- **The viewer** is PDF.js's `PDFViewer` component, inside `<div class="pdf">` (which
  PDF.js requires to be absolutely positioned). It renders only the pages near the view,
  each with a text layer (selection, find in page) and a link layer.
- **Zoom.** Pages fit the window's width, up to 125% (PDF.js's `auto`), and keep fitting
  as the window resizes until you zoom by hand: `+` / `-`, the footer's `[−]` `[+]`
  buttons, or Ctrl + wheel (and trackpad pinches, which arrive as Ctrl + wheel). `0`, or
  clicking the percentage, fits the width again.
- **Links.** Web links open in a new tab, `mailto:` links open the mail app, and links
  within the PDF (contents, references) scroll to their target.
- **Loading and errors.** Loading shows progress. A missing file, a file that isn't a PDF
  and a password-protected PDF each get a one-line message.
- **Fallback.** If PDF.js can't run (a browser too old even for its legacy build, or its
  files failed to load), the browser's own viewer is used in an `<iframe>`, after a
  `HEAD` request checks the file exists. Browsers without one
  (`navigator.pdfViewerEnabled === false`) get an "open … ↗" link.
- The footer always links the raw file, for downloading, printing or full-screen reading.
- Not vendored: PDF.js's CJK character maps. A PDF with CJK text in fonts it doesn't
  embed would need them (copy `cmaps/` from the package and pass `cMapUrl` to
  `getDocument` in `showPdf`).

### Posts

The Markdown file is fetched and rendered by `Ygg.markdown` into `<article class="md">`:

- The post is headed by its CSV title and date. If the file starts with its own `#`
  heading, that heading is kept instead and the CSV title is not repeated.
- Relative links and images resolve against the post's own file, so
  `![](img/fig.png)` next to `posts/x.md` loads `posts/img/fig.png`. A link to another
  post's `.md` file opens that post's window (any `#fragment` on it is dropped).
- Links to `#heading` scroll the window to that heading (heading ids are prefixed
  `md-`, so `#setup` finds `id="md-setup"`).
- Web links open in a new tab, so the post stays put.
- Styling (`css/style.css`, "Markdown posts") is a terminal Markdown viewer's.
  Headings keep their `#` markers and use Everforest's vim colours by level (red,
  orange, yellow, green, blue, purple). Code blocks are bordered panes with the
  language set into the border. Lists use `-` markers in the accent colour.

### Keys

| Key | List | Post | PDF | Message |
| --- | --- | --- | --- | --- |
| `Esc` `q` `h` | close | back to list | back | back |
| `↑` `↓` / `k` `j` | move selection | scroll | scroll | |
| `g` `G` / `Home` `End` | first / last | top / bottom | top / bottom | |
| `Enter` `l` | open | | | |
| `+` `=` / `-` / `0` | | | zoom in / out / fit width | |

Space and Page Up / Down scroll posts and PDFs as usual, and `/` opens the
[command line](nav-panes.md#command-line) from anywhere. Keys are ignored while Ctrl,
Alt or Meta is held, so browser shortcuts still work, and while typing in a text field.

## Markdown support

`Ygg.markdown(src, { resolve })` returns an HTML string. It covers the everyday subset of
CommonMark and GitHub-flavoured Markdown:

| Blocks | Inline |
| --- | --- |
| ATX (`#`) and setext (`===`, `---`) headings | `*em*` `_em_`, `**strong**` `__strong__`, `***both***` |
| Paragraphs; hard breaks (two trailing spaces or `\`) | `~~strike~~` |
| Fenced code (```` ``` ```` / `~~~`, with a language) and indented code | `` `code` `` (any number of backticks) |
| Block quotes, nested | `[text](url "title")`, `[text][ref]`, `[ref][]`, `[ref]` |
| Bullet, ordered (with a start number) and task lists (`- [x]`), nested; tight or loose | `![alt](src "title")`, images inside links (badges) |
| Thematic breaks (`---`, `***`, `___`) | `<https://…>`, `<me@example.com>`, bare `https://…` URLs |
| Pipe tables with `:--` / `:-:` / `--:` alignment; `\|` for a literal pipe | Backslash escapes; entities (`&copy;`) |
| Reference definitions `[ref]: url "title"` | |
| YAML front matter at the very top (skipped) | |

Deliberately **not** supported:

- **Raw HTML**: it is escaped and shown as text, so a post can never inject markup or
  script. URLs with schemes other than `http(s)`, `mailto` and `tel` (and `data:image/…`
  for images) become `#`.
- Footnotes, math, definition lists, emoji shortcodes, syntax highlighting.

Emphasis is matched with regular expressions rather than CommonMark's full delimiter
algorithm, so unusual nestings (`*a **b* c**`) may render differently from GitHub.
Everyday writing renders the same.

## Recipes

- **Move the content folders**: edit the paths in `SECTIONS` at the top of `pages.js`.
  They are relative to the site root.
- **Change CSV columns**: edit a section's `columns`. The names `date`, `title`,
  `venue` (shown in lists when present) and `file` (the entry's file) are what the code
  reads.
- **Add a section** (e.g. talks): add an entry to `SECTIONS` with an `accent`, a `csv`,
  `columns`, a `view` (`'pdf'` or `'post'`) and a `noun`. Then give it a pane: in
  `landing.js`, set some pane's `PAGES` entry to `{ label, href: '#/talks' }`.
- **A single document without a list** (like the resume): an entry with just `accent`
  and `pdf`.
- **Restyle windows**: the "windows", "lists", "PDF" and "Markdown posts" sections of
  `css/style.css`. Accents are set through `--accent` from `data-accent` on `.win`.
- **Update PDF.js**: follow `vendor/pdfjs/README.md`.
