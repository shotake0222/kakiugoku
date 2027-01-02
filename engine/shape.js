/* カキウゴク 線画の読み取り
   描いた線 → 輪郭（体）・囲まれた区画（窓など）・タイヤ・はみ出した線（手足） に分ける。
   入力の点は [x,y]（yは上向き）。長さの単位は問わない。 */

export function strokeLength(p) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }

export function resample(p, step) {
  if (p.length < 2) return p.slice();
  const o = [p[0]]; let acc = 0;
  for (let i = 1; i < p.length; i++) {
    let [ax, ay] = p[i - 1]; const [bx, by] = p[i]; let d = Math.hypot(bx - ax, by - ay);
    while (acc + d >= step) { const t = (step - acc) / d; ax += (bx - ax) * t; ay += (by - ay) * t; o.push([ax, ay]); d = Math.hypot(bx - ax, by - ay); acc = 0; }
    acc += d;
  }
  const l = p[p.length - 1], q = o[o.length - 1]; if (Math.hypot(l[0] - q[0], l[1] - q[1]) > step * 0.3) o.push(l);
  return o;
}
export function smooth(p, times = 2) {
  let q = p; for (let k = 0; k < times; k++) q = q.map((v, i) => i === 0 || i === q.length - 1 ? v : [(q[i - 1][0] + 2 * v[0] + q[i + 1][0]) / 4, (q[i - 1][1] + 2 * v[1] + q[i + 1][1]) / 4]);
  return q;
}
export function bounds(list) {
  let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
  for (const p of list) for (const [x, y] of p) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
  return { x0: a, y0: b, x1: c, y1: d, w: c - a, h: d - b };
}
/* 丸かどうか。丸なら {x,y,r,rx,ry}。遠近でつぶれた楕円も許す */
export function asCircle(p) {
  if (p.length < 8) return null;
  const L = strokeLength(p), b = bounds([p]), gap = Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]);
  if (!b.w || !b.h || gap > L * 0.2 || b.w / b.h > 1.6 || b.h / b.w > 1.6) return null;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, rx = b.w / 2, ry = b.h / 2;
  let m = 0, s = 0; const q = resample(p, L / 48), rs = q.map(v => Math.hypot((v[0] - cx) / rx, (v[1] - cy) / ry));
  for (const r of rs) m += r; m /= rs.length; for (const r of rs) s += (r - m) ** 2; s = Math.sqrt(s / rs.length);
  if (s / m > 0.13 || L > Math.PI * (rx + ry) * 1.75) return null;
  // 角があるもの（四角など）は除く
  const corners = q.filter((v, i) => { const a = q[(i + q.length - 3) % q.length], c = q[(i + 3) % q.length]; const t1 = Math.atan2(v[1] - a[1], v[0] - a[0]), t2 = Math.atan2(c[1] - v[1], c[0] - v[0]); let d = Math.abs(t1 - t2); if (d > Math.PI) d = 2 * Math.PI - d; return d > 1.15; }).length;
  if (corners > 5) return null;
  return { x: cx, y: cy, r: (rx + ry) / 2, rx, ry };
}
function inside(pt, poly) {
  let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}
/* タイヤになる丸を選ぶ。体の中に囲まれた丸（目など）は選ばない */
export function findWheels(strokes, force = false) {
  const cs = strokes.map((p, i) => ({ i, c: asCircle(p) })).filter(o => o.c); if (!cs.length) return [];
  const b = bounds(strokes), closed = strokes.map(p => strokeLength(p) > 0 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < strokeLength(p) * 0.2);
  let w = cs.filter(({ i, c }) => {
    if (c.r < Math.max(b.w, b.h) * 0.045) return false;
    for (let j = 0; j < strokes.length; j++) if (j !== i && closed[j]) {
      const o = asCircle(strokes[j]); if (o && Math.abs(o.r - c.r) < c.r * 0.6) continue;
      const poly = strokes[j]; if (inside([c.x, c.y], poly) && inside([c.x, c.y - c.r * 0.95], poly)) return false;
    }
    return true;
  });
  // 同じ中心の小さい丸（ホイールの内側）は外側にまとめる
  w = w.filter(a => !w.some(o => o !== a && o.c.r > a.c.r && Math.hypot(o.c.x - a.c.x, o.c.y - a.c.y) < o.c.r * 0.7));
  if (strokes.length === 1 && !force) return [];
  const low = Math.min(...w.map(o => o.c.y - o.c.r));
  w = w.filter(o => o.c.y - o.c.r < low + b.h * 0.22 && (force || o.c.y < b.y0 + b.h * 0.62 || w.length >= 2 && b.h < o.c.r * 3.4));
  if (!force && w.length && low > b.y0 + b.h * .13) return []; // 地面に着いていない丸はタイヤではない
  if (!force && w.length === 1 && w[0].c.r * 2 > Math.max(b.w, b.h) * 0.5) return [];
  return w.sort((p, q) => p.c.x - q.c.x).slice(0, 5);
}

/* 二値マスクを輪郭の多角形へ（外周だけ） */
function trace(mask, W, H) {
  const f = new Float32Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let s = 0; for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) s += mask[(y + v) * W + x + u]; f[y * W + x] = s / 9; }
  const nxt = new Map(), key = (x, y) => Math.round(x * 64) * 100003 + Math.round(y * 64), pos = new Map(), iso = 0.5;
  const ip = (a, b) => (iso - a) / (b - a);
  for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
    const a = f[y * W + x], b = f[y * W + x + 1], c = f[(y + 1) * W + x + 1], d = f[(y + 1) * W + x];
    const k = (a > iso ? 1 : 0) | (b > iso ? 2 : 0) | (c > iso ? 4 : 0) | (d > iso ? 8 : 0); if (!k || k === 15) continue;
    const t = () => [x + ip(a, b), y], r = () => [x + 1, y + ip(b, c)], bo = () => [x + ip(d, c), y + 1], l = () => [x, y + ip(a, d)];
    const seg = (p, q) => { const i = key(...p), j = key(...q); pos.set(i, p); pos.set(j, q); if (i !== j) nxt.set(i, j); };
    switch (k) { case 1: seg(l(), t()); break; case 2: seg(t(), r()); break; case 3: seg(l(), r()); break; case 4: seg(r(), bo()); break; case 5: seg(l(), t()); seg(r(), bo()); break; case 6: seg(t(), bo()); break; case 7: seg(l(), bo()); break; case 8: seg(bo(), l()); break; case 9: seg(bo(), t()); break; case 10: seg(t(), r()); seg(bo(), l()); break; case 11: seg(bo(), r()); break; case 12: seg(r(), l()); break; case 13: seg(r(), t()); break; case 14: seg(t(), l()); break; }
  }
  const loops = [];
  while (nxt.size) { const s = nxt.keys().next().value, lp = []; let k = s; while (nxt.has(k)) { const n = nxt.get(k); nxt.delete(k); lp.push(pos.get(k)); k = n; } if (lp.length > 6) loops.push(lp); }
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  loops.sort((p, q) => Math.abs(area(q)) - Math.abs(area(p)));
  return loops[0] || null;
}
function rdp(p, eps) {
  if (p.length < 3) return p; let m = 0, k = 0; const a = p[0], b = p[p.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  for (let i = 1; i < p.length - 1; i++) { const d = L < 1e-9 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / L; if (d > m) { m = d; k = i; } }
  return m > eps ? rdp(p.slice(0, k + 1), eps).slice(0, -1).concat(rdp(p.slice(k), eps)) : [a, b];
}
export function simplifyLoop(p, eps) { let f = 0, m = -1; p.forEach((v, i) => { const d = Math.hypot(v[0] - p[0][0], v[1] - p[0][1]); if (d > m) { m = d; f = i; } }); return rdp(p.slice(0, f + 1), eps).slice(0, -1).concat(rdp(p.slice(f).concat([p[0]]), eps).slice(0, -1)); }

function dilate(m, W, H, r) {
  let a = m; const R = Math.round(r); // 横→縦の2回で四角くふくらませ、角は後段のぼかしで丸める
  const o1 = new Uint8Array(W * H), o2 = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (a[y * W + x]) for (let u = Math.max(0, x - R); u <= Math.min(W - 1, x + R); u++) o1[y * W + u] = 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (o1[y * W + x]) for (let v = Math.max(0, y - R); v <= Math.min(H - 1, y + R); v++) o2[v * W + x] = 1;
  return o2;
}
export function distanceField(mask, W, H) { // 近似ユークリッド距離（2パス）
  const d = new Float32Array(W * H); for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 1e6 : 0;
  const S = Math.SQRT2, rel = (i, j, c) => { if (d[j] + c < d[i]) d[i] = d[j] + c; };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; rel(i, i - 1, 1); rel(i, i - W, 1); rel(i, i - W - 1, S); rel(i, i - W + 1, S); }
  for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const i = y * W + x; rel(i, i + 1, 1); rel(i, i + W, 1); rel(i, i + W + 1, S); rel(i, i + W - 1, S); }
  return d;
}
function label(mask, W, H) { // 4近傍の連結成分
  const L = new Int32Array(W * H), comps = []; const st = [];
  for (let s = 0; s < mask.length; s++) if (mask[s] && !L[s]) {
    const id = comps.length + 1, c = { id, n: 0, sx: 0, sy: 0, x0: W, x1: 0, y0: H, y1: 0 }; L[s] = id; st.push(s);
    while (st.length) { const i = st.pop(), x = i % W, y = (i / W) | 0; c.n++; c.sx += x; c.sy += y; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y; for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < mask.length && mask[j] && !L[j]) { L[j] = id; st.push(j); } }
    c.cx = c.sx / c.n; c.cy = c.sy / c.n; comps.push(c);
  }
  return { L, comps };
}

/* 線の集まりから形を読む */
export function readShape(strokes, { wheels = null } = {}) {
  let S = strokes.filter(p => p.length > 1 && strokeLength(p) > 0); if (!S.length) return null;
  const all = bounds(S), size = Math.max(all.w, all.h) || 1;
  S = S.map(p => smooth(resample(p, size / 160), 2));
  const wh = wheels || findWheels(S);
  const wheelOf = new Set(); for (const w of wh) { wheelOf.add(w.i); S.forEach((p, i) => { if (p.every(v => Math.hypot(v[0] - w.c.x, v[1] - w.c.y) < w.c.r * 1.12)) wheelOf.add(i); }); }
  const body = S.filter((_, i) => !wheelOf.has(i));
  const G = 200, pad = 12, sc = G / size, W = Math.ceil(all.w * sc) + pad * 2, H = Math.ceil(all.h * sc) + pad * 2;
  const gx = x => (x - all.x0) * sc + pad, gy = y => (y - all.y0) * sc + pad, ux = x => (x - pad) / sc + all.x0, uy = y => (y - pad) / sc + all.y0;
  const inkR = 1.6;
  const draw = (m, a, b, r = inkR) => { const ax = gx(a[0]), ay = gy(a[1]), bx = gx(b[0]), by = gy(b[1]), n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) + 1; for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const X = Math.round(x) + u, Y = Math.round(y) + v; if (X > 0 && Y > 0 && X < W - 1 && Y < H - 1 && Math.hypot(X - x, Y - y) <= r) m[Y * W + X] = 1; } } };
  const attempt = (list, gapK) => {
    const ink = new Uint8Array(W * H); for (const p of list) for (let i = 1; i < p.length; i++) draw(ink, p[i - 1], p[i]);
    const gap = size * gapK; // 途切れをつなぐ
    list.forEach((p, i) => { [[p[0], 0], [p[p.length - 1], p.length - 1]].forEach(([e, k]) => {
      let best = gap, to = null; list.forEach((q, j) => q.forEach((v, m) => { if (j === i && Math.abs(m - k) < q.length * 0.35) return; const d = Math.hypot(v[0] - e[0], v[1] - e[1]); if (d < best) { best = d; to = v; } })); if (to) draw(ink, e, to); }); });
    const out = new Uint8Array(W * H), st = [0]; out[0] = 1;
    while (st.length) { const i = st.pop(), x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < out.length && !out[j] && !ink[j]) { out[j] = 1; st.push(j); } }
    const inner = new Uint8Array(W * H); let n = 0; for (let i = 0; i < inner.length; i++) if (!out[i] && !ink[i]) { inner[i] = 1; n++; }
    return { ink, inner, n, sil: out.map(v => 1 - v) };
  };
  const use = body.length ? body : S; let r = null;
  for (const k of [0.07, 0.16, 0.3]) { r = attempt(use, k); if (r.n > G * G * 0.02) break; }
  if (r.n < G * G * 0.012 && body.length && wh.length) { const r2 = attempt(S, 0.16); if (r2.n > r.n * 2) r = r2; }
  const { L, comps } = label(r.inner, W, H), keep = comps.filter(c => c.n > 5);
  let mask = new Uint8Array(W * H);
  for (let i = 0; i < mask.length; i++) if (r.inner[i]) mask[i] = 1;
  mask = dilate(mask, W, H, 3); for (let i = 0; i < mask.length; i++) mask[i] = mask[i] && r.sil[i] ? 1 : 0;
  const solids = label(mask, W, H), parts = solids.comps.filter(c => c.n > G * G * 0.0035).sort((a, b) => b.n - a.n).slice(0, 6).map(c => {
    const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i++) if (solids.L[i] === c.id) m[i] = 1;
    const t = trace(m, W, H); if (!t) return null;
    return { mask: m, n: c.n, loop: simplifyLoop(t, 0.6).map(([x, y]) => [ux(x), uy(y)]) };
  }).filter(Boolean);
  const inBody = ([x, y]) => { const X = Math.round(gx(x)), Y = Math.round(gy(y)); for (const p of parts) if (p.mask[Y * W + X]) return true; return false; };
  // 体の外へはみ出した線 = 手足・しっぽ・アンテナ
  const limbs = [];
  for (const p of body) { let run = []; const flush = () => { if (run.length > 3 && strokeLength(run) > size * 0.035) limbs.push(run); run = []; }; p.forEach((v, i) => { if (!inBody(v)) { if (!run.length && i) run.push(p[i - 1]); run.push(v); } else { if (run.length) run.push(v); flush(); } }); flush(); }
  const regions = keep.map(c => { const m = new Uint8Array(W * H); for (let i = 0; i < m.length; i++) if (L[i] === c.id) m[i] = 1; const t = trace(dilate(m, W, H, 1), W, H); return t && { id: c.id, rr: (Math.sqrt(c.n / Math.PI) + 1.6) / sc, n: c.n, x: ux(c.cx), y: uy(c.cy), x0: ux(c.x0), x1: ux(c.x1), y0: uy(c.y0), y1: uy(c.y1), loop: simplifyLoop(t, 0.35).map(([x, y]) => [ux(x), uy(y)]) }; }).filter(Boolean).sort((a, b) => b.n - a.n);
  // 線や縁のマスを、いちばん近い区画の色で塗るための地図
  const near = new Int32Array(W * H), q = []; for (let i = 0; i < near.length; i++) if (L[i]) { near[i] = L[i]; q.push(i); } for (let h = 0; h < q.length; h++) { const i = q[h]; for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < near.length && !near[j] && Math.abs((j % W) - (i % W)) < 2) { near[j] = near[i]; q.push(j); } }
  return { all, size, body, wheels: wh.map(w => w.c), parts, regions, limbs, nearMap: near, grid: { W, H, sc, pad, gx, gy, ux, uy } };
}

/* 種類をあてる */
export function guessKind(sh) {
  if (sh.wheels.length) return 'car';
  const p = sh.parts[0]; if (!p) return 'pet';
  const b = bounds([p.loop]), { W, H, sc } = sh.grid, asp = b.w / b.h, rows = []; for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += p.mask[y * W + x]; if (n) rows.push(n); }
  const mxr = Math.max(...rows), rAt = (a, c) => { const s = rows.slice(Math.floor(rows.length * a), Math.ceil(rows.length * c)); return s.reduce((u, v) => u + v, 0) / s.length / mxr; }; // 下からの高さごとの幅
  // 下へ1本だけ長い茎があり、上に丸いもの = 花
  const all = sh.limbs.filter(l => Math.min(l[0][1], l[l.length - 1][1]) < b.y0 - sh.size * .12), down = []; for (const l of all) { const q = bounds([l]), x = (q.x0 + q.x1) / 2; if (!down.some(d => Math.abs(d - x) < sh.size * .13)) down.push(x); } const side = sh.limbs.filter(l => { const q = bounds([l]); return q.w > q.h * .5 && (q.x1 > b.x1 || q.x0 < b.x0); }).length;
  if (down.length === 1 && b.y0 > sh.all.y0 + sh.all.h * .25 && asp < 1.7) return 'flower';
  if (side >= 2 && (down.length === 2 || down.length === 0) && b.h > b.w * .95) return 'doll';
  let cxTop = false; { let x0 = W, x1 = 0, yt = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (p.mask[y * W + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; yt = y; } const cx = (x0 + x1) >> 1; for (let y = yt; y > yt - rows.length * .06; y--) for (let d = -3; d <= 3; d++) if (p.mask[y * W + cx + d]) cxTop = true; } // てっぺんが真ん中でとがっている
  if (sh.limbs.length === 0 && asp < .78 && cxTop && rAt(.92, 1) < .3 && rAt(.45, .7) > .42) return 'rocket';
  if (sh.limbs.length === 0 && asp > .55 && asp < 2 && rAt(0, .08) > .85 && rAt(.05, .4) > .8 && rAt(.9, 1) < .42 && cxTop && sh.regions.length > 1) return 'house';
  { // 左右対称で真ん中がくびれている = ちょうちょ
    const cl = []; for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += p.mask[y * W + x]; if (n) cl.push(n); } const n = cl.length, m = Math.min(...cl.slice(Math.floor(n * .44), Math.ceil(n * .56))), l = Math.max(...cl.slice(0, n >> 1)), r2 = Math.max(...cl.slice(n >> 1)); let d = 0; for (let i = 0; i < n >> 1; i++) d += Math.abs(cl[i] - cl[n - 1 - i]); if (asp > .85 && asp < 2.1 && m < Math.min(l, r2) * .66 && Math.abs(l - r2) < l * .3 && d / (n / 2) < l * .22) return 'butterfly';
  }
  if (sh.limbs.length === 0 && asp < 1.25) { let turns = 0, dir = 0; const lo = []; for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (p.mask[y * W + x]) { lo.push(y); break; } const mn = Math.min(...lo), hh = rows.length; const mid = lo.slice(Math.floor(lo.length * .06), Math.ceil(lo.length * .94)); let ref = mid[0]; for (const v of mid) { if (Math.abs(v - ref) > hh * .06) { const q = Math.sign(v - ref); if (q !== dir) { turns++; dir = q; } ref = v; } else if (Math.sign(v - ref) === dir) ref = v; } if (turns >= 3 && Math.max(...mid) - mn < hh * .2) return 'ghost'; }
  if (asp > 1.25 && !sh.limbs.length) { // はしでくびれて、また広がる尾びれ = さかな（体の下に足がないこと）
    const cl = []; for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += p.mask[y * W + x]; if (n) cl.push(n); } const mx = Math.max(...cl), n = cl.length, one = c => { let m = 1e9, at = 0; for (let i = Math.floor(n * .08); i < n * .42; i++) if (c[i] < m) { m = c[i]; at = i; } return m < mx * .45 && Math.max(...c.slice(0, at)) > m * 1.35; };
    const lo = []; for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (p.mask[y * W + x]) { lo.push(y); break; } const md = lo.slice(Math.floor(n * .42), Math.ceil(n * .75)), flat = Math.max(...md) - Math.min(...md) < rows.length * .28; if (flat && one(cl) !== one(cl.slice().reverse())) return 'fish';
  }
  const legs = sh.limbs.filter(l => Math.min(l[0][1], l[l.length - 1][1]) < b.y0 + b.h * 0.25).length;
  if (legs >= 2) return 'pet';
  { // 足が2本以上ある横長の体。はしが細くとがっていれば恐竜
    let runs = 0; for (let y = 0, seen = 0; y < H && !seen; y++) { let n = 0; for (let x = 0; x < W; x++) n += p.mask[y * W + x]; if (n) { seen = 1; const yy = y + Math.round(rows.length * .07); let on = 0; for (let x = 0; x < W; x++) { const v = p.mask[yy * W + x]; if (v && !on) runs++; on = v; } } }
    if (runs >= 2) { const cl = []; for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += p.mask[y * W + x]; if (n) cl.push(n); } const m = Math.max(...cl), av = a => a.reduce((u, v) => u + v, 0) / a.length, n = cl.length, e = Math.min(av(cl.slice(0, Math.ceil(n * .12))), av(cl.slice(Math.floor(n * .88)))); return asp > 1.15 && e < m * .2 && sh.limbs.length < 2 ? 'dino' : 'pet'; }
  }
  if (asp > 1.25) { // しっぽのくびれを探す
    const col = []; for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += p.mask[y * W + x]; if (n) col.push(n); }
    const mx = Math.max(...col), n = col.length, seg = (a, c) => Math.min(...col.slice(Math.floor(n * a), Math.ceil(n * c)));
    const L = seg(0.1, 0.4), R = seg(0.6, 0.9), endL = Math.max(...col.slice(0, Math.ceil(n * 0.14))), endR = Math.max(...col.slice(Math.floor(n * 0.86)));
    if ((L < mx * 0.45 && endL > L * 1.5) || (R < mx * 0.45 && endR > R * 1.5)) return 'fish';
    if (asp > 2.05) return 'plane';
  }
  return 'pet';
}
/* どちらが前か。+1=右 -1=左 */
export function guessFront(sh, kind) {
  const p = sh.parts[0]; if (!p) return 1; const b = bounds([p.loop]);
  if (kind === 'fish') { const { W, H } = sh.grid, col = []; for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += p.mask[y * W + x]; if (n) col.push(n); } const n = col.length; return Math.min(...col.slice(Math.floor(n * 0.1), Math.floor(n * 0.4))) < Math.min(...col.slice(Math.floor(n * 0.6), Math.floor(n * 0.9))) ? 1 : -1; }
  if (kind === 'car') {
    let sl = 0; const q = p.loop; // 斜めの面（フロントガラス）が多い側を前とみなす
    for (let i = 0; i < q.length; i++) { const a = q[i], c = q[(i + 1) % q.length], dx = c[0] - a[0], dy = c[1] - a[1], m = (a[1] + c[1]) / 2; if (m < b.y0 + b.h * 0.45) continue; const ang = Math.abs(Math.atan2(Math.abs(dy), Math.abs(dx))); if (ang > 0.5 && ang < 1.3) sl += (dx * dy < 0 ? 1 : -1) * Math.hypot(dx, dy); }
    return sl < -b.w * 0.06 ? -1 : 1;
  }
  return 1;
}
