/*
 * circuit.js: procedural "circuit tree" generator.
 *
 * Traces grow on an octilinear grid (0°, 45° and 90° only, like real PCB routing)
 * outward from the chip's pins. Both halves of the tree are grown in the same
 * "upward" frame: the canopy (fan-out) is used as is, the roots (fan-in) are
 * mirrored below the chip afterwards.
 *
 * Output is plain geometry in world units, centred on the chip:
 *   lines  - merged polylines, bucketed into tiles for culling
 *   edges  - every grid edge with its distance from the pin (for the grow-in)
 *   pads   - ring pads at every trace end
 *   pathTo - the route from a pin to any trace end (for signal pulses)
 */
(function () {
  'use strict';

  const Ygg = (window.Ygg = window.Ygg || {});

  // Seedable PRNG, so the tree is identical on every visit.
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // The eight directions, clockwise from "up" (y grows downward).
  const DX = [0, 1, 1, 1, 0, -1, -1, -1];
  const DY = [-1, -1, 0, 1, 1, 1, 0, -1];
  const QUARTER = Math.PI / 4;

  const dirOf = (rel) => ((rel % 8) + 8) % 8;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const key = (i, j) => (i + 2048) * 4096 + (j + 2048);

  // A diagonal edge lives inside one grid cell; two diagonals in one cell would cross.
  function diagKey(i0, j0, i1, j1) {
    const o = (i1 - i0) * (j1 - j0) > 0 ? 0 : 1;
    return key(Math.min(i0, i1), Math.min(j0, j1)) * 2 + o;
  }

  function shuffle(arr, rand) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  // Smooth, cheap 2D noise in roughly [-1, 1]: a few seeded plane waves.
  function makeNoise(rand, freq) {
    const waves = [];
    for (let n = 0; n < 4; n++) {
      const a = rand() * Math.PI * 2;
      const f = freq * (0.6 + rand() * 0.9);
      waves.push([Math.cos(a) * f, Math.sin(a) * f, rand() * Math.PI * 2]);
    }
    return (x, y) => {
      let s = 0;
      for (const w of waves) s += Math.sin(x * w[0] + y * w[1] + w[2]);
      return s * 0.5;
    };
  }

  /*
   * Grow one half of the tree in the upward frame.
   *
   * Walkers start at the pins and climb straight through the trunk. Each walker
   * owns a slice of the fan (an interval of angles seen from the trunk top) and
   * steers toward the rim at the middle of its slice, only ever turning 45° at a
   * time. Outer walkers move first, so the bundle peels apart like a ribbon cable.
   * When a walker sees an empty gap beside it, it splits and hands half of its
   * slice to the new branch, which keeps the trace density even across the fan.
   * A final pass sprouts short twigs into whatever space is left.
   */
  function growHalf(cfg) {
    const rand = mulberry32(cfg.seed);
    const noise = makeNoise(rand, cfg.noiseFreq);
    const G = cfg.G;
    const R2 = Math.pow(cfg.R - G * 0.5, 2);
    const oy = cfg.trunkEnd; // the fan opens from the top of the trunk (x = 0)

    const nodes = [];
    const occ = new Map();
    const diag = new Set();

    // Point on the rim, seen from the fan origin at angle phi (0 = up, clockwise).
    function aim(w) {
      const mid = (w.a0 + w.a1) / 2;
      const dx = Math.sin(mid);
      const dy = -Math.cos(mid);
      const b = oy * dy;
      const t = -b + Math.sqrt(b * b - (oy * oy - cfg.R * cfg.R));
      w.mid = mid;
      w.tx = dx * t;
      w.ty = oy + dy * t;
    }

    const heading = (w, x, y) => Math.atan2(w.tx - x, y - w.ty) + w.bias + cfg.noiseAmp * noise(x, y);

    const inside = (i, j, relax) => {
      const x = i * G;
      const y = j * G;
      return x * x + y * y <= R2 && y <= cfg.under(x) + (relax || 0);
    };

    function addNode(i, j, parent, dir, twig) {
      const idx = nodes.length;
      const p = parent >= 0 ? nodes[parent] : null;
      const len = p ? (dir & 1 ? Math.SQRT2 : 1) * G : 0;
      nodes.push({ i, j, p: parent, dir, d: p ? p.d + len : 0, kids: [], twig: !!twig, pin: false });
      occ.set(key(i, j), idx);
      if (p) {
        p.kids.push(idx);
        if (dir & 1) diag.add(diagKey(p.i, p.j, i, j));
      }
      return idx;
    }

    function canStep(n, dir, anywhere) {
      const ni = n.i + DX[dir];
      const nj = n.j + DY[dir];
      if (occ.has(key(ni, nj))) return false;
      if (!anywhere && !inside(ni, nj)) return false;
      if (dir & 1 && diag.has(diagKey(n.i, n.j, ni, nj) ^ 1)) return false;
      return true;
    }

    // ---- main growth ------------------------------------------------------
    // Slices are narrower in the middle, so the trunk carries on up into the crown.
    const P = cfg.pins.length;
    const sliceEdge = (k) => {
      const u = (2 * k) / P - 1;
      return cfg.phiMax * Math.sign(u) * Math.pow(Math.abs(u), cfg.slicePow);
    };
    let active = cfg.pins.map((pi, k) => {
      const n = addNode(pi, cfg.j0, -1, 0);
      nodes[n].pin = true;
      const w = {
        n,
        a0: sliceEdge(k),
        a1: sliceEdge(k + 1),
        rel: 0,
        run: 0,
        minRun: 1,
        bias: (rand() - 0.5) * cfg.biasAmp,
        cool: cfg.cool + Math.floor(rand() * cfg.cool),
        trunk: true,
      };
      aim(w);
      return w;
    });

    for (let guard = 0; active.length && guard < 4000; guard++) {
      // Outer walkers move first, so inner ones can peel off into the space they leave.
      active.sort((a, b) => Math.abs(b.mid) - Math.abs(a.mid));

      const next = [];
      for (const w of active) {
        const n = nodes[w.n];

        if (w.trunk) {
          if (n.j * G <= cfg.trunkEnd) {
            w.trunk = false;
          } else {
            if (canStep(n, 0, true)) {
              w.n = addNode(n.i, n.j - 1, w.n, 0);
              next.push(w);
            }
            continue;
          }
        }

        const v = clamp(heading(w, n.i * G, n.j * G) / QUARTER, -cfg.vmax, cfg.vmax);
        let want = w.rel;
        if (w.run >= w.minRun) {
          if (v > w.rel + 0.5 + cfg.hyst) want = w.rel + 1;
          else if (v < w.rel - 0.5 - cfg.hyst) want = w.rel - 1;
        }
        want = clamp(want, -cfg.rmax, cfg.rmax);

        const alts = [w.rel - 1, w.rel, w.rel + 1]
          .filter((r) => r !== want && Math.abs(r) <= cfg.rmax)
          .sort((a, b) => Math.abs(a - v) - Math.abs(b - v));
        const cands = [want].concat(alts);

        let moved = false;
        for (const r of cands) {
          const dir = dirOf(r);
          if (!canStep(n, dir)) continue;
          w.n = addNode(n.i + DX[dir], n.j + DY[dir], w.n, dir);
          if (r !== w.rel) {
            w.rel = r;
            w.run = 0;
            w.minRun = cfg.minRun + Math.floor(rand() * cfg.runVar);
          }
          w.run++;
          moved = true;
          break;
        }
        if (!moved) continue; // blocked: this trace ends here

        // Split into an empty gap beside us, handing over half of our slice.
        if (--w.cool <= 0 && w.a1 - w.a0 > cfg.minSlice) {
          const m = nodes[w.n];
          const sides = rand() < 0.5 ? [1, -1] : [-1, 1];
          for (const s of sides) {
            if (rand() > cfg.pSpawn) continue;
            const lat = dirOf(w.rel + 2 * s);
            let free = true;
            for (let k = 1; k <= cfg.gap && free; k++) {
              const ii = m.i + DX[lat] * k;
              const jj = m.j + DY[lat] * k;
              if (occ.has(key(ii, jj)) || !inside(ii, jj)) free = false;
            }
            if (!free) continue;
            const cr = clamp(w.rel + s, -cfg.rmax, cfg.rmax);
            const cd = dirOf(cr);
            if (cr === w.rel || !canStep(m, cd)) continue;
            const c = addNode(m.i + DX[cd], m.j + DY[cd], w.n, cd);
            const split = (w.a0 + w.a1) / 2;
            const child = {
              n: c,
              a0: s > 0 ? split : w.a0,
              a1: s > 0 ? w.a1 : split,
              rel: cr,
              run: 1,
              minRun: cfg.childRun + Math.floor(rand() * 2),
              bias: w.bias,
              cool: cfg.cool + Math.floor(rand() * cfg.cool),
              trunk: false,
            };
            if (s > 0) w.a1 = split;
            else w.a0 = split;
            aim(w);
            aim(child);
            next.push(child);
            w.cool = cfg.cool + Math.floor(rand() * cfg.cool);
            break;
          }
        }
        next.push(w);
      }
      active = next;
    }

    // ---- twigs --------------------------------------------------------------
    // Nodes within two hops along the tree; a twig may sit right next to these.
    function family(idx) {
      const s = new Set([idx]);
      const n = nodes[idx];
      if (n.p >= 0) {
        const p = nodes[n.p];
        s.add(n.p);
        if (p.p >= 0) s.add(p.p);
        for (const k of p.kids) s.add(k);
      }
      for (const k of n.kids) {
        s.add(k);
        for (const kk of nodes[k].kids) s.add(kk);
      }
      return s;
    }

    function tryTwig(idx, dirs) {
      const ok = family(idx);
      let ci = nodes[idx].i;
      let cj = nodes[idx].j;
      const pts = [];
      for (const dir of dirs) {
        const ni = ci + DX[dir];
        const nj = cj + DY[dir];
        if (occ.has(key(ni, nj)) || !inside(ni, nj, cfg.twigRelax)) return null;
        if (dir & 1 && diag.has(diagKey(ci, cj, ni, nj) ^ 1)) return null;
        for (let q = 0; q < 8; q++) {
          const o = occ.get(key(ni + DX[q], nj + DY[q]));
          if (o !== undefined && !ok.has(o)) return null;
        }
        pts.push([ni, nj, dir]);
        ci = ni;
        cj = nj;
      }
      return pts;
    }

    for (const pTwig of cfg.pTwig) {
      const order = [];
      for (let k = 0; k < nodes.length; k++) {
        const n = nodes[k];
        if (!n.pin && n.kids.length < 2 && n.j * G <= cfg.trunkEnd - G) order.push(k);
      }
      shuffle(order, rand);
      for (const idx of order) {
        if (rand() > pTwig || nodes[idx].kids.length > 1) continue;
        const din = nodes[idx].dir;
        const turns = rand() < 0.65 ? [1, 2] : [2, 1];
        const sides = rand() < 0.5 ? [1, -1] : [-1, 1];
        let done = false;
        for (const t of turns) {
          for (const s of sides) {
            const d0 = dirOf(din + s * t);
            if (d0 === 4) continue; // never back toward the chip
            const len0 = 1 + Math.floor(rand() * cfg.twigMax);
            const bend = rand() < cfg.twigBend;
            for (let len = len0; len >= 1 && !done; len--) {
              const dirs = new Array(len).fill(d0);
              if (bend && len >= 2 && dirOf(d0 - s) !== 4) dirs[len - 1] = dirOf(d0 - s);
              const pts = tryTwig(idx, dirs);
              if (!pts) continue;
              let parent = idx;
              for (const p of pts) parent = addNode(p[0], p[1], parent, p[2], true);
              done = true;
            }
            if (done) break;
          }
          if (done) break;
        }
      }
    }

    return nodes;
  }

  /*
   * Build the whole tree: canopy above the chip, mirrored roots below it.
   * opt = { G, R, common: {...growHalf cfg}, halves: [canopyCfg, rootsCfg], tile }
   */
  Ygg.buildTree = function (opt) {
    const G = opt.G;
    const N = [];

    opt.halves.forEach((h, half) => {
      const flip = half === 0 ? 1 : -1;
      const local = growHalf(Object.assign({}, opt.common, h));
      const base = N.length;
      for (const n of local) {
        N.push({
          x: n.i * G,
          y: n.j * G * flip,
          p: n.p >= 0 ? n.p + base : -1,
          dir: n.dir,
          d: n.d,
          kids: n.kids.map((k) => k + base),
          twig: n.twig,
          pin: n.pin,
          half,
        });
      }
    });

    // ---- merged polylines ---------------------------------------------------
    const lines = [];
    const stack = [];
    for (let k = 0; k < N.length; k++) if (N[k].pin) stack.push([-1, k]);
    while (stack.length) {
      const [from, start] = stack.pop();
      const pts = [];
      if (from >= 0) pts.push(N[from].x, N[from].y);
      pts.push(N[start].x, N[start].y);
      let lastDir = from >= 0 ? N[start].dir : -1;
      let cur = start;
      while (N[cur].kids.length) {
        const kids = N[cur].kids;
        let main = kids.find((c) => N[c].dir === lastDir && !N[c].twig);
        if (main === undefined) main = kids.find((c) => !N[c].twig);
        if (main === undefined) main = kids[0];
        for (const c of kids) if (c !== main) stack.push([cur, c]);
        const m = N[main];
        if (m.dir === lastDir && pts.length >= 4) {
          pts[pts.length - 2] = m.x;
          pts[pts.length - 1] = m.y;
        } else {
          pts.push(m.x, m.y);
        }
        lastDir = m.dir;
        cur = main;
      }
      lines.push(pts);
    }

    // ---- tiles (for viewport culling) ----------------------------------------
    const T = opt.tile || 160;
    const tileMap = new Map();
    const tileAt = (x, y) => {
      const k = Math.floor(x / T) + ',' + Math.floor(y / T);
      let t = tileMap.get(k);
      if (!t) {
        t = { lines: [], pads: [], x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
        tileMap.set(k, t);
      }
      return t;
    };
    const grow = (t, x0, y0, x1, y1) => {
      if (x0 < t.x0) t.x0 = x0;
      if (y0 < t.y0) t.y0 = y0;
      if (x1 > t.x1) t.x1 = x1;
      if (y1 > t.y1) t.y1 = y1;
    };

    for (const pts of lines) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < pts.length; k += 2) {
        x0 = Math.min(x0, pts[k]);
        x1 = Math.max(x1, pts[k]);
        y0 = Math.min(y0, pts[k + 1]);
        y1 = Math.max(y1, pts[k + 1]);
      }
      const t = tileAt((x0 + x1) / 2, (y0 + y1) / 2);
      t.lines.push(pts);
      grow(t, x0, y0, x1, y1);
    }

    // ---- pads, edges, leaves ---------------------------------------------------
    const padList = [];
    const leaves = [[], []];
    const maxD = [0, 0];
    for (let k = 0; k < N.length; k++) {
      const n = N[k];
      if (n.d > maxD[n.half]) maxD[n.half] = n.d;
      if (n.kids.length || n.pin) continue;
      padList.push(k);
      const t = tileAt(n.x, n.y);
      t.pads.push(n.x, n.y);
      grow(t, n.x, n.y, n.x, n.y);
      leaves[n.half].push(k);
    }

    const tiles = [];
    for (const t of tileMap.values()) {
      const path = new Path2D();
      for (const pts of t.lines) {
        path.moveTo(pts[0], pts[1]);
        for (let k = 2; k < pts.length; k += 2) path.lineTo(pts[k], pts[k + 1]);
      }
      t.path = path;
      t.padR = 0;
      t.padPath = null;
      tiles.push(t);
    }

    // Edges sorted by distance from their pin, for the grow-in animation.
    const order = [];
    for (let k = 0; k < N.length; k++) if (N[k].p >= 0) order.push(k);
    order.sort((a, b) => N[N[a].p].d - N[N[b].p].d);
    const edges = new Float32Array(order.length * 6);
    order.forEach((k, e) => {
      const n = N[k];
      const p = N[n.p];
      edges.set([p.x, p.y, n.x, n.y, p.d, n.d], e * 6);
    });

    padList.sort((a, b) => N[a].d - N[b].d);
    const pads = new Float32Array(padList.length * 3);
    padList.forEach((k, e) => pads.set([N[k].x, N[k].y, N[k].d], e * 3));

    // Route from the pin to node idx, with collinear points merged.
    function pathTo(idx) {
      const chain = [];
      for (let c = idx; c >= 0; c = N[c].p) chain.push(c);
      const keep = [chain[0]];
      for (let k = 1; k < chain.length - 1; k++) {
        if (N[chain[k]].dir !== N[chain[k - 1]].dir) keep.push(chain[k]);
      }
      if (chain.length > 1) keep.push(chain[chain.length - 1]);
      keep.reverse();
      const pts = new Float32Array(keep.length * 2);
      const cum = new Float32Array(keep.length);
      keep.forEach((c, k) => {
        pts[k * 2] = N[c].x;
        pts[k * 2 + 1] = N[c].y;
        if (k) cum[k] = cum[k - 1] + Math.hypot(N[c].x - pts[k * 2 - 2], N[c].y - pts[k * 2 - 1]);
      });
      return { pts, cum, L: cum[cum.length - 1] };
    }

    const pinNodes = [[], []];
    for (let k = 0; k < N.length; k++) if (N[k].pin) pinNodes[N[k].half].push(N[k].x);

    return {
      nodes: N,
      tiles,
      edges,
      pads,
      leaves,
      maxD,
      pinXs: pinNodes[0].slice().sort((a, b) => a - b),
      pathTo,
    };
  };

  Ygg.rng = mulberry32;

  // ---- walking along polylines (used by every kind of signal pulse) -------------
  const tmpA = [0, 0];
  const tmpB = [0, 0];

  Ygg.path = {
    // Flat [x0, y0, x1, y1, ...] → { pts, cum (distance at each vertex), L }.
    measure(flat) {
      const n = flat.length / 2;
      const pts = Float32Array.from(flat);
      const cum = new Float32Array(n);
      for (let k = 1; k < n; k++) {
        cum[k] = cum[k - 1] + Math.hypot(pts[k * 2] - pts[k * 2 - 2], pts[k * 2 + 1] - pts[k * 2 - 1]);
      }
      return { pts, cum, L: cum[n - 1] };
    },

    // Writes the point `dist` along the path into out; returns the index of its segment's end.
    pointAt(path, dist, out) {
      const { pts, cum } = path;
      let k = 1;
      while (k < cum.length - 1 && cum[k] < dist) k++;
      const seg = cum[k] - cum[k - 1] || 1;
      const f = Math.min(1, Math.max(0, (dist - cum[k - 1]) / seg));
      out[0] = pts[k * 2 - 2] + (pts[k * 2] - pts[k * 2 - 2]) * f;
      out[1] = pts[k * 2 - 1] + (pts[k * 2 + 1] - pts[k * 2 - 1]) * f;
      return k;
    },

    // Stroke the stretch of a path between two distances along it.
    strokeRange(ctx, path, from, to) {
      const k0 = Ygg.path.pointAt(path, from, tmpA);
      const k1 = Ygg.path.pointAt(path, to, tmpB);
      const pts = path.pts;
      ctx.beginPath();
      ctx.moveTo(tmpA[0], tmpA[1]);
      for (let k = k0; k < k1; k++) ctx.lineTo(pts[k * 2], pts[k * 2 + 1]);
      ctx.lineTo(tmpB[0], tmpB[1]);
      ctx.stroke();
    },
  };
})();
