/*
 * cmdline.js: a vim-style command line for jumping to a page (Ygg.cmdline).
 *
 * "/" opens it in a row below the statusline, as in vim, and the mode reads COMMAND.
 * Type a page's name and press Enter:
 *
 *   /resume   /github   /publications   /blog
 *
 * Matching is forgiving: the start of a name is enough (/pub), else any part of it
 * (/hub), else its letters in order (/gh). A route can follow a section's name:
 * /blog/hello-world opens that post. The matches are listed above the statusline, best
 * first, and the best one lights its pane on the chip as you type, like incremental
 * search. Tab completes it, and Tab / Shift-Tab / ↑↓ pick another. Esc, Ctrl-C, Ctrl-[
 * or Backspace on an empty line cancel. A name that matches nothing gets vim's E486.
 *
 * The pages are the navigation panes' (PAGES in landing.js). Without a keyboard, the "/"
 * button in the statusline opens the same list, and a page can be tapped.
 *
 * Ygg.cmdline.active()   true while it is open
 */
(function () {
  'use strict';

  const Ygg = (window.Ygg = window.Ygg || {});
  const root = document.documentElement;
  const box = document.getElementById('cmdline');
  const input = document.getElementById('cmd-input');
  const menu = document.getElementById('cmd-menu');
  const note = document.getElementById('cmd-msg');
  const button = document.getElementById('sl-cmd');
  if (!box || !input || !menu || !note) return;

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === 'class') el.className = attrs[k];
      else if (k === 'text') el.textContent = attrs[k];
      else el.setAttribute(k, attrs[k]);
    }
    el.append(...kids);
    return el;
  }

  // landing.js runs after this file, so the list is read when first needed.
  let list = null;
  const pages = () =>
    (list = list || ((Ygg.landing && Ygg.landing.pages) || []).map((p) => Object.assign({ name: p.label.toLowerCase() }, p)));

  // Where a page goes, as the menu shows it: ~/blog, or github.com/ErnW09 ↗.
  const dest = (href) => (href.startsWith('#/') ? '~/' + href.slice(2) : href.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') + ' ↗');

  // "/blog/hello" → { head: 'blog', rest: 'hello' }
  function parse(text) {
    const t = text.trim().replace(/^\/+/, '').toLowerCase();
    const cut = t.indexOf('/');
    if (cut < 0) return { head: t, rest: '' };
    return { head: t.slice(0, cut), rest: t.slice(cut + 1).replace(/^\/+|\/+$/g, '') };
  }

  // How well q matches name: { rank, at } with the matched positions, or null.
  function match(name, q) {
    if (!q) return { rank: 0, at: [] };
    const run = (i) => Array.from(q, (c, k) => i + k);
    if (name === q) return { rank: 4, at: run(0) };
    if (name.startsWith(q)) return { rank: 3, at: run(0) };
    const i = name.indexOf(q);
    if (i >= 0) return { rank: 2, at: run(i) };
    const at = [];
    let j = 0;
    for (const c of q) {
      j = name.indexOf(c, j);
      if (j < 0) return null;
      at.push(j++);
    }
    return { rank: 1, at };
  }

  // ---- state -----------------------------------------------------------------------------
  let open = false;
  let typed = ''; // what was typed; the matches are for this, while Tab fills in others
  let shown = []; // the matches, best first: { page, at }
  let sel = 0; // the highlighted match
  let cycled = false; // Tab has filled in a match
  let before = null; // what had focus before
  let noteTimer = 0;

  function render() {
    const q = parse(typed).head;
    shown = pages()
      .map((page, order) => ({ page, order, m: match(page.name, q) }))
      .filter((x) => x.m)
      .sort((a, b) => b.m.rank - a.m.rank || a.order - b.order)
      .map((x) => ({ page: x.page, at: x.m.at }));
    sel = Math.min(sel, Math.max(0, shown.length - 1));

    menu.replaceChildren(
      ...shown.map((x, i) => {
        // The typed letters stand out, as in vim's completion menu.
        const name = h('span', { class: 'cmd-name' });
        [...x.page.name].forEach((c, k) => name.append(x.at.includes(k) ? h('b', { text: c }) : c));
        const item = h('li', { class: 'cmd-item', id: 'cmd-opt-' + i, role: 'option', 'aria-selected': String(i === sel) }, name, h('span', { class: 'cmd-dest', text: dest(x.page.href) }));
        item.addEventListener('click', () => go(x));
        return item;
      })
    );
    menu.hidden = !shown.length;
    input.setAttribute('aria-expanded', String(shown.length > 0));
    if (shown.length) input.setAttribute('aria-activedescendant', 'cmd-opt-' + sel);
    else input.removeAttribute('aria-activedescendant');
    if (Ygg.landing) Ygg.landing.preview(shown.length ? shown[sel].page.pane : null);
  }

  function show(focus) {
    clearNote();
    if (!open) {
      open = true;
      before = document.activeElement;
      typed = input.value = '';
      sel = 0;
      cycled = false;
      root.classList.add('cmd-open');
      if (button) button.setAttribute('aria-expanded', 'true');
      render();
    }
    if (focus) input.focus({ preventScroll: true });
  }

  // Close; with restore, focus goes back to where it was before.
  function hide(restore) {
    if (!open) return;
    open = false;
    if (document.activeElement === input) {
      if (restore && before && before !== document.body && before.isConnected) before.focus({ preventScroll: true });
      else input.blur();
    }
    before = null;
    root.classList.remove('cmd-open');
    menu.replaceChildren();
    menu.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    if (button) button.setAttribute('aria-expanded', 'false');
    if (Ygg.landing) Ygg.landing.preview(null);
  }

  // A message in the command line row, like vim's, until a key, a click or 3 s.
  function say(text, error) {
    clearNote();
    note.textContent = text;
    note.classList.toggle('err', !!error);
    root.classList.add('cmd-note');
    noteTimer = setTimeout(clearNote, 3000);
  }

  function clearNote() {
    clearTimeout(noteTimer);
    if (!root.classList.contains('cmd-note')) return;
    root.classList.remove('cmd-note');
    note.textContent = '';
  }

  function go(x) {
    const { rest } = parse(input.value);
    const href = x.page.href;
    hide(true);
    if (href.startsWith('#')) {
      if (Ygg.pages) Ygg.pages.open(rest ? href + '/' + rest : href);
    } else {
      const a = h('a', { href, target: '_blank', rel: 'noopener' });
      document.body.append(a);
      a.click();
      a.remove();
    }
  }

  function enter() {
    const text = input.value.trim();
    if (!parse(text).head) return hide(true);
    if (shown.length) return go(shown[sel]);
    hide(true);
    say('E486: Pattern not found: ' + text.replace(/^\/+/, ''), true);
  }

  // ---- input ---------------------------------------------------------------------------------
  input.addEventListener('input', () => {
    typed = input.value;
    sel = 0;
    cycled = false;
    render();
  });

  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the windows' keys (pages.js) aren't for typing
    if (e.isComposing) return;
    const k = e.key;
    const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
    if (k === 'Escape' || (ctrl && (k === '[' || (k === 'c' && input.selectionStart === input.selectionEnd)))) {
      e.preventDefault();
      hide(true);
      return;
    }
    if (k === 'Enter') {
      e.preventDefault();
      enter();
      return;
    }
    if (k === 'Backspace' && !input.value) {
      e.preventDefault();
      hide(true);
      return;
    }
    if (ctrl && k === 'u') {
      e.preventDefault();
      input.value = '';
      input.dispatchEvent(new Event('input'));
      return;
    }
    // The first Tab completes the highlighted match; after that, Tab cycles.
    let step = null;
    if (k === 'Tab') step = e.shiftKey ? -1 : cycled ? 1 : 0;
    else if (k === 'ArrowDown') step = 1;
    else if (k === 'ArrowUp') step = -1;
    if (step === null) return;
    e.preventDefault();
    if (!shown.length) return;
    sel = (sel + step + shown.length) % shown.length;
    cycled = true;
    const { rest } = parse(input.value);
    input.value = shown[sel].page.name + (rest ? '/' + rest : '');
    render();
  });

  // "/" anywhere outside a text field opens it.
  document.addEventListener('keydown', (e) => {
    clearNote();
    if (e.key !== '/' || open || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    show(true);
  });

  // The menu can be clicked without taking focus from the line; a click elsewhere closes.
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  document.addEventListener('pointerdown', (e) => {
    clearNote();
    if (open && !box.contains(e.target) && !(button && button.contains(e.target))) hide(false);
  });
  if (button) button.addEventListener('click', () => (open ? hide(true) : show(false)));

  Ygg.cmdline = { active: () => open };
})();
