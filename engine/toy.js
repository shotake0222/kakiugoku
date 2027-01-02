/* カキウゴク おもちゃ工場
   線画（shape.jsの読み取り結果）から、影のつく立体のおもちゃを組み立てて動かす。
   ローカル座標: x=前 / y=上 / z=横。線画の長いほうの辺が長さ1になる。 */
import * as T from '/vendor/three.js';
import { readShape, guessKind, guessFront, findWheels, bounds, distanceField, strokeLength, simplifyLoop } from './shape.js';

export const INK = '#17130f';
export const COLORS = ['#ffbf1f', '#ef4a35', '#2f9fe0', '#3fb55d', '#f27fb0', '#8d62d9', '#ff8a2a', '#f4f0e6'];
const CREAM = '#fff6dc';
const col = c => new T.Color(c);
const shade = (c, h, s, l) => { const o = col(c).offsetHSL(h, s, l); return '#' + o.getHexString(); };
const low = (c, l = -.09) => { const h = {}; col(c).getHSL(h); return shade(c, h.h > .06 && h.h < .2 ? -.035 : 0, .05, l); }; // 下側の濃い色
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

let gradient;
function gradMap() { if (!gradient) { gradient = new T.DataTexture(new Uint8Array([165, 165, 165, 255, 222, 222, 222, 255, 255, 255, 255, 255, 255, 255, 255, 255]), 4, 1, T.RGBAFormat); gradient.minFilter = gradient.magFilter = T.NearestFilter; gradient.needsUpdate = true; } return gradient; }
function bendable(m, u) { // 魚や生き物の体をくねらせる
  m.onBeforeCompile = s => {
    s.uniforms.uBend = u.bend; s.uniforms.uPhase = u.phase; s.uniforms.uFat = { value: m.userData.fat || 0 };
    s.vertexShader = 'uniform float uBend,uPhase,uFat;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed += normalize(normal)*uFat; float kk=(0.5-transformed.x); transformed.z += uBend*kk*kk*sin(uPhase - kk*3.2);`);
  };
  m.customProgramCacheKey = () => 'bend' + (m.userData.fat || 0); return m;
}
const toon = (o, u) => bendable(new T.MeshToonMaterial({ gradientMap: gradMap(), ...o }), u);
function hull(u, fat) { const m = new T.MeshBasicMaterial({ color: INK, side: T.BackSide }); m.userData.fat = fat; return bendable(m, u); }

/* 頂点をためて1つのジオメトリにする */
class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; }
  tri(a, b, c, na, nb, nc, color, uva, uvb, uvc) { this.p.push(...a, ...b, ...c); this.n.push(...na, ...nb, ...nc); const k = color; for (let i = 0; i < 3; i++) this.c.push(k.r, k.g, k.b); this.uv.push(...(uva || [0, 0]), ...(uvb || [0, 0]), ...(uvc || [0, 0])); }
  add(geo, matrix, color) { const g = geo.index ? geo.toNonIndexed() : geo; const P = g.attributes.position, N = g.attributes.normal, v = new T.Vector3(), nm = matrix ? new T.Matrix4().copy(matrix).setPosition(0, 0, 0) : null; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); if (matrix) v.applyMatrix4(matrix); this.p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i); if (nm) v.applyMatrix4(nm).normalize(); this.n.push(v.x, v.y, v.z); this.c.push(color.r, color.g, color.b); this.uv.push(0, 0); } return this; }
  done() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2)); return g; }
}
/* 手描きのインク線のような、太さにむらのある管 */
function sweep(geo, pts, rad, closed, color, seg = 6, vary = 0.22) {
  const n = pts.length; if (n < 2) return; const V = pts.map(p => new T.Vector3(...p)), rings = [], up = new T.Vector3();
  for (let i = 0; i < n; i++) {
    const a = V[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = V[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], t = b.clone().sub(a).normalize();
    up.set(0, 0, 1); if (Math.abs(t.z) > 0.9) up.set(0, 1, 0);
    const s = new T.Vector3().crossVectors(t, up).normalize(), w = new T.Vector3().crossVectors(s, t), taper = closed ? 1 : clamp(0.45 + Math.min(i, n - 1 - i) * 0.3, 0, 1), r = rad * taper * (1 + vary * Math.sin(i * 1.7 + pts[0][0] * 9));
    rings.push(Array.from({ length: seg }, (_, k) => { const c = Math.cos(k / seg * 2 * Math.PI), d = Math.sin(k / seg * 2 * Math.PI), N = s.clone().multiplyScalar(c).addScaledVector(w, d); return { p: V[i].clone().addScaledVector(N, r).toArray(), n: N.toArray() }; }));
  }
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < seg; k++) { const A = rings[i][k], B = rings[(i + 1) % n][k], C = rings[(i + 1) % n][(k + 1) % seg], D = rings[i][(k + 1) % seg]; geo.tri(A.p, B.p, C.p, A.n, B.n, C.n, color); geo.tri(A.p, C.p, D.p, A.n, C.n, D.n, color); }
}
const box = (w, h, d) => new T.BoxGeometry(w, h, d), mat = (x, y, z, rx = 0, ry = 0, rz = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1));

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function texture(c) { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; }
function path(x, loop, f) { x.beginPath(); loop.forEach((p, i) => { const [u, v] = f(p); i ? x.lineTo(u, v) : x.moveTo(u, v); }); x.closePath(); }
function glassFill(x, loop, f, tint) { // 青い窓＋斜めの白い光
  const b = bounds([loop.map(f)]); x.save(); path(x, loop, f); x.fillStyle = tint; x.fill(); x.clip();
  const g = x.createLinearGradient(0, b.y0, 0, b.y1); g.addColorStop(0, 'rgba(255,255,255,.16)'); g.addColorStop(.6, 'rgba(0,30,50,.12)'); x.fillStyle = g; x.fillRect(b.x0, b.y0, b.w, b.h);
  const s = (cx, w, a) => { x.fillStyle = `rgba(225,250,255,${a})`; x.beginPath(); x.moveTo(cx, b.y1); x.lineTo(cx + w, b.y1); x.lineTo(cx + w + b.h * 0.8, b.y0); x.lineTo(cx + b.h * 0.8, b.y0); x.fill(); };
  s(b.x0 + b.w * 0.1, b.w * 0.1, .62); s(b.x0 + b.w * 0.27, b.w * 0.04, .62); s(b.x0 + b.w * 0.55, b.w * 0.07, .45); x.restore();
}
const GLASS = '#2f8796';

/* ---------- タイヤ ---------- */
let wheelTex = {};
function wheelTexture(accent) {
  if (wheelTex[accent]) return wheelTex[accent];
  const c = canvas(256, 256), x = c.getContext('2d'), R = 128; x.translate(R, R);
  const disc = (r, f) => { x.beginPath(); x.arc(0, 0, r, 0, 7); x.fillStyle = f; x.fill(); };
  disc(127, '#2c2b31'); x.strokeStyle = '#4b4a55'; x.lineWidth = 5; for (let i = 0; i < 16; i++) { x.save(); x.rotate(i / 16 * 2 * Math.PI); x.beginPath(); x.moveTo(104, 4); x.lineTo(123, 0); x.stroke(); x.restore(); }
  x.strokeStyle = CREAM; x.lineCap = 'round'; x.lineWidth = 5; x.beginPath(); x.arc(0, 0, 98, 3.6, 5.1); x.stroke(); x.beginPath(); x.arc(0, 0, 98, .5, 1.5); x.stroke(); x.lineWidth = 3; x.beginPath(); x.arc(0, 0, 92, 5.4, 5.7); x.stroke();
  disc(80, INK); disc(74, CREAM); disc(66, '#1d1b20');
  for (let i = 0; i < 5; i++) { x.save(); x.rotate(i / 5 * 2 * Math.PI + .3); x.fillStyle = CREAM; x.beginPath(); x.moveTo(-9, -30); x.lineTo(9, -30); x.lineTo(13, -56); x.lineTo(-13, -56); x.fill(); x.fillStyle = 'rgba(120,110,90,.35)'; x.fillRect(4, -56, 7, 26); x.restore(); }
  disc(24, INK); disc(19, accent); disc(8, INK); return wheelTex[accent] = texture(c);
}
function makeWheel(r, w, accent, u) {
  const g = new Geo(), dark = col('#34333b'), lug = col('#504f5c');
  const prof = [[.5, -.46], [.84, -.5], [.95, -.4], [.965, 0], [.95, .4], [.84, .5], [.5, .46]].map(([a, b]) => new T.Vector2(a * r, b * w));
  g.add(new T.LatheGeometry(prof, 30), mat(0, 0, 0, Math.PI / 2), dark);
  const n = 15; for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const a = (i + (s > 0 ? .5 : 0)) / n * 2 * Math.PI, m = new T.Matrix4().makeRotationZ(a).multiply(mat(r * .955, 0, s * w * .255, 0, 0, 0)); m.multiply(new T.Matrix4().makeRotationX(s * .22)); g.add(box(r * .115, r * .255, w * .47), m, lug); }
  const geo = g.done(), grp = new T.Group(), tire = new T.Mesh(geo, toon({ vertexColors: true }, u)), out = new T.Mesh(new T.CylinderGeometry(r * 1.045, r * 1.045, w * 1.07, 30).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: INK, side: T.BackSide }));
  tire.castShadow = true; grp.add(tire, out);
  for (const s of [-1, 1]) { const d = new T.Mesh(new T.CircleGeometry(r * .9, 30), new T.MeshBasicMaterial({ map: wheelTexture(accent) })); d.position.z = s * w * .505; if (s < 0) d.rotation.y = Math.PI; grp.add(d); }
  return grp;
}

/* ---------- 側面の絵 ---------- */
function sideTexture(toy, loop, b) {
  const W = 1024, k = W / (b.w * 1.04), H = Math.round(clamp(b.h * 1.04 * k, 64, 1400)), ox = b.x0 - b.w * .02, oy = b.y0 - b.h * .02, c = toy.sideCanvas || canvas(W, H), x = c.getContext('2d'); toy.sideCanvas = c; c.width = W; c.height = H;
  const f = ([X, Y]) => [(X - ox) * k, H - (Y - oy) * k], car = toy.kind === 'car', main = toy.color, lw = Math.max(5, .0115 * k);
  toy.uvOf = ([X, Y]) => [(X - ox) * k / W, (Y - oy) * k / H];
  x.fillStyle = main; x.fillRect(0, 0, W, H);
  if (car) { const yy = H * .74; x.fillStyle = low(main); x.beginPath(); x.moveTo(0, yy + 16); x.bezierCurveTo(W * .3, yy - 8, W * .6, yy + 26, W, yy); x.lineTo(W, H); x.lineTo(0, H); x.fill(); x.fillStyle = 'rgba(255,255,255,.55)'; for (const [a, e, y] of [[.08, .2, -14], [.58, .74, -10], [.77, .8, -9]]) x.fillRect(W * a, yy + y, W * (e - a), 6); }
  else { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,.22)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(90,20,60,.14)'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  const R = toy.regions, accents = car ? [CREAM] : [shade(main, 0, .05, .13), CREAM, low(main, -.1)];
  R.forEach((r, i) => { const t = toy.paint[i] || r.role; if (t === 'main') return; if (t === 'glass') glassFill(x, r.loop, f, GLASS); else { path(x, r.loop, f); x.fillStyle = t === 'head' ? CREAM : t === 'tail' ? '#d93125' : t === 'eye' ? '#fff' : t[0] === '#' ? t : accents[0]; x.fill(); x.strokeStyle = x.fillStyle; x.lineWidth = lw; x.stroke(); if (t === 'head') { x.save(); x.clip(); x.fillStyle = 'rgba(255,190,80,.5)'; x.fillRect(0, f([0, r.y])[1], W, H); x.restore(); } } });
  x.lineCap = x.lineJoin = 'round'; x.strokeStyle = INK;
  if (toy.autoGlass) { path(x, toy.autoGlass, f); x.lineWidth = lw * .9; x.stroke(); }
  for (const s of toy.inner) { const q = s.map(f); x.lineWidth = lw * (car ? .82 : .95); x.beginPath(); q.forEach((p, i) => { if (!i) x.moveTo(...p); else { const a = q[i - 1]; x.quadraticCurveTo(a[0], a[1], (a[0] + p[0]) / 2, (a[1] + p[1]) / 2); } }); x.lineTo(...q[q.length - 1]); x.stroke(); }
  if (toy.smile) { const [a, e, r] = toy.smile, [u, v] = f([a, e]); x.lineWidth = lw; x.beginPath(); x.arc(u, v, r * k, .25, Math.PI - .25); x.stroke(); x.fillStyle = 'rgba(255,90,90,.45)'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(u + s * r * k * 2.1, v - r * k * .1, r * k * .55, r * k * .36, 0, 0, 7); x.fill(); } }
  if (toy.kind === 'fish') { const g = x.createLinearGradient(0, H * .5, 0, H); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,.55)'); x.globalCompositeOperation = 'destination-over'; x.globalCompositeOperation = 'source-over'; x.fillStyle = g; x.fillRect(0, H * .5, W, H * .5); if (toy.inner.length < 2) { const [u, v] = f([b.x1 - b.w * .33, b.y0 + b.h * .52]); x.lineWidth = lw * .8; x.beginPath(); x.arc(u + 46, v, 70, 2.4, 3.9); x.stroke(); for (const [q, w] of [[90, -26], [150, 8], [96, 40], [205, -20], [215, 34]]) { x.beginPath(); x.arc(u - q, v + w, 15, 1.9, 4.4); x.stroke(); } } }
  if (toy.hatch) { const [u, v] = f(toy.hatch); x.lineWidth = lw * .7; for (let i = 0; i < 3; i++) { x.beginPath(); x.moveTo(u + i * 20, v + 22); x.lineTo(u + 9 + i * 20, v - 18); x.stroke(); } }
  if (!toy.sideTex) toy.sideTex = texture(c); else { toy.sideTex.dispose(); toy.sideTex.needsUpdate = true; } return toy.sideTex;
}

/* ---------- 本体 ---------- */
export class Toy {
  /* strokes: [[ [x,y],… ],…]（yは上向き） */
  constructor(strokes, opt = {}) {
    this.src = strokes; this.opt = opt; this.color = opt.color || COLORS[0]; this.paint = opt.paint || {}; this.name = opt.name || makeName();
    this.root = new T.Group(); this.pos = new T.Vector3(); this.yaw = 0; this.v = 0; this.y = 0; this.vy = 0; this.pitch = this.vp = this.roll = this.vr = this.sq = this.vs = 0; this.brake = 0; this.t = Math.random() * 9; this.size = opt.size || 3; this.idle = 1; this.birth = 1; this.turn = 0; this.lean = 0;
    this.build(opt.kind, opt.front);
  }
  build(kind, front) {
    this.root.clear(); this.sideTex = null; this.sideCanvas = null; this.u = { bend: { value: 0 }, phase: { value: 0 } };
    let S = this.src, sh = readShape(S); this.kind = kind && kind !== 'auto' ? kind : guessKind(sh);
    if (this.kind === 'car' && !sh.wheels.length) { const w = findWheels(S, true); if (w.length && S.length > w.length) sh = readShape(S, { wheels: w }); }
    if (this.kind !== 'car' && sh.wheels.length) sh = readShape(S, { wheels: [] });
    this.front = front || guessFront(sh, this.kind);
    // 正規化: 長さ1、中心x=0、地面y=0。前が左なら鏡にしてから半回転させる
    const k = 1 / sh.size, cx = (sh.all.x0 + sh.all.x1) / 2, y0 = sh.all.y0, fl = this.front, N = ([x, y]) => [(x - cx) * k * fl, (y - y0) * k], ln = l => { const r = l.map(N); return fl < 0 ? r.reverse() : r; };
    this.sh = sh; this.parts = sh.parts.map(p => ({ ...p, loop: ln(p.loop) })); this.regions = sh.regions.map(r => { const [x, y] = N([r.x, r.y]); return { ...r, x, y, loop: ln(r.loop), a: r.n / (sh.grid.sc / k) ** 2, role: 'main' }; });
    this.limbs = sh.limbs.map(l => l.map(N)); this.wheelsIn = sh.wheels.map(w => { const [x, y] = N([w.x, w.y]); return { x, y, r: w.r * k }; }).sort((a, b) => a.x - b.x);
    const main = this.parts[0], near = (p, l) => { let m = 9; for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); m = Math.min(m, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)); } return m; };
    this.near = near;
    // 体の内側の線だけを側面に描く（輪郭は立体のふちの線になる）
    this.inner = []; if (main) for (const s0 of sh.body) { const s = s0.map(N); let run = []; const fl2 = () => { if (run.length > 2) this.inner.push(run); run = []; }; for (const p of s) { let d = 9, inn = false; for (const q of this.parts) { d = Math.min(d, near(p, q.loop)); inn = inn || pip(p, q.loop); } if (inn && d > .014) run.push(p); else fl2(); } fl2(); }
    this.body = new T.Group(); this.wheels = []; this.lampT = []; this.smile = this.hatch = this.autoGlass = null; this.eyes = [];
    const fat = .009;
    if (this.kind === 'car') this.buildCar(main, fat); else this.buildSoft(main, fat);
    this.root.add(this.body); this.addLogo();
    this.top = Math.max(...(main ? main.loop.map(p => p[1]) : [1]), 0.3);
    this.root.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
  }
  buildCar(main, fat) {
    let wh = this.wheelsIn; const b = main ? bounds([main.loop]) : { x0: -.5, x1: .5, y0: .15, y1: .45, w: 1, h: .3 }; let lift = 0;
    if (!main) { const q = [[-.48, .2], [-.48, .34], [-.2, .36], [-.12, .52], [.16, .52], [.28, .36], [.48, .33], [.48, .2]]; main = { loop: q }; this.parts = [main]; Object.assign(b, bounds([q])); }
    if (!wh.length) { const r = Math.min(.15, b.w * .15); wh = [{ x: b.x0 + b.w * .2, y: r, r }, { x: b.x1 - b.w * .2, y: r, r }]; lift = Math.max(0, r * 1.15 - b.y0); }
    if (wh.length === 1 && wh[0].r < .3) { const a = wh[0], o = Math.abs(a.x - b.x0) > Math.abs(a.x - b.x1) ? b.x0 + b.w * .2 : b.x1 - b.w * .2; wh = [a, { x: o, y: a.r, r: a.r }].sort((p, q) => p.x - q.x); }
    const loop = main.loop, H = b.h, hd = clamp(.2 * b.w + .05 * H, .12, .27), belt = b.y0 + H * .5, hz = y => hd * (1 - .2 * sstep(belt, b.y1, y)); this.hd = hd; this.bb = b;
    // 区画の役割（窓・ライト・飾り）
    let glass = 0; this.regions.forEach((r, i) => { if (!i) return; const big = r.a > .006; if (big && r.y > b.y0 + H * .5) { r.role = 'glass'; glass++; } else if (r.x > b.x1 - b.w * .14 && r.a < .02) r.role = 'head'; else if (r.x < b.x0 + b.w * .12 && r.a < .02) r.role = 'tail'; else if (r.a < .03) r.role = 'deco'; });
    if (!glass && H > .16) { const g = autoWindow(loop, b); if (g) { this.autoGlass = g; this.regions.push({ role: 'glass', loop: g, x: 0, y: belt, a: .02, auto: true }); glass = 1; } }
    if (this.inner.length < 4) this.hatch = [b.x1 - b.w * .2, b.y0 + H * .36];
    const tex = sideTexture(this, loop, b), ink = new Geo(), wall = new Geo(), deco = new Geo(), K = col(INK), n = loop.length, ccw = T.ShapeUtils.area(loop.map(p => new T.Vector2(...p))) > 0, L = ccw ? loop : loop.slice().reverse();
    const faces = T.ShapeUtils.triangulateShape(L.map(p => new T.Vector2(...p)), []), side = new Geo(), white = col('#ffffff');
    for (const s of [1, -1]) for (const f of faces) { const q = (s > 0 ? f : [f[0], f[2], f[1]]).map(i => L[i]), P = q.map(p => [p[0], p[1], s * hz(p[1])]), nn = [0, .25, s * .97]; side.tri(...P, nn, nn, nn, white, ...q.map(this.uvOf)); }
    const nor = i => { const a = L[i], c = L[(i + 1) % n], d = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[1] - a[1]) / d, -(c[0] - a[0]) / d]; }, top = shade(this.color, .012, .02, .06), under = low(this.color, -.16), mainC = col(this.color);
    for (let i = 0; i < n; i++) {
      const a = L[i], c = L[(i + 1) % n], m = nor(i), mp = nor((i + n - 1) % n), mn = nor((i + 1) % n), sm = (u, v) => u[0] * v[0] + u[1] * v[1] > .82 ? [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, 0] : [...u, 0], na = sm(m, mp), nb = sm(m, mn), za = hz(a[1]), zc = hz(c[1]), cc = m[1] > .45 ? col(top) : m[1] < -.5 ? col(under) : mainC;
      wall.tri([...a, za], [...a, -za], [...c, -zc], na, na, nb, cc); wall.tri([...a, za], [...c, -zc], [...c, zc], na, nb, nb, cc);
      if (m[0] * mp[0] + m[1] * mp[1] < .8) sweep(ink, [[...a, za], [...a, 0], [...a, -za]], fat * .8, false, K, 5, .1);
    }
    for (const s of [1, -1]) sweep(ink, L.map(p => [p[0], p[1], s * hz(p[1])]), fat, true, K);
    // 斜め・縦の面で窓の近くにあるものはフロント／リアガラス、後ろの低い平らな面は荷台
    const isGlass = i => { const a = L[i], c = L[(i + 1) % n], m = nor(i), mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]; if (Math.abs(m[0]) < .38 || m[1] < -.1 || mid[1] < belt - H * .02) return false; return this.regions.some(r => r.role === 'glass' && this.near(mid, r.loop) < .11); };
    const isBed = i => { const m = nor(i), a = L[i], c = L[(i + 1) % n], y = (a[1] + c[1]) / 2; return m[1] > .9 && y < b.y1 - H * .28 && y > b.y0 + H * .25 && Math.max(a[0], c[0]) < b.x0 + b.w * .55; };
    const runs = test => { const on = Array.from({ length: n }, (_, i) => test(i)), out = []; let st = on.indexOf(false); if (st < 0) st = 0; for (let k = 1, r = null; k <= n + 1; k++) { const i = (st + k) % n; if (k <= n && on[i]) (r = r || [L[i]]).push(L[(i + 1) % n]); else if (r) { out.push(r); r = null; } } return out; };
    const panel = (run, kind) => { // 面の上に少し浮かせて貼る
      const len = strokeLength(run); if (len < (kind === 'bed' ? .13 : .06)) return; const A = run[0], B = run[run.length - 1], dx = (B[0] - A[0]) / len, dy = (B[1] - A[1]) / len, nn = [dy, -dx], e = .1 * len, off = .006, q = (t, z) => [A[0] + (B[0] - A[0]) * t + nn[0] * off, A[1] + (B[1] - A[1]) * t + nn[1] * off, z], z = hz((A[1] + B[1]) / 2) * .84, t0 = e / len, t1 = 1 - t0;
      const c = canvas(128, 256), x = c.getContext('2d'); if (kind === 'bed') { x.fillStyle = '#2b2930'; x.fillRect(0, 0, 128, 256); x.fillStyle = '#45424d'; for (let i = 0; i < 9; i++) x.fillRect(0, i * 29 + 6, 128, 12); } else glassFill(x, [[0, 0], [128, 0], [128, 256], [0, 256]], p => p, GLASS);
      const g = new Geo(), N3 = [...nn, 0]; g.tri(q(t0, z), q(t0, -z), q(t1, -z), N3, N3, N3, white, [0, 0], [0, 1], [1, 1]); g.tri(q(t0, z), q(t1, -z), q(t1, z), N3, N3, N3, white, [0, 0], [1, 1], [1, 0]);
      this.body.add(new T.Mesh(g.done(), new T.MeshBasicMaterial({ map: texture(c) }))); sweep(ink, [q(t0, z), q(t0, -z), q(t1, -z), q(t1, z)], fat * .72, true, K, 5, .1);
    };
    runs(isGlass).forEach(r => panel(r, 'glass')); runs(isBed).forEach(r => panel(r, 'bed'));
    // ライト・バンパー・車軸
    const xAt = (y, s) => { let m = s > 0 ? -9 : 9; for (let i = 0; i < n; i++) { const a = L[i], c = L[(i + 1) % n]; if ((a[1] - y) * (c[1] - y) <= 0 && a[1] !== c[1]) { const X = a[0] + (c[0] - a[0]) * (y - a[1]) / (c[1] - a[1]); m = s > 0 ? Math.max(m, X) : Math.min(m, X); } } return Math.abs(m) > 5 ? (s > 0 ? b.x1 : b.x0) : m; };
    const ly = b.y0 + Math.min(H * .34, .11), fx = xAt(ly, 1), rx = xAt(ly, -1), cream = col(CREAM), red = col('#d92d22'), lr = clamp(H * .09, .018, .034);
    for (const s of [1, -1]) { for (const [X, C] of [[fx, cream], [rx, red]]) { const M = mat(X, ly, s * hd * .74), e = new T.SphereGeometry(1, 12, 8), sc = new T.Matrix4().makeScale(lr * .75, lr, lr * 1.25); deco.add(e, M.clone().multiply(sc), C); ink.add(e.clone().scale(-1, 1, 1), M.clone().multiply(new T.Matrix4().makeScale(lr * .75 + fat * .9, lr + fat * .9, lr * 1.25 + fat * .9)), K); } const g = glow('#ff2a1a'); g.position.set(rx - .02, ly, s * hd * .74); g.scale.setScalar(.32); this.body.add(g); this.lampT.push(g); }
    for (const X of [b.x1, b.x0]) { const by = b.y0 + .018, xx = xAt(by + .012, X > 0 ? 1 : -1), c = new T.CapsuleGeometry(.017, hd * 1.7, 4, 8).rotateX(Math.PI / 2); deco.add(c, mat(xx, by, 0), cream); ink.add(new T.CapsuleGeometry(.017 + fat * .8, hd * 1.7, 4, 8).rotateX(Math.PI / 2).scale(-1, 1, 1), mat(xx, by, 0), K); }
    const wr = Math.max(...wh.map(w => w.r)), ww = clamp(wr * .8, .07, .17), dk = col('#2a2830'); for (const w of wh) deco.add(box(.03, .03, hd * 2), mat(w.x, w.r + .005, 0), dk), deco.add(box(.045, Math.max(.02, b.y0 + lift - w.r), .05), mat(w.x, (b.y0 + lift + w.r) / 2, hd * .55), dk), deco.add(box(.045, Math.max(.02, b.y0 + lift - w.r), .05), mat(w.x, (b.y0 + lift + w.r) / 2, -hd * .55), dk);
    deco.add(box(b.w * .8, .03, hd * 1.3), mat((b.x0 + b.x1) / 2, b.y0 - .012, 0), dk);
    const ms = new T.Mesh(side.done(), toon({ map: tex }, this.u)), mw = new T.Mesh(wall.done(), toon({ vertexColors: true, side: T.DoubleSide }, this.u)), md = new T.Mesh(deco.done(), toon({ vertexColors: true }, this.u)), mi = new T.Mesh(ink.done(), new T.MeshBasicMaterial({ color: INK }));
    this.sideMesh = ms; this.wallMesh = mw; [ms, mw, md].forEach(m => m.castShadow = true); this.body.add(ms, mw, md, mi); this.addExtraParts(1, hd * .5, fat, ink); this.addLimbs(hd * .3, fat); this.body.userData.lift = lift;
    const zW = hd + ww * .12; wh.forEach((w, i) => { for (const s of [1, -1]) { const steer = new T.Group(), g = makeWheel(w.r, ww, this.color, this.u); steer.add(g); steer.position.set(w.x, w.r * 1.05, s * zW); this.root.add(steer); this.wheels.push({ steer, g, r: w.r, front: i === wh.length - 1 && wh.length > 1, y: w.r * 1.05, s }); } });
    this.radius = .52;
  }
  addExtraParts(from, z, fat) { for (const p of this.parts.slice(from)) { const g = softMesh(p, this, z * .8); this.body.add(...g(fat)); } }
  addLimbs(z, fat) {
    this.limbObj = []; const c = col(this.kind === 'car' ? '#3a3740' : low(this.color, -.13)), main = this.parts[0];
    for (const l0 of this.limbs) {
      let l = l0; if (main && this.near(l[0], main.loop) > this.near(l[l.length - 1], main.loop)) l = l.slice().reverse();
      const o = l[0], q = l.map(p => [p[0] - o[0], p[1] - o[1], 0]), g = new Geo(), k = new Geo(), r = this.kind === 'car' ? .013 : .021; sweep(g, q, r, false, c, 8, .05); sweep(k, q, r + fat, false, col(INK), 8, .05);
      const end = q[q.length - 1]; g.add(new T.SphereGeometry(r * 1.45, 10, 8), mat(...end), c); k.add(new T.SphereGeometry(r * 1.45 + fat, 10, 8), mat(...end), col(INK));
      const grp = new T.Group(), m = new T.Mesh(g.done(), new T.MeshToonMaterial({ vertexColors: true, gradientMap: gradMap() })), h = new T.Mesh(k.done(), new T.MeshBasicMaterial({ color: INK, side: T.BackSide })); m.castShadow = true; grp.add(m, h); grp.position.set(o[0], o[1], 0); this.body.add(grp);
      this.limbObj.push({ grp, down: end[1] < -.03, x: o[0] });
    }
  }
  buildSoft(main, fat) {
    const b = this.bb = main ? bounds([main.loop]) : { x0: -.5, x1: .5, y0: 0, y1: 1, w: 1, h: 1 }; const fish = this.kind === 'fish', plane = this.kind === 'plane';
    // 目: 描かれた小さな丸や点を使う。なければ付ける
    const eyes = []; this.regions.forEach((r, i) => { if (!i) return; const w = r.a, L = strokeLength(r.loop.concat([r.loop[0]])), round = 4 * Math.PI * w / (L * L), edge = main ? this.near([r.x, r.y], main.loop) : 1; if (round > .6 && w < .03 && edge > Math.sqrt(w / Math.PI) * 1.25 && r.y > b.y0 + b.h * .3 && eyes.length < 2) { const rb = bounds([r.loop]); if (rb.w / rb.h < 1.9 && rb.h / rb.w < 1.9) { r.role = 'eye'; eyes.push([r.x, r.y, clamp(Math.sqrt(w / Math.PI) * 1.05, .022, .09)]); return; } } r.role = 'deco'; });
    if (!eyes.length) this.inner = this.inner.filter(s => { const q = bounds([s]); if (eyes.length < 2 && q.w < .05 && q.h < .05 && (q.y0 + q.y1) / 2 > b.y0 + b.h * .4) { eyes.push([(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, .034]); return false; } return true; });
    const drawn = eyes.length; if (!drawn && main) { if (fish || plane) eyes.push([b.x1 - b.w * (fish ? .2 : .16), b.y0 + b.h * .6, plane ? .03 : .04]); else { const y = b.y1 - b.h * (b.h > b.w * 1.3 ? .22 : .36), xs = spanAt(main.loop, y), c = (xs[0] + xs[1]) / 2, g = Math.min(.085, (xs[1] - xs[0]) * .2), r = Math.min(.045, (xs[1] - xs[0]) * .16); eyes.push([c - g, y, r], [c + g, y, r]); } }
    if (main && !fish && !plane && !this.inner.some(s => strokeLength(s) > .05) && eyes.length) { const ex = eyes.reduce((s, e) => s + e[0], 0) / eyes.length; this.smile = [ex, eyes[0][1] - eyes[0][2] * 1.5, eyes[0][2] * .85]; }
    if (main) { sideTexture(this, main.loop, b); this.body.add(...softMesh(main, this, fish ? .13 : plane ? .1 : .2)(fat)); this.addExtraParts(1, .12, fat); }
    this.addLimbs(0, fat);
    if (!main && this.limbObj.length) { const tip = this.limbs.flat().reduce((a, p) => p[1] > a[1] ? p : a); eyes.push([tip[0] - .04, tip[1] - .05, .03], [tip[0] + .04, tip[1] - .05, .03]); }
    const both = fish || plane || eyes.length === 1; for (const [x, y, r] of eyes) for (const s of both ? [1, -1] : [1]) { const z = main ? this.zAt ? this.zAt(x, y) : .1 : .03, g = new T.Group(), K = new T.MeshBasicMaterial({ color: INK }); const w = new T.Mesh(new T.SphereGeometry(r, 16, 12), new T.MeshBasicMaterial({ color: '#ffffff' })), o = new T.Mesh(new T.SphereGeometry(r + fat * .9, 16, 12), new T.MeshBasicMaterial({ color: INK, side: T.BackSide })), p = new T.Mesh(new T.SphereGeometry(r * .62, 12, 10), K), h = new T.Mesh(new T.SphereGeometry(r * .2, 8, 6), new T.MeshBasicMaterial({ color: '#ffffff' })); p.position.set(r * .12, 0, r * .52); h.position.set(r * .3, r * .28, r * 1.05); g.add(w, o, p, h); g.scale.z = .7; g.position.set(x, y, s * (z - r * .05)); if (s < 0) { g.rotation.y = Math.PI; p.position.x *= -1; h.position.x *= -1; } this.body.add(g); this.eyes.push(g); }
    this.flaps = []; if (plane && main) {
      const c = col(low(this.color, -.07)), y = b.y0 + b.h * .45, cx = b.x0 + b.w * .55; for (const s of [1, -1]) { const g = new Geo(), k = new Geo(), W = b.w * .26, D = b.w * .44, q = [[-W / 2, 0], [W / 2, 0], [W * .18, D], [-W * .4, D]], mk = (gg, e, C) => { const P = q.map(([a, d], i) => [a + (i === 0 || i === 3 ? -e : e), s * (d + (i > 1 ? e : -e))]), h = .016 + e; for (const t of [1, -1]) { const V = P.map(p => [p[0], t * h, p[1]]), nn = [0, t, 0], f = (i, j, l) => gg.tri(V[i], V[j], V[l], nn, nn, nn, C); if (t * s > 0) { f(0, 2, 1); f(0, 3, 2); f(0, 1, 2); f(0, 2, 3); } else { f(0, 1, 2); f(0, 2, 3); f(0, 2, 1); f(0, 3, 2); } } for (let i = 0; i < 4; i++) { const a = P[i], e2 = P[(i + 1) % 4], nn = [0, 0, s]; gg.tri([a[0], h, a[1]], [a[0], -h, a[1]], [e2[0], -h, e2[1]], nn, nn, nn, C); gg.tri([a[0], h, a[1]], [e2[0], -h, e2[1]], [e2[0], h, e2[1]], nn, nn, nn, C); } }; mk(g, 0, c); const grp = new T.Group(), m = new T.Mesh(g.done(), new T.MeshToonMaterial({ vertexColors: true, gradientMap: gradMap(), side: T.DoubleSide })); m.castShadow = true; const ring = q.map(([a, d]) => [a, 0, s * d]); sweep(k, ring, .018, true, col(INK), 6, .1); grp.add(m, new T.Mesh(k.done(), new T.MeshBasicMaterial({ color: INK }))); grp.position.set(cx, y, s * .03); this.body.add(grp); this.flaps.push({ grp, s }); }
      const pr = new Geo(); for (const a of [0, Math.PI / 2]) pr.add(box(.012, .22, .03), mat(0, 0, 0, a), col(INK)); pr.add(new T.SphereGeometry(.026, 10, 8), mat(.01, 0, 0), col('#d92d22')); this.prop = new T.Mesh(pr.done(), new T.MeshBasicMaterial({ vertexColors: true })); this.prop.position.set(b.x1 + .018, b.y0 + b.h * .5, 0); this.body.add(this.prop);
    } else this.prop = null;
    this.radius = Math.max(.28, b.w / 2);
  }
  addLogo() {
    const g = this.opt.logo; if (!g || !this.bb) return; const b = this.bb, car = this.kind === 'car', r = g.width / g.height, h = Math.min(b.h * (car ? .3 : .24), b.w * .34 / r), w = h * r, t = texture(g);
    for (const s of [1, -1]) { const x = b.x0 + b.w * .45, y = b.y0 + b.h * (car ? .25 : .25), m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: t, transparent: true })); m.position.set(x, y, s * ((car ? this.hd : this.zAt ? this.zAt(x, y) : .1) + .008)); if (s < 0) m.rotation.y = Math.PI; this.body.add(m); }
  }
  /* 区画を塗りかえる。uv は側面の絵の座標 */
  paintAt(uv, color) {
    const p = this.regions.map((r, i) => ({ i, r })).filter(({ r }) => pip(uv, r.loop.map(this.uvOf))).sort((a, b) => (a.r.n || 0) - (b.r.n || 0))[0];
    if (!p || p.r.role === 'main' && p.i === 0) { this.color = color; this.build(this.kind, this.front); } else { this.paint[p.i] = color; sideTexture(this, this.parts[0].loop, this.bb); }
  }
  setColor(c) { this.color = c; this.build(this.kind, this.front); }
  /* ---- 動き ---- */
  jump(p = 1) { if (this.y < .02) { this.vy = 2.6 * p; this.vs -= 3; return true; } }
  goTo(p) { this.target = p.clone ? p.clone() : p; this.idle = 0; this.stay = 0; }
  update(dt, env) {
    this.t += dt; const k = this.kind, s = this.size;
    if (this.birth < 1) { this.birth = Math.min(1, this.birth + dt / 1.25); this.pose(env); return; }
    let want = 0, aim = null; const soft = k !== 'car', vmax = (k === 'car' ? 1.9 : k === 'plane' ? 1.7 : k === 'fish' ? 1.1 : .95) * s * (env.speed || 1);
    if (env.road && env.road.length > 3 && k === 'car') aim = this.follow(env, s);
    else if (this.target) { aim = this.target; const d = Math.hypot(aim.x - this.pos.x, aim.z - this.pos.z); if (d < s * .42) { this.target = null; aim = null; this.idle = 1.3 + Math.random() * 2; if (k === 'car' && Math.abs(this.v) > s * .5) env.sound?.('brake', this); } }
    else if (!env.still) { this.idle -= dt; if (this.idle < 0 && env.pick) { const p = env.pick(this); if (p) this.target = p; else this.idle = .5; } }
    const v0 = this.v; if (aim) { const d = Math.hypot(aim.x - this.pos.x, aim.z - this.pos.z), a = Math.atan2(-(aim.z - this.pos.z), aim.x - this.pos.x), df = wrap(a - this.yaw), rate = clamp(df * 3.2, -2.6, 2.6) * (soft ? 1 : clamp(Math.abs(this.v) / vmax * 1.7 + .2, 0, 1)); this.yaw += rate * dt; this.turn = lerp(this.turn, rate, 1 - Math.exp(-dt * 8)); want = vmax * (Math.abs(df) > 1 ? .35 : 1) * (this.onRoad ? 1 : clamp(d / (s * .8), .35, 1)); } else this.turn *= Math.exp(-dt * 8);
    const acc = want > this.v ? 2.6 : 5.2; this.v += clamp(want - this.v, -acc * s * dt, acc * s * dt); this.pos.x += Math.cos(this.yaw) * this.v * dt; this.pos.z -= Math.sin(this.yaw) * this.v * dt;
    const a = (this.v - v0) / dt / s; this.brake = lerp(this.brake, k === 'car' && (a < -1.2 || (!aim && this.v > .02 * s)) ? 1 : 0, 1 - Math.exp(-dt * (a < -1.2 ? 22 : 5)));
    // ばね（沈みこみ・傾き・つぶれ）
    const spring = (x, v, k1, c) => v + (-k1 * x - c * v) * dt, sp = Math.abs(this.v) / vmax; this.vp += a * .32 * dt * 9 * (soft ? .4 : 1); this.vp = spring(this.pitch, this.vp, 120, 9); this.pitch += this.vp * dt; this.vr += -this.turn * sp * (soft ? .2 : .55) * dt * 9; this.vr = spring(this.roll, this.vr, 110, 9); this.roll += this.vr * dt;
    if (!soft) this.vs += (Math.sin(this.t * 31) + Math.sin(this.t * 47.3)) * sp * .55 * dt * 9; this.vs = spring(this.sq, this.vs, 190, 11); this.sq = clamp(this.sq + this.vs * dt, -.3, .3);
    if (this.y > 0 || this.vy > 0) { this.vy -= 9.5 * dt; this.y += this.vy * dt; if (this.y <= 0) { const hit = -this.vy; this.y = 0; this.vy = hit > 1.1 ? hit * .32 : 0; this.vs -= hit * .9; if (hit > .8) env.sound?.('land', this); } }
    if (k === 'pet' && this.v > s * .1 && this.y <= 0 && !this.limbObj.some(l => l.down)) { this.vy = .95; this.vs += .7; }
    for (const o of env.toys || []) if (o !== this && o.birth >= 1) { const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d = Math.hypot(dx, dz) || .01, m = (this.radius * s + o.radius * o.size) * .78; if (d < m && !this.onRoad) { const q = (m - d) * .5; this.pos.x += dx / d * q; this.pos.z += dz / d * q; if (this.v > s * .5 && o.y <= 0) { o.jump(.5); env.sound?.('boing', o); this.v *= .5; } } }
    this.pose(env, dt);
  }
  follow(env, s) { // 描いた道をたどる
    const r = env.road, n = r.length; if (this.ri == null || this.road !== r) { this.road = r; let m = 1e9; r.forEach((p, i) => { const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z); if (d < m) { m = d; this.ri = i; } }); this.onRoad = false; this.rd = 1; if (!env.roadClosed && this.ri > n * .6) this.rd = -1; }
    let p = r[this.ri]; const need = s * .38; for (let g = 0; g < 12 && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < need; g++) { this.onRoad = true; let j = this.ri + this.rd; if (env.roadClosed) j = (j + n) % n; else if (j < 0 || j >= n) { this.rd *= -1; env.sound?.('brake', this); this.brake = 1; this.v *= .3; j = this.ri + this.rd; } this.ri = j; p = r[j]; } return p;
  }
  pose(env, dt = .016) {
    const s = this.size, k = this.kind, r = this.root, b = this.body; r.position.copy(this.pos); let yaw = this.yaw, hover = 0;
    const face = env.faceYaw || 0;
    if (k === 'pet') { const fr = this.front > 0 ? face : face + Math.PI, d = wrap(this.yaw - fr); this.lean = lerp(this.lean, clamp(Math.sin(d) * .55, -.55, .55), 1 - Math.exp(-dt * 6)); yaw = fr + this.lean; }
    if (k === 'plane') hover = .62 + Math.sin(this.t * 1.6) * .05; if (k === 'fish') hover = .26 + Math.sin(this.t * 1.9) * .06;
    const sp = Math.abs(this.v) / s, e = this.birth; b.position.set(0, (b.userData.lift || 0) + this.sq * (k === 'car' ? .22 : 0) - (k === 'car' ? .005 : 0), 0); b.rotation.set(0, 0, 0); b.scale.set(1, 1, 1);
    if (k === 'car') { b.rotation.z = this.pitch * .5; b.rotation.x = this.roll * .5; for (const w of this.wheels) { if (dt && e >= 1) w.g.rotation.z -= this.v / s * dt / w.r; w.steer.rotation.y = w.front ? clamp(this.turn * .22, -.5, .5) : 0; w.steer.position.y = w.y + (this.y > 0 ? -.02 : 0); } }
    else { const q = this.sq; b.scale.set(1 - q * .35, 1 + q * .7, 1 - q * .35); if (k === 'pet') { b.rotation.z = Math.sin(this.t * 9) * Math.min(.1, sp * .12); this.u.bend.value = .05 * Math.min(1, sp); this.u.phase.value = this.t * 8; } if (k === 'fish') { this.u.bend.value = .11 + Math.min(.12, sp * .14); this.u.phase.value = this.t * (5 + sp * 5); b.rotation.x = this.roll; b.rotation.y = Math.sin(this.t * 5) * .06; } if (k === 'plane') { b.rotation.x = clamp(-this.turn * .28, -.6, .6); b.rotation.z = Math.sin(this.t * 1.6) * .05 - this.pitch * .5; for (const f of this.flaps || []) f.grp.rotation.x = -f.s * (.1 + Math.sin(this.t * 3) * .03); if (this.prop) this.prop.rotation.x += dt * 34; } for (const l of this.limbObj || []) l.grp.rotation.z = l.down ? Math.sin(this.t * 11 + (l.x > 0 ? Math.PI : 0)) * Math.min(.6, .05 + sp * .7) : Math.sin(this.t * 4 + l.x * 9) * .14; const bl = (this.t % 3.7) < .12 ? .12 : 1; for (const g of this.eyes) g.scale.y = bl; }
    for (const g of this.lampT) { g.material.opacity = this.brake * (.75 + .25 * Math.sin(this.t * 40)); g.visible = this.brake > .03; }
    r.scale.setScalar(s); r.rotation.set(0, yaw, 0); r.position.y = (this.y * .32 + hover * (e < 1 ? sstep(.35, 1, e) : 1)) * s;
    if (e < 1) this.birthPose(e, env, s, yaw);
    this.viewYaw = yaw;
  }
  /* 誕生: 机の線にぴったり重なる平らな絵 → タイヤがぽんっと膨らむ → 体が立体になって跳ねる */
  birthPose(e, env, s, yaw) {
    const r = this.root, el = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t === 0 ? 0 : t === 1 ? 1 : 1 - Math.pow(2, -9 * t) * Math.cos(t * 9.5); }, tilt = (env.tilt || .7) * (1 - sstep(.32, .6, e)), flat = .02, wz = Math.max(flat, el(.02, .5, e)), bz = Math.max(flat, el(.34, .85, e)), car = this.kind === 'car', f0 = (env.faceYaw || 0) + (this.front < 0 ? Math.PI : 0);
    r.rotation.order = 'YXZ'; const show = this.kind === 'pet' ? 0 : -.5 * sstep(.4, .95, e) * this.front; this.yaw = f0 + show; r.rotation.set((this.front < 0 ? 1 : -1) * tilt, this.kind === 'pet' ? yaw : this.yaw, 0);
    this.body.scale.z = car ? bz : Math.max(flat, el(.1, .7, e)); for (const w of this.wheels) { w.steer.scale.set(1, 1, wz); w.steer.position.z = w.s * (this.hd + .01) * (this.hd ? lerp(.02, 1, clamp(bz, 0, 1.2)) : 1); const q = 1 + .22 * Math.sin(clamp((e - .02) / .3, 0, 1) * Math.PI); w.g.scale.set(q, q, 1); }
    const h = sstep(.36, .56, e) * (1 - sstep(.62, .84, e)); r.position.y += h * .2 * s; const sq = Math.sin(clamp((e - .82) / .18, 0, 1) * Math.PI * 2) * (1 - e) * 2; this.body.scale.y = 1 - sq * .3; if (car) this.body.position.y += -.05 * Math.sin(clamp((e - .82) / .18, 0, 1) * Math.PI); this.lines = e < .34;
  }
  toJSON() { const q = v => Math.round(v), b = bounds(this.src), k = 900 / Math.max(b.w, b.h, 1e-6); return { v: 1, k: this.kind, f: this.front, c: this.color, n: this.name, p: Object.keys(this.paint).length ? this.paint : undefined, s: this.src.map(s => { const o = []; let a = 0, c = 0; simplify(s, 1.6 / k).forEach(([x, y]) => { const X = q((x - b.x0) * k), Y = q((y - b.y0) * k); o.push(X - a, Y - c); a = X; c = Y; }); return o; }) }; }
  static fromJSON(j, opt = {}) { const S = j.s.map(o => { const p = []; let a = 0, b = 0; for (let i = 0; i < o.length; i += 2) { a += o[i]; b += o[i + 1]; p.push([a, b]); } return p; }); return new Toy(S, { kind: j.k, front: j.f, color: j.c, name: j.n, paint: j.p ? { ...j.p } : {}, ...opt }); }
  dispose() { this.root.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose?.(); o.material.dispose(); } }); wheelTex = {}; }
}
function simplify(s, e) { if (s.length < 3) return s; const f = (p) => { let m = 0, k = 0; const a = p[0], b = p[p.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let i = 1; i < p.length - 1; i++) { const d = L < 1e-9 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / L; if (d > m) { m = d; k = i; } } return m > e ? f(p.slice(0, k + 1)).slice(0, -1).concat(f(p.slice(k))) : [a, b]; }; return f(s); }
function pip(pt, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function spanAt(loop, y) { const xs = []; for (let i = 0; i < loop.length; i++) { const a = loop[i], b = loop[(i + 1) % loop.length]; if ((a[1] - y) * (b[1] - y) < 0) xs.push(a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])); } return xs.length ? [Math.min(...xs), Math.max(...xs)] : [-.2, .2]; }
/* 窓が描かれていない車に、屋根の形に沿った窓を足す */
function autoWindow(loop, b) {
  const y1 = b.y1 - Math.max(.035, b.h * .12), y0 = Math.min(y1 - .05, b.y0 + b.h * .56); if (y1 - y0 < .05) return null; const A = [], B = [];
  for (let i = 0; i <= 5; i++) { const y = lerp(y0, y1, i / 5), [l, r] = spanAt(loop, y), top = spanAt(loop, y1), m = .05; if (top[1] - top[0] < .14) return null; const L = Math.max(l + m, top[0] + m * .6 - (y1 - y) * .5), R = Math.min(r - m, top[1] - m * .6 + (y1 - y) * .9); if (R - L < .06) return null; A.push([L, y]); B.push([R, y]); } return A.concat(B.reverse());
}
/* ふっくらした体。輪郭の内側ほど厚くなる */
function softMesh(part, toy, maxZ) {
  const g = toy.sh.grid, { W, H, sc } = g, step = 3, d = distanceField(part.mask, W, H), f = new Float32Array(W * H), k = 1 / toy.sh.size, cx = (toy.sh.all.x0 + toy.sh.all.x1) / 2, y0 = toy.sh.all.y0, fl = toy.front;
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { let s = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) s += part.mask[(y + v) * W + x + u]; f[y * W + x] = s / 25 - .5; }
  let mx = 0; for (const v of d) if (v < 1e5 && v > mx) mx = v; const D = mx * .95, Z = Math.min(maxZ, D / sc * k * .95); // k/sc: マス→ローカル
  const loc = (x, y) => [(g.ux(x) - cx) * k * fl, (g.uy(y) - y0) * k], zOf = v => Z * Math.sqrt(Math.max(0, 1 - (1 - Math.min(v, D) / D) ** 2));
  const nx = Math.floor((W - 1) / step), ny = Math.floor((H - 1) / step), P = [], UV = [], I = [], idx = new Map();
  const vert = (key, x, y, z) => { let i = idx.get(key); if (i == null) { i = P.length / 3; const l = loc(x, y); P.push(l[0], l[1], z); UV.push(...toy.uvOf(l)); idx.set(key, i); } return i; }, at = (i, j) => f[Math.min(H - 1, j * step) * W + Math.min(W - 1, i * step)];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], v = c.map(p => at(...p)); if (v.every(a => a <= 0)) continue;
    for (const s of [1, -1]) { const poly = []; for (let q = 0; q < 4; q++) { const a = c[q], b = c[(q + 1) % 4], va = v[q], vb = v[(q + 1) % 4]; if (va > 0) poly.push(vert(s + ':' + a, a[0] * step, a[1] * step, s * Math.max(.002, zOf(d[a[1] * step * W + a[0] * step])))); if ((va > 0) !== (vb > 0)) { const t = va / (va - vb), e = a[0] < b[0] || a[1] < b[1] ? a + '|' + b : b + '|' + a; poly.push(vert('e' + e, (a[0] + (b[0] - a[0]) * t) * step, (a[1] + (b[1] - a[1]) * t) * step, 0)); } }
      for (let q = 1; q + 1 < poly.length; q++) s * fl > 0 ? I.push(poly[0], poly[q], poly[q + 1]) : I.push(poly[0], poly[q + 1], poly[q]); } }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new T.Float32BufferAttribute(UV, 2)); geo.setIndex(I); geo.computeVertexNormals();
  const zAt = (x, y) => { const X = Math.round(g.gx(x * fl / k + cx)), Y = Math.round(g.gy(y / k + y0)); return X > 0 && Y > 0 && X < W && Y < H ? zOf(d[Y * W + X]) : .02; }; if (!toy.zAt || part === toy.parts[0]) toy.zAt = zAt;
  return fat => { const m = new T.Mesh(geo, toon({ map: toy.sideTex }, toy.u)), o = new T.Mesh(geo, hull(toy.u, fat * 1.15)); m.castShadow = true; if (part === toy.parts[0]) toy.sideMesh = m; toy.solid = toy.solid || []; return [m, o]; };
}
let glowTex; export function glow(color) { if (!glowTex) { const c = canvas(64, 64), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); glowTex = new T.CanvasTexture(c); } return new T.Sprite(new T.SpriteMaterial({ map: glowTex, color, blending: T.AdditiveBlending, transparent: true, depthWrite: false })); }
const A = ['かっとび', 'ぴかぴか', 'もくもく', 'びゅんびゅん', 'ころころ', 'にこにこ', 'どすこい', 'ふわふわ', 'きらきら', 'ぐんぐん', 'わくわく', 'ぽかぽか'], B = ['号', '丸', 'くん', 'ちゃん', 'まる', 'ボーイ', 'スター'];
export function makeName() { return A[Math.random() * A.length | 0] + B[Math.random() * B.length | 0]; }
