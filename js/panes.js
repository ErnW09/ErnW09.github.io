/*
 * panes.js: dense circuitry inside the chip's panes.
 *
 * Zoomed out, the panes show usage meters (chip.js). As the camera closes in, the
 * meters give way to a dense circuit pattern with small pulses running through it.
 * The five navigation panes also hide a page name: the name is routed as traces
 * in the same style as the filler around it, and filler traces branch off and
 * continue from its strokes, so it is hard to pick out. Pulses on the name's traces
 * leave a longer trail (a hint); hovering the pane lights the whole name up.
 *
 * Ygg.panes.build(pages)   pages: { paneName: 'Label' } for the navigation panes
 * drawStatic(ctx, s, a)    the pattern itself, at opacity a (base canvas)
 * update(dt, a)            pulses and hover light
 * drawFx(ctx, s, a)        pulses and the lit name (signals canvas)
 * hit(x, y)                the navigation pane under a world point, or null
 * board(name)              the board of the pane with that name, or null
 * setHover(board | null)
 */
(function () {
  'use strict';

  const Ygg = window.Ygg;
  const T = Ygg.theme;
  const { measure, pointAt, strokeRange } = Ygg.path;

  const G = 1.6; // routing pitch inside the panes, in world units
  const DX = [0, 1, 1, 1, 0, -1, -1, -1];
  const DY = [-1, -1, 0, 1, 1, 1, 0, -1];

  // A 3×5 stroke font: each glyph is a list of octilinear polylines on a lattice
  // 3 wide (x 0..2) and 5 tall (y 0..4). Only the letters the page names need.
  const FONT = {
    A: [[[0, 4], [0, 1], [1, 0], [2, 1], [2, 4]], [[0, 2], [2, 2]]],
    B: [[[0, 0], [1, 0], [2, 1], [1, 2], [2, 3], [1, 4], [0, 4], [0, 0]], [[0, 2], [1, 2]]],
    C: [[[2, 0], [1, 0], [0, 1], [0, 3], [1, 4], [2, 4]]],
    E: [[[2, 0], [0, 0], [0, 4], [2, 4]], [[0, 2], [1, 2]]],
    G: [[[2, 0], [1, 0], [0, 1], [0, 3], [1, 4], [2, 4], [2, 2], [1, 2]]],
    H: [[[0, 0], [0, 4]], [[2, 0], [2, 4]], [[0, 2], [2, 2]]],
    I: [[[0, 0], [2, 0]], [[1, 0], [1, 4]], [[0, 4], [2, 4]]],
    L: [[[0, 0], [0, 4], [2, 4]]],
    M: [[[0, 4], [0, 0], [1, 1], [2, 0], [2, 4]]],
    N: [[[0, 4], [0, 0]], [[0, 1], [2, 3]], [[2, 0], [2, 4]]],
    O: [[[0, 0], [2, 0], [2, 4], [0, 4], [0, 0]]],
    P: [[[0, 4], [0, 0], [2, 0], [2, 2], [0, 2]]],
    R: [[[0, 4], [0, 0], [2, 0], [2, 2], [0, 2]], [[1, 2], [2, 3], [2, 4]]],
    S: [[[2, 0], [1, 0], [0, 1], [1, 2], [2, 3], [1, 4], [0, 4]]],
    T: [[[0, 0], [2, 0]], [[1, 0], [1, 4]]],
    U: [[[0, 0], [0, 4], [2, 4], [2, 0]]],
    W: [[[0, 0], [0, 4], [1, 3], [2, 4], [2, 0]]],
  };

  const dirOf = (dx, dy) => {
    for (let k = 0; k < 8; k++) if (DX[k] === dx && DY[k] === dy) return k;
    return 0;
  };

  // Blend two #rrggbb colours; t is the weight of a.
  function blend(a, b, t) {
    const x = parseInt(a.slice(1), 16);
    const y = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(((x >> sh) & 255) * t + ((y >> sh) & 255) * (1 - t));
    return 'rgb(' + ch(16) + ', ' + ch(8) + ', ' + ch(0) + ')';
  }

  function hash(str) {
    let h = 2166136261;
    for (let k = 0; k < str.length; k++) h = Math.imul(h ^ str.charCodeAt(k), 16777619);
    return h >>> 0;
  }

  // ---- generation -------------------------------------------------------------
  function buildBoard(pane, label) {
    const rand = Ygg.rng(hash(pane.name) ^ 0x5eed);
    const c = pane.content;
    const nx = Math.floor((c.x1 - c.x0) / G) + 1;
    const ny = Math.floor((c.y1 - c.y0) / G) + 1;
    const ox = (c.x0 + c.x1 - (nx - 1) * G) / 2;
    const oy = (c.y0 + c.y1 - (ny - 1) * G) / 2;
    const at = (i, j) => j * nx + i;
    const inb = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny;
    const ix = (n) => n % nx;
    const jy = (n) => Math.floor(n / nx);

    const owner = new Int32Array(nx * ny).fill(-1); // 0 = the name, 1.. = filler traces
    const adj = new Map(); // node → its neighbours along the trace
    const edgeSet = new Set();
    const link = (a, b) => {
      const k = a < b ? a * nx * ny + b : b * nx * ny + a;
      if (edgeSet.has(k)) return;
      edgeSet.add(k);
      if (!adj.has(a)) adj.set(a, []);
      if (!adj.has(b)) adj.set(b, []);
      adj.get(a).push(b);
      adj.get(b).push(a);
    };
    const occupied = [];
    const occupy = (n, id) => {
      owner[n] = id;
      occupied.push(n);
    };

    // Flat world polyline through grid nodes, collinear points merged.
    function polyline(nodes) {
      const out = [];
      for (let k = 0; k < nodes.length; k++) {
        const n = nodes[k];
        if (k > 0 && k < nodes.length - 1) {
          const a = nodes[k - 1];
          const b = nodes[k + 1];
          if (ix(n) - ix(a) === ix(b) - ix(n) && jy(n) - jy(a) === jy(b) - jy(n)) continue;
        }
        out.push(ox + ix(n) * G, oy + jy(n) * G);
      }
      return out;
    }

    const lines = []; // everything drawn in the dim pattern
    const letterPaths = [];
    const tracePaths = [];
    const pads = [];

    // -- the name --
    let nameBox = null;
    if (label) {
      const text = label.toUpperCase();
      const units = text.length * 3 - 1;
      let k = 4; // lattice unit in grid steps; 2 keeps the font's strokes 2 steps apart
      while (k > 2 && (units * k > nx - 3 || 4 * k > ny * 0.62)) k--;
      const i0 = Math.floor((nx - 1 - units * k) / 2);
      const j0 = Math.floor((ny - 1 - 4 * k) / 2);
      nameBox = { x0: ox + i0 * G, x1: ox + (i0 + units * k) * G };

      for (let ci = 0; ci < text.length; ci++) {
        for (const stroke of FONT[text[ci]] || []) {
          const verts = stroke.map(([fx, fy]) => [i0 + (ci * 3 + fx) * k, j0 + fy * k]);
          const nodes = [];
          for (let v = 0; v < verts.length - 1; v++) {
            const [ax, ay] = verts[v];
            const [bx, by] = verts[v + 1];
            const sx = Math.sign(bx - ax);
            const sy = Math.sign(by - ay);
            const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
            for (let t = v === 0 ? 0 : 1; t <= steps; t++) nodes.push(at(ax + sx * t, ay + sy * t));
          }
          nodes.forEach((n, q) => {
            if (owner[n] < 0) occupy(n, 0);
            if (q) link(nodes[q - 1], n);
          });
          const flat = polyline(nodes);
          lines.push(flat);
          const path = measure(flat);
          path.x = (Math.min(flat[0], flat[flat.length - 2]) - nameBox.x0) / (nameBox.x1 - nameBox.x0 || 1);
          letterPaths.push(path);
        }
      }
    }

    // -- filler --
    let nextId = 1;
    const clear = (i, j, exempt) => {
      for (let q = 0; q < 8; q++) {
        const ii = i + DX[q];
        const jj = j + DY[q];
        if (!inb(ii, jj)) continue;
        const n = at(ii, jj);
        if (owner[n] >= 0 && exempt.indexOf(n) < 0) return false;
      }
      return true;
    };

    // Grow a trace from (i, j) heading dir. `from` is the node it branches off, or -1.
    // Some traces wander, some run long and straight like the name's strokes do.
    function grow(from, i, j, dir, maxLen, minLen) {
      if (!inb(i, j) || owner[at(i, j)] >= 0) return false;
      if (!clear(i, j, from >= 0 ? [from].concat(adj.get(from) || []) : [])) return false;
      const id = nextId++;
      const nodes = [at(i, j)];
      owner[nodes[0]] = id;
      const pTurn = rand() < 0.4 ? 0.06 : 0.22;
      let d = dir;
      while (nodes.length < maxLen) {
        const r = rand();
        const turn = r < pTurn ? (rand() < 0.5 ? 1 : 7) : r < pTurn + 0.04 ? (rand() < 0.5 ? 2 : 6) : 0;
        const tries = turn ? [(d + turn) % 8, d] : [d];
        const cur = nodes[nodes.length - 1];
        const exempt = [cur, nodes.length > 1 ? nodes[nodes.length - 2] : from];
        let moved = false;
        for (const nd of tries) {
          const ni = ix(cur) + DX[nd];
          const nj = jy(cur) + DY[nd];
          if (!inb(ni, nj) || owner[at(ni, nj)] >= 0 || !clear(ni, nj, exempt)) continue;
          nodes.push(at(ni, nj));
          owner[at(ni, nj)] = id;
          d = nd;
          moved = true;
          break;
        }
        if (!moved) break;
      }
      if (nodes.length < minLen) {
        for (const n of nodes) owner[n] = -1;
        return false;
      }
      for (const n of nodes) occupied.push(n);
      const chain = from >= 0 ? [from].concat(nodes) : nodes;
      for (let q = 1; q < chain.length; q++) link(chain[q - 1], chain[q]);
      const flat = polyline(chain);
      lines.push(flat);
      tracePaths.push(measure(flat));
      const end = nodes[nodes.length - 1];
      pads.push(ox + ix(end) * G, oy + jy(end) * G);
      if (from < 0) pads.push(ox + ix(nodes[0]) * G, oy + jy(nodes[0]) * G);
      return true;
    }

    // Carry most of the name's loose ends on as filler, so its strokes don't stand out.
    const letterEnds = [];
    adj.forEach((nb, n) => {
      if (owner[n] === 0 && nb.length === 1) letterEnds.push(n);
    });
    for (const n of letterEnds) {
      const nb = adj.get(n)[0];
      const out = dirOf(ix(n) - ix(nb), jy(n) - jy(nb));
      let carried = false;
      if (rand() < 0.9) {
        for (const d of [out, (out + 1) % 8, (out + 7) % 8, (out + 2) % 8, (out + 6) % 8]) {
          if (grow(n, ix(n) + DX[d], jy(n) + DY[d], d, 4 + Math.floor(rand() * 14), 2)) {
            carried = true;
            break;
          }
        }
      }
      if (!carried) pads.push(ox + ix(n) * G, oy + jy(n) * G);
    }

    // Branch off the middle of the name's strokes too, so its letters read as part of the
    // network rather than as shapes sitting in it.
    const letterNodes = occupied.filter((n) => owner[n] === 0);
    for (const n of letterNodes) {
      if (adj.get(n).length > 2 || rand() > 0.45) continue;
      const d0 = Math.floor(rand() * 8);
      for (let t = 0; t < 8; t++) {
        const d = (d0 + t * 3) % 8;
        if (grow(n, ix(n) + DX[d], jy(n) + DY[d], d, 3 + Math.floor(rand() * 12), 2)) break;
      }
    }

    // Fill the rest: fresh traces, and branches off anything already placed.
    const attempts = nx * ny * 2;
    for (let a = 0; a < attempts; a++) {
      const d = Math.floor(rand() * 8);
      if (occupied.length && rand() < 0.35) {
        const from = occupied[Math.floor(rand() * occupied.length)];
        if ((adj.get(from) || []).length > 2) continue;
        grow(from, ix(from) + DX[d], jy(from) + DY[d], d, 3 + Math.floor(rand() * 12), 2);
      } else {
        const i = Math.floor(rand() * nx);
        const j = Math.floor(rand() * ny);
        if (owner[at(i, j)] >= 0 || !clear(i, j, [])) continue;
        grow(-1, i, j, d, 3 + Math.floor(rand() * 20), 3);
      }
    }

    const path = new Path2D();
    for (const flat of lines) {
      path.moveTo(flat[0], flat[1]);
      for (let k = 2; k < flat.length; k += 2) path.lineTo(flat[k], flat[k + 1]);
    }

    return {
      pane,
      label: label || null,
      path,
      pads: Float32Array.from(pads),
      letterPaths,
      tracePaths: tracePaths.filter((p) => p.L >= G * 3),
      dim: blend(pane.accent, T.bgDim, 0.42),
      pulses: [],
      hover: false,
      lit: { alpha: 0, draw: 0 },
    };
  }

  // ---- runtime -------------------------------------------------------------------
  let boards = [];
  const tmp = [0, 0];

  const lineWidth = (s) => Math.max(0.5, 0.85 / s);

  function build(pages) {
    boards = Ygg.chip.panes.map((p) => buildBoard(p, pages[p.name]));
  }

  function drawStatic(ctx, s, amount) {
    if (amount <= 0) return;
    const lw = lineWidth(s);
    const h = Math.max(0.55, lw * 0.95);
    ctx.save();
    ctx.globalAlpha *= amount;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = lw;
    for (const b of boards) {
      ctx.strokeStyle = b.dim;
      ctx.stroke(b.path);
      ctx.fillStyle = b.dim;
      for (let k = 0; k < b.pads.length; k += 2) ctx.fillRect(b.pads[k] - h, b.pads[k + 1] - h, 2 * h, 2 * h);
    }
    ctx.restore();
  }

  function spawn(b) {
    const onName = b.letterPaths.length && Math.random() < 0.22;
    const list = onName ? b.letterPaths : b.tracePaths;
    if (!list.length) return;
    const path = list[Math.floor(Math.random() * list.length)];
    b.pulses.push({
      path,
      pos: 0,
      rev: Math.random() < 0.5,
      speed: onName ? 12 + Math.random() * 6 : 18 + Math.random() * 14,
      trail: onName ? 11 : 3.5,
    });
  }

  function update(dt, amount) {
    if (amount <= 0) return;
    for (const b of boards) {
      const lit = b.lit;
      if (b.hover) {
        lit.alpha = Math.min(1, lit.alpha + dt / 0.12);
        lit.draw = Math.min(1, lit.draw + dt / 0.6);
      } else if (lit.alpha > 0) {
        lit.alpha = Math.max(0, lit.alpha - dt / 0.35);
        if (lit.alpha === 0) lit.draw = 0;
      }

      const target = b.label ? 9 : 2;
      if (b.pulses.length < target && Math.random() < dt * target * 0.9) spawn(b);
      for (let k = b.pulses.length - 1; k >= 0; k--) {
        const p = b.pulses[k];
        p.pos += p.speed * dt;
        if (p.pos - p.trail > p.path.L) b.pulses.splice(k, 1);
      }
    }
  }

  // A pulse: square head, trail fading in steps (█▓▒░).
  const TRAIL = [1, 0.55, 0.3, 0.12];
  function drawPulse(ctx, p, lw, alpha) {
    const L = p.path.L;
    const head = Math.min(p.pos, L);
    const step = p.trail / TRAIL.length;
    for (let k = 0; k < TRAIL.length; k++) {
      const to = head - k * step;
      if (to <= 0) break;
      const from = Math.max(0, to - step);
      ctx.globalAlpha = alpha * TRAIL[k];
      if (p.rev) strokeRange(ctx, p.path, L - to, L - from);
      else strokeRange(ctx, p.path, from, to);
    }
    if (p.pos <= L) {
      pointAt(p.path, p.rev ? L - head : head, tmp);
      const h = lw * 1.1;
      ctx.globalAlpha = alpha;
      ctx.fillRect(tmp[0] - h, tmp[1] - h, 2 * h, 2 * h);
    }
  }

  function drawFx(ctx, s, amount) {
    if (amount <= 0) return;
    const lw = lineWidth(s);
    ctx.save();
    for (const b of boards) {
      const c = b.pane.content;
      const lit = b.lit.alpha;

      // Hush the pattern while the name is lit, so the name reads cleanly.
      if (lit > 0) {
        ctx.globalAlpha = amount * lit * 0.5;
        ctx.fillStyle = b.pane.fill;
        ctx.fillRect(c.x0 - G, c.y0 - G, c.x1 - c.x0 + 2 * G, c.y1 - c.y0 + 2 * G);
      }

      ctx.strokeStyle = b.pane.accent;
      ctx.fillStyle = b.pane.accent;
      ctx.lineWidth = lw * 1.4;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'miter';
      for (const p of b.pulses) drawPulse(ctx, p, lw, amount);

      if (lit > 0) {
        // Light sweeps across the name from left to right.
        const draw = b.lit.draw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (const pass of [
          { color: b.pane.fill, width: lw * 4.2 },
          { color: b.pane.accent, width: lw * 1.8 },
        ]) {
          ctx.globalAlpha = amount * lit;
          ctx.strokeStyle = pass.color;
          ctx.lineWidth = pass.width;
          for (const p of b.letterPaths) {
            const f = Math.min(1, Math.max(0, draw * 1.7 - p.x * 0.7));
            if (f > 0) strokeRange(ctx, p, 0, f * p.L);
          }
        }
      }
    }
    ctx.restore();
  }

  function hit(x, y) {
    for (const b of boards) {
      const p = b.pane;
      if (b.label && x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) return b;
    }
    return null;
  }

  function board(name) {
    return boards.find((b) => b.pane.name === name) || null;
  }

  function setHover(lit) {
    for (const b of boards) b.hover = b === lit;
  }

  Ygg.panes = { build, drawStatic, update, drawFx, hit, board, setHover };
})();
