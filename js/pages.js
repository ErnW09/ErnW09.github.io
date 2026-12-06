/*
 * pages.js: the floating windows the navigation panes open (Ygg.pages).
 *
 * A window is drawn like one of the chip's panes: a flat fill, a rounded border inset
 * from it, the title set into the top border after a small return button, and a footer
 * label in the bottom border. What it shows comes from files under content/:
 *
 *   #/resume              content/resume/resume.pdf
 *   #/publications        list read from content/publications/publications.csv
 *   #/publications/<id>   one paper's PDF
 *   #/blog                list read from content/blog/blog.csv
 *   #/blog/<id>           one post, rendered from its Markdown file (markdown.js)
 *
 * <id> is the entry's file name without its extension. Routes live in the URL hash, so
 * every window has a link that can be shared, and the browser's back button closes it.
 * The return button (or Esc) goes up one level: post → list → closed.
 *
 * PDFs are drawn by PDF.js (vendor/pdfjs), loaded the first time one is opened.
 *
 * Lists are read again each time their window opens, so a new CSV row shows up without
 * any code change. Links of the form href="#/…" anywhere on the page open windows.
 *
 * Ygg.pages.path()       the open window as a statusline path ('~/blog/hello'), or null
 * Ygg.pages.open(hash)   open the window for a route ('#/blog'); false if it isn't one
 */
(function () {
  'use strict';

  const Ygg = (window.Ygg = window.Ygg || {});
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- content ------------------------------------------------------------------------
  // CSV columns, in order. A first row starting with "date" is a header and is skipped,
  // as are lines starting with #. Entry files are relative to their CSV.
  const SECTIONS = {
    resume: { accent: 'green', pdf: 'content/resume/resume.pdf' },
    publications: {
      accent: 'blue',
      csv: 'content/publications/publications.csv',
      columns: ['date', 'title', 'venue', 'file'],
      view: 'pdf',
      noun: ['paper', 'papers'],
    },
    blog: {
      accent: 'green',
      csv: 'content/blog/blog.csv',
      columns: ['date', 'title', 'file'],
      view: 'post',
      noun: ['post', 'posts'],
    },
  };

  // Everything is resolved against the site root, not the current hash.
  const ROOT = new URL('.', location.href).href;
  const rel = (url) => (url.startsWith(ROOT) ? decodeURI(url.slice(ROOT.length)) : url);
  const resolveURL = (path, base) => {
    try {
      return new URL(path, base).href;
    } catch (err) {
      return ''; // malformed: treated as missing rather than breaking the whole list
    }
  };
  const SITE_TITLE = document.title;

  // ---- elements -------------------------------------------------------------------------
  const overlay = document.getElementById('overlay');
  const win = document.getElementById('win');
  const back = document.getElementById('win-back');
  const titleEl = document.getElementById('win-title');
  const body = document.getElementById('win-body');
  const foot = document.getElementById('win-foot');

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v);
    }
    for (const kid of kids) if (kid !== null && kid !== undefined) el.append(kid);
    return el;
  }

  const plural = (sec, n) => n + ' ' + sec.noun[n === 1 ? 0 : 1];
  const message = (text, cls) => h('p', { class: 'msg' + (cls ? ' ' + cls : ''), text });
  const keys = (text) => h('span', { class: 'keys', text });
  const newTab = (href, text) => h('a', { href, target: '_blank', rel: 'noopener', text });

  // ---- CSV ------------------------------------------------------------------------------
  // RFC 4180: quoted fields may hold commas, line breaks and "" for a quote.
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    let lineStart = true;
    const src = text.replace(/^﻿/, '');
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c !== '"') {
          field += c;
        } else if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
        continue;
      }
      if (lineStart && c === '#') {
        while (i < src.length && src[i] !== '\n') i++;
        continue;
      }
      lineStart = false;
      if (c === '"' && field.trim() === '') {
        field = '';
        quoted = true;
      } else if (c === ',') {
        row.push(field);
        field = '';
      } else if (c === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        lineStart = true;
      } else if (c !== '\r') field += c;
    }
    if (field !== '' || row.length) {
      row.push(field);
      rows.push(row);
    }
    return rows.map((r) => r.map((f) => f.trim())).filter((r) => r.some((f) => f !== ''));
  }

  const slug = (s) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  const fileSlug = (file) => slug(file.replace(/[?#].*$/, '').replace(/^.*\//, '').replace(/\.[^.]*$/, ''));

  // Sort key for YYYY, YYYY-MM or YYYY-MM-DD (also with / or .); else whatever Date makes of it.
  function dateKey(d) {
    const m = /^(\d{4})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?/.exec(d);
    if (m) return m[1] + '-' + (m[2] || '0').padStart(2, '0') + '-' + (m[3] || '0').padStart(2, '0');
    const t = Date.parse(d);
    return isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10);
  }

  async function fetchText(url) {
    let res;
    try {
      res = await fetch(url, { cache: 'no-cache' });
    } catch (err) {
      throw new Error(location.protocol === 'file:' ? 'content needs the site served over http (python3 -m http.server)' : 'network error');
    }
    if (!res.ok) throw new Error(res.status === 404 ? 'not found' : 'HTTP ' + res.status);
    return res.text();
  }

  // Newest first; entries with the same date keep their CSV order.
  async function fetchList(name) {
    const sec = SECTIONS[name];
    const csv = new URL(sec.csv, ROOT);
    const rows = parseCSV(await fetchText(csv.href));
    if (rows.length && rows[0][0].toLowerCase() === 'date') rows.shift();
    const seen = {};
    const entries = rows.map((r, order) => {
      const e = { order };
      sec.columns.forEach((c, k) => (e[c] = r[k] || ''));
      e.url = e.file ? resolveURL(e.file, csv) : '';
      let id = (e.file ? fileSlug(e.file) : slug(e.title)) || 'entry';
      for (let k = 2; seen[id]; k++) id = id.replace(/-\d+$/, '') + '-' + k;
      seen[id] = true;
      e.id = id;
      e.key = dateKey(e.date);
      return e;
    });
    return entries.sort((a, b) => (a.key === b.key ? a.order - b.order : a.key < b.key ? 1 : -1));
  }

  const lists = {}; // section → Promise of its entries
  function load(name, fresh) {
    if (fresh || !lists[name]) {
      const p = fetchList(name);
      lists[name] = p;
      p.catch(() => {
        if (lists[name] === p) delete lists[name];
      });
    }
    return lists[name];
  }

  // ---- routing --------------------------------------------------------------------------
  let route = null; // { section, id } or null
  let gen = 0; // bumped by every show(), so late async results are dropped
  let opener = null; // focused before the window opened; gets focus back on close
  const lastOpened = {}; // section → id of the entry last opened from its list

  const hashOf = (r) => (r ? '#/' + r.section + (r.id ? '/' + encodeURIComponent(r.id) : '') : '');
  const urlOf = (r) => hashOf(r) || location.pathname + location.search;

  function parseHash(hash) {
    const m = /^#\/([a-z]+)\/?(.*)$/.exec(hash || '');
    if (!m || !SECTIONS[m[1]]) return null;
    let id = m[2] || null;
    try {
      id = id && decodeURIComponent(id);
    } catch (err) {
      // keep it as written
    }
    return { section: m[1], id: SECTIONS[m[1]].csv ? id : null };
  }

  // Forward: a new history entry that remembers where it came from.
  function go(r) {
    if (hashOf(r) === hashOf(route)) return;
    history.pushState({ ygg: true, from: hashOf(route) }, '', urlOf(r));
    show(r);
  }

  // Up one level. If we got here from the parent, that is just "back"; otherwise (a
  // shared link) replace this entry, so history doesn't fill up with windows.
  function up() {
    if (!route) return;
    const parent = route.id ? { section: route.section, id: null } : null;
    const st = history.state;
    if (st && st.ygg && st.from === hashOf(parent)) {
      history.back();
    } else {
      history.replaceState({ ygg: true, from: null }, '', urlOf(parent));
      show(parent);
    }
  }

  window.addEventListener('popstate', () => show(parseHash(location.hash)));
  window.addEventListener('hashchange', () => {
    const r = parseHash(location.hash);
    if (hashOf(r) !== hashOf(route)) show(r);
  });

  // Links to routes open windows without reloading or leaving a stray history entry.
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href^="#/"]');
    const r = a && parseHash(a.getAttribute('href'));
    if (!r) return;
    e.preventDefault();
    go(r);
  });

  // ---- the window ---------------------------------------------------------------------------
  const background = () => [document.querySelector('main')].filter(Boolean);

  function open() {
    opener = document.activeElement;
    overlay.hidden = false;
    document.documentElement.classList.add('win-open');
    for (const el of background()) el.inert = true;
  }

  function close() {
    document.title = SITE_TITLE;
    overlay.hidden = true;
    document.documentElement.classList.remove('win-open');
    for (const el of background()) el.inert = false;
    body.replaceChildren(); // also unloads a PDF frame
    foot.replaceChildren();
    if (opener && opener !== document.body && opener.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }

  // Title as a breadcrumb: "publications › Paper title".
  function frame(view, parts, ...footer) {
    win.dataset.view = view;
    document.title = parts.filter(Boolean).join(' › ') + ' · ' + SITE_TITLE;
    titleEl.replaceChildren(h('span', { class: 'win-crumb', text: parts[0] }));
    if (parts[1]) titleEl.append(h('span', { class: 'win-sep', text: ' › ' }), h('span', { class: 'win-leaf', text: parts[1] }));
    foot.replaceChildren(...footer.filter(Boolean).map((f) => (typeof f === 'string' ? h('span', { text: f }) : f)));
  }

  function fill(...kids) {
    body.replaceChildren(...kids);
    body.scrollTop = 0;
  }

  function show(r) {
    const was = route;
    route = r;
    const g = ++gen;
    dropPdf();
    if (!r) {
      if (was) close();
      return;
    }
    if (!was) open();
    const sec = SECTIONS[r.section];
    win.dataset.accent = sec.accent;

    if (!sec.csv) {
      showPdf(g, [r.section], new URL(sec.pdf, ROOT).href);
      return;
    }

    frame('msg', [r.section]);
    fill(message('loading…'));
    load(r.section, !was || was.section !== r.section).then(
      (entries) => {
        if (g !== gen) return;
        if (!r.id) return showList(r.section, entries);
        const e = entries.find((x) => x.id === r.id);
        if (!e || !e.url) return showError([r.section, r.id], 'nothing called "' + r.id + '" in ' + sec.csv);
        lastOpened[r.section] = e.id;
        if (sec.view === 'pdf') showPdf(g, [r.section, e.title], e.url, [e.venue, e.date].filter(Boolean).join(' · '));
        else showPost(g, r.section, e, entries);
      },
      (err) => {
        if (g === gen) showError([r.section], "couldn't load " + sec.csv + ': ' + err.message);
      }
    );
  }

  function showError(parts, text) {
    frame('msg', parts, keys('esc back'));
    fill(message(text, 'err'));
    back.focus();
  }

  // ---- views ----------------------------------------------------------------------------------
  function showList(name, entries) {
    const sec = SECTIONS[name];
    const venue = sec.columns.includes('venue');
    frame('list', [name], plural(sec, entries.length), keys('↑↓ select · ⏎ open · esc back'));
    if (!entries.length) {
      fill(message('no ' + sec.noun[1] + ' yet: add a row to ' + sec.csv));
      back.focus();
      return;
    }
    const head = h('div', { class: 'rows-head', 'aria-hidden': 'true' }, h('span', { text: 'date' }), h('span', { text: 'title' }));
    if (venue) head.append(h('span', { text: 'venue' }));
    const rows = h('ol', { class: 'rows' });
    for (const e of entries) {
      const cells = [h('span', { class: 'c-date', text: e.date }), h('span', { class: 'c-title', text: e.title })];
      if (venue) cells.push(h('span', { class: 'c-venue', text: e.venue }));
      const row = e.url
        ? h('a', { class: 'row', href: hashOf({ section: name, id: e.id }), 'data-id': e.id }, ...cells)
        : h('div', { class: 'row is-off', title: 'no file yet' }, ...cells);
      rows.append(h('li', null, row));
    }
    fill(h('div', { class: 'list' + (venue ? ' has-venue' : '') }, head, rows));
    // Select the entry we came back from, else the newest.
    const sel = rows.querySelector('a.row[data-id="' + CSS.escape(lastOpened[name] || '') + '"]') || rows.querySelector('a.row');
    if (sel) sel.focus({ preventScroll: true });
    if (sel) sel.scrollIntoView({ block: 'nearest' });
    else back.focus();
  }

  // ---- PDFs ---------------------------------------------------------------------------------
  // PDF.js draws the pages straight onto the window's fill, the same in every browser and
  // on phones, with working links, selectable text and the site's own keys. It is
  // vendored and loaded on first use. If it can't run, the browser's own viewer is used.
  const PDFJS = new URL('vendor/pdfjs/', ROOT).href;
  let pdfjs = null; // Promise of { lib, ui, worker, verbosity }, once asked for
  let pdf = null; // the document on screen: { task, ac, viewer }

  function stylesheet(href) {
    return new Promise((resolve, reject) => {
      const link = h('link', { rel: 'stylesheet', href });
      link.onload = resolve;
      link.onerror = () => reject(new Error("couldn't load " + rel(href)));
      // Ahead of the site's stylesheet, so the site's own rules win.
      const site = document.querySelector('link[rel="stylesheet"][href$="css/style.css"]');
      if (site) site.before(link);
      else document.head.append(link);
    });
  }

  function loadPdfjs() {
    pdfjs =
      pdfjs ||
      (async () => {
        const [lib] = await Promise.all([import(PDFJS + 'pdf.min.mjs'), stylesheet(PDFJS + 'pdf_viewer.css')]);
        const ui = await import(PDFJS + 'pdf_viewer.mjs'); // reads globalThis.pdfjsLib, set by pdf.min.mjs
        lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
        const verbosity = lib.VerbosityLevel.ERRORS;
        // One worker for every document, rather than a new one per window.
        return { lib, ui, verbosity, worker: new lib.PDFWorker({ verbosity }) };
      })();
    return pdfjs;
  }

  function dropPdf() {
    if (!pdf) return;
    pdf.ac.abort();
    pdf.task.destroy();
    pdf = null;
  }

  function pdfError(err, url) {
    const name = rel(url);
    if (err && err.name === 'ResponseException') return name + ': ' + (err.missing ? 'not found' : 'HTTP ' + err.status);
    if (err && err.name === 'InvalidPDFException') return name + ': not a valid PDF';
    if (err && err.name === 'PasswordException') return name + ': password protected';
    return "couldn't open " + name + ': ' + ((err && err.message) || err);
  }

  // Zoom in (1), out (-1), or back to fitting the width (0).
  function zoom(how) {
    const v = pdf && pdf.viewer;
    if (!v || !v.pagesCount) return;
    if (how > 0) v.increaseScale();
    else if (how < 0) v.decreaseScale();
    else v.currentScaleValue = 'auto';
  }

  async function showPdf(g, parts, url, info) {
    const file = rel(url).replace(/^.*\//, '');
    const info$ = info ? h('span', { class: 'foot-info', text: info }) : null;
    // On narrow screens the link is just "open ↗".
    const openLink = h('a', { href: url, target: '_blank', rel: 'noopener', title: 'Open ' + file }, 'open', h('span', { class: 'foot-file', text: ' ' + file }), ' ↗');
    frame('pdf', parts, info$, openLink, keys('esc back'));
    const loading = message('loading ' + file + '…');
    fill(loading);
    body.focus({ preventScroll: true });

    let js;
    try {
      js = await loadPdfjs();
    } catch (err) {
      if (g === gen) nativePdf(g, parts, url, file);
      return;
    }
    if (g !== gen) return;

    const { lib, ui } = js;
    const task = lib.getDocument({
      url,
      worker: js.worker,
      verbosity: js.verbosity,
      standardFontDataUrl: PDFJS + 'standard_fonts/',
      wasmUrl: PDFJS + 'wasm/',
      iccUrl: PDFJS + 'iccs/',
    });
    const ac = new AbortController();
    pdf = { task, ac, viewer: null };
    task.onProgress = ({ loaded, total }) => {
      if (total > 0) loading.textContent = 'loading ' + file + '… ' + Math.min(100, Math.round((100 * loaded) / total)) + '%';
    };
    let doc;
    try {
      doc = await task.promise;
    } catch (err) {
      if (g !== gen) return;
      frame('pdf', parts, keys('esc back'));
      fill(message(pdfError(err, url), 'err'));
      return;
    }
    if (g !== gen) return;

    // The viewer's container must be absolutely positioned (css: .pdf).
    const pages = h('div', { class: 'pdfViewer' });
    const box = h('div', { class: 'pdf', tabindex: '-1', 'aria-label': parts.join(' › ') + ' (PDF)' }, pages);
    fill(box);
    const eventBus = new ui.EventBus();
    const links = new ui.PDFLinkService({ eventBus, externalLinkTarget: ui.LinkTarget.BLANK, externalLinkRel: 'noopener' });
    const viewer = new ui.PDFViewer({
      container: box,
      viewer: pages,
      eventBus,
      linkService: links,
      abortSignal: ac.signal,
      annotationMode: lib.AnnotationMode.ENABLE, // links, not fillable forms
      annotationEditorMode: lib.AnnotationEditorType.DISABLE,
    });
    links.setViewer(viewer);
    pdf.viewer = viewer;

    // Footer: page and zoom, both live, with buttons for zooming by touch.
    const where = h('span', { class: 'pdf-page' });
    const button = (text, label, how) => {
      const b = h('button', { class: 'pdf-zoom', type: 'button', title: label, 'aria-label': label, text });
      b.addEventListener('click', () => {
        zoom(how);
        box.focus({ preventScroll: true });
      });
      return b;
    };
    const scale = button('', 'Fit width (0)', 0);
    const update = () => {
      where.textContent = 'p ' + viewer.currentPageNumber + '/' + viewer.pagesCount;
      scale.textContent = Math.round(viewer.currentScale * 100) + '%';
    };
    const zooms = h('span', { class: 'pdf-zooms' }, where, button('−', 'Zoom out (-)', -1), scale, button('+', 'Zoom in (+)', 1));
    frame('pdf', parts, info$, zooms, openLink, keys('+/- zoom · esc back'));
    eventBus.on('pagesinit', () => {
      viewer.currentScaleValue = 'auto'; // the page width, up to 125%
      update();
    });
    eventBus.on('pagechanging', update);
    eventBus.on('scalechanging', update);

    // Keep fitting the width as the window resizes, unless zoomed by hand.
    let width = 0;
    const resized = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      const fit = viewer.currentScaleValue;
      if (viewer.pagesCount && isNaN(parseFloat(fit))) viewer.currentScaleValue = fit;
    });
    resized.observe(box);
    ac.signal.addEventListener('abort', () => resized.disconnect());

    // Only web links open a new tab, as in posts: mailto: and the like don't need one.
    box.addEventListener(
      'click',
      (e) => {
        const a = e.target.closest('a[target]');
        if (a && !/^https?:/i.test(a.href)) a.removeAttribute('target');
      },
      { capture: true, signal: ac.signal }
    );

    // Ctrl + wheel (and trackpad pinches, which arrive as it) zooms the pages, not the site.
    box.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        const dy = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
        const r = box.getBoundingClientRect();
        viewer.updateScale({
          scaleFactor: Math.exp(-Math.max(-50, Math.min(50, dy)) / 150),
          origin: [e.clientX - r.left + box.offsetLeft, e.clientY - r.top + box.offsetTop],
        });
      },
      { passive: false, signal: ac.signal }
    );

    viewer.setDocument(doc);
    links.setDocument(doc, null);
    box.focus({ preventScroll: true });
  }

  // A missing file would otherwise show the host's 404 page inside the frame.
  async function exists(url) {
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
      return res.status !== 404;
    } catch (err) {
      return true; // can't tell (file://): let the frame try
    }
  }

  // Fallback when PDF.js can't run here: the browser's own viewer in a frame, or a link
  // where there is none (older phones).
  async function nativePdf(g, parts, url, file) {
    if (navigator.pdfViewerEnabled === false) {
      fill(h('p', { class: 'msg' }, "this browser can't show PDFs inside the page: ", newTab(url, 'open ' + file + ' ↗')));
      return;
    }
    const ok = await exists(url);
    if (g !== gen) return;
    if (!ok) {
      frame('pdf', parts, keys('esc back'));
      fill(message(rel(url) + ': not found', 'err'));
      return;
    }
    fill(h('iframe', { class: 'pdf-frame', src: url + '#view=FitH&zoom=page-width&pagemode=none&navpanes=0', title: parts.join(' › ') + ' (PDF)' }));
  }

  async function showPost(g, name, e, entries) {
    frame('post', [name, e.title], keys('j/k scroll · esc back'));
    let text;
    try {
      text = await fetchText(e.url);
    } catch (err) {
      if (g === gen) showError([name, e.title], "couldn't load " + rel(e.url) + ': ' + err.message);
      return;
    }
    if (g !== gen) return;

    // Relative links and images are relative to the post's file; a link to another
    // post's file opens that post's window.
    const resolve = (u) => {
      if (/^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(u)) return u;
      const abs = resolveURL(u, e.url);
      const hit = abs && entries.find((x) => x.url && x.url === abs.replace(/#.*$/, ''));
      return hit ? hashOf({ section: name, id: hit.id }) : abs || u;
    };
    const article = h('article', { class: 'md' });
    article.innerHTML = Ygg.markdown(text, { resolve });
    // Web links open in a new tab, so the post stays where it was.
    for (const a of article.querySelectorAll('a[href]')) {
      if (/^https?:/i.test(a.href) && !a.getAttribute('href').startsWith('#')) {
        a.target = '_blank';
        a.rel = 'noopener';
      }
    }
    // The CSV title heads the post, unless the post starts with its own # heading.
    const date = h('p', { class: 'md-date', text: e.date });
    const first = article.firstElementChild;
    if (first && first.tagName === 'H1') first.after(date);
    else article.prepend(h('h1', { text: e.title }), date);
    fill(article);
    body.focus({ preventScroll: true });
  }

  // ---- input --------------------------------------------------------------------------------
  back.addEventListener('click', up);

  // In-post links to #headings scroll the window, rather than changing the route.
  body.addEventListener('click', (e) => {
    const a = e.target.closest('.md a[href^="#"]');
    if (!a || a.getAttribute('href').startsWith('#/')) return;
    e.preventDefault();
    let id = a.getAttribute('href').slice(1);
    try {
      id = decodeURIComponent(id);
    } catch (err) {
      // keep it as written
    }
    const target = body.querySelector('#' + CSS.escape('md-' + id)) || body.querySelector('#' + CSS.escape(id));
    if (target) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  });

  // The mouse moves the selection, like a TUI picker, so there is only one highlight.
  body.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    const row = e.target.closest('a.row');
    if (row && row !== document.activeElement) row.focus({ preventScroll: true });
  });

  // Keys: Esc / q / h go up; in lists ↑↓ / j k move, g G jump, ⏎ / l open; in posts
  // and PDFs j k scroll and g G jump to the top / end; in PDFs + - zoom, 0 fits the width.
  const typing = (el) => el && el.closest && !!el.closest('input, textarea, select, [contenteditable]');
  document.addEventListener('keydown', (e) => {
    if (!route || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const k = e.key;
    if (k === 'Escape' || k === 'q' || k === 'h') {
      e.preventDefault();
      up();
      return;
    }
    const view = win.dataset.view;
    if (view === 'list') {
      const rows = [...body.querySelectorAll('a.row')];
      if (!rows.length) return;
      const at = rows.indexOf(document.activeElement);
      let next;
      if (k === 'ArrowDown' || k === 'j') next = Math.min(rows.length - 1, at + 1);
      else if (k === 'ArrowUp' || k === 'k') next = Math.max(0, at - 1);
      else if (k === 'Home' || k === 'g') next = 0;
      else if (k === 'End' || k === 'G') next = rows.length - 1;
      else if (k === 'l' && at >= 0) {
        e.preventDefault();
        rows[at].click();
        return;
      } else return;
      e.preventDefault();
      rows[next].focus();
    } else if (view === 'post' || view === 'pdf') {
      const pane = view === 'pdf' ? pdf && pdf.viewer && pdf.viewer.container : body;
      if (!pane) return;
      const by = { j: 56, k: -56 }[k];
      if (by) pane.scrollBy({ top: by });
      else if (k === 'g') pane.scrollTo({ top: 0 });
      else if (k === 'G') pane.scrollTo({ top: pane.scrollHeight });
      else if (view === 'pdf' && (k === '+' || k === '=')) zoom(1);
      else if (view === 'pdf' && k === '-') zoom(-1);
      else if (view === 'pdf' && k === '0') zoom(0);
      else return;
      e.preventDefault();
    }
  });

  Ygg.pages = {
    path: () => (route ? '~/' + route.section + (route.id ? '/' + route.id : '') : null),
    open(hash) {
      const r = parseHash(hash);
      if (r) go(r);
      return !!r;
    },
  };

  // A link straight to a window (#/blog/…) opens it on load.
  show(parseHash(location.hash));
})();
