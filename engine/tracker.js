/* カキウゴク 机トラッカー
   カメラ映像だけで「机の面」に対するカメラの位置と向きを毎フレーム求める。
   - 特徴点を縮小画像で追い（ピラミッドLK）、各点の机上の座標と見比べて6自由度を解く
   - 手の上の点は使わない（maskで除外）
   - 見失ったら、覚えておいた場面（キーフレーム）から復帰する
   座標系: ワールドは x右 / y上 / z手前、机は y=0。カメラは x右 / y下 / z奥。 */

const LEVELS = 4, HW = 4;

export function buildPyramid(gray, w, h) {
  const pyr = [{ d: gray, w, h }];
  for (let l = 1; l < LEVELS; l++) {
    const p = pyr[l - 1], nw = p.w >> 1, nh = p.h >> 1, d = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      const a = y * 2 * p.w, b = a + p.w;
      for (let x = 0; x < nw; x++) {
        const i = x * 2;
        d[y * nw + x] = (p.d[a + i] + p.d[a + i + 1] + p.d[b + i] + p.d[b + i + 1]) * 0.25;
      }
    }
    pyr.push({ d, w: nw, h: nh });
  }
  return pyr;
}

const N = (HW * 2 + 1) ** 2;
const T = new Float32Array(N), GX = new Float32Array(N), GY = new Float32Array(N);

/* 1点を前の画像→今の画像へ追う。戻り値 true なら out に結果 */
export function trackPoint(pa, pb, x, y, out, gx0 = 0, gy0 = 0, maxErr = 16) {
  let dx = gx0 / (1 << (LEVELS - 1)), dy = gy0 / (1 << (LEVELS - 1)), err = 1e9;
  for (let l = LEVELS - 1; l >= 0; l--) {
    const A = pa[l], B = pb[l], s = 1 / (1 << l);
    const ax = x * s, ay = y * s, w = A.w, h = A.h;
    if (ax < HW + 2 || ay < HW + 2 || ax > w - HW - 3 || ay > h - HW - 3) {
      if (l === 0) return false;
      dx *= 2; dy *= 2; continue;
    }
    let ix = Math.floor(ax), iy = Math.floor(ay), fx = ax - ix, fy = ay - iy;
    let w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    let a = 0, b = 0, c = 0, k = 0;
    const d = A.d;
    for (let v = -HW; v <= HW; v++) for (let u = -HW; u <= HW; u++, k++) {
      const i = (iy + v) * w + ix + u;
      T[k] = d[i] * w00 + d[i + 1] * w10 + d[i + w] * w01 + d[i + w + 1] * w11;
      const g1 = (d[i + 1] - d[i - 1]) * 0.5, g2 = (d[i + w] - d[i - w]) * 0.5;
      GX[k] = g1; GY[k] = g2;
      a += g1 * g1; b += g1 * g2; c += g2 * g2;
    }
    const det = a * c - b * b;
    if (det < 1e-3 * N) { if (l === 0) return false; dx *= 2; dy *= 2; continue; }
    const E = B.d, bw = B.w, bh = B.h;
    for (let it = 0; it < 10; it++) {
      const bx = ax + dx, by = ay + dy;
      if (!(bx > HW + 1 && by > HW + 1 && bx < bw - HW - 2 && by < bh - HW - 2)) { if (l === 0) return false; break; }
      ix = Math.floor(bx); iy = Math.floor(by); fx = bx - ix; fy = by - iy;
      w00 = (1 - fx) * (1 - fy); w10 = fx * (1 - fy); w01 = (1 - fx) * fy; w11 = fx * fy;
      let ex = 0, ey = 0, ea = 0; k = 0;
      for (let v = -HW; v <= HW; v++) for (let u = -HW; u <= HW; u++, k++) {
        const i = (iy + v) * bw + ix + u;
        const e = T[k] - (E[i] * w00 + E[i + 1] * w10 + E[i + bw] * w01 + E[i + bw + 1] * w11);
        ex += e * GX[k]; ey += e * GY[k]; ea += e < 0 ? -e : e;
      }
      err = ea / N;
      const sx = (c * ex - b * ey) / det, sy = (a * ey - b * ex) / det;
      dx += sx; dy += sy;
      if (sx * sx + sy * sy < 0.0009) break;
    }
    if (l > 0) { dx *= 2; dy *= 2; }
  }
  if (err > maxErr) return false;
  out.x = x + dx; out.y = y + dy; out.err = err;
  return out.x > 2 && out.y > 2 && out.x < pa[0].w - 3 && out.y < pa[0].h - 3;
}

/* 角らしさ（Shi-Tomasi）をマス目ごとに1つずつ拾う */
function detect(pyr, existing, skip, cellW, cellH, minScore) {
  const { d, w, h } = pyr[0], res = [], cols = Math.floor(w / cellW), rows = Math.floor(h / cellH);
  const used = new Uint8Array(cols * rows);
  for (const p of existing) {
    const c = Math.min(cols - 1, Math.floor(p.u / cellW)), r = Math.min(rows - 1, Math.floor(p.v / cellH));
    used[r * cols + c] = 1;
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (used[r * cols + c]) continue;
    let best = minScore, bx = 0, by = 0;
    for (let y = Math.max(8, r * cellH); y < Math.min(h - 9, (r + 1) * cellH); y += 2)
      for (let x = Math.max(8, c * cellW); x < Math.min(w - 9, (c + 1) * cellW); x += 2) {
        let a = 0, b = 0, e = 0;
        for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) {
          const i = (y + v) * w + x + u, gx = d[i + 1] - d[i - 1], gy = d[i + w] - d[i - w];
          a += gx * gx; b += gx * gy; e += gy * gy;
        }
        const s = (a + e - Math.sqrt((a - e) * (a - e) + 4 * b * b)) * 0.5;
        if (s > best && !(skip && skip(x, y))) { best = s; bx = x; by = y; }
      }
    if (best > minScore) res.push({ x: bx, y: by, s: best });
  }
  return res;
}

function solve6(A, b) { // 対称6x6をガウス消去
  const n = 6, M = new Float64Array(42);
  for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i * 7 + j] = A[i * 6 + j]; M[i * 7 + 6] = b[i]; }
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r * 7 + i]) > Math.abs(M[p * 7 + i])) p = r;
    if (Math.abs(M[p * 7 + i]) < 1e-12) return null;
    if (p !== i) for (let j = 0; j < 7; j++) { const t = M[i * 7 + j]; M[i * 7 + j] = M[p * 7 + j]; M[p * 7 + j] = t; }
    for (let r = 0; r < n; r++) if (r !== i) {
      const f = M[r * 7 + i] / M[i * 7 + i];
      for (let j = i; j < 7; j++) M[r * 7 + j] -= f * M[i * 7 + j];
    }
  }
  return Array.from({ length: 6 }, (_, i) => M[i * 7 + 6] / M[i * 7 + i]);
}

export function initialPose(pitch, dist) { // pitch: 水平から下向きの角度(rad)
  const s = Math.sin(pitch), c = Math.cos(pitch);
  // カメラ位置 C=(0, dist*s, dist*c)、原点を見る。行は カメラx / y(下) / z(奥)
  const R = [1, 0, 0, 0, -c, s, 0, -s, -c];
  const C = [0, dist * s, dist * c];
  return { R, t: mulNeg(R, C) };
}
function mulNeg(R, C) { return [0, 1, 2].map(i => -(R[i * 3] * C[0] + R[i * 3 + 1] * C[1] + R[i * 3 + 2] * C[2])); }
export function cameraCenter(p) {
  const { R, t } = p; return [0, 1, 2].map(i => -(R[i] * t[0] + R[3 + i] * t[1] + R[6 + i] * t[2]));
}
function rotExp(w, R) { // R <- exp(w) R
  const th = Math.hypot(w[0], w[1], w[2]); if (th < 1e-12) return R.slice();
  const k = [w[0] / th, w[1] / th, w[2] / th], s = Math.sin(th), c = 1 - Math.cos(th), [x, y, z] = k;
  const E = [1 - c * (y * y + z * z), -s * z + c * x * y, s * y + c * x * z, s * z + c * x * y, 1 - c * (x * x + z * z), -s * x + c * y * z, -s * y + c * x * z, s * x + c * y * z, 1 - c * (x * x + y * y)];
  const o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = E[i * 3] * R[j] + E[i * 3 + 1] * R[3 + j] + E[i * 3 + 2] * R[6 + j];
  return o;
}

export class DeskTracker {
  constructor(w, h, f) { this.w = w; this.h = h; this.f = f; this.cx = w / 2; this.cy = h / 2; this.dist = 10; this.reset(0.75); }
  reset(pitch) {
    this.pose = initialPose(pitch, this.dist);
    this.smooth = null; this.pts = []; this.prev = null; this.keys = []; this.state = 'init'; this.quality = 0; this.lost = 0; this.frame = 0;
  }
  project(P, pose = this.pose) {
    const { R, t } = pose, z = R[6] * P[0] + R[7] * P[1] + R[8] * P[2] + t[2];
    if (z < 0.05) return null;
    return [this.f * (R[0] * P[0] + R[1] * P[1] + R[2] * P[2] + t[0]) / z + this.cx, this.f * (R[3] * P[0] + R[4] * P[1] + R[5] * P[2] + t[1]) / z + this.cy];
  }
  /* 画素→机の上の点。水平線より上や遠すぎる所は null */
  unproject(u, v, pose = this.pose, far = 6) {
    const { R } = pose, C = cameraCenter(pose), a = (u - this.cx) / this.f, b = (v - this.cy) / this.f;
    const d = [0, 1, 2].map(i => R[i] * a + R[3 + i] * b + R[6 + i]);
    if (d[1] > -0.02) return null;
    const s = -C[1] / d[1]; if (s > this.dist * far) return null;
    return [C[0] + d[0] * s, 0, C[2] + d[2] * s];
  }
  _spawn(u, v) { // 新しい特徴点の3D位置。遠景は適当な奥行きに置く（回転の手がかりになる）
    const P = this.unproject(u, v, this.pose, 1.8);
    if (P) return P;
    const { R } = this.pose, C = cameraCenter(this.pose), a = (u - this.cx) / this.f, b = (v - this.cy) / this.f, s = this.dist * 1.8;
    return [0, 1, 2].map(i => C[i] + (R[i] * a + R[3 + i] * b + R[6 + i]) * s);
  }
  _solve(pts, pose) {
    let R = pose.R.slice(), t = pose.t.slice(), scale = 4, inl = 0, rms = 99;
    for (let it = 0; it < 14; it++) {
      const A = new Float64Array(36), b = new Float64Array(6), res = [];
      for (const p of pts) {
        const P = p.P, x = R[0] * P[0] + R[1] * P[1] + R[2] * P[2] + t[0], y = R[3] * P[0] + R[4] * P[1] + R[5] * P[2] + t[1], z = R[6] * P[0] + R[7] * P[1] + R[8] * P[2] + t[2];
        if (z < 0.1) { p.r = 1e3; continue; }
        const iz = 1 / z, ex = p.u - (this.f * x * iz + this.cx), ey = p.v - (this.f * y * iz + this.cy), r = Math.hypot(ex, ey);
        p.r = r; res.push(r);
        const q = r / (scale * 3); if (q >= 1) continue;
        const w = (1 - q * q) ** 2 * p.w, fz = this.f * iz, xz = x * iz, yz = y * iz;
        const ju = [-fz * xz * y, fz * (z + xz * x), -fz * y, fz, 0, -fz * xz], jv = [-fz * (z + yz * y), fz * yz * x, fz * x, 0, fz, -fz * yz];
        for (let i = 0; i < 6; i++) { b[i] += w * (ju[i] * ex + jv[i] * ey); for (let j = i; j < 6; j++) A[i * 6 + j] += w * (ju[i] * ju[j] + jv[i] * jv[j]); }
      }
      if (res.length < 6) return null;
      for (let i = 0; i < 6; i++) { for (let j = 0; j < i; j++) A[i * 6 + j] = A[j * 6 + i]; A[i * 7] += A[i * 7] * 1e-4 + 1e-6; }
      const d = solve6(A, b); if (!d) return null;
      R = rotExp(d, R);
      const tx = t[0] + d[1] * t[2] - d[2] * t[1], ty = t[1] + d[2] * t[0] - d[0] * t[2], tz = t[2] + d[0] * t[1] - d[1] * t[0];
      t = [tx + d[3], ty + d[4], tz + d[5]];
      res.sort((m, n) => m - n); scale = Math.max(0.5, res[res.length >> 1] * 1.5);
      if (it > 4 && Math.hypot(...d.slice(0, 3)) < 1e-5 && Math.hypot(d[3], d[4], d[5]) < 1e-4) break;
    }
    let s2 = 0; for (const p of pts) if (p.r < 2.2) { inl++; s2 += p.r * p.r; }
    rms = Math.sqrt(s2 / Math.max(1, inl));
    // 正規直交化の誤差はごく小さいので行ごとに正規化だけ行う
    for (let i = 0; i < 3; i++) { const n = Math.hypot(R[i * 3], R[i * 3 + 1], R[i * 3 + 2]); for (let j = 0; j < 3; j++) R[i * 3 + j] /= n; }
    return { R, t, inl, rms };
  }
  _thumb(pyr) {
    const p = pyr[LEVELS - 1], d = Float32Array.from(p.d); let m = 0, s = 0;
    for (const v of d) m += v; m /= d.length;
    for (let i = 0; i < d.length; i++) { d[i] -= m; s += d[i] * d[i]; }
    s = Math.sqrt(s) || 1; for (let i = 0; i < d.length; i++) d[i] /= s; return d;
  }
  _refill(pyr, skip) {
    if (this.pts.length > 130) return;
    const cell = Math.max(12, Math.round(Math.max(this.w, this.h) / 20)), near = detect(pyr, this.pts, skip, cell, cell, 160);
    near.sort((a, b) => b.s - a.s);
    for (const n of near.slice(0, 150 - this.pts.length)) {
      const low = n.y / this.h; // 手前（机の面）を重く見る
      this.pts.push({ u: n.x, v: n.y, P: this._spawn(n.x, n.y), w: 0.25 + 0.75 * Math.min(1, low * 1.4), bad: 0, age: 0 });
    }
  }
  _track(from, to, pts, skip) {
    const o = { x: 0, y: 0 }, back = { x: 0, y: 0 }, keep = [];
    for (const p of pts) {
      if (!trackPoint(from, to, p.u, p.v, o)) continue;
      const nx = o.x, ny = o.y;
      if (!trackPoint(to, from, nx, ny, back, p.u - nx, p.v - ny)) continue;
      if (Math.hypot(back.x - p.u, back.y - p.v) > 0.9) continue;
      if (skip && skip(nx, ny)) continue;
      keep.push({ ...p, u: nx, v: ny });
    }
    return keep;
  }
  /* gray: Float32Array(w*h)。skip(x,y)=true の場所は使わない */
  step(gray, skip) {
    const pyr = buildPyramid(gray, this.w, this.h); this.frame++;
    if (!this.prev) { this.prev = pyr; this._refill(pyr, skip); this.state = this.pts.length > 14 ? 'ok' : 'weak'; this.pyr = pyr; this.before = pyr; this._key(pyr); return this._out(); }
    let pts = this._track(this.prev, pyr, this.pts, skip), ok = false;
    if (pts.length >= 8) {
      const s = this._solve(pts, this.pose);
      if (s && s.inl >= Math.max(7, pts.length * 0.35) && this._sane(s)) {
        this.pose = { R: s.R, t: s.t }; ok = true; this.lost = 0; this.quality = s.inl / pts.length;
        pts = pts.filter(p => { p.age++; if (p.r > 2.2) p.bad++; else p.bad = Math.max(0, p.bad - 1); return p.bad < 5 && p.r < 14; });
      }
    }
    if (!ok) { this.lost++; this.quality = 0; if (this.lost > 3) { const r = this._relocalize(pyr, skip); if (r) { pts = r; ok = true; this.lost = 0; } else if (this.lost > 8) pts = []; } }
    this.before = this.prev; this.prev = pyr; this.pyr = pyr; this.pts = pts;
    if (ok) { this._refill(pyr, skip); if (this.frame % 12 === 0) this._key(pyr); this.state = this.pts.length > 14 ? 'ok' : 'weak'; }
    else this.state = this.lost > 8 ? 'lost' : 'weak';
    return this._out();
  }
  _sane(s) {
    const C = cameraCenter(s), C0 = cameraCenter(this.pose), jump = Math.hypot(C[0] - C0[0], C[1] - C0[1], C[2] - C0[2]);
    return C[1] > 0.6 && C[1] < this.dist * 6 && jump < this.dist * 0.5;
  }
  _key(pyr) {
    const th = this._thumb(pyr);
    for (const k of this.keys) { let c = 0; for (let i = 0; i < th.length; i++) c += th[i] * k.th[i]; if (c > 0.86) return; }
    if (this.keys.length >= 14) this.keys.splice(1, 1);
    this.keys.push({ th, pyr, pose: this.pose, pts: this.pts.map(p => ({ ...p })) });
  }
  _relocalize(pyr, skip) {
    const th = this._thumb(pyr); let best = null, bc = 0.55;
    for (const k of this.keys) { let c = 0; for (let i = 0; i < th.length; i++) c += th[i] * k.th[i]; if (c > bc) { bc = c; best = k; } }
    if (!best) return null;
    const pts = this._track(best.pyr, pyr, best.pts, skip); if (pts.length < 12) return null;
    const s = this._solve(pts, best.pose); if (!s || s.inl < Math.max(10, pts.length * 0.45)) return null;
    this.pose = { R: s.R, t: s.t }; return pts.filter(p => p.r < 4);
  }
  /* 表示用: 静止時の細かい震えだけを抑えた姿勢 */
  _out() {
    const p = this.pose;
    if (!this.smooth) this.smooth = { R: p.R.slice(), t: p.t.slice() };
    const s = this.smooth, probe = [[0, 0, 0], [2, 0, 1], [-2, 0, 1]]; let d = 0;
    for (const P of probe) { const a = this.project(P, p), b = this.project(P, s); if (a && b) d = Math.max(d, Math.hypot(a[0] - b[0], a[1] - b[1])); }
    const k = Math.min(1, 0.25 + d * 0.9);
    for (let i = 0; i < 9; i++) s.R[i] += (p.R[i] - s.R[i]) * k;
    for (let i = 0; i < 3; i++) s.t[i] += (p.t[i] - s.t[i]) * k;
    for (let i = 0; i < 3; i++) { const n = Math.hypot(s.R[i * 3], s.R[i * 3 + 1], s.R[i * 3 + 2]); for (let j = 0; j < 3; j++) s.R[i * 3 + j] /= n; }
    return { pose: this.state === 'ok' ? s : p, state: this.state, quality: this.quality, n: this.pts.length };
  }
}
