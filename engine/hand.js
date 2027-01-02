/* カキウゴク 指ペン
   指認識（MediaPipe Hands・端末内）と、映像の動きを追う処理を組み合わせて、
   認識が途切れても描き途中の線を切らさない。
   座標はすべて追跡用の縮小画像（w×h）の画素。 */
import { trackPoint } from './tracker.js';
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
class Euro { constructor(c = 2.2, b = .09) { this.c = c; this.b = b; this.v = null; } a(c, dt) { const t = 1 / (2 * Math.PI * c); return 1 / (1 + t / dt); } reset() { this.v = null; } f(x, dt) { if (this.v == null) { this.v = x; this.d = 0; return x; } const d = (x - this.v) / dt; this.d += (d - this.d) * this.a(1, dt); this.v += (x - this.v) * this.a(this.c + this.b * Math.abs(this.d), dt); return this.v; } }

function script(src) { return new Promise((ok, ng) => { const s = document.createElement('script'); s.src = src; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = () => ng(new Error('load ' + src)); document.head.appendChild(s); }); }

export class HandPen {
  constructor() { this.ready = false; this.busy = false; this.lm = null; this.at = 0; this.drift = { x: 0, y: 0 }; this.vel = { x: 0, y: 0 }; this.fx = new Euro(); this.fy = new Euro(); this.misses = 0; this.stats = { asked: 0, hit: 0, frames: 0, shown: 0, bridged: 0 }; this.crop = null; this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = 384; this.pose = 0; this.ink = false; this.alpha = null; }
  load() { return this.loading = this.loading || this._load().catch(e => { this.loading = null; throw e; }); }
  async _load() {
    const base = '/vendor/hands/'; if (!window.Hands) await script(base + 'hands.js');
    const h = new window.Hands({ locateFile: f => base + f }); h.setOptions({ maxNumHands: 1, modelComplexity: 1, minDetectionConfidence: .3, minTrackingConfidence: .3 });
    h.onResults(r => this._result(r)); await h.initialize(); this.hands = h; this.ready = true;
  }
  _result(r) {
    const q = this.req; if (!q) return; const l = r.multiHandLandmarks && r.multiHandLandmarks[0]; this.stats.asked++;
    if (!l) { this.misses++; return; }
    const c = q.crop, lm = l.map(p => ({ x: (c ? c.x + p.x * c.s : p.x * q.w) + this.drift.x, y: (c ? c.y + p.y * c.s : p.y * q.h) + this.drift.y }));
    const span = dist(lm[5], lm[17]) + dist(lm[0], lm[9]); if (span < q.w * .03) { this.misses++; return; }
    // 手の大きさが急に変わった結果は誤認識とみなして捨てる（その間は映像の動きで補う）
    const reach = Math.max(...[8, 12, 16, 20].map(i => dist(lm[i], lm[0]))), size = span + reach; if (this.size && q.t - this.at < 900 && (size < this.size * .72 || size > this.size * 1.45)) { this.misses++; this.odd = (this.odd || 0) + 1; if (this.odd < 9) return; } this.odd = 0; this.size = this.size && q.t - this.at < 900 ? this.size * .8 + size * .2 : size;
    // 直前と離れすぎた結果は1回だけ疑う（別の物への飛びつき防止）
    if (this.lm && this.bridgeOk && dist(lm[this._penTip(lm)], this.lm[this._penTip(this.lm)]) > span * 1.1 && !this.suspect) { this.suspect = true; return; }
    this.suspect = false; this.stats.hit++; this.misses = 0; const pt = this._penTip(lm); if (this.lastTip && q.t - this.lastTip.t < 200) { const n = Math.max(1, q.n - this.lastTip.n); this.vel = { x: (lm[pt].x - this.drift.x - this.lastTip.x) / n, y: (lm[pt].y - this.drift.y - this.lastTip.y) / n }; if (Math.hypot(this.vel.x, this.vel.y) > q.w * .12) this.vel = { x: 0, y: 0 }; } this.lastTip = { x: lm[pt].x - this.drift.x, y: lm[pt].y - this.drift.y, t: q.t, n: q.n }; this.lm = lm; this.at = q.t; this.span = span; this.fresh = true;
  }
  /* 映像1コマごとに呼ぶ。prev/cur は縮小画像のピラミッド */
  frame(source, prev, cur, w, h, now, dt, rgba) {
    this.w = w; this.h = h; this.stats.frames++;
    if (this.lm && prev) { // 前のコマからの指の動きを映像から求める
      const t = this.pen || 8, L = this.lm, mid = (a, b, t) => ({ x: L[a].x + (L[b].x - L[a].x) * t, y: L[a].y + (L[b].y - L[a].y) * t }), P = [L[t], mid(t, t - 1, .5), L[t - 1], mid(t - 1, t - 2, .5), L[t - 2], mid(t - 2, t - 3, .5), L[t - 3], L[9]], o = { x: 0, y: 0 }, v = [];
      P.forEach((p, i) => { if (trackPoint(prev, cur, p.x, p.y, o, this.vel.x, this.vel.y, 20)) v.push({ x: o.x - p.x, y: o.y - p.y, k: i < 3 ? 2 : 1 }); });
      const med = k => { const a = v.flatMap(e => e.k > 1 ? [e[k], e[k]] : [e[k]]).sort((p, q) => p - q); return a[a.length >> 1]; };
      this.bridgeOk = v.length >= 3; if (this.bridgeOk) { const dx = med('x'), dy = med('y'); if (Math.hypot(dx, dy) < w * .2) { for (const p of L) { p.x += dx; p.y += dy; } if (this.tipE) { this.tipE.x += dx; this.tipE.y += dy; } this.drift.x += dx; this.drift.y += dy; } }
    }
    if (this.ready && !this.busy) { // 見失ったら、最後に手があった辺りを拡大して探し直す
      this.busy = true; this.drift = { x: 0, y: 0 }; let crop = null; const L = this.lm || this.last; let img = source;
      if (this.misses > 9 && this.misses % 4 === 0 && L) { const q = L[this.pen || 8], cx = (L[0].x + q.x) / 2, cy = (L[0].y + q.y) / 2, s = Math.min(Math.max(w, h), (this.span || w * .2) * (2.2 + this.misses * .15)); crop = { x: cx - s / 2, y: cy - s / 2, s }; const k = (source.videoWidth || source.width) / w, x = this.canvas.getContext('2d'); x.fillStyle = '#777'; x.fillRect(0, 0, 384, 384); x.drawImage(source, crop.x * k, crop.y * k, s * k, s * k, 0, 0, 384, 384); img = this.canvas; }
      if (!!crop !== !!this.wasCrop) { try { this.hands.reset(); } catch { } } this.wasCrop = !!crop; // 入力の種類が変わる時は認識側の記憶を消す
      this.req = { w, h, t: now, n: this.stats.frames, crop }; this.hands.send({ image: img }).catch(() => { this.misses++; }).finally(() => { this.busy = false; });
    }
    const age = now - this.at; if (this.lm && (age > 1100 || (age > 260 && !this.bridgeOk))) { this.last = this.lm; this.lm = null; this.tipE = null; this.fx.reset(); this.fy.reset(); this.ink = false; this.pose = 0; }
    if (this.lm) { this.stats.shown++; if (age > 140) this.stats.bridged++; }
    if (!this.lm) return null;
    const L = this.lm, d = this.fresh ? this._pointing(L) : null; this.fresh = false;
    if (d != null) { this.pose = Math.max(-3, Math.min(3, this.pose + (d ? 1 : -1))); if (this.pose >= 2) this.ink = true; if (this.pose <= -2) this.ink = false; }
    // 予測（直前の指先＋映像の動き）と認識結果を混ぜる。急に離れた結果は、続けて出るまで信じない
    const T = this.tipE, main = this._reach(L, this.pen || 8, rgba), blob = this._blob(L, rgba); let c = main; if (blob) { const far = p => dist(p, L[0]); if (!T) c = far(blob) < far(main) * 1.35 ? blob : main; else { const a = dist(main, T), b = dist(blob, T); c = b < a || (b < w * .05 && far(blob) > far(main)) ? blob : main; if (Math.min(a, b) > w * .05) c = dist(main, blob) < w * .05 || far(blob) < this.size * .95 ? blob : main; } } if (!T) this.tipE = { x: c.x, y: c.y }; else { const g = Math.hypot(c.x - T.x, c.y - T.y); if (g > w * .05) { this.jumps = (this.jumps || 0) + 1; if (this.jumps > 3) { T.x = c.x; T.y = c.y; this.jumps = 0; this.leap = true; } } else { this.jumps = 0; const k = g > w * .015 ? .5 : .28; T.x += (c.x - T.x) * k; T.y += (c.y - T.y) * k; } } const tx = this.tipE.x, ty = this.tipE.y, leap = this.leap; this.leap = false; if (leap) { this.fx.reset(); this.fy.reset(); }
    return { x: this.fx.f(tx, dt), y: this.fy.f(ty, dt), ink: this.ink, bridged: age > 140, lm: L, leap };
  }
  /* 一番伸びている指の先端番号。机を上から映すと、認識側が人さし指を小指などと取り違えることがあるので、
     指の種類は問わない。今ペンにしている指を少し優先する */
  _penTip(L) { let b = 8, m = -1; for (const t of [8, 12, 16, 20]) { const d = dist(L[t], L[0]) * (t === this.pen ? 1.06 : 1); if (d > m) { m = d; b = t; } } return b; }
  _pointing(L) { // 1本だけ伸びている = 描く
    const w = L[0], t = this.pen = this._penTip(L), R = dist(L[t], w); if (R < dist(L[t - 2], w) * 1.05) return false;
    let far = 0; for (const o of [8, 12, 16, 20]) if (o !== t) far = Math.max(far, dist(L[o], w)); return far < R * .84;
  }
  /* 肌の色をたどって、本当の指先を探す */
  _reach(L, t, rgba) {
    const w = this.w, h = this.h, a = L[t - 1], b = L[t], ux = b.x - a.x, uy = b.y - a.y, n = Math.hypot(ux, uy) || 1, dx = ux / n, dy = uy / n, at = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 1 || y < 1 || x > w - 2 || y > h - 2) return null; const k = (y * w + x) * 4, r = rgba[k], g = rgba[k + 1], q = r + g + rgba[k + 2] + 1; return [r / q, g / q, q]; };
    const ref = [at(a.x, a.y), at((a.x + L[t - 2].x) / 2, (a.y + L[t - 2].y) / 2), at(L[t - 2].x, L[t - 2].y)].filter(Boolean); if (!ref.length) return b; const m = k => ref.reduce((s, v) => s + v[k], 0) / ref.length, r = m(0), g = m(1), q = m(2); let last = 0, miss = 0;
    for (let s = 0; s < n * 2.6 + 4; s += .5) { const c = at(a.x + dx * s, a.y + dy * s); if (!c) break; if (Math.hypot(c[0] - r, c[1] - g) < .032 && c[2] > q * .45) { last = s; miss = 0; } else if (++miss > 5) break; }
    if (last < n * .5) return { x: b.x + dx * n * .3, y: b.y + dy * n * .3 }; return { x: a.x + dx * last, y: a.y + dy * last };
  }
  /* 指の付け根から肌の色をたどり、手首から一番遠い所（＝伸びた指の先）を返す */
  _blob(L, rgba) {
    const w = this.w, h = this.h, n = w * h; if (!this.seen || this.seen.length !== n) { this.seen = new Uint32Array(n); this.stack = new Int32Array(n); this.mark = 0; } const m = ++this.mark, S = this.seen, st = this.stack, sam = [];
    for (const i of [0, 5, 9, 13, 17]) { const x = Math.round(L[i].x), y = Math.round(L[i].y); if (x > 1 && y > 1 && x < w - 2 && y < h - 2) { const k = (y * w + x) * 4, q = rgba[k] + rgba[k + 1] + rgba[k + 2] + 1; sam.push([rgba[k] / q, rgba[k + 1] / q, x, y]); } } if (sam.length < 3) return null;
    const med = j => { const a = sam.map(v => v[j]).sort((p, q) => p - q); return a[a.length >> 1]; }, r0 = med(0), g0 = med(1), R = this.size * 1.15, R2 = R * R, cx = L[0].x, cy = L[0].y, ax = L[9].x - cx, ay = L[9].y - cy; let c = 0, best = -1, bx = 0, by = 0, count = 0;
    for (const v of sam) { const i = v[3] * w + v[2]; if (S[i] !== m) { S[i] = m; st[c++] = i; } }
    while (c) { const i = st[--c], x = i % w, y = (i / w) | 0; count++; const dx = x - cx, dy = y - cy, d = dx * dx + dy * dy; if (dx * ax + dy * ay > 0 && d > best) { best = d; bx = x; by = y; } if (d > R2) return null; // 机まで肌色とみなしてしまった場合は使わない
      for (const j of [i - 1, i + 1, i - w, i + w]) { if (j < w || j >= n - w || S[j] === m) continue; S[j] = m; const k = j * 4, a = rgba[k], b = rgba[k + 1], q = a + b + rgba[k + 2] + 1; if (q > 70 && Math.hypot(a / q - r0, b / q - g0) < .036 && ((j % w) - cx) * ax + (((j / w) | 0) - cy) * ay > -R * ax * .2) st[c++] = j; } }
    return count > 60 && best > 0 && Math.sqrt(best) > this.size * .3 ? { x: bx, y: by } : null;
  }
  /* 手の形の抜き型。rgba は縮小画像。戻り値は w/2×h/2 のアルファ（0-255） */
  mask(rgba) {
    const w = this.w, h = this.h, W = w >> 1, H = h >> 1; if (!this.alpha || this.alpha.length !== W * H) { this.alpha = new Uint8Array(W * H); this.wide = new Uint8Array(W * H); } const A = this.alpha, B = this.wide; A.fill(0); B.fill(0); const L = this.lm; if (!L) return A;
    const sam = []; for (const i of [0, 5, 9, 13, 17, 6, 2]) { const x = Math.round(L[i].x), y = Math.round(L[i].y); if (x > 1 && y > 1 && x < w - 2 && y < h - 2) { const k = (y * w + x) * 4, r = rgba[k], g = rgba[k + 1], b = rgba[k + 2], s = r + g + b + 1; sam.push([r / s, g / s, s]); } }
    const med = j => { const a = sam.map(s => s[j]).sort((p, q) => p - q); return a[a.length >> 1]; }, cr = sam.length ? med(0) : .4, cg = sam.length ? med(1) : .32;
    const R = this.span * .135, arm = { x: L[0].x + (L[0].x - L[9].x) * 2.4, y: L[0].y + (L[0].y - L[9].y) * 2.4 }, pn = this.pen || 8, tip = { x: L[pn].x + (L[pn].x - L[pn - 1].x) * 1.1, y: L[pn].y + (L[pn].y - L[pn - 1].y) * 1.1 };
    const caps = BONES.map(([a, b]) => [L[a], L[b], a === 0 || (a >= 5 && b >= 5 && (a % 4 === 1 && b % 4 === 1)) ? R * 1.9 : R * 1.15]); caps.push([L[0], arm, R * 3], [L[pn - 1], tip, R * 1.05], [L[9], L[0], R * 2.6], [L[2], L[9], R * 1.8]);
    for (const [a, b, r] of caps) { const rw = r * 1.7, x0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - rw) / 2)), x1 = Math.min(W - 1, Math.ceil((Math.max(a.x, b.x) + rw) / 2)), y0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - rw) / 2)), y1 = Math.min(H - 1, Math.ceil((Math.max(a.y, b.y) + rw) / 2)), dx = b.x - a.x, dy = b.y - a.y, q = dx * dx + dy * dy || 1;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const X = x * 2 + 1, Y = y * 2 + 1, t = Math.max(0, Math.min(1, ((X - a.x) * dx + (Y - a.y) * dy) / q)), d = Math.hypot(X - a.x - dx * t, Y - a.y - dy * t), i = y * W + x; if (d < rw) B[i] = 1; if (d < r * 1.25 && A[i] < 255) { const k = (Math.min(h - 1, Y) * w + Math.min(w - 1, X)) * 4, r0 = rgba[k], g0 = rgba[k + 1], b0 = rgba[k + 2], s = r0 + g0 + b0 + 1, e = Math.hypot(r0 / s - cr, g0 / s - cg), skin = 1 - Math.min(1, Math.max(0, (e - .028) / .03)), dark = s < 90 ? .2 : 1, edge = Math.min(1, Math.max(0, (r * 1.25 - d) / 2.5)); const v = d < r * .6 ? 255 : 255 * skin * edge * dark; if (v > A[i]) A[i] = v; } } }
    return A;
  }
  blocks(x, y) { return !!(this.lm && this.wide && this.wide[(y >> 1) * (this.w >> 1) + (x >> 1)]); }
}
