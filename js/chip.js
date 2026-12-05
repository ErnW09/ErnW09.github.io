/*
 * chip.js: the chip package at the centre of the tree, built from TUI-style panes.
 *
 * Layout follows docs/Website.png: a package frame, a substrate, four compute dies
 * around a central I/O die, and sixteen HBM stacks around the edges. Each die is a
 * pane (flat fill, rounded single-line border, title set into the border), so the
 * package reads like a terminal UI. World units are about 1px of the mockup, with
 * the package centred on (0, 0).
 *
 * draw()          static artwork (re-rendered only when the camera moves)
 * drawActivity()  btop-style meters for cores / memory / lanes / leads, every frame
 * panes           named pane rectangles with their content area and accent colour
 *
 * Both draw functions take `meters` (0..1): how much of the usage meters to show.
 * They fade out as the camera closes in and panes.js takes over the pane interiors.
 */
(function () {
  'use strict';

  const Ygg = (window.Ygg = window.Ygg || {});
  const T = Ygg.theme;

  // Text smaller than this many CSS pixels is skipped rather than drawn as noise.
  const MIN_TEXT_PX = 4.5;

  const PKG = { x: -125, y: -154, w: 250, h: 308 };
  const SUB = { x: -115, y: -140, w: 230, h: 280 };

  // Border inset must exceed 0.6 × title size, so the title backing stays inside the pane.
  const STYLE = {
    sub: { fill: T.bgGreen, border: T.grey1, title: T.fg, size: 7, inset: 4.5, radius: 4, lw: 0.9 },
    core: { fill: T.bgDim, border: T.green, title: T.green, size: 5.5, inset: 3.5, radius: 3, lw: 0.8 },
    io: { fill: T.bgDim, border: T.blue, title: T.blue, size: 5.5, inset: 3.5, radius: 3, lw: 0.8 },
    hbm: { fill: T.bgDim, border: T.yellow, title: T.yellow, size: 4.2, inset: 2.6, radius: 2.2, lw: 0.7 },
  };

  // ---- layout ----------------------------------------------------------------
  const PANES = [];
  [[-72, -93], [1.5, -93], [-72, 26], [1.5, 26]].forEach(([x, y], k) => {
    PANES.push({ name: 'core' + k, kind: 'core', x, y, w: 70.5, h: 67, die: k });
  });
  PANES.push({ name: 'io', kind: 'io', x: -72, y: -23, w: 144, h: 46 });

  // HBM stacks, clockwise from the top-left.
  const hbmRects = [];
  for (const x of [-68, -33.25, 1.5, 36.25]) hbmRects.push({ x, y: -132, w: 31.75, h: 36, side: 'top' });
  for (const y of [-93, -58, 26, 61]) hbmRects.push({ x: 75, y, w: 32, h: 32, side: 'right' });
  for (const x of [36.25, 1.5, -33.25, -68]) hbmRects.push({ x, y: 96, w: 31.75, h: 36, side: 'bottom' });
  for (const y of [61, 26, -58, -93]) hbmRects.push({ x: -107, y, w: 32, h: 32, side: 'left' });
  hbmRects.forEach((r, k) => PANES.push(Object.assign({ name: 'm' + k, kind: 'hbm' }, r)));

  const inner = (p, top, side, bottom) => {
    const i = STYLE[p.kind].inset;
    return { x0: p.x + i + side, x1: p.x + p.w - i - side, y0: p.y + i + top, y1: p.y + p.h - i - bottom };
  };

  // Content area (inside border and title) and colours, per pane.
  const CONTENT = { core: [4.5, 4, 4], io: [4.5, 4, 3.5], hbm: [3.6, 3, 2.6] };
  for (const p of PANES) {
    p.content = inner(p, ...CONTENT[p.kind]);
    p.accent = STYLE[p.kind].border;
    p.fill = STYLE[p.kind].fill;
  }

  // 3×3 core meters per compute pane.
  const CORES = [];
  for (const p of PANES) {
    if (p.kind !== 'core') continue;
    const b = p.content;
    const gap = 2.5;
    const cw = (b.x1 - b.x0 - 2 * gap) / 3;
    const ch = (b.y1 - b.y0 - 2 * gap) / 3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        CORES.push({ x: b.x0 + c * (cw + gap), y: b.y0 + r * (ch + gap), w: cw, h: ch, die: p.die });
      }
    }
  }

  // I/O pane: a row of SerDes lanes top and bottom, a throughput graph between.
  const IO = PANES.find((p) => p.kind === 'io');
  const ioBox = IO.content;
  const LANES = [];
  {
    const gap = 2.5;
    const lw = (ioBox.x1 - ioBox.x0 - 7 * gap) / 8;
    for (let k = 0; k < 8; k++) {
      const x = ioBox.x0 + k * (lw + gap);
      LANES.push({ x, y: ioBox.y0, w: lw, h: 4, side: 'top' });
      LANES.push({ x, y: ioBox.y1 - 4, w: lw, h: 4, side: 'bottom' });
    }
  }
  const GRAPH = { x0: ioBox.x0, x1: ioBox.x1, y0: ioBox.y0 + 7, y1: ioBox.y1 - 7, bars: 32 };

  // HBM panes: four stacked layers each.
  const LAYERS = [];
  PANES.forEach((p, pi) => {
    if (p.kind !== 'hbm') return;
    const b = p.content;
    const gap = 1.8;
    const h = (b.y1 - b.y0 - 3 * gap) / 4;
    for (let k = 0; k < 4; k++) LAYERS.push({ x: b.x0, y: b.y0 + k * (h + gap), w: b.x1 - b.x0, h, pane: pi });
  });
  const HBM = PANES.filter((p) => p.kind === 'hbm');

  // ---- state -------------------------------------------------------------------
  let pinXs = [];
  let pinLvl = { top: new Float32Array(0), bottom: new Float32Array(0) };
  const coreLvl = new Float32Array(CORES.length);
  const layerLvl = new Float32Array(LAYERS.length);
  const laneLvl = new Float32Array(LANES.length);
  const graph = new Float32Array(GRAPH.bars);
  let graphAcc = 0;
  let graphClock = 0;

  // ---- drawing helpers ----------------------------------------------------------
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // A label set into a border line, TUI style: "╭─ title ───╮".
  function borderLabel(ctx, text, x, y, st, align, color) {
    ctx.font = '700 ' + st.size + 'px ' + T.font;
    const pad = st.size * 0.45;
    const w = ctx.measureText(text).width + 2 * pad;
    const x0 = align === 'right' ? x - w : x;
    ctx.fillStyle = st.fill;
    ctx.fillRect(x0, y - st.size * 0.6, w, st.size * 1.2);
    ctx.fillStyle = color || st.title;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, x0 + pad, y + st.size * 0.06);
  }

  function pane(ctx, s, p, st, title, footer) {
    ctx.fillStyle = st.fill;
    ctx.fillRect(p.x, p.y, p.w, p.h);
    const i = st.inset;
    roundRect(ctx, p.x + i, p.y + i, p.w - 2 * i, p.h - 2 * i, st.radius);
    ctx.strokeStyle = st.border;
    ctx.lineWidth = st.lw;
    ctx.stroke();
    if (st.size * s < MIN_TEXT_PX) return;
    if (title) borderLabel(ctx, title, p.x + i + st.radius + 1.5, p.y + i, st, 'left');
    if (footer) borderLabel(ctx, footer, p.x + p.w - i - st.radius - 1.5, p.y + p.h - i, st, 'right', T.grey1);
  }

  function cells(ctx, list, color) {
    ctx.fillStyle = color;
    for (const c of list) ctx.fillRect(c.x, c.y, c.w, c.h);
  }

  function draw(ctx, s, meters) {
    ctx.save();
    const alpha = ctx.globalAlpha;

    // Leads, partly tucked under the package body.
    ctx.fillStyle = T.green;
    for (const x of pinXs) {
      ctx.fillRect(x - 3.4, PKG.y - 9, 6.8, 13);
      ctx.fillRect(x - 3.4, PKG.y + PKG.h - 4, 6.8, 13);
    }

    // Package frame.
    ctx.fillStyle = T.bg2;
    ctx.fillRect(PKG.x, PKG.y, PKG.w, PKG.h);
    ctx.strokeStyle = T.grey0;
    ctx.lineWidth = 1;
    ctx.strokeRect(PKG.x + 0.5, PKG.y + 0.5, PKG.w - 1, PKG.h - 1);

    pane(ctx, s, SUB, STYLE.sub, 'ernw09', 'ygg-01');
    for (const p of PANES) pane(ctx, s, p, STYLE[p.kind], p.name);

    // Empty meters.
    if (meters > 0) {
      ctx.globalAlpha = alpha * meters;
      cells(ctx, CORES, T.bg1);
      cells(ctx, LANES, T.bg1);
      cells(ctx, LAYERS, T.bg1);
      ctx.fillStyle = T.bg2;
      ctx.fillRect(GRAPH.x0, GRAPH.y1 - 0.5, GRAPH.x1 - GRAPH.x0, 0.5);
    }

    ctx.restore();
  }

  // ---- activity -------------------------------------------------------------------

  function kickCores(die, count) {
    for (let k = 0; k < count; k++) {
      const c = die * 9 + Math.floor(Math.random() * 9);
      coreLvl[c] = Math.min(1, coreLvl[c] + 0.55 + Math.random() * 0.45);
    }
  }

  function nearest(list, side, x) {
    let best = -1;
    let bd = Infinity;
    list.forEach((it, k) => {
      if (it.side !== side) return;
      const d = Math.abs(it.x + it.w / 2 - x);
      if (d < bd) {
        bd = d;
        best = k;
      }
    });
    return best;
  }

  function kickHbm(paneIdx) {
    const base = paneIdx * 4;
    layerLvl[base + Math.floor(Math.random() * 4)] = 1;
    if (Math.random() < 0.5) layerLvl[base + Math.floor(Math.random() * 4)] = 0.4 + Math.random() * 0.6;
  }

  // A signal arrived at a bottom lead ("in") or is leaving a top lead ("out").
  function kick(kind, x) {
    const side = kind === 'out' ? 'top' : 'bottom';
    let pin = 0;
    pinXs.forEach((p, k) => {
      if (Math.abs(p - x) < Math.abs(pinXs[pin] - x)) pin = k;
    });
    if (pinLvl[side].length) pinLvl[side][pin] = 1;
    const lane = nearest(LANES, side, x);
    if (lane >= 0) laneLvl[lane] = 1;
    const h = nearest(HBM, side, x);
    if (h >= 0) kickHbm(h);
    kickCores((side === 'top' ? 0 : 2) + (x < 0 ? 0 : 1), 2 + Math.floor(Math.random() * 3));
    if (Math.random() < 0.3) kickHbm(Math.floor(Math.random() * HBM.length));
    graphAcc += 1;
  }

  function update(dt, idle) {
    const fall = (arr, rate) => {
      const f = Math.exp(-dt * rate);
      for (let k = 0; k < arr.length; k++) arr[k] *= f;
    };
    fall(coreLvl, 1.6);
    fall(layerLvl, 1.4);
    fall(laneLvl, 3.5);
    fall(pinLvl.top, 5);
    fall(pinLvl.bottom, 5);
    // A low hum of background work.
    if (Math.random() < dt * idle) kickCores(Math.floor(Math.random() * 4), 1);

    // Throughput graph scrolls left one bar at a time.
    graphClock += dt;
    if (graphClock >= 0.15) {
      graphClock = 0;
      graph.copyWithin(0, 1);
      graph[graph.length - 1] = Math.min(1, graphAcc / 2.5 + Math.random() * 0.06);
      graphAcc = 0;
    }
  }

  // Meters fill in eighths, like block characters ▁▂▃▄▅▆▇█.
  const eighths = (v) => Math.round(Math.min(1, v) * 8) / 8;
  const heat = (v) => (v > 0.82 ? T.red : v > 0.55 ? T.yellow : T.green);

  function drawActivity(ctx, meters) {
    ctx.save();
    ctx.globalAlpha = meters;

    CORES.forEach((c, k) => {
      const v = eighths(coreLvl[k]);
      if (!v) return;
      ctx.fillStyle = heat(coreLvl[k]);
      ctx.fillRect(c.x, c.y + c.h * (1 - v), c.w, c.h * v);
    });

    ctx.fillStyle = T.yellow;
    LAYERS.forEach((l, k) => {
      const v = eighths(layerLvl[k]);
      if (v) ctx.fillRect(l.x, l.y, l.w * v, l.h);
    });

    ctx.fillStyle = T.blue;
    LANES.forEach((l, k) => {
      if (laneLvl[k] > 0.25) ctx.fillRect(l.x, l.y, l.w, l.h);
    });

    const bw = (GRAPH.x1 - GRAPH.x0) / GRAPH.bars;
    const gh = GRAPH.y1 - GRAPH.y0;
    ctx.fillStyle = T.aqua;
    for (let k = 0; k < GRAPH.bars; k++) {
      const v = eighths(graph[k]);
      if (v) ctx.fillRect(GRAPH.x0 + k * bw + 0.4, GRAPH.y1 - gh * v, bw - 0.8, gh * v);
    }

    ctx.globalAlpha = 1;
    for (const side of ['top', 'bottom']) {
      ctx.fillStyle = side === 'top' ? T.yellow : T.blue;
      pinLvl[side].forEach((a, k) => {
        if (a < 0.3) return;
        const y = side === 'top' ? PKG.y - 9 : PKG.y + PKG.h;
        ctx.fillRect(pinXs[k] - 3.4, y, 6.8, 9);
      });
    }

    ctx.restore();
  }

  Ygg.chip = {
    width: PKG.w,
    height: PKG.h,
    panes: PANES,
    setPins(xs) {
      pinXs = xs.slice();
      pinLvl = { top: new Float32Array(xs.length), bottom: new Float32Array(xs.length) };
    },
    draw,
    kick,
    update,
    drawActivity,
  };
})();
