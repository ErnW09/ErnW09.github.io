# ErnW09.github.io

Personal site: a scroll-driven circuit-board world tree that zooms into a TUI-style chip
package, drawn procedurally on canvas in the Everforest theme.

Run locally with `python3 -m http.server` and open http://localhost:8000.
Developer documentation lives in [docs/](docs/README.md).

Content lives in `content/`: the resume PDF, and CSV lists of publications (PDFs) and
blog posts (Markdown). To add one, drop the file in and add a CSV row; see
[docs/pages.md](docs/pages.md#adding-content).

Type `/` and a page's name (`/resume`, `/github`, `/publications`, `/blog`) to jump
straight there. PDFs are drawn by [PDF.js](https://github.com/mozilla/pdf.js), vendored
in `vendor/pdfjs/` (Apache-2.0).
