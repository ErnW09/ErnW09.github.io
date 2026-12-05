/*
 * chip.js: the computer-chip package at the centre of the tree, drawn as vectors.
 *
 * Layout follows docs/Website.png: a package frame, a green substrate, four compute
 * dies around a central I/O die, and sixteen HBM stacks around the edges.
 * World units are about 1px of that mockup, with the package centred on (0, 0).
 *
 * draw()          static artwork (re-rendered only when the camera moves)
 * drawActivity()  additive glow for cores / lanes / leads, every frame
 */
(function () {
  'use strict';

  const Ygg = (window.Ygg = window.Ygg || {});

  const TRACE = '#38f57f';

  const PKG = { x: -125, y: -154, w: 250, h: 308, r: 5 };
  const SUB = { x: -115, y: -140, w: 230, h: 280, r: 10 };

  const COMPUTE = [
    { x: -72, y: -93, w: 71.25, h: 68.25 },
    { x: 0.75, y: -93, w: 71.25, h: 68.25 },
    { x: -72, y: 24.75, w: 71.25, h: 68.25 },
    { x: 0.75, y: 24.75, w: 71.25, h: 68.25 },
  ];
  const IO = { x: -72, y: -23.25, w: 144, h: 46.5 };

  const HBM = [];
  for (const [x0, x1] of [[-68, -36.75], [-35.25, -4], [4, 35.25], [36.75, 68]]) {
    HBM.push({ x: x0, y: -131, w: x1 - x0, h: 36.5, side: 'top' });
    HBM.push({ x: x0, y: 94.5, w: x1 - x0, h: 36.5, side: 'bottom' });
  }
  for (const [y0, y1] of [[-92, -59.75], [-58.25, -26], [26, 58.25], [59.75, 92]]) {
    HBM.push({ x: -108, y: y0, w: 34.5, h: y1 - y0, side: 'left' });
    HBM.push({ x: 73.5, y: y0, w: 34.5, h: y1 - y0, side: 'right' });
  }

  // 3x3 cores per compute die.
  const CORES = [];
  COMPUTE.forEach((d, die) => {
    const m = 5;
    const gap = 2.5;
    const cw = (d.w - 2 * m - 2 * gap) / 3;
    const ch = (d.h - 2 * m - 2 * gap) / 3;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        CORES.push({ x: d.x + m + c * (cw + gap), y: d.y + m + r * (ch + gap), w: cw, h: ch, die });
      }
    }
  });

  // SerDes lanes along the long edges of the I/O die.
  const LANES = [];
  for (let k = 0; k < 8; k++) {
    const x = IO.x + 6 + k * 16.75;
    LANES.push({ x, y: IO.y + 3, w: 13, h: 5, side: 'top' });
    LANES.push({ x, y: IO.y + IO.h - 8, w: 13, h: 5, side: 'bottom' });
  }

  const DIES = COMPUTE.concat([IO], HBM);

  let pinXs = [];
  let pinLvl = { top: [], bottom: [] };
  const coreLvl = new Float32Array(CORES.length);
  const hbmLvl = new Float32Array(HBM.length);
  const laneLvl = new Float32Array(LANES.length);

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function diagonal(ctx, b, stops) {
    const g = ctx.createLinearGradient(b.x, b.y, b.x + b.w, b.y + b.h);
    stops.forEach((c, k) => g.addColorStop(k / (stops.length - 1), c));
    return g;
  }

  function drawDieBody(ctx, d, light, dark) {
    ctx.fillStyle = diagonal(ctx, d, [light, dark]);
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = 'rgba(190, 228, 206, 0.34)';
    ctx.strokeRect(d.x + 0.3, d.y + 0.3, d.w - 0.6, d.h - 0.6);
    // seal ring
    ctx.lineWidth = 0.35;
    ctx.strokeStyle = 'rgba(190, 228, 206, 0.12)';
    ctx.strokeRect(d.x + 1.8, d.y + 1.8, d.w - 3.6, d.h - 3.6);
  }

  function drawCompute(ctx, d, die) {
    drawDieBody(ctx, d, '#232b2e', '#12171a');
    for (const c of CORES) {
      if (c.die !== die) continue;
      ctx.fillStyle = 'rgba(56, 245, 127, 0.035)';
      ctx.fillRect(c.x, c.y, c.w, c.h);
      ctx.lineWidth = 0.45;
      ctx.strokeStyle = 'rgba(56, 245, 127, 0.24)';
      ctx.strokeRect(c.x, c.y, c.w, c.h);
      // L2 slice + register file
      ctx.strokeStyle = 'rgba(56, 245, 127, 0.12)';
      ctx.strokeRect(c.x + 2, c.y + c.h * 0.58, c.w - 4, c.h * 0.42 - 2);
      ctx.fillStyle = 'rgba(190, 228, 206, 0.10)';
      ctx.fillRect(c.x + 2, c.y + 2, c.w * 0.35, c.h * 0.3);
    }
  }

  function drawIO(ctx, d) {
    drawDieBody(ctx, d, '#20282b', '#111619');
    // central fabric
    const fx = d.x + 6;
    const fy = d.y + 11;
    const fw = d.w - 12;
    const fh = d.h - 22;
    ctx.fillStyle = 'rgba(56, 245, 127, 0.03)';
    ctx.fillRect(fx, fy, fw, fh);
    ctx.lineWidth = 0.3;
    ctx.strokeStyle = 'rgba(56, 245, 127, 0.13)';
    ctx.beginPath();
    for (let x = fx + 6; x < fx + fw; x += 6) {
      ctx.moveTo(x, fy);
      ctx.lineTo(x, fy + fh);
    }
    for (let y = fy + 4; y < fy + fh; y += 4) {
      ctx.moveTo(fx, y);
      ctx.lineTo(fx + fw, y);
    }
    ctx.stroke();
    ctx.lineWidth = 0.45;
    ctx.strokeStyle = 'rgba(56, 245, 127, 0.24)';
    ctx.strokeRect(fx, fy, fw, fh);
    for (const l of LANES) {
      ctx.fillStyle = 'rgba(190, 228, 206, 0.08)';
      ctx.fillRect(l.x, l.y, l.w, l.h);
      ctx.strokeStyle = 'rgba(56, 245, 127, 0.22)';
      ctx.strokeRect(l.x, l.y, l.w, l.h);
    }
  }

  function drawHBM(ctx, d) {
    drawDieBody(ctx, d, '#262e31', '#15191b');
    const horizontal = d.side === 'top' || d.side === 'bottom';
    const ix = d.x + 3.5;
    const iy = d.y + 3.5;
    const iw = d.w - 7;
    const ih = d.h - 7;
    ctx.lineWidth = 0.35;
    ctx.strokeStyle = 'rgba(190, 228, 206, 0.16)';
    ctx.strokeRect(ix, iy, iw, ih);
    ctx.beginPath();
    for (let k = 1; k < 4; k++) {
      if (horizontal) {
        ctx.moveTo(ix, iy + (ih * k) / 4);
        ctx.lineTo(ix + iw, iy + (ih * k) / 4);
      } else {
        ctx.moveTo(ix + (iw * k) / 4, iy);
        ctx.lineTo(ix + (iw * k) / 4, iy + ih);
      }
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(190, 228, 206, 0.35)';
    ctx.beginPath();
    ctx.arc(ix + 2.2, iy + 2.2, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Small ceramic capacitors in a substrate corner (mx/my mirror the layout).
  function drawCaps(ctx, mx, my) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        const cx = mx * (-104 + c * 15);
        const cy = my * (-128 + r * 12);
        ctx.fillStyle = '#8a7558';
        ctx.fillRect(cx - 4, cy - 2, 8, 4);
        ctx.fillStyle = '#c3c8cb';
        ctx.fillRect(cx - 4, cy - 2, 1.8, 4);
        ctx.fillRect(cx + 2.2, cy - 2, 1.8, 4);
      }
    }
  }

  function draw(ctx, s) {
    ctx.save();

    // Leads, partly tucked under the package body.
    ctx.fillStyle = TRACE;
    for (const x of pinXs) {
      ctx.fillRect(x - 3.4, PKG.y - 9, 6.8, 13);
      ctx.fillRect(x - 3.4, PKG.y + PKG.h - 4, 6.8, 13);
    }

    // Package body.
    roundRect(ctx, PKG.x, PKG.y, PKG.w, PKG.h, PKG.r);
    ctx.fillStyle = diagonal(ctx, PKG, ['#323a3b', '#1c2223', '#121617']);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(170, 210, 190, 0.38)';
    ctx.stroke();
    roundRect(ctx, PKG.x + 2.5, PKG.y + 2.5, PKG.w - 5, PKG.h - 5, PKG.r - 1);
    ctx.lineWidth = 0.4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.stroke();

    // Pin-1 marker.
    ctx.fillStyle = 'rgba(56, 245, 127, 0.7)';
    ctx.beginPath();
    ctx.moveTo(-121.5, -150.5);
    ctx.lineTo(-115.5, -150.5);
    ctx.lineTo(-121.5, -144.5);
    ctx.closePath();
    ctx.fill();

    // Substrate.
    roundRect(ctx, SUB.x, SUB.y, SUB.w, SUB.h, SUB.r);
    const sg = ctx.createLinearGradient(SUB.x, SUB.y, SUB.x + SUB.w * 0.4, SUB.y + SUB.h);
    sg.addColorStop(0, '#11502c');
    sg.addColorStop(1, '#072a16');
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgba(56, 245, 127, 0.45)';
    ctx.stroke();

    // Micro-bump field, only once it is large enough to read.
    if (s > 0.8) {
      ctx.save();
      roundRect(ctx, SUB.x + 3, SUB.y + 3, SUB.w - 6, SUB.h - 6, SUB.r - 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(120, 255, 170, 0.10)';
      for (let y = SUB.y + 4; y < SUB.y + SUB.h; y += 5) {
        for (let x = SUB.x + 4; x < SUB.x + SUB.w; x += 5) ctx.fillRect(x - 0.45, y - 0.45, 0.9, 0.9);
      }
      ctx.restore();
    }

    drawCaps(ctx, 1, 1);
    drawCaps(ctx, -1, 1);
    drawCaps(ctx, -1, -1);

    // Dies.
    COMPUTE.forEach((d, k) => drawCompute(ctx, d, k));
    drawIO(ctx, IO);
    HBM.forEach((d) => drawHBM(ctx, d));

    // A soft specular sweep across the silicon.
    ctx.save();
    ctx.beginPath();
    for (const d of DIES) ctx.rect(d.x, d.y, d.w, d.h);
    ctx.clip();
    const sheen = ctx.createLinearGradient(-110, -135, 110, 135);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.38, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.47, 'rgba(255,255,255,0.055)');
    sheen.addColorStop(0.53, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(0.62, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-110, -135, 220, 270);
    ctx.restore();

    // Silkscreen.
    ctx.fillStyle = 'rgba(225, 245, 232, 0.62)';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '600 7.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('ERNW09', -110, 113);
    ctx.font = '500 4.6px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText('YGG-01', -110, 121.5);
    ctx.strokeStyle = 'rgba(225, 245, 232, 0.5)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.arc(-106.5, 130, 2.4, 0, Math.PI * 2);
    ctx.moveTo(-101, 130);
    ctx.lineTo(-75, 130);
    ctx.stroke();

    ctx.restore();
  }

  // ---- activity -------------------------------------------------------------

  function kickCores(die, count) {
    for (let k = 0; k < count; k++) {
      const c = die * 9 + Math.floor(Math.random() * 9);
      coreLvl[c] = Math.min(1, coreLvl[c] + 0.7 + Math.random() * 0.3);
    }
  }

  function kickNearest(list, levels, side, x) {
    let best = -1;
    let bd = Infinity;
    list.forEach((it, k) => {
      if (it.side !== side) return;
      const dd = Math.abs(it.x + it.w / 2 - x);
      if (dd < bd) {
        bd = dd;
        best = k;
      }
    });
    if (best >= 0) levels[best] = 1;
  }

  function pinIndex(x) {
    let best = 0;
    pinXs.forEach((p, k) => {
      if (Math.abs(p - x) < Math.abs(pinXs[best] - x)) best = k;
    });
    return best;
  }

  // A signal arrived at a bottom lead ("in") or is leaving a top lead ("out").
  function kick(kind, x) {
    const top = kind === 'out';
    const side = top ? 'top' : 'bottom';
    pinLvl[side][pinIndex(x)] = 1;
    kickNearest(LANES, laneLvl, side, x);
    kickNearest(HBM, hbmLvl, side, x);
    kickCores((top ? 0 : 2) + (x < 0 ? 0 : 1), 2 + Math.floor(Math.random() * 3));
    if (Math.random() < 0.35) hbmLvl[Math.floor(Math.random() * HBM.length)] = 0.8;
  }

  function update(dt, idle) {
    const fall = (arr, rate) => {
      const f = Math.exp(-dt * rate);
      for (let k = 0; k < arr.length; k++) arr[k] *= f;
    };
    fall(coreLvl, 2.2);
    fall(hbmLvl, 3);
    fall(laneLvl, 4);
    fall(pinLvl.top, 5);
    fall(pinLvl.bottom, 5);
    // A low hum of background work.
    if (Math.random() < dt * idle) kickCores(Math.floor(Math.random() * 4), 1);
  }

  function drawActivity(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    CORES.forEach((c, k) => {
      const a = coreLvl[k];
      if (a < 0.01) return;
      ctx.fillStyle = 'rgba(56, 245, 127,' + (a * 0.34).toFixed(3) + ')';
      ctx.fillRect(c.x, c.y, c.w, c.h);
      ctx.fillStyle = 'rgba(200, 255, 220,' + (a * 0.22).toFixed(3) + ')';
      ctx.fillRect(c.x + 2, c.y + 2, c.w * 0.35, c.h * 0.3);
    });
    HBM.forEach((d, k) => {
      const a = hbmLvl[k];
      if (a < 0.01) return;
      ctx.fillStyle = 'rgba(56, 245, 127,' + (a * 0.16).toFixed(3) + ')';
      ctx.fillRect(d.x + 3.5, d.y + 3.5, d.w - 7, d.h - 7);
    });
    LANES.forEach((l, k) => {
      const a = laneLvl[k];
      if (a < 0.01) return;
      ctx.fillStyle = 'rgba(120, 255, 170,' + (a * 0.55).toFixed(3) + ')';
      ctx.fillRect(l.x, l.y, l.w, l.h);
    });
    for (const side of ['top', 'bottom']) {
      pinLvl[side].forEach((a, k) => {
        if (a < 0.01) return;
        const x = pinXs[k];
        const y = side === 'top' ? PKG.y - 9 : PKG.y + PKG.h - 4;
        ctx.fillStyle = 'rgba(210, 255, 225,' + (a * 0.7).toFixed(3) + ')';
        ctx.fillRect(x - 3.4, side === 'top' ? y : y + 4, 6.8, 9);
      });
    }
    ctx.restore();
  }

  Ygg.chip = {
    width: PKG.w,
    height: PKG.h,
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
