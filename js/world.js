// The zoomable world: a night-chart where each stop is an island, each expense a coin-bubble.
// Semantic zoom: far = route + islands, mid = coins, near = labels, focus = the receipt.
import { clamp, lerp, rng, hash, rgba, shade } from './util.js';
import { baseCents, expenseShares, live, fmt } from './money.js';
import { CATS } from './cats.js';

const TAU = Math.PI * 2;
const HUES = [168, 38, 205, 18, 120, 268];
const bubbleR = (e) => clamp(24 + 10.5 * Math.sqrt((baseCents(e) || 0) / 1000), 26, 96);
const ease = (t) => 1 - Math.pow(1 - t, 3);
function bounceOut(x) {
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
}

export function createWorld(canvas, api) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, dpr = 1;
  const cam = { x: 0, y: 0, k: 0.5 };
  const tgt = { x: 0, y: 0, k: 0.5 };
  const vel = { x: 0, y: 0 };
  const insets = { l: 0, t: 70, r: 0, b: 120 };
  const islands = new Map();
  let islandList = [];
  const bubbles = new Map();
  let bubbleList = [];
  const ripples = [];
  let selId = null, hoverId = null, hoverStop = null, focusPerson = null;
  let time = 0, last = performance.now(), firstLayout = true, follow = null;
  let lastView = '', dragging = false, raf = 0, idle = 0, autoDrift = false;
  const specks = Array.from({ length: 140 }, (_, i) => { const r = rng(i * 31 + 7); return { u: r(), v: r(), d: 0.15 + r() * 0.85, s: 0.6 + r() * 1.7, p: r() * TAU }; });

  const person = (id) => api.getData().people.find((p) => p.id === id);
  const colorOf = (id) => person(id)?.color || '#999';

  // ---------- coordinate helpers ----------
  const toWorld = (sx, sy, c = cam) => ({ x: c.x + (sx - W / 2) / c.k, y: c.y + (sy - H / 2) / c.k });
  const centerPt = () => ({ x: (insets.l + W - insets.r) / 2, y: (insets.t + H - insets.b) / 2 });

  // ---------- layout ----------
  function layout() {
    const data = api.getData();
    const stops = [...data.stops].sort((a, b) => a.order - b.order);
    const exps = live(data.expenses).sort((a, b) => a.ts - b.ts);
    const seen = new Set();
    let cur = 0, prevR = 0, gi = 0;
    islandList = stops.map((s, i) => {
      let isl = islands.get(s.id);
      if (!isl) {
        isl = { id: s.id, x: 0, y: 0, R: 20, seed: (hash(s.id) % 1000) / 100, hue: HUES[i % HUES.length], fresh: true };
        islands.set(s.id, isl);
      }
      isl.name = s.name; isl.i = i;
      const placed = [];
      let total = 0;
      exps.filter((e) => e.stop === s.id).forEach((e) => {
        const r = bubbleR(e);
        const jr = rng(hash(e.id));
        let pos = [0, 0];
        if (placed.length) {
          for (let t = 1; t < 4000; t++) {
            const a = t * 2.39996 + isl.seed;
            const rad = 31 * Math.sqrt(t);
            const px = Math.cos(a) * rad + (jr() - 0.5) * 6, py = Math.sin(a) * rad * 0.88 + (jr() - 0.5) * 6;
            if (placed.every((q) => Math.hypot(px - q.x, py - q.y) >= r + q.r + 14)) { pos = [px, py]; break; }
          }
        }
        placed.push({ x: pos[0], y: pos[1], r });
        total += baseCents(e);
        let b = bubbles.get(e.id);
        if (!b) {
          b = { id: e.id, cx: pos[0], cy: pos[1], r: 0, sc: 0, drop: 1, delay: firstLayout ? gi * 0.05 : 0, rip: false, hv: 0 };
          bubbles.set(e.id, b);
        }
        gi++;
        b.tx = pos[0]; b.ty = pos[1]; b.tr = r; b.stop = s.id; b.e = e; seen.add(e.id);
      });
      const ext = placed.reduce((m, q) => Math.max(m, Math.hypot(q.x, q.y) + q.r), 0);
      isl.tR = Math.max(150, ext + 66);
      isl.total = total; isl.count = placed.length;
      if (i > 0) cur += prevR + isl.tR + 260;
      isl.tx = cur; isl.ty = Math.sin(i * 1.35 + 0.4) * 230;
      prevR = isl.tR;
      if (isl.fresh) { isl.x = isl.tx; isl.y = isl.ty; isl.fresh = false; }
      return isl;
    });
    for (const id of [...islands.keys()]) if (!stops.some((s) => s.id === id)) islands.delete(id);
    for (const [id, b] of bubbles) {
      if (!seen.has(id)) { const isl = islands.get(b.stop); if (isl) ripples.push({ x: isl.x + b.cx, y: isl.y + b.cy, t0: time, life: 1.1, R: b.r * 2.2, c: '#ff6a4d' }); bubbles.delete(id); if (selId === id) api.onDeselect?.(); }
    }
    bubbleList = [...bubbles.values()];
    firstLayout = false;
    if (follow && islands.get(follow)) { const i = islands.get(follow); tgt.x = i.tx; tgt.y = i.ty; }
  }

  // ---------- camera ----------
  function viewBounds() {
    if (!islandList.length) return { x0: -200, y0: -200, x1: 200, y1: 200 };
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    islandList.forEach((i) => { x0 = Math.min(x0, i.tx - i.tR); x1 = Math.max(x1, i.tx + i.tR); y0 = Math.min(y0, i.ty - i.tR - 60); y1 = Math.max(y1, i.ty + i.tR); });
    return { x0, y0, x1, y1 };
  }
  function flyTo(wx, wy, k, anchor) {
    const c = anchor || centerPt();
    tgt.k = clamp(k, 0.1, 6);
    tgt.x = wx - (c.x - W / 2) / tgt.k;
    tgt.y = wy - (c.y - H / 2) / tgt.k;
    vel.x = vel.y = 0;
  }
  function fitAll() {
    follow = null;
    const b = viewBounds();
    const aw = Math.max(200, W - insets.l - insets.r - 60), ah = Math.max(200, H - insets.t - insets.b - 60);
    const k = Math.min(aw / (b.x1 - b.x0), ah / (b.y1 - b.y0));
    flyTo((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, clamp(k, 0.12, 1.1));
  }
  function flyToStop(id) {
    const i = islands.get(id); if (!i) return;
    follow = id;
    const aw = Math.max(200, W - insets.l - insets.r - 40), ah = Math.max(200, H - insets.t - insets.b - 40);
    flyTo(i.tx, i.ty, Math.min(aw, ah) / (2 * i.tR) * 0.98);
  }
  function flyToExpense(id) {
    const b = bubbles.get(id); if (!b) return;
    const i = islands.get(b.stop);
    follow = null;
    flyTo(i.tx + b.tx, i.ty + b.ty, clamp(Math.min(W - insets.l - insets.r, H - insets.t - insets.b) * 0.3 / b.tr, 1.1, 4.5));
  }
  function zoomAt(sx, sy, factor) {
    const nk = clamp(tgt.k * factor, 0.1, 6);
    const w = toWorld(sx, sy, tgt);
    tgt.k = nk;
    tgt.x = w.x - (sx - W / 2) / nk;
    tgt.y = w.y - (sy - H / 2) / nk;
    follow = null; idle = 0; autoDrift = false;
  }
  const zoomBy = (f) => { const c = centerPt(); zoomAt(c.x, c.y, f); };

  // ---------- input ----------
  const ptrs = new Map();
  let downAt = null, moved = 0, pinch = null;
  const rectXY = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, rectXY(e));
    if (ptrs.size === 1) { downAt = { ...rectXY(e), t: performance.now() }; moved = 0; dragging = true; vel.x = vel.y = 0; }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: tgt.k }; moved = 99; }
    idle = 0; autoDrift = false; follow = null;
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = rectXY(e);
    if (!ptrs.has(e.pointerId)) { updateHover(p.x, p.y, e); return; }
    const prev = ptrs.get(e.pointerId);
    ptrs.set(e.pointerId, p);
    if (ptrs.size === 2 && pinch) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      zoomAt(mid.x, mid.y, (pinch.k * d / pinch.d) / tgt.k);
      cam.k = tgt.k; cam.x = tgt.x; cam.y = tgt.y;
      return;
    }
    if (ptrs.size === 1) {
      const dx = p.x - prev.x, dy = p.y - prev.y;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 5) {
        cam.x -= dx / cam.k; cam.y -= dy / cam.k; tgt.x = cam.x; tgt.y = cam.y; tgt.k = cam.k;
        vel.x = lerp(vel.x, -dx / cam.k * 60, 0.4); vel.y = lerp(vel.y, -dy / cam.k * 60, 0.4);
        canvas.style.cursor = 'grabbing';
      }
    }
  });
  const up = (e) => {
    const p = ptrs.get(e.pointerId);
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (!ptrs.size) {
      dragging = false; canvas.style.cursor = '';
      if (downAt && moved <= 5 && p) click(p.x, p.y);
      downAt = null;
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { hoverId = null; hoverStop = null; api.onHover?.(null); });
  canvas.addEventListener('dblclick', (e) => {
    const p = rectXY(e); const h = hit(p.x, p.y);
    if (h?.type === 'stop') flyToStop(h.id);
    else if (h?.type === 'exp') { select(h.id); }
    else zoomAt(p.x, p.y, 2);
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = rectXY(e);
    const mouseWheel = !e.ctrlKey && e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40;
    if (e.ctrlKey || mouseWheel) zoomAt(p.x, p.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0018)));
    else { tgt.x += e.deltaX / tgt.k; tgt.y += e.deltaY / tgt.k; follow = null; idle = 0; autoDrift = false; }
  }, { passive: false });

  function hit(sx, sy) {
    const w = toWorld(sx, sy);
    for (let i = bubbleList.length - 1; i >= 0; i--) {
      const b = bubbleList[i]; if (b.delay > 0 || !b.sc) continue;
      const isl = islands.get(b.stop); if (!isl) continue;
      if (Math.hypot(w.x - (isl.x + b.cx), w.y - (isl.y + b.cy)) <= b.r * 1.12 + 5 / cam.k) return { type: 'exp', id: b.id };
    }
    for (const isl of islandList) if (Math.hypot(w.x - isl.x, w.y - isl.y) <= isl.R) return { type: 'stop', id: isl.id };
    return null;
  }
  function updateHover(sx, sy, ev) {
    if (dragging) return;
    const h = hit(sx, sy);
    const nid = h?.type === 'exp' ? h.id : null;
    hoverStop = h?.type === 'stop' ? h.id : null;
    if (nid !== hoverId) { hoverId = nid; }
    canvas.style.cursor = h ? 'pointer' : '';
    api.onHover?.(nid ? bubbles.get(nid)?.e : null, ev.clientX, ev.clientY);
  }
  function click(sx, sy) {
    const h = hit(sx, sy);
    if (h?.type === 'exp') select(h.id);
    else if (h?.type === 'stop') { if (selId) { selId = null; api.onSelect?.(null); } flyToStop(h.id); }
    else if (selId) { selId = null; api.onSelect?.(null); }
  }
  function select(id) {
    selId = id; api.onSelect?.(id);
    if (id) flyToExpense(id);
  }

  // ---------- update ----------
  function step(dt) {
    time += dt;
    idle += dt;
    if (!dragging && (Math.abs(vel.x) > 4 || Math.abs(vel.y) > 4)) {
      tgt.x += vel.x * dt; tgt.y += vel.y * dt;
      const dec = Math.exp(-dt * 4.2); vel.x *= dec; vel.y *= dec;
    }
    if (autoDrift && idle > 0.5) { tgt.x += Math.sin(time * 0.1) * 6 * dt; }
    if (!dragging) {
      const f = 1 - Math.exp(-dt * 7);
      cam.x += (tgt.x - cam.x) * f; cam.y += (tgt.y - cam.y) * f;
      cam.k = Math.exp(Math.log(cam.k) + (Math.log(tgt.k) - Math.log(cam.k)) * f);
    }
    const f2 = 1 - Math.exp(-dt * 6);
    for (const i of islandList) {
      i.x += (i.tx - i.x) * f2; i.y += (i.ty - i.y) * f2; i.R += (i.tR - i.R) * (1 - Math.exp(-dt * 3.2));
    }
    for (const b of bubbleList) {
      if (b.delay > 0) { b.delay -= dt; continue; }
      b.cx += (b.tx - b.cx) * f2; b.cy += (b.ty - b.cy) * f2;
      b.r += (b.tr - b.r) * (1 - Math.exp(-dt * 8));
      if (b.drop > 0) b.drop = Math.max(0, b.drop - dt * 1.15);
      b.sc = Math.min(1, (1 - b.drop) * 4 + 0.02);
      if (!b.rip && 1 - b.drop >= 0.36) {
        b.rip = true;
        const isl = islands.get(b.stop);
        if (isl) ripples.push({ x: isl.x + b.cx, y: isl.y + b.cy, t0: time, life: 1.4, R: b.tr * 2.6, c: colorOf(b.e.paidBy) });
      }
      b.hv += ((b.id === hoverId ? 1 : 0) - b.hv) * (1 - Math.exp(-dt * 14));
    }
    for (let i = ripples.length - 1; i >= 0; i--) if (time - ripples[i].t0 > ripples[i].life) ripples.splice(i, 1);
  }

  // ---------- drawing ----------
  function blobPath(isl, scale, wob) {
    const n = clamp(Math.round(isl.R * cam.k * 0.5), 56, 200);
    const s = isl.seed;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const r = isl.R * scale * (1 + 0.1 * Math.sin(3 * a + s + wob * 0.15) + 0.07 * Math.sin(5 * a + s * 2 - wob * 0.2) + 0.035 * Math.sin(9 * a + s * 3 + wob * 0.3));
      const x = isl.x + Math.cos(a) * r, y = isl.y + Math.sin(a) * r;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  }

  function drawBackground() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.8);
    g.addColorStop(0, '#12201c'); g.addColorStop(1, '#070c0a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // parallax plankton
    for (const s of specks) {
      const x = ((s.u * W - cam.x * cam.k * s.d * 0.35) % W + W) % W;
      const y = ((s.v * H - cam.y * cam.k * s.d * 0.35) % H + H) % H;
      const a = (0.25 + 0.25 * Math.sin(time * 0.8 + s.p)) * s.d;
      ctx.fillStyle = `rgba(239,230,210,${a})`;
      ctx.beginPath(); ctx.arc(x, y, s.s * (0.6 + s.d * 0.5), 0, TAU); ctx.fill();
    }
  }

  function worldTransform() {
    ctx.setTransform(dpr * cam.k, 0, 0, dpr * cam.k, dpr * (W / 2 - cam.x * cam.k), dpr * (H / 2 - cam.y * cam.k));
  }

  function drawGraticule() {
    const G = cam.k < 0.3 ? 1000 : cam.k < 0.9 ? 500 : 250;
    const x0 = cam.x - W / 2 / cam.k, x1 = cam.x + W / 2 / cam.k, y0 = cam.y - H / 2 / cam.k, y1 = cam.y + H / 2 / cam.k;
    ctx.lineWidth = 1 / cam.k;
    ctx.strokeStyle = 'rgba(239,230,210,0.045)';
    ctx.beginPath();
    for (let gx = Math.floor(x0 / G) * G; gx <= x1; gx += G) { ctx.moveTo(gx, y0); ctx.lineTo(gx, y1); }
    for (let gy = Math.floor(y0 / G) * G; gy <= y1; gy += G) { ctx.moveTo(x0, gy); ctx.lineTo(x1, gy); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(239,230,210,0.16)';
    const m = 7 / cam.k;
    ctx.beginPath();
    for (let gx = Math.floor(x0 / G) * G; gx <= x1; gx += G)
      for (let gy = Math.floor(y0 / G) * G; gy <= y1; gy += G) { ctx.moveTo(gx - m, gy); ctx.lineTo(gx + m, gy); ctx.moveTo(gx, gy - m); ctx.lineTo(gx, gy + m); }
    ctx.stroke();
  }

  function routePoints() {
    const pts = islandList.map((i) => [i.x, i.y]);
    if (pts.length < 2) return [];
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let t = 0; t < 1; t += 1 / 28) {
        const t2 = t * t, t3 = t2 * t;
        out.push([
          0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
        ]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  function drawRoute() {
    const pts = routePoints();
    if (pts.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash([2 / cam.k, 14 / cam.k]);
    ctx.lineDashOffset = -time * 12 / cam.k;
    ctx.lineWidth = 3.2 / cam.k;
    ctx.strokeStyle = 'rgba(255,201,74,0.55)';
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
    ctx.restore();
    // paper plane gliding along the route
    let len = 0; const cum = [0];
    for (let i = 1; i < pts.length; i++) { len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); cum.push(len); }
    const u = (time * 0.035) % 1; const target = u * len;
    let j = 1; while (j < cum.length - 1 && cum[j] < target) j++;
    const a = pts[j - 1], b = pts[j];
    const px = lerp(a[0], b[0], (target - cum[j - 1]) / Math.max(1e-6, cum[j] - cum[j - 1])), py = lerp(a[1], b[1], (target - cum[j - 1]) / Math.max(1e-6, cum[j] - cum[j - 1]));
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    ctx.save(); ctx.translate(px, py); ctx.rotate(ang); ctx.scale(1 / cam.k, 1 / cam.k);
    ctx.fillStyle = '#ffc94a'; ctx.shadowColor = 'rgba(255,201,74,.8)'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-9, -8); ctx.lineTo(-4, 0); ctx.lineTo(-9, 8); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawIsland(isl) {
    const hue = isl.hue;
    const hov = hoverStop === isl.id;
    // outgoing ripples on the water
    for (let r = 0; r < 3; r++) {
      const ph = (time * 0.07 + r / 3) % 1;
      blobPath({ ...isl, R: isl.R * (1.05 + ph * 0.32) }, 1, time);
      ctx.lineWidth = 1.4 / cam.k;
      ctx.strokeStyle = `hsla(${hue},45%,70%,${(1 - ph) * 0.14})`;
      ctx.stroke();
    }
    // soft halo
    const g = ctx.createRadialGradient(isl.x, isl.y, isl.R * 0.6, isl.x, isl.y, isl.R * 1.5);
    g.addColorStop(0, `hsla(${hue},55%,45%,${hov ? 0.2 : 0.11})`); g.addColorStop(1, `hsla(${hue},55%,45%,0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(isl.x, isl.y, isl.R * 1.5, 0, TAU); ctx.fill();
    // topographic contours: shoreline outward in, higher = lighter
    const rings = 6;
    for (let j = 0; j < rings; j++) {
      const sc = 1 - j * 0.13;
      blobPath(isl, sc, time + j * 0.8);
      ctx.fillStyle = `hsl(${hue},${26 - j}%,${13 + j * 2.6 + (hov ? 1.5 : 0)}%)`;
      ctx.fill();
      ctx.lineWidth = (j === 0 ? 2.2 : 1) / cam.k;
      ctx.strokeStyle = j === 0 ? `hsla(${hue},60%,72%,0.7)` : `hsla(${hue},35%,70%,${0.1 + j * 0.02})`;
      ctx.stroke();
    }
  }

  function drawIslandLabel(isl) {
    const big = clamp((1.25 - cam.k) / 0.7, 0, 1);
    const px = lerp(15, 36, big);
    const y = isl.y - isl.R - (22 + 8 * big) / cam.k;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = `rgba(239,230,210,${0.92})`;
    ctx.font = `italic 600 ${px / cam.k}px Fraunces, "Iowan Old Style", Georgia, serif`;
    ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 8;
    ctx.fillText(isl.name, isl.x, y);
    ctx.shadowBlur = 0;
    const sub = isl.count ? `${fmt(isl.total, api.getData().trip.base, { short: isl.total > 1e6 })} · ${isl.count} coin${isl.count > 1 ? 's' : ''}` : 'nothing here yet';
    ctx.font = `500 ${lerp(10.5, 13, big) / cam.k}px "IBM Plex Mono", ui-monospace, Menlo, monospace`;
    ctx.fillStyle = `hsla(${isl.hue},55%,78%,0.85)`;
    ctx.fillText(sub.toUpperCase(), isl.x, y + (px * 0.78) / cam.k);
    ctx.restore();
    if (!isl.count) {
      ctx.save(); ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(239,230,210,.35)';
      ctx.font = `italic 500 ${15 / cam.k}px Fraunces, Georgia, serif`;
      ctx.fillText('tap + to drop the first coin', isl.x, isl.y + 5 / cam.k);
      ctx.restore();
    }
  }

  function involvement(e) {
    if (!focusPerson) return null;
    const sh = expenseShares(e);
    const total = baseCents(e);
    const paid = e.paidBy === focusPerson ? total : 0;
    const owes = sh[focusPerson] || 0;
    if (!paid && !owes) return { net: 0, involved: false };
    return { net: paid - owes, involved: true };
  }

  function drawBubble(b, isl, base) {
    const e = b.e;
    const x = isl.x + b.cx, y0 = isl.y + b.cy;
    const fall = bounceOut(clamp(1 - b.drop, 0, 1));
    const y = y0 - 480 * (1 - fall);
    const r = Math.max(0.01, b.r * b.sc * (1 + 0.07 * b.hv));
    if (r < 0.5) return;
    const pc = colorOf(e.paidBy);
    const inv = involvement(e);
    let alpha = Math.min(1, b.sc * 1.5);
    if (inv && !inv.involved) alpha *= 0.16;
    if (selId && selId !== b.id) alpha *= 0.5;
    ctx.globalAlpha = alpha;
    const sr = r * cam.k;
    // glow
    const gl = ctx.createRadialGradient(x, y, r * 0.7, x, y, r * 2);
    gl.addColorStop(0, rgba(pc, 0.3)); gl.addColorStop(1, rgba(pc, 0));
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, r * 2, 0, TAU); ctx.fill();
    // ring: who shares
    const sh = expenseShares(e);
    const ids = Object.keys(sh).sort();
    const tot = ids.reduce((a, id) => a + sh[id], 0) || 1;
    const rr = r + Math.max(4, r * 0.11), lw = Math.max(3, r * 0.1);
    ctx.lineWidth = lw; ctx.lineCap = 'butt';
    if (ids.length === 1) { ctx.strokeStyle = colorOf(ids[0]); ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.stroke(); }
    else {
      let a0 = -Math.PI / 2;
      for (const id of ids) {
        const span = (sh[id] / tot) * TAU, gap = Math.min(0.07, span * 0.3);
        ctx.strokeStyle = colorOf(id); ctx.beginPath(); ctx.arc(x, y, rr, a0 + gap / 2, a0 + span - gap / 2); ctx.stroke();
        a0 += span;
      }
    }
    // body
    const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    body.addColorStop(0, shade(pc, 0.16)); body.addColorStop(1, shade(pc, -0.14));
    ctx.fillStyle = body; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.lineWidth = 1.2 / cam.k; ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.arc(x, y, Math.max(0.1, r - 1.5 / cam.k), Math.PI * 1.05, Math.PI * 1.65); ctx.stroke();
    // content (semantic zoom)
    ctx.textAlign = 'center';
    if (sr > 15) {
      ctx.font = `${r * (sr > 42 ? 0.72 : 0.9)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#101713';
      ctx.fillText(CATS[e.cat]?.e || '✦', x, y - (sr > 42 ? r * 0.14 : 0));
    }
    if (sr > 40) {
      ctx.font = `600 ${r * 0.3}px "IBM Plex Mono", ui-monospace, Menlo, monospace`;
      ctx.fillStyle = 'rgba(16,23,19,.86)'; ctx.textBaseline = 'middle';
      ctx.fillText(fmt(baseCents(e), base, { short: baseCents(e) >= 100000 }), x, y + r * 0.52);
    }
    if (sr > 30) {
      // payer badge
      const bx = x + r * 0.74, by = y - r * 0.74, br = Math.max(8 / cam.k, r * 0.26);
      ctx.fillStyle = '#0b110f'; ctx.beginPath(); ctx.arc(bx, by, br + 1.5 / cam.k, 0, TAU); ctx.fill();
      ctx.fillStyle = pc; ctx.beginPath(); ctx.arc(bx, by, br, 0, TAU); ctx.fill();
      ctx.fillStyle = '#101713'; ctx.font = `italic 700 ${br * 1.15}px Fraunces, Georgia, serif`; ctx.textBaseline = 'middle';
      ctx.fillText((person(e.paidBy)?.name || '?')[0].toUpperCase(), bx, by + br * 0.06);
    }
    if (sr > 74 || (b.id === hoverId && sr > 36) || b.id === selId) {
      ctx.textBaseline = 'alphabetic';
      ctx.font = `italic 600 ${15 / cam.k}px Fraunces, Georgia, serif`;
      ctx.fillStyle = 'rgba(239,230,210,.95)'; ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 6;
      let t = e.title; if (t.length > 26) t = t.slice(0, 25) + '…';
      ctx.fillText(t, x, y + rr + lw + 17 / cam.k);
      ctx.shadowBlur = 0;
    }
    if (inv?.involved && sr > 20) {
      const tag = fmt(inv.net, base, { sign: true });
      ctx.font = `700 ${13 / cam.k}px "IBM Plex Mono", ui-monospace, monospace`;
      const wdt = ctx.measureText(tag).width + 12 / cam.k;
      const ty = y - rr - lw - 14 / cam.k;
      ctx.fillStyle = inv.net >= 0 ? '#5fd6a4' : '#ff6a4d';
      ctx.beginPath(); ctx.roundRect(x - wdt / 2, ty - 10 / cam.k, wdt, 20 / cam.k, 10 / cam.k); ctx.fill();
      ctx.fillStyle = '#0b110f'; ctx.textBaseline = 'middle'; ctx.fillText(tag, x, ty + 0.5 / cam.k);
    }
    if (b.id === selId) {
      ctx.setLineDash([9 / cam.k, 7 / cam.k]); ctx.lineDashOffset = -time * 24 / cam.k;
      ctx.lineWidth = 2 / cam.k; ctx.strokeStyle = '#efe6d2';
      ctx.beginPath(); ctx.arc(x, y, rr + lw + 12 / cam.k, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }

  function drawRipples() {
    for (const r of ripples) {
      const p = clamp((time - r.t0) / r.life, 0, 1);
      for (let k = 0; k < 2; k++) {
        const pp = clamp(p - k * 0.18, 0, 1); if (!pp) continue;
        ctx.strokeStyle = rgba(r.c, (1 - pp) * 0.7);
        ctx.lineWidth = (3 - pp * 2) / cam.k;
        ctx.beginPath(); ctx.arc(r.x, r.y, r.R * ease(pp) + 4, 0, TAU); ctx.stroke();
      }
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    step(dt);
    drawBackground();
    worldTransform();
    drawGraticule();
    drawRoute();
    islandList.forEach(drawIsland);
    islandList.forEach(drawIslandLabel);
    drawRipples();
    const base = api.getData().trip.base;
    const order = [...bubbleList].filter((b) => b.delay <= 0).sort((a, b) => (a.id === hoverId) - (b.id === hoverId) || (a.id === selId) - (b.id === selId));
    for (const b of order) { const isl = islands.get(b.stop); if (isl) drawBubble(b, isl, base); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    reportView();
  }

  function reportView() {
    let near = null, nd = 1e9;
    for (const i of islandList) { const d = Math.hypot(i.x - cam.x, i.y - cam.y) / i.R; if (d < nd) { nd = d; near = i; } }
    const level = selId ? 2 : cam.k > 0.62 && nd < 1.5 ? 1 : 0;
    const key = `${level}|${near && level ? near.id : ''}`;
    api.onCam?.(cam);
    if (key !== lastView) { lastView = key; api.onLevel?.(level, level ? near?.id : null); }
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // initial camera: start zoomed out slightly further, then settle in
  layout();
  fitAll();
  cam.x = tgt.x; cam.y = tgt.y; cam.k = tgt.k * 0.55;
  raf = requestAnimationFrame((t) => { last = t; frame(t); });

  return {
    relayout: layout,
    tick(sec) { for (let t = 0; t < sec; t += 0.033) step(0.033); },
    reset() { islands.clear(); bubbles.clear(); firstLayout = true; selId = null; layout(); fitAll(); cam.k = tgt.k * 0.55; },
    fitAll, flyToStop, flyToExpense, zoomBy, select,
    setSelected(id) { selId = id; },
    setFocusPerson(id) { focusPerson = id; },
    setInsets(i) { Object.assign(insets, i); },
    ripple(x, y, c) { ripples.push({ x, y, t0: time, life: 1.2, R: 90, c }); },
    bubbleCenter(id) { const b = bubbles.get(id); const i = b && islands.get(b.stop); return b && i ? { x: i.x + b.cx, y: i.y + b.cy } : null; },
    nearestStop() { let n = null, nd = 1e9; for (const i of islandList) { const d = Math.hypot(i.x - cam.x, i.y - cam.y); if (d < nd) { nd = d; n = i; } } return n?.id; },
    setDrift(v) { autoDrift = v; },
    get k() { return cam.k; },
    cam,
  };
}
