/*
 * markdown.js: a small Markdown renderer for blog posts (Ygg.markdown).
 *
 * Covers the everyday subset of CommonMark and GitHub-flavoured Markdown:
 *   blocks  ATX (#) and setext (===) headings, paragraphs, fenced and indented code,
 *           block quotes, nested bullet / ordered / task lists, thematic breaks,
 *           pipe tables, reference link definitions, leading YAML front matter (skipped)
 *   inline  *em*, **strong**, ~~strike~~, `code`, [links](url "title"), [ref links][id],
 *           <autolinks>, bare https:// URLs, ![images](src), backslash escapes,
 *           hard line breaks (two trailing spaces or a trailing backslash)
 *
 * Raw HTML is shown as text rather than passed through, and URLs with unsafe schemes
 * (javascript:, …) are dropped, so a post can never inject markup or script.
 *
 * Ygg.markdown(src, { resolve }) → HTML string
 *   resolve(url, isImage)  optional: rewrites every link / image URL (pages.js uses it to
 *                          make relative URLs relative to the post's own folder)
 *
 * Headings get ids prefixed with "md-" ("## Set up" → id="md-set-up"), so they never
 * collide with the page's own ids. Fenced code keeps its language as data-lang.
 */
(function () {
  'use strict';

  const Ygg = (window.Ygg = window.Ygg || {});

  // ---- helpers ------------------------------------------------------------------------
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ESC[c]);
  // Like esc, but entity references (&copy; &#8212; …) pass through, as in Markdown.
  const escText = (s) => s.replace(/&(?![a-zA-Z][a-zA-Z0-9]{1,31};|#\d{1,7};|#[xX][0-9a-fA-F]{1,6};)|[<>"]/g, (c) => ESC[c]);
  const decode = (s) => s.replace(/&(amp|lt|gt|quot);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[e]);

  const isBlank = (l) => l === undefined || /^[ \t]*$/.test(l);
  const indentOf = (l) => /^ */.exec(l)[0].length;
  const dedent = (l, n) => l.replace(new RegExp('^ {0,' + n + '}'), '');
  const norm = (label) => label.trim().replace(/\s+/g, ' ').toLowerCase();

  // Leading tabs become spaces (tab stops of 4), so indentation can be counted.
  function expandTabs(line) {
    const m = /^[ \t]+/.exec(line);
    if (!m || m[0].indexOf('\t') < 0) return line;
    let col = 0;
    for (const c of m[0]) col = c === '\t' ? col + 4 - (col % 4) : col + 1;
    return ' '.repeat(col) + line.slice(m[0].length);
  }

  const RE = {
    fence: /^( {0,3})(`{3,}|~{3,})[ \t]*([^\s`]*)[^`]*$/,
    atx: /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/,
    hr: /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/,
    quote: /^ {0,3}> ?/,
    item: /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)/,
    setext: /^ {0,3}(=+|-+)[ \t]*$/,
    delim: /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/,
    ref: /^ {0,3}\[([^\]]+)\]:[ \t]*<?([^\s>]+)>?(?:[ \t]+("[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/,
  };

  const isTableStart = (lines, i) =>
    lines[i].includes('|') && i + 1 < lines.length && lines[i + 1].includes('|') && RE.delim.test(lines[i + 1]);

  // Whether a line starts a block that ends a paragraph.
  function interrupts(l) {
    if (RE.fence.test(l) || RE.atx.test(l) || RE.hr.test(l) || RE.quote.test(l)) return true;
    const m = RE.item.exec(l);
    if (!m || l.slice(m[0].length).trim() === '') return false;
    return !/\d/.test(m[2]) || /^1[.)]$/.test(m[2]);
  }

  // A blank line inside a list item (outside its code fences) makes the list loose.
  function blankInside(body) {
    let fence = false;
    for (const l of body) {
      if (/^ {0,3}(`{3,}|~{3,})/.test(l)) fence = !fence;
      else if (!fence && isBlank(l)) return true;
    }
    return false;
  }

  // Splits a table row on unescaped pipes; "\|" stays a literal pipe.
  function cells(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const out = [];
    let cur = '';
    for (let k = 0; k < s.length; k++) {
      if (s[k] === '\\' && s[k + 1] === '|') {
        cur += '|';
        k++;
      } else if (s[k] === '|') {
        out.push(cur.trim());
        cur = '';
      } else cur += s[k];
    }
    out.push(cur.trim());
    return out;
  }

  function alignOf(cell) {
    const l = cell.startsWith(':');
    const r = cell.endsWith(':');
    return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
  }

  // ---- blocks ---------------------------------------------------------------------------
  // Lines → a list of block tokens; reference definitions are collected into `refs`.
  function parse(input, refs) {
    const lines = input.map(expandTabs);
    const out = [];
    let i = 0;
    let m;
    while (i < lines.length) {
      const line = lines[i];
      if (isBlank(line)) {
        i++;
        continue;
      }

      if (indentOf(line) >= 4) {
        const body = [];
        while (i < lines.length && (isBlank(lines[i]) || indentOf(lines[i]) >= 4)) body.push(dedent(lines[i++], 4));
        while (isBlank(body[body.length - 1])) body.pop();
        out.push({ type: 'code', lang: '', text: body.join('\n') });
        continue;
      }

      if ((m = RE.fence.exec(line))) {
        const pad = m[1].length;
        const close = new RegExp('^ {0,3}' + m[2][0] + '{' + m[2].length + ',}[ \\t]*$');
        const body = [];
        i++;
        while (i < lines.length && !close.test(lines[i])) body.push(dedent(lines[i++], pad));
        i++; // the closing fence (an unclosed fence runs to the end)
        out.push({ type: 'code', lang: m[3], text: body.join('\n') });
        continue;
      }

      if ((m = RE.atx.exec(line))) {
        out.push({ type: 'heading', level: m[1].length, text: (m[2] || '').trim() });
        i++;
        continue;
      }

      if (RE.hr.test(line)) {
        out.push({ type: 'hr' });
        i++;
        continue;
      }

      if (RE.quote.test(line)) {
        const body = [];
        while (i < lines.length) {
          const l = lines[i];
          if (RE.quote.test(l)) body.push(l.replace(RE.quote, ''));
          else if (!isBlank(l) && !isBlank(body[body.length - 1]) && !interrupts(l)) body.push(l); // lazy continuation
          else break;
          i++;
        }
        out.push({ type: 'quote', children: parse(body, refs) });
        continue;
      }

      if ((m = RE.item.exec(line))) {
        const ordered = /\d/.test(m[2]);
        const kind = m[2].slice(-1); // bullet character, or the delimiter after the number
        const list = { type: 'list', ordered, start: ordered ? parseInt(m[2], 10) : 1, loose: false, items: [] };
        let gap = false;
        while (i < lines.length) {
          const l = lines[i];
          const im = !RE.hr.test(l) && RE.item.exec(l);
          if (!im || im[2].slice(-1) !== kind || /\d/.test(im[2]) !== ordered) break;
          if (gap) list.loose = true;
          const rest = l.slice(im[0].length);
          const sp = im[3].length;
          // Content starts after the marker and 1–4 spaces (more than 4: indented code).
          const width = im[1].length + im[2].length + (rest === '' || sp > 4 ? 1 : sp);
          const body = [sp > 4 ? ' '.repeat(sp - 1) + rest : rest];
          i++;
          while (i < lines.length) {
            const n = lines[i];
            if (isBlank(n)) body.push('');
            else if (indentOf(n) >= width) body.push(dedent(n, width));
            else if (!isBlank(body[body.length - 1]) && !interrupts(n) && !RE.item.test(n)) body.push(n);
            else break;
            i++;
          }
          gap = false;
          while (body.length > 1 && isBlank(body[body.length - 1])) {
            body.pop();
            gap = true;
          }
          const item = { task: null, children: null };
          const t = /^\[([ xX])\](?:[ \t]+|$)/.exec(body[0]);
          if (t) {
            item.task = t[1] !== ' ';
            body[0] = body[0].slice(t[0].length);
          }
          item.children = parse(body, refs);
          if (blankInside(body) && item.children.length > 1) list.loose = true;
          list.items.push(item);
        }
        out.push(list);
        continue;
      }

      if (isTableStart(lines, i)) {
        const head = cells(line);
        const aligns = cells(lines[i + 1]).map(alignOf);
        if (head.length === aligns.length) {
          const rows = [];
          i += 2;
          while (i < lines.length && !isBlank(lines[i]) && !interrupts(lines[i])) rows.push(cells(lines[i++]));
          out.push({ type: 'table', head, aligns, rows });
          continue;
        }
      }

      if ((m = RE.ref.exec(line))) {
        const key = norm(m[1]);
        if (!(key in refs)) refs[key] = { url: m[2], title: m[3] ? m[3].slice(1, -1) : '' };
        i++;
        continue;
      }

      // Paragraph, or a setext heading if an underline of = or - ends it.
      const para = [line];
      let level = 0;
      i++;
      while (i < lines.length) {
        const l = lines[i];
        if (isBlank(l)) break;
        if ((m = RE.setext.exec(l))) {
          level = m[1][0] === '=' ? 1 : 2;
          i++;
          break;
        }
        if (interrupts(l) || isTableStart(lines, i)) break;
        para.push(l);
        i++;
      }
      const text = para
        .map((l) => l.replace(/^[ \t]+/, ''))
        .join('\n')
        .replace(/[ \t]+$/, '');
      out.push(level ? { type: 'heading', level, text } : { type: 'para', text });
    }
    return out;
  }

  // ---- inline ---------------------------------------------------------------------------
  const PUNCT = /[!-/:-@[-`{-~]/;
  const HELD = /(\d+)/g;
  const DEST = '\\(\\s*(<[^<>\\n]*>|(?:[^\\s()]|\\([^\\s()]*\\))*)(?:\\s+("[^"]*"|\'[^\']*\'|\\([^()]*\\)))?\\s*\\)';
  const TEXT = '\\[((?:[^\\[\\]]|\\[[^\\[\\]]*\\])*)\\]';
  const IMAGE = new RegExp('!' + TEXT + DEST, 'g');
  const LINK = new RegExp(TEXT + DEST, 'g');
  const REFLINK = /(!?)\[((?:[^[\]]|\[[^[\]]*\])+)\](?:\[([^[\]]*)\])?/g;
  const BARE = /(^|[\s(*_~])(https?:\/\/[^\s<>]*[^\s<>.,:;"'!?)\]*_~])/g;

  // Index of a run of exactly `ticks.length` backticks at or after `from`, or -1.
  function closingRun(s, ticks, from) {
    let j = s.indexOf(ticks, from);
    while (j >= 0) {
      let e = j + ticks.length;
      if (s[j - 1] !== '`' && s[e] !== '`') return j;
      while (s[e] === '`') e++;
      j = s.indexOf(ticks, e);
    }
    return -1;
  }

  // Escapes text, then applies emphasis and line breaks.
  function fmt(s) {
    return escText(s)
      .replace(/\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/g, '<strong><em>$1</em></strong>')
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
      .replace(/\*(?=\S)([\s\S]*?\S)\*/g, '<em>$1</em>')
      .replace(/(^|[^\w])_(?=\S)([\s\S]*?\S)_(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
      .replace(/(?: {2,}|\\)\n/g, '<br>\n');
  }

  // Finished pieces (code, links, escapes) are held out of the text as placeholders,
  // so later passes can't reinterpret them, and restored at the end.
  function inline(src, ctx) {
    const slots = [];
    const hold = (html) => '' + (slots.push(html) - 1) + '';
    const restore = (s) => {
      for (let prev = ''; prev !== s; ) {
        prev = s;
        s = s.replace(HELD, (_, k) => slots[k]);
      }
      return s;
    };
    const plain = (s) => decode(restore(s).replace(/<[^>]*>/g, ''));
    const unquote = (t) => (t ? plain(t.slice(1, -1)) : '');
    const link = (url, title, html) =>
      '<a href="' + esc(ctx.url(url, false)) + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + html + '</a>';
    const image = (url, title, alt) =>
      '<img src="' + esc(ctx.url(url, true)) + '" alt="' + esc(alt) + '"' + (title ? ' title="' + esc(title) + '"' : '') + ' loading="lazy">';
    const dest = (u) => plain(u.replace(/^<([\s\S]*)>$/, '$1'));

    // 1. Backslash escapes, code spans and <autolinks>, scanned left to right.
    let s = '';
    for (let i = 0; i < src.length; ) {
      const c = src[i];
      if (c === '\\' && i + 1 < src.length && PUNCT.test(src[i + 1])) {
        s += hold(escText(src[i + 1]));
        i += 2;
        continue;
      }
      if (c === '`') {
        let k = i;
        while (src[k] === '`') k++;
        const ticks = src.slice(i, k);
        const close = closingRun(src, ticks, k);
        if (close < 0) {
          s += ticks;
          i = k;
          continue;
        }
        let code = src.slice(k, close).replace(/\n/g, ' ');
        if (code.length > 2 && code[0] === ' ' && code[code.length - 1] === ' ' && code.trim()) code = code.slice(1, -1);
        s += hold('<code>' + esc(code) + '</code>');
        i = close + ticks.length;
        continue;
      }
      if (c === '<') {
        const rest = src.slice(i);
        const m = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/.exec(rest) || /^<([^\s@<>\\]+@[^\s@<>\\]+\.[^\s@<>\\]+)>/.exec(rest);
        if (m) {
          s += hold(link(m[1].includes(':') ? m[1] : 'mailto:' + m[1], '', esc(m[1])));
          i += m[0].length;
          continue;
        }
      }
      s += c;
      i++;
    }

    // 2. Images, then links (whose text may contain an image, as badges do).
    s = s.replace(IMAGE, (m, alt, url, title) => hold(image(dest(url), unquote(title), plain(alt))));
    s = s.replace(LINK, (m, text, url, title) => hold(link(dest(url), unquote(title), fmt(text))));
    s = s.replace(REFLINK, (m, bang, text, ref) => {
      const r = ctx.refs[norm(ref || text)];
      if (!r) return m;
      return hold(bang ? image(r.url, r.title, plain(text)) : link(r.url, r.title, fmt(text)));
    });

    // 3. Bare URLs.
    s = s.replace(BARE, (m, pre, url) => pre + hold(link(url, '', escText(url))));

    // 4. What is left is text.
    return restore(fmt(s));
  }

  // ---- rendering ------------------------------------------------------------------------
  function slug(html) {
    return decode(html.replace(/<[^>]*>/g, ''))
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
      .replace(/\s+/g, '-');
  }

  function render(blocks, ctx, tight) {
    let html = '';
    for (const b of blocks) {
      if (b.type === 'para') {
        const text = (b.box || '') + inline(b.text, ctx);
        html += tight ? text : '<p>' + text + '</p>';
      } else if (b.type === 'heading') {
        const text = inline(b.text, ctx);
        html += '<h' + b.level + ' id="' + ctx.id(text) + '">' + text + '</h' + b.level + '>';
      } else if (b.type === 'code') {
        // Wrapped so the language label can sit on the block's border, like a pane title.
        html +=
          '<div class="md-code"' + (b.lang ? ' data-lang="' + esc(b.lang) + '"' : '') + '><pre><code>' + esc(b.text) + '</code></pre></div>';
      } else if (b.type === 'hr') {
        html += '<hr>';
      } else if (b.type === 'quote') {
        html += '<blockquote>' + render(b.children, ctx, false) + '</blockquote>';
      } else if (b.type === 'list') {
        const tag = b.ordered ? 'ol' : 'ul';
        html += '<' + tag + (b.ordered && b.start !== 1 ? ' start="' + b.start + '"' : '') + '>';
        for (const it of b.items) {
          const kids = it.children;
          if (it.task === null) {
            html += '<li>' + render(kids, ctx, !b.loose) + '</li>';
            continue;
          }
          const box = '<span class="md-task">[' + (it.task ? 'x' : ' ') + ']</span> ';
          // The box goes inside the item's first paragraph, so it stays on that line.
          if (kids[0] && kids[0].type === 'para') kids[0] = Object.assign({}, kids[0], { box });
          else kids.unshift({ type: 'para', text: '', box });
          html += '<li class="md-task-item">' + render(kids, ctx, !b.loose) + '</li>';
        }
        html += '</' + tag + '>';
      } else if (b.type === 'table') {
        const cell = (tag, text, k) =>
          '<' + tag + (b.aligns[k] ? ' style="text-align:' + b.aligns[k] + '"' : '') + '>' + inline(text, ctx) + '</' + tag + '>';
        html += '<div class="md-table"><table><thead><tr>' + b.head.map((c, k) => cell('th', c, k)).join('') + '</tr></thead>';
        if (b.rows.length) {
          html += '<tbody>';
          for (const r of b.rows) html += '<tr>' + b.head.map((_, k) => cell('td', r[k] || '', k)).join('') + '</tr>';
          html += '</tbody>';
        }
        html += '</table></div>';
      }
    }
    return html;
  }

  Ygg.markdown = function (src, opts) {
    const resolve = (opts && opts.resolve) || ((u) => u);
    const text = String(src)
      .replace(/^﻿/, '')
      .replace(/\r\n?/g, '\n')
      .replace(/^---\n[\s\S]*?\n(---|\.\.\.)[ \t]*(\n|$)/, ''); // front matter
    const refs = {};
    const blocks = parse(text.split('\n'), refs);
    const ids = {};
    const ctx = {
      refs,
      url(u, isImage) {
        const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(u.replace(/[\u0000- ]/g, ''));
        if (scheme && !/^(https?|mailto|tel)$/i.test(scheme[1]) && !(isImage && /^data:image\//i.test(u))) return '#';
        return resolve(u, isImage);
      },
      id(html) {
        const base = 'md-' + (slug(html) || 'section');
        let id = base;
        for (let k = 1; id in ids; k++) id = base + '-' + k;
        ids[id] = true;
        return id;
      },
    };
    return render(blocks, ctx, false);
  };
})();
