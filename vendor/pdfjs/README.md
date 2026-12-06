# PDF.js (vendored)

[PDF.js](https://github.com/mozilla/pdf.js) by Mozilla, Apache-2.0 (`LICENSE`), used by
`js/pages.js` to draw PDFs inside the site's windows. Loaded only when a PDF window opens.

- Package: `pdfjs-dist@6.5.438` from npm
- Tarball integrity: `sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==`

This is the package's **legacy** build. The modern build relies on JavaScript features
that only the newest browsers have (`Map.prototype.getOrInsertComputed`, `Promise.try`)
with no fallback; the legacy build carries polyfills for them, for about 70 KB more
(gzipped), and so also works for visitors on browsers a few years old.

| File | From the package | Used for |
| --- | --- | --- |
| `pdf.min.mjs` | `legacy/build/` | the library (sets `globalThis.pdfjsLib`) |
| `pdf.worker.min.mjs` | `legacy/build/` | parsing, in a web worker |
| `pdf_viewer.mjs` | `legacy/web/` | the page viewer: lazy rendering, text and link layers (sets `globalThis.pdfjsViewer`) |
| `pdf_viewer.css` | `legacy/web/` | the viewer's layout; the site's own look is in `css/style.css` |
| `standard_fonts/` | `standard_fonts/` | the 14 standard PDF fonts, for files that don't embed them |
| `wasm/` | `wasm/` (openjpeg, qcms, jbig2 only) | JPEG 2000 and JBIG2 images, ICC colour profiles |
| `iccs/` | `iccs/` | CMYK colour conversion |

Only change: the `//# sourceMappingURL` comment at the end of `pdf_viewer.mjs` is
removed, as the source maps aren't vendored. Files are fetched only when a PDF needs them.

Not vendored: `cmaps/` (needed only for CJK text in fonts the PDF doesn't embed), the
scripting sandbox, the renderer worker and the viewer's images (editor UI). Browsers
too old for even the legacy build fall back to their own PDF viewer.

## Updating

1. Download `https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-<version>.tgz` and check
   it against the `dist.integrity` listed at `https://registry.npmjs.org/pdfjs-dist/<version>`.
2. Copy the files above over these (from `legacy/`), and drop the source map comment
   again.
3. Update the version here. `pdf_viewer.mjs` refuses to run with a library of another
   version, so the library and viewer always need updating together.
4. Open a paper and the resume (see docs/development.md) and check pages, links, text
   selection and zoom.
