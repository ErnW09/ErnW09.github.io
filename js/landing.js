/*
 * landing.js: renders the circuit tree and drives the scroll zoom.
 *
 * Two stacked canvases:
 *   #circuit  static artwork (grid, traces, pads, chip); redrawn only while the
 *             camera moves or the tree is growing in
 *   #signals  everything that animates every frame (pulses, chip activity)
 *
 * Zoomed out, the chip's panes show usage meters; zoomed in, they turn into dense
 * circuitry (panes.js) and the five navigation panes light up their page name on hover.
 * Clicking a lit pane follows its link: a window (pages.js) or an external site.
 *
 * The page chrome is a vim-style statusline showing mode, zoom and scroll position. The
 * "/" command line (cmdline.js) jumps to the same pages by name.
 *
 * Scroll progress 0 → 1 zooms from the whole tree to the chip package at ~2/3 of
 * the viewport. Everything is vector geometry redrawn at the current zoom and
 * device pixel ratio, so it stays sharp at any scale.
 */
(function () {
  'use strict';

  const Ygg = window.Ygg;
  const T = Ygg.theme;
  const options = Object.assign({ intro: true }, window.YggOptions || {});
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const COLOR = {
    bg: T.bg0,
    trace: T.green,
    grid: T.bg3,
    tip: T.fg,
    pulseIn: T.blue,
    pulseOut: T.yellow,
  };

  // ---- the tree -------------------------------------------------------------
  const G = 16; // routing grid pitch
  const R = 800; // radius of the whole tree
  const BAND = 234; // the canopy and roots start this far above / below the chip centre
  const PIN_ROW = -10; // first grid row above the package (y = -160)
  const pins = [];
  for (let k = -7; k <= 7; k++) pins.push(k);

  // Lower edge of the canopy: highest at the trunk, sweeping down toward the rim.
  const underside = (rim) => (x) => -BAND + (BAND - rim) * Math.pow(Math.min(1, Math.abs(x) / R), 2);

  const tree = Ygg.buildTree({
    G,
    R,
    common: { G, R, pins, j0: PIN_ROW, trunkEnd: -BAND, rmax: 3, vmax: 2.7, noiseFreq: 0.006, phiMax: 1.78, minSlice: 0.004 },
    halves: [
      {
        // canopy: bushy fan-out
        seed: 1931,
        under: underside(70),
        slicePow: 1.25,
        noiseAmp: 0.3,
        biasAmp: 0.16,
        hyst: 0.08,
        minRun: 2,
        runVar: 3,
        gap: 3,
        pSpawn: 0.55,
        cool: 3,
        childRun: 2,
        pTwig: [0.6, 0.35],
        twigMax: 3,
        twigBend: 0.4,
        twigRelax: G * 1.5,
      },
      {
        // roots: ribbon-like fan-in
        seed: 77,
        under: underside(70),
        slicePow: 1.1,
        noiseAmp: 0.22,
        biasAmp: 0.06,
        hyst: 0.12,
        minRun: 3,
        runVar: 4,
        gap: 2,
        pSpawn: 0.45,
        cool: 4,
        childRun: 1,
        pTwig: [0.22, 0.1],
        twigMax: 2,
        twigBend: 0.5,
        twigRelax: G,
      },
    ],
  });
  Ygg.chip.setPins(tree.pinXs);

  // Navigation panes: the label hidden in each board, and where a click goes. Routes
  // (#/…) open a window (pages.js); other links open in a new tab. No href: not a link.
  const PAGES = {
    core0: { label: 'Resume', href: '#/resume' },
    core1: { label: 'GitHub', href: 'https://github.com/ErnW09' },
    core2: { label: 'Blog', href: '#/blog' },
    core3: { label: 'WIP' },
    io: { label: 'Publications', href: '#/publications' },
  };
  const labels = {};
  for (const name in PAGES) labels[name] = PAGES[name].label;
  Ygg.panes.build(labels);

  // ---- canvases ---------------------------------------------------------------
  const hero = document.getElementById('hero');
  const stage = hero.querySelector('.stage');
  const baseCv = document.getElementById('circuit');
  const fxCv = document.getElementById('signals');
  const bctx = baseCv.getContext('2d');
  const fctx = fxCv.getContext('2d');
  const status = {
    mode: document.getElementById('sl-mode'),
    path: document.getElementById('sl-path'),
    hint: document.getElementById('sl-hint'),
    zoom: document.getElementById('sl-zoom'),
    pos: document.getElementById('sl-pos'),
  };

  let vw = 1;
  let vh = 1;
  let dpr = 1;
  let dirty = true;

  // Returns true if the backing stores were reallocated (which also clears them).
  function resize() {
    vw = Math.max(1, stage.clientWidth);
    vh = Math.max(1, stage.clientHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    // Keep very large displays affordable.
    const maxPixels = 9e6;
    if (vw * vh * dpr * dpr > maxPixels) dpr = Math.sqrt(maxPixels / (vw * vh));
    const W = Math.round(vw * dpr);
    const H = Math.round(vh * dpr);
    if (baseCv.width === W && baseCv.height === H) return false;
    for (const c of [baseCv, fxCv]) {
      c.width = W;
      c.height = H;
    }
    dirty = true;
    return true;
  }

  // ---- camera -------------------------------------------------------------------
  const smooth = (t) => t * t * (3 - 2 * t);

  function zoomAt(p) {
    const s0 = (Math.min(vw, vh) * 0.94) / (2 * R + 2 * G);
    const s1 = (2 / 3) * Math.min(vw / Ygg.chip.width, vh / Ygg.chip.height);
    return s0 * Math.pow(Math.max(s1, s0) / s0, smooth(p));
  }

  function scrollTarget() {
    const span = hero.offsetHeight - stage.offsetHeight;
    if (span <= 0) return 0;
    const y = window.scrollY - hero.offsetTop;
    return Math.min(1, Math.max(0, y / span));
  }

  let progress = scrollTarget();

  function worldTransform(ctx, s) {
    const k = s * dpr;
    ctx.setTransform(k, 0, 0, k, (vw * dpr) / 2, (vh * dpr) / 2);
  }

  // How far the panes have turned from usage meters into circuitry (0..1).
  const circuitry = (p) => smooth(Math.min(1, Math.max(0, (p - 0.35) / 0.35)));

  // Trace width in world units: a fixed physical width, but never thinner than ~1.1px.
  const traceWidth = (s) => Math.max(2.4, 1.1 / s);

  // ---- static layer ---------------------------------------------------------------
  function drawGrid(ctx, s, v) {
    const step = G * 4;
    const size = 1.2 / s;
    ctx.fillStyle = COLOR.grid;
    for (let x = Math.floor(v.x0 / step) * step; x <= v.x1; x += step) {
      for (let y = Math.floor(v.y0 / step) * step; y <= v.y1; y += step) {
        ctx.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }
  }

  function strokeTraces(ctx, lw, paths) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLOR.trace;
    ctx.lineWidth = lw;
    for (const p of paths) ctx.stroke(p);
  }

  function padRadius(lw) {
    return Math.min(G * 0.42, Math.max(G * 0.3, lw * 1.6));
  }

  function drawSettled(ctx, s, v) {
    const lw = traceWidth(s);
    const m = lw + G;
    const vis = tree.tiles.filter((t) => t.x1 + m >= v.x0 && t.x0 - m <= v.x1 && t.y1 + m >= v.y0 && t.y0 - m <= v.y1);
    strokeTraces(
      ctx,
      lw,
      vis.map((t) => t.path)
    );

    const r = padRadius(lw);
    ctx.fillStyle = COLOR.bg;
    ctx.strokeStyle = COLOR.trace;
    ctx.lineWidth = lw * 0.9;
    for (const t of vis) {
      if (!t.pads.length) continue;
      if (Math.abs(t.padR - r) > 0.05) {
        const p = new Path2D();
        for (let k = 0; k < t.pads.length; k += 2) {
          p.moveTo(t.pads[k] + r, t.pads[k + 1]);
          p.arc(t.pads[k], t.pads[k + 1], r, 0, Math.PI * 2);
        }
        t.padPath = p;
        t.padR = r;
      }
      ctx.fill(t.padPath);
      ctx.stroke(t.padPath);
    }
  }

  // Grow-in: draw every edge whose start is within `reveal` of its pin.
  const tips = [];
  function drawGrowing(ctx, s, reveal) {
    const lw = traceWidth(s);
    const E = tree.edges;
    const path = new Path2D();
    tips.length = 0;
    for (let k = 0; k < E.length; k += 6) {
      const d0 = E[k + 4];
      if (d0 >= reveal) break;
      const d1 = E[k + 5];
      path.moveTo(E[k], E[k + 1]);
      if (d1 <= reveal) {
        path.lineTo(E[k + 2], E[k + 3]);
      } else {
        const f = (reveal - d0) / (d1 - d0);
        const x = E[k] + (E[k + 2] - E[k]) * f;
        const y = E[k + 1] + (E[k + 3] - E[k + 1]) * f;
        path.lineTo(x, y);
        tips.push(x, y);
      }
    }
    strokeTraces(ctx, lw, [path]);

    const P = tree.pads;
    const r = padRadius(lw);
    const pads = new Path2D();
    for (let k = 0; k < P.length; k += 3) {
      const d = P[k + 2];
      if (d > reveal) break;
      const rr = r * Math.min(1, 0.4 + (reveal - d) / 30);
      pads.moveTo(P[k] + rr, P[k + 1]);
      pads.arc(P[k], P[k + 1], rr, 0, Math.PI * 2);
    }
    ctx.fillStyle = COLOR.bg;
    ctx.strokeStyle = COLOR.trace;
    ctx.lineWidth = lw * 0.9;
    ctx.fill(pads);
    ctx.stroke(pads);
  }

  function viewRect(s) {
    return { x0: -vw / 2 / s, y0: -vh / 2 / s, x1: vw / 2 / s, y1: vh / 2 / s };
  }

  function renderBase(s, intro) {
    const ctx = bctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLOR.bg;
    ctx.fillRect(0, 0, baseCv.width, baseCv.height);
    worldTransform(ctx, s);
    const v = viewRect(s);
    drawGrid(ctx, s, v);
    if (intro.reveal < Infinity) drawGrowing(ctx, s, intro.reveal);
    else drawSettled(ctx, s, v);
    const c = circuitry(progress);
    ctx.globalAlpha = intro.chip;
    Ygg.chip.draw(ctx, s, 1 - c);
    Ygg.panes.drawStatic(ctx, s, c);
    ctx.globalAlpha = 1;
  }

  // ---- intro ------------------------------------------------------------------------
  const INTRO = { chipIn: 0.55, growStart: 0.35, grow: 2.6 };
  const maxDepth = Math.max(tree.maxD[0], tree.maxD[1]);
  const playIntro = options.intro && !reduceMotion;
  let introStart = -1;

  function introState(now) {
    if (!playIntro) return { done: true, chip: 1, reveal: Infinity };
    if (introStart < 0) introStart = now;
    const t = (now - introStart) / 1000;
    const g = (t - INTRO.growStart) / INTRO.grow;
    if (g >= 1) return { done: true, chip: 1, reveal: Infinity };
    const e = g <= 0 ? 0 : 1 - Math.pow(1 - g, 2.2);
    return {
      done: false,
      chip: Math.min(1, t / INTRO.chipIn),
      reveal: e * (maxDepth + G),
    };
  }

  // ---- signals ----------------------------------------------------------------------
  // Pulses travel root tip → chip (fan-in), then chip → canopy tip (fan-out).
  const longLeaves = tree.leaves.map((list, h) => list.filter((k) => tree.nodes[k].d > tree.maxD[h] * 0.45));
  const pulses = [];
  const queued = [];
  const flashes = [];
  let spawnClock = 0;

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  function reversed(path) {
    const n = path.pts.length / 2;
    const pts = new Float32Array(path.pts.length);
    const cum = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      pts[k * 2] = path.pts[(n - 1 - k) * 2];
      pts[k * 2 + 1] = path.pts[(n - 1 - k) * 2 + 1];
      cum[k] = path.L - path.cum[n - 1 - k];
    }
    return { pts, cum, L: path.L };
  }

  function spawnIn() {
    const leaf = pick(longLeaves[1]);
    if (leaf === undefined) return;
    const path = reversed(tree.pathTo(leaf));
    pulses.push({ path, pos: 0, speed: 0.85 + Math.random() * 0.4, kind: 'in' });
  }

  function spawnOut() {
    const leaf = pick(longLeaves[0]);
    if (leaf === undefined) return;
    const path = tree.pathTo(leaf);
    Ygg.chip.kick('out', path.pts[0]);
    pulses.push({ path, pos: 0, speed: 0.85 + Math.random() * 0.4, kind: 'out', leaf });
  }

  const { pointAt, strokeRange } = Ygg.path;
  const tmpB = [0, 0];

  // A packet: solid head with a stepped trail, like █▓▒░.
  const TRAIL = [1, 0.6, 0.35, 0.15];
  function drawPulse(ctx, p, lw, tail) {
    const head = Math.min(p.pos, p.path.L);
    const color = p.kind === 'in' ? COLOR.pulseIn : COLOR.pulseOut;
    const step = tail / TRAIL.length;
    ctx.strokeStyle = color;
    ctx.lineWidth = lw * 1.8;
    for (let k = 0; k < TRAIL.length; k++) {
      const to = head - k * step;
      const from = Math.max(0, to - step);
      if (to <= 0) break;
      ctx.globalAlpha = TRAIL[k];
      strokeRange(ctx, p.path, from, to);
    }
    ctx.globalAlpha = 1;
    if (p.pos <= p.path.L) {
      pointAt(p.path, head, tmpB);
      const h = lw * 1.5;
      ctx.fillStyle = color;
      ctx.fillRect(tmpB[0] - h, tmpB[1] - h, 2 * h, 2 * h);
    }
  }

  function updateSignals(dt, s, now) {
    const rate = reduceMotion ? 1.4 : 5; // new inbound pulses per second
    const max = reduceMotion ? 6 : 22;
    spawnClock += dt * rate;
    while (spawnClock >= 1) {
      spawnClock -= 1;
      if (pulses.length < max) spawnIn();
    }
    for (let k = queued.length - 1; k >= 0; k--) {
      if (queued[k] <= now) {
        queued.splice(k, 1);
        spawnOut();
      }
    }

    // Signals keep a steady on-screen pace as the camera zooms in.
    const s0 = zoomAt(0);
    const worldSpeed = 300 * Math.pow(s0 / s, 0.55);
    const tail = 110 * Math.pow(s0 / s, 0.35);
    for (let k = pulses.length - 1; k >= 0; k--) {
      const p = pulses[k];
      p.pos += worldSpeed * p.speed * dt;
      if (p.pos >= p.path.L && !p.arrived) {
        p.arrived = true;
        if (p.kind === 'in') {
          Ygg.chip.kick('in', p.path.pts[p.path.pts.length - 2]);
          queued.push(now + 150 + Math.random() * 450);
        } else {
          const n = tree.nodes[p.leaf];
          flashes.push({ x: n.x, y: n.y, a: 1 });
        }
      }
      if (p.pos - tail > p.path.L) pulses.splice(k, 1);
    }
    for (let k = flashes.length - 1; k >= 0; k--) {
      flashes[k].a -= dt * 1.6;
      if (flashes[k].a <= 0) flashes.splice(k, 1);
    }
    return tail;
  }

  function renderFx(s, dt, now, intro) {
    const ctx = fctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, fxCv.width, fxCv.height);
    worldTransform(ctx, s);
    const lw = traceWidth(s);

    if (!intro.done) {
      // Cursor-like tips while the tree draws itself.
      const h = lw * 1.2;
      ctx.fillStyle = COLOR.tip;
      for (let k = 0; k < tips.length; k += 2) ctx.fillRect(tips[k] - h, tips[k + 1] - h, 2 * h, 2 * h);
      return;
    }

    Ygg.chip.update(dt, reduceMotion ? 0.5 : 2.5);
    const tail = updateSignals(dt, s, now);

    ctx.lineCap = 'butt';
    ctx.lineJoin = 'miter';
    for (const p of pulses) drawPulse(ctx, p, lw, tail);
    const r = padRadius(lw);
    ctx.fillStyle = COLOR.pulseOut;
    for (const f of flashes) {
      ctx.globalAlpha = Math.min(1, f.a * 1.5);
      ctx.beginPath();
      ctx.arc(f.x, f.y, r + lw * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const c = circuitry(progress);
    Ygg.chip.drawActivity(ctx, 1 - c);
    Ygg.panes.update(dt, c);
    Ygg.panes.drawFx(ctx, s, c);
  }

  // ---- hover and navigation -------------------------------------------------------------
  // The last pointer position; touch keeps it after lifting, so a tap lights a pane.
  let pointer = null;
  let hovered = null;
  let focused = null; // board whose link has keyboard focus
  let previewed = null; // board the command line's best match points at
  let downLit = null; // the board that was lit when the current press began
  let downTouch = false;
  const setPointer = (e) => {
    pointer = { x: e.clientX, y: e.clientY };
  };
  stage.addEventListener('pointermove', setPointer);
  stage.addEventListener('pointerdown', (e) => {
    downLit = hovered;
    downTouch = e.pointerType === 'touch';
    setPointer(e);
  });
  stage.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') pointer = null;
  });

  // The navigation pane under a client point, once the boards are legible.
  function boardAt(x, y, s) {
    if (circuitry(progress) <= 0.6) return null;
    const r = stage.getBoundingClientRect();
    return Ygg.panes.hit((x - r.left - vw / 2) / s, (y - r.top - vh / 2) / s);
  }

  function updateHover(s) {
    let next = pointer ? boardAt(pointer.x, pointer.y, s) : null;
    if (!next && circuitry(progress) > 0.6) next = focused || previewed;
    if (next === hovered) return;
    hovered = next;
    Ygg.panes.setHover(hovered);
    stage.style.cursor = hovered && PAGES[hovered.pane.name].href ? 'pointer' : '';
  }

  // Each pane is backed by a real, visually hidden link, so the pages are reachable by
  // keyboard, screen readers and crawlers. Focusing one zooms in and lights its pane.
  const nav = document.getElementById('nav');
  const links = {};
  for (const name in PAGES) {
    const page = PAGES[name];
    if (!page.href) continue;
    const a = document.createElement('a');
    a.href = page.href;
    a.textContent = page.label;
    a.dataset.pane = name;
    if (!page.href.startsWith('#')) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    nav.append(a);
    links[name] = a;
  }
  nav.addEventListener('focusin', (e) => {
    focused = Ygg.panes.board(e.target.dataset.pane);
    const end = hero.offsetTop + hero.offsetHeight - stage.offsetHeight;
    if (window.scrollY < end - 1) window.scrollTo({ top: end, behavior: reduceMotion ? 'auto' : 'smooth' });
  });
  nav.addEventListener('focusout', () => {
    focused = null;
  });

  // A click follows the pane's link. On touch, the first tap only reveals the name (as
  // hovering does with a mouse); a second tap on the lit pane follows it.
  stage.addEventListener('click', (e) => {
    const board = boardAt(e.clientX, e.clientY, zoomAt(progress));
    if (!board || (downTouch && board !== downLit)) return;
    const link = links[board.pane.name];
    if (link) link.click();
  });

  // For the command line (cmdline.js): the panes that lead somewhere, in pane order, and
  // a way to light one while its name is being typed, like vim's incremental search.
  Ygg.landing = {
    pages: Object.keys(PAGES)
      .filter((name) => PAGES[name].href)
      .map((name) => ({ pane: name, label: PAGES[name].label, href: PAGES[name].href })),
    preview(pane) {
      previewed = pane ? Ygg.panes.board(pane) : null;
    },
  };

  // ---- statusline -----------------------------------------------------------------------
  const shown = {};
  function setText(key, el, text) {
    if (!el || shown[key] === text) return;
    shown[key] = text;
    el.textContent = text;
  }

  function updateStatus(target, s) {
    const page = Ygg.pages && Ygg.pages.path();
    setText('path', status.path, page || (hovered ? '~/' + hovered.label.toLowerCase() : '~/yggdrasil'));
    const moving = Math.abs(target - progress) > 0.002;
    const mode = Ygg.cmdline && Ygg.cmdline.active() ? 'COMMAND' : moving ? 'ZOOM' : 'NORMAL';
    if (shown.mode !== mode) document.body.dataset.mode = mode.toLowerCase();
    setText('mode', status.mode, mode);
    setText('zoom', status.zoom, (s / zoomAt(0)).toFixed(2) + 'x');
    setText('pos', status.pos, progress < 0.005 ? 'Top' : progress > 0.995 ? 'Bot' : Math.round(progress * 100) + '%');
    if (status.hint) status.hint.style.opacity = String(Math.max(0, 1 - progress * 25));
  }

  // ---- loop -----------------------------------------------------------------------------
  let last = performance.now();
  let wasIntro = true;

  function draw(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    const target = scrollTarget();
    if (Math.abs(target - progress) > 0.0005) {
      progress += (target - progress) * (reduceMotion ? 1 : 1 - Math.exp(-dt * 9));
      dirty = true;
    } else if (progress !== target) {
      progress = target;
      dirty = true;
    }

    const intro = introState(now);
    if (!intro.done || wasIntro) dirty = true;
    wasIntro = !intro.done;

    const s = zoomAt(progress);
    if (dirty) {
      renderBase(s, intro);
      dirty = false;
    }
    updateHover(s);
    renderFx(s, dt, now, intro);

    updateStatus(target, s);
  }

  function frame(now) {
    draw(now);
    requestAnimationFrame(frame);
  }

  resize();
  // Resizing clears the canvases, so repaint straight away rather than on the next frame.
  new ResizeObserver(() => {
    if (resize()) draw(performance.now());
  }).observe(stage);
  // Pane titles are canvas text: repaint once the web font is in.
  if (document.fonts && document.fonts.load) {
    Promise.all(['700 10px "JetBrains Mono"', '400 10px "JetBrains Mono"'].map((f) => document.fonts.load(f)))
      .then(() => {
        dirty = true;
      })
      .catch(() => {});
  }
  // First frame synchronously, so there is never a blank canvas.
  frame(performance.now());
})();
