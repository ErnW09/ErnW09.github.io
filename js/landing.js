/*
 * landing.js: renders the circuit tree and drives the scroll zoom.
 *
 * Two stacked canvases:
 *   #circuit  static artwork (grid, traces, pads, chip); redrawn only while the
 *             camera moves or the tree is growing in
 *   #signals  everything that animates every frame (pulses, chip activity)
 *
 * Scroll progress 0 → 1 zooms from the whole tree to the chip package at ~2/3 of
 * the viewport. Everything is vector geometry redrawn at the current zoom and
 * device pixel ratio, so it stays sharp at any scale.
 */
(function () {
  'use strict';

  const Ygg = window.Ygg;
  const options = Object.assign({ intro: true }, window.YggOptions || {});
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const COLOR = {
    bg: '#020503',
    trace: '#38f57f',
    glowWide: 'rgba(56, 245, 127, 0.045)',
    glow: 'rgba(56, 245, 127, 0.10)',
    grid: 'rgba(56, 245, 127, 0.085)',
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

  // ---- canvases ---------------------------------------------------------------
  const hero = document.getElementById('hero');
  const stage = hero.querySelector('.stage');
  const baseCv = document.getElementById('circuit');
  const fxCv = document.getElementById('signals');
  const bctx = baseCv.getContext('2d');
  const fctx = fxCv.getContext('2d');
  const cue = document.getElementById('scroll-cue');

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

  function drawHalo(ctx) {
    const g = ctx.createRadialGradient(0, 0, 40, 0, 0, 430);
    g.addColorStop(0, 'rgba(56, 245, 127, 0.11)');
    g.addColorStop(0.5, 'rgba(56, 245, 127, 0.035)');
    g.addColorStop(1, 'rgba(56, 245, 127, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(-430, -430, 860, 860);
  }

  function strokeTraces(ctx, lw, paths) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLOR.glowWide;
    ctx.lineWidth = lw * 5;
    for (const p of paths) ctx.stroke(p);
    ctx.strokeStyle = COLOR.glow;
    ctx.lineWidth = lw * 2.6;
    for (const p of paths) ctx.stroke(p);
    ctx.strokeStyle = COLOR.trace;
    ctx.lineWidth = lw;
    for (const p of paths) ctx.stroke(p);
  }

  function padRadius(lw) {
    return Math.min(G * 0.42, Math.max(G * 0.3, lw * 1.6));
  }

  function drawSettled(ctx, s, v) {
    const lw = traceWidth(s);
    const m = lw * 3 + G;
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
    drawHalo(ctx);
    if (intro.reveal < Infinity) drawGrowing(ctx, s, intro.reveal);
    else drawSettled(ctx, s, v);
    ctx.globalAlpha = intro.chip;
    Ygg.chip.draw(ctx, s);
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

  function pointAt(path, dist, out) {
    const { pts, cum } = path;
    let k = 1;
    while (k < cum.length - 1 && cum[k] < dist) k++;
    const seg = cum[k] - cum[k - 1] || 1;
    const f = Math.min(1, Math.max(0, (dist - cum[k - 1]) / seg));
    out[0] = pts[k * 2 - 2] + (pts[k * 2] - pts[k * 2 - 2]) * f;
    out[1] = pts[k * 2 - 1] + (pts[k * 2 + 1] - pts[k * 2 - 1]) * f;
    return k;
  }

  const tmpA = [0, 0];
  const tmpB = [0, 0];

  function drawPulse(ctx, p, lw, tail) {
    const head = Math.min(p.pos, p.path.L);
    const from = Math.max(0, head - tail);
    if (head <= from) return;
    const k0 = pointAt(p.path, from, tmpA);
    const k1 = pointAt(p.path, head, tmpB);
    const pts = p.path.pts;
    ctx.beginPath();
    ctx.moveTo(tmpA[0], tmpA[1]);
    for (let k = k0; k < k1; k++) ctx.lineTo(pts[k * 2], pts[k * 2 + 1]);
    ctx.lineTo(tmpB[0], tmpB[1]);

    const g = ctx.createLinearGradient(tmpA[0], tmpA[1], tmpB[0], tmpB[1]);
    g.addColorStop(0, 'rgba(56, 245, 127, 0)');
    g.addColorStop(1, 'rgba(120, 255, 170, 0.5)');
    ctx.strokeStyle = g;
    ctx.lineWidth = lw * 4.5;
    ctx.stroke();
    const g2 = ctx.createLinearGradient(tmpA[0], tmpA[1], tmpB[0], tmpB[1]);
    g2.addColorStop(0, 'rgba(220, 255, 235, 0)');
    g2.addColorStop(1, 'rgba(235, 255, 242, 0.95)');
    ctx.strokeStyle = g2;
    ctx.lineWidth = lw * 1.2;
    ctx.stroke();

    // Head: a soft bloom with a bright core.
    const bloom = ctx.createRadialGradient(tmpB[0], tmpB[1], 0, tmpB[0], tmpB[1], lw * 5);
    bloom.addColorStop(0, 'rgba(150, 255, 190, 0.55)');
    bloom.addColorStop(1, 'rgba(56, 245, 127, 0)');
    ctx.fillStyle = bloom;
    ctx.fillRect(tmpB[0] - lw * 5, tmpB[1] - lw * 5, lw * 10, lw * 10);
    ctx.fillStyle = 'rgba(240, 255, 245, 0.95)';
    ctx.beginPath();
    ctx.arc(tmpB[0], tmpB[1], lw * 1.2, 0, Math.PI * 2);
    ctx.fill();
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
      // Bright growth tips while the tree draws itself.
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(200, 255, 220, 0.85)';
      ctx.beginPath();
      for (let k = 0; k < tips.length; k += 2) {
        ctx.moveTo(tips[k] + lw * 1.4, tips[k + 1]);
        ctx.arc(tips[k], tips[k + 1], lw * 1.4, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      return;
    }

    Ygg.chip.update(dt, reduceMotion ? 0.5 : 2.5);
    const tail = updateSignals(dt, s, now);

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const p of pulses) drawPulse(ctx, p, lw, tail);
    const r = padRadius(lw);
    for (const f of flashes) {
      ctx.strokeStyle = 'rgba(190, 255, 215,' + (f.a * 0.9).toFixed(3) + ')';
      ctx.lineWidth = lw * 1.2;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r * (1 + (1 - f.a) * 1.4), 0, Math.PI * 2);
      ctx.stroke();
    }
    Ygg.chip.drawActivity(ctx);
    ctx.globalCompositeOperation = 'source-over';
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
    renderFx(s, dt, now, intro);

    if (cue) cue.style.opacity = String(Math.max(0, 1 - progress * 14) * (intro.done ? 1 : 0));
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
  // First frame synchronously, so there is never a blank canvas.
  frame(performance.now());
})();
