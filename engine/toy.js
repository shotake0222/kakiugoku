/* カキウゴク おもちゃ工場
   線画（shape.jsの読み取り結果）から、影のつく立体のおもちゃを組み立てて動かす。
   ローカル座標: x=前 / y=上 / z=横。線画の長いほうの辺が長さ1になる。 */
import * as T from '/vendor/three.js';
import { readShape, guessKind, guessFront, findWheels, bounds, distanceField, strokeLength, simplifyLoop } from './shape.js';

export const INK = '#17130f';
export const COLORS = ['#ffbf1f', '#ef4a35', '#2f9fe0', '#3fb55d', '#f27fb0', '#8d62d9', '#ff8a2a', '#f4f0e6'];
const CREAM = '#fff6dc';
/* 種類ごとの性格。v=速さ z=厚み hover=浮く高さ front=正面をこちらに向ける still=動き回らない */
export const KIND = {
  pet: { n: 'いきもの', v: .95, z: .2, front: 1 }, dino: { n: 'きょうりゅう', v: .75, z: .16 }, butterfly: { n: 'ちょうちょ', v: 1, z: .03, hover: .5, front: 1 }, bird: { n: 'とり', v: 1.45, z: .17, hover: .6 }, fish: { n: 'さかな', v: 1.1, z: .13, hover: .26 }, doll: { n: 'にんぎょう', v: .8, z: .13, front: 1 }, ghost: { n: 'おばけ', v: .8, z: .18, hover: .26, front: 1 }, flower: { n: 'おはな', v: 0, z: .1, front: 1, still: 1 }, house: { n: 'おうち', v: 0, z: .2, still: 1 }, rocket: { n: 'ロケット', v: 1.35, z: .17, front: 1 }, car: { n: 'のりもの', v: 1.9, z: .2 }, plane: { n: 'ひこうき', v: 1.7, z: .1, hover: .62 }
};
export const DECO = { crown: 'かんむり', ribbon: 'リボン', hat: 'ぼうし', glasses: 'めがね', wings: 'はね', horn: 'つの' };
export const PATTERN = { plain: 'むじ', dots: 'みずたま', stripe: 'しましま', rainbow: 'にじいろ', star: 'ほし', heart: 'ハート' };
export const col = c => new T.Color(c);
const shade = (c, h, s, l) => { const o = col(c).offsetHSL(h, s, l); return '#' + o.getHexString(); };
const low = (c, l = -.09) => { const h = {}; col(c).getHSL(h); return shade(c, h.h > .06 && h.h < .2 ? -.035 : 0, .05, l); }; // 下側の濃い色
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

let gradient;
export function gradMap() { if (!gradient) { gradient = new T.DataTexture(new Uint8Array([165, 165, 165, 255, 222, 222, 222, 255, 255, 255, 255, 255, 255, 255, 255, 255]), 4, 1, T.RGBAFormat); gradient.minFilter = gradient.magFilter = T.NearestFilter; gradient.needsUpdate = true; } return gradient; }
function bendable(m, u) { // 魚や生き物の体をくねらせる
  m.onBeforeCompile = s => {
    s.uniforms.uBend = u.bend; s.uniforms.uPhase = u.phase; s.uniforms.uFold = u.fold; s.uniforms.uWave = u.wave; s.uniforms.uFat = { value: m.userData.fat || 0 };
    s.vertexShader = 'uniform float uBend,uPhase,uFat,uFold,uWave;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed += normalize(normal)*uFat; float kk=(0.5-transformed.x); transformed.z += uBend*kk*kk*sin(uPhase - kk*3.2); float lw=max(0.,.55-transformed.y); transformed.z += uWave*lw*sin(uPhase+transformed.x*11.); transformed.x += uWave*.5*lw*sin(uPhase*.8+transformed.y*9.); float ax=abs(transformed.x); transformed.z += ax*sin(uFold); transformed.x *= cos(uFold);`);
  };
  m.customProgramCacheKey = () => 'bend' + (m.userData.fat || 0); return m;
}
const toon = (o, u) => bendable(new T.MeshToonMaterial({ gradientMap: gradMap(), ...o }), u);
function hull(u, fat) { const m = new T.MeshBasicMaterial({ color: INK, side: T.BackSide }); m.userData.fat = fat; return bendable(m, u); }

/* 頂点をためて1つのジオメトリにする */
export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; }
  tri(a, b, c, na, nb, nc, color, uva, uvb, uvc) { this.p.push(...a, ...b, ...c); this.n.push(...na, ...nb, ...nc); const k = color; for (let i = 0; i < 3; i++) this.c.push(k.r, k.g, k.b); this.uv.push(...(uva || [0, 0]), ...(uvb || [0, 0]), ...(uvc || [0, 0])); }
  add(geo, matrix, color) { const g = geo.index ? geo.toNonIndexed() : geo; const P = g.attributes.position, N = g.attributes.normal, v = new T.Vector3(), nm = matrix ? new T.Matrix4().copy(matrix).setPosition(0, 0, 0) : null; for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i); if (matrix) v.applyMatrix4(matrix); this.p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i); if (nm) v.applyMatrix4(nm).normalize(); this.n.push(v.x, v.y, v.z); this.c.push(color.r, color.g, color.b); this.uv.push(0, 0); } return this; }
  done() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2)); return g; }
}
/* 手描きのインク線のような、太さにむらのある管 */
export function sweep(geo, pts, rad, closed, color, seg = 6, vary = 0.22) {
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

/* 薄い羽・翼の板。q=[前後, 外向き] の点 */
function plate(q, s, color) {
  const g = new Geo(), c = col(color), F = T.ShapeUtils.triangulateShape(q.map(p => new T.Vector2(...p)), []), h = .012; for (const t of [1, -1]) for (const f of F) { const V = f.map(i => [q[i][0], t * h, s * q[i][1]]), n = [0, t, 0]; g.tri(V[0], V[1], V[2], n, n, n, c); g.tri(V[0], V[2], V[1], n, n, n, c); }
  const k = new Geo(); sweep(k, q.map(([a, d]) => [a, 0, s * d]), .015, true, col(INK), 6, .1); const grp = new T.Group(), m = new T.Mesh(g.done(), new T.MeshToonMaterial({ vertexColors: true, gradientMap: gradMap() })); m.castShadow = true; grp.add(m, new T.Mesh(k.done(), new T.MeshBasicMaterial({ color: INK }))); return grp;
}
function drawPattern(x, W, H, p, main) {
  if (!p || p === 'plain') return; const S = Math.min(W, H) / 5.2, pale = col(main).getHSL({}).l > .8, c = pale ? 'rgba(242,127,176,.75)' : 'rgba(255,255,255,.62)'; x.save();
  if (p === 'rainbow') { const C = ['#ef4a35', '#ff8a2a', '#ffcf33', '#3fb55d', '#2f9fe0', '#8d62d9']; C.forEach((k, i) => { x.fillStyle = k; x.beginPath(); const y = H * i / 6, w = H / 6 + 2; x.moveTo(0, y + 14); x.bezierCurveTo(W * .3, y - 16, W * .7, y + 34, W, y); x.lineTo(W, y + w + 30); x.lineTo(0, y + w + 30); x.fill(); }); x.restore(); return; }
  x.fillStyle = c; if (p === 'stripe') { for (let i = -6; i < W / S + 6; i += 1.5) { x.beginPath(); x.moveTo(i * S, H); x.lineTo(i * S + S * .7, H); x.lineTo(i * S + S * .7 + H * .35, 0); x.lineTo(i * S + H * .35, 0); x.fill(); } x.restore(); return; }
  let n = 0; for (let j = 0; j < H / S + 1; j++) for (let i = 0; i < W / S + 1; i++) { const u = (i + (j % 2) * .5) * S * 1.15, v = (j + .4) * S, r = S * .26; n++; x.beginPath(); if (p === 'dots') x.arc(u, v, r, 0, 7); else if (p === 'star') for (let k = 0; k < 10; k++) { const a = k / 10 * 2 * Math.PI - Math.PI / 2, q = k % 2 ? r * .5 : r * 1.25; x.lineTo(u + Math.cos(a) * q, v + Math.sin(a) * q); } else { const s = r * 1.1; x.moveTo(u, v + s); x.bezierCurveTo(u - s * 2, v - s * .2, u - s * .9, v - s * 1.4, u, v - s * .45); x.bezierCurveTo(u + s * .9, v - s * 1.4, u + s * 2, v - s * .2, u, v + s); } x.fill(); } x.restore();
}

/* ---------- 側面の絵 ---------- */
function sideTexture(toy, loop, b) {
  const W = Math.round(Math.min(1024, 1400 * b.w / b.h)), k = W / (b.w * 1.04), H = Math.round(Math.max(64, b.h * 1.04 * k)), ox = b.x0 - b.w * .02, oy = b.y0 - b.h * .02, c = toy.sideCanvas || canvas(W, H), x = c.getContext('2d'); toy.sideCanvas = c; c.width = W; c.height = H;
  const f = ([X, Y]) => [(X - ox) * k, H - (Y - oy) * k], car = toy.kind === 'car', main = toy.color, lw = Math.max(5, .0115 * k);
  toy.uvOf = ([X, Y]) => [(X - ox) * k / W, (Y - oy) * k / H];
  x.fillStyle = main; x.fillRect(0, 0, W, H); drawPattern(x, W, H, toy.pattern, main);
  if (car) { const yy = H * .74; x.fillStyle = low(main); x.beginPath(); x.moveTo(0, yy + 16); x.bezierCurveTo(W * .3, yy - 8, W * .6, yy + 26, W, yy); x.lineTo(W, H); x.lineTo(0, H); x.fill(); x.fillStyle = 'rgba(255,255,255,.55)'; for (const [a, e, y] of [[.08, .2, -14], [.58, .74, -10], [.77, .8, -9]]) x.fillRect(W * a, yy + y, W * (e - a), 6); }
  else { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,.22)'); g.addColorStop(.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(90,20,60,.14)'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  if (toy.kind === 'house') { x.strokeStyle = 'rgba(23,19,15,.2)'; x.lineWidth = 5; x.lineCap = 'round'; let q = 7; for (let i = 0; i < 16; i++) { q = q * 73 % 101; const u = W * (q / 101), v = H * (.35 + .6 * ((q * 37 % 101) / 101)); x.beginPath(); x.moveTo(u, v); x.lineTo(u + 46, v); x.moveTo(u + 22, v + 20); x.lineTo(u + 70, v + 20); x.stroke(); } }
  const fillOf = (r, i) => { const t = toy.paint[i] || r.role; return t === 'main' ? null : t === 'glass' || t === '#glass' ? GLASS : t === 'head' ? CREAM : t === 'tail' ? '#d93125' : t === 'eye' ? '#fff' : t === 'door' ? '#a8683a' : t[0] === '#' ? t : car ? CREAM : shade(main, 0, .05, .13); };
  { // 線の下や縁まで、となりの区画の色でうめる
    const g = toy.sh.grid, cm = new Map(); toy.regions.forEach((r, i) => { const c = fillOf(r, i); if (c && r.id) { const k2 = col(c); cm.set(r.id, [k2.clone().convertLinearToSRGB()]); } }); if (cm.size) { const bc = canvas(g.W, g.H), bx = bc.getContext('2d'), im = bx.createImageData(g.W, g.H), nm = toy.sh.nearMap; for (let i = 0; i < nm.length; i++) { const c = cm.get(nm[i]); if (c) { im.data[i * 4] = c[0].r * 255; im.data[i * 4 + 1] = c[0].g * 255; im.data[i * 4 + 2] = c[0].b * 255; im.data[i * 4 + 3] = 255; } } bx.putImageData(im, 0, 0); const P = (u, v) => f(toy.N([g.ux(u), g.uy(v)])), p0 = P(0, 0), p1 = P(1, 0), p2 = P(0, 1); x.save(); x.setTransform(p1[0] - p0[0], p1[1] - p0[1], p2[0] - p0[0], p2[1] - p0[1], p0[0], p0[1]); x.drawImage(bc, -.5, -.5); x.restore(); }
  }
  const R = toy.regions, accents = car ? [CREAM] : [shade(main, 0, .05, .13), CREAM, low(main, -.1)];
  R.forEach((r, i) => { const t = toy.paint[i] || r.role, c = fillOf(r, i); if (!c) return; if (c === GLASS) glassFill(x, r.loop, f, GLASS); else { path(x, r.loop, f); x.fillStyle = c; x.fill(); if (t === 'head') { x.save(); x.clip(); x.fillStyle = 'rgba(255,190,80,.5)'; x.fillRect(0, f([0, r.y])[1], W, H); x.restore(); } } });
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
    this.src = strokes; this.opt = opt; this.color = opt.color || COLORS[0]; this.paint = {}; this.spots = (opt.spots || []).map(q => q.slice()); this.deco = (opt.deco || []).slice(); this.pattern = opt.pattern || 'plain'; this.name = opt.name || '';
    this.root = new T.Group(); this.pos = new T.Vector3(); this.yaw = 0; this.v = 0; this.y = 0; this.vy = 0; this.pitch = this.vp = this.roll = this.vr = this.sq = this.vs = 0; this.brake = 0; this.t = Math.random() * 9; this.size = opt.size || 3; this.idle = 1; this.birth = 1; this.turn = 0; this.lean = 0;
    this.build(opt.kind, opt.front); if (!this.name) this.name = makeName(this.kind);
  }
  build(kind, front) {
    this.root.clear(); this.sideTex = null; this.sideCanvas = null; this.u = { bend: { value: 0 }, phase: { value: 0 }, fold: { value: 0 }, wave: { value: 0 } };
    let S = this.src, sh = readShape(S); this.kind = kind && kind !== 'auto' ? kind : guessKind(sh);
    if (this.kind === 'car' && !sh.wheels.length) { const w = findWheels(S, true); if (w.length && S.length > w.length) sh = readShape(S, { wheels: w }); }
    if (this.kind !== 'car' && sh.wheels.length) sh = readShape(S, { wheels: [] });
    this.front = front || guessFront(sh, this.kind);
    // 正規化: 長さ1、中心x=0、地面y=0。前が左なら鏡にしてから半回転させる
    const k = 1 / sh.size, cx = (sh.all.x0 + sh.all.x1) / 2, y0 = sh.all.y0, fl = this.front, N = ([x, y]) => [(x - cx) * k * fl, (y - y0) * k], ln = l => { const r = l.map(N); return fl < 0 ? r.reverse() : r; };
    this.sh = sh; this.parts = sh.parts.map(p => ({ ...p, loop: ln(p.loop) })); this.regions = sh.regions.map(r => { const [x, y] = N([r.x, r.y]); return { ...r, x, y, loop: ln(r.loop), a: r.n / (sh.grid.sc / k) ** 2, role: 'main' }; });
    this.paint = {}; for (const [u, v, c] of this.spots) { const p = N([sh.all.x0 + u * sh.all.w, sh.all.y0 + v * sh.all.h]), h = this.regions.map((g, i) => ({ i, g })).filter(o => pip(p, o.g.loop)).sort((a, b) => a.g.a - b.g.a)[0]; if (h) this.paint[h.i] = c; } this.N = N;
    this.limbs = sh.limbs.map(l => l.map(N)); this.wheelsIn = sh.wheels.map(w => { const [x, y] = N([w.x, w.y]); return { x, y, r: w.r * k }; }).sort((a, b) => a.x - b.x);
    const main = this.parts[0], near = (p, l) => { let m = 9; for (let i = 0; i < l.length; i++) { const a = l[i], b = l[(i + 1) % l.length], dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); m = Math.min(m, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)); } return m; };
    this.near = near;
    // 体の内側の線だけを側面に描く（輪郭は立体のふちの線になる）
    this.inner = []; if (main) for (const s0 of sh.body) { const s = s0.map(N); let run = []; const fl2 = () => { if (run.length > 2) this.inner.push(run); run = []; }; for (const p of s) { let d = 9, inn = false; for (const q of this.parts) { d = Math.min(d, near(p, q.loop)); inn = inn || pip(p, q.loop); } if (inn && d > .014) run.push(p); else fl2(); } fl2(); }
    this.body = new T.Group(); this.wheels = []; this.lampT = []; this.smile = this.hatch = this.autoGlass = null; this.eyes = [];
    const fat = .009;
    this.cfg = KIND[this.kind] || KIND.pet; this.flaps = []; this.limbObj = []; this.prop = null; this.winGlow = []; this.flame = null; this.hd = 0; this.zAt = null;
    if (this.kind === 'car' || this.kind === 'house') this.buildCar(main, fat); else this.buildSoft(main, fat);
    this.root.add(this.body); this.addLogo(); this.addDeco();
    this.top = Math.max(...(main ? main.loop.map(p => p[1]) : [1]), 0.3);
    this.root.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
  }
  buildCar(main, fat) {
    const house = this.kind === 'house'; let wh = house ? [] : this.wheelsIn; const b = main ? bounds([main.loop]) : { x0: -.5, x1: .5, y0: .15, y1: .45, w: 1, h: .3 }; let lift = 0;
    if (!main) { const q = [[-.48, .2], [-.48, .34], [-.2, .36], [-.12, .52], [.16, .52], [.28, .36], [.48, .33], [.48, .2]]; main = { loop: q }; this.parts = [main]; Object.assign(b, bounds([q])); }
    if (!wh.length && !house) { const r = Math.min(.15, b.w * .15); wh = [{ x: b.x0 + b.w * .2, y: r, r }, { x: b.x1 - b.w * .2, y: r, r }]; lift = Math.max(0, r * 1.15 - b.y0); }
    if (wh.length === 1 && wh[0].r < .3) { const a = wh[0], o = Math.abs(a.x - b.x0) > Math.abs(a.x - b.x1) ? b.x0 + b.w * .2 : b.x1 - b.w * .2; wh = [a, { x: o, y: a.r, r: a.r }].sort((p, q) => p.x - q.x); }
    const loop = main.loop, H = b.h, hd = house ? clamp(.24 * b.w, .14, .26) : clamp(.2 * b.w + .05 * H, .12, .27), belt = b.y0 + H * .5, hz = y => hd * (1 - (house ? 0 : .2) * sstep(belt, b.y1, y)); this.hd = hd; this.bb = b;
    // 区画の役割（窓・ライト・飾り）
    let glass = 0; if (house) this.regions.forEach((r, i) => { if (i) r.role = Math.min(...r.loop.map(p => p[1])) < b.y0 + H * .07 ? 'door' : r.a < .035 ? 'glass' : r.y > b.y0 + H * .55 ? '#ef4a35' : 'main'; }); else this.regions.forEach((r, i) => { if (!i) return; const big = r.a > .006; if (big && r.y > b.y0 + H * .5) { r.role = 'glass'; glass++; } else if (r.x > b.x1 - b.w * .14 && r.a < .02) r.role = 'head'; else if (r.x < b.x0 + b.w * .12 && r.a < .02) r.role = 'tail'; else if (r.a < .03) r.role = 'deco'; });
    if (!glass && !house && H > .16) { const g = autoWindow(loop, b); if (g) { this.autoGlass = g; this.regions.push({ role: 'glass', loop: g, x: 0, y: belt, a: .02, auto: true }); glass = 1; } }
    if (this.inner.length < 4 && !house) this.hatch = [b.x1 - b.w * .2, b.y0 + H * .36];
    const tex = sideTexture(this, loop, b), ink = new Geo(), wall = new Geo(), deco = new Geo(), K = col(INK), n = loop.length, ccw = T.ShapeUtils.area(loop.map(p => new T.Vector2(...p))) > 0, L = ccw ? loop : loop.slice().reverse();
    const faces = T.ShapeUtils.triangulateShape(L.map(p => new T.Vector2(...p)), []), side = new Geo(), white = col('#ffffff');
    for (const s of [1, -1]) for (const f of faces) { const q = (s > 0 ? f : [f[0], f[2], f[1]]).map(i => L[i]), P = q.map(p => [p[0], p[1], s * hz(p[1])]), nn = [0, .25, s * .97]; side.tri(...P, nn, nn, nn, white, ...q.map(this.uvOf)); }
    const nor = i => { const a = L[i], c = L[(i + 1) % n], d = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[1] - a[1]) / d, -(c[0] - a[0]) / d]; }, edge = mid => { let m = 9, k = -1; this.regions.forEach((g, i) => { const d = this.near(mid, g.loop); if (d < m) { m = d; k = i; } }); const c = k < 0 ? null : this.paint[k] || (this.regions[k].role[0] === '#' ? this.regions[k].role : null); return c && c !== '#glass' ? c : null; }, top = shade(this.color, .012, .02, .06), under = low(this.color, -.16), mainC = col(this.color);
    for (let i = 0; i < n; i++) {
      const a = L[i], c = L[(i + 1) % n], m = nor(i), mp = nor((i + n - 1) % n), mn = nor((i + 1) % n), sm = (u, v) => u[0] * v[0] + u[1] * v[1] > .82 ? [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, 0] : [...u, 0], na = sm(m, mp), nb = sm(m, mn), za = hz(a[1]), zc = hz(c[1]), own = edge([(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]), cc = m[1] < -.5 ? col(own ? low(own, -.14) : under) : own ? col(own).offsetHSL(0, 0, m[1] > .45 ? .05 : 0) : m[1] > .45 ? col(house ? shade(this.color, 0, 0, -.1) : top) : mainC;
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
    if (!house) { runs(isGlass).forEach(r => panel(r, 'glass')); runs(isBed).forEach(r => panel(r, 'bed')); }
    // ライト・バンパー・車軸
    const xAt = (y, s) => { let m = s > 0 ? -9 : 9; for (let i = 0; i < n; i++) { const a = L[i], c = L[(i + 1) % n]; if ((a[1] - y) * (c[1] - y) <= 0 && a[1] !== c[1]) { const X = a[0] + (c[0] - a[0]) * (y - a[1]) / (c[1] - a[1]); m = s > 0 ? Math.max(m, X) : Math.min(m, X); } } return Math.abs(m) > 5 ? (s > 0 ? b.x1 : b.x0) : m; };
    const ly = b.y0 + Math.min(H * .34, .11), fx = xAt(ly, 1), rx = xAt(ly, -1), cream = col(CREAM), red = col('#d92d22'), lr = clamp(H * .09, .018, .034);
    if (house) this.regions.forEach((g, i) => { const t = this.paint[i] || g.role; if (t !== 'glass' && t !== '#glass') return; for (const s of [1, -1]) { const q = glow('#ffd35a'); q.position.set(g.x, g.y, s * (hd + .03)); q.scale.setScalar(Math.sqrt(g.a) * 3.4); q.material.opacity = 0; this.body.add(q); this.winGlow.push(q); } });
    else for (const s of [1, -1]) { for (const [X, C] of [[fx, cream], [rx, red]]) { const M = mat(X, ly, s * hd * .74), e = new T.SphereGeometry(1, 12, 8), sc = new T.Matrix4().makeScale(lr * .75, lr, lr * 1.25); deco.add(e, M.clone().multiply(sc), C); ink.add(e.clone().scale(-1, 1, 1), M.clone().multiply(new T.Matrix4().makeScale(lr * .75 + fat * .9, lr + fat * .9, lr * 1.25 + fat * .9)), K); } const g = glow('#ff2a1a'); g.position.set(rx - .02, ly, s * hd * .74); g.scale.setScalar(.32); this.body.add(g); this.lampT.push(g); }
    if (!house) for (const X of [b.x1, b.x0]) { const by = b.y0 + .018, xx = xAt(by + .012, X > 0 ? 1 : -1), c = new T.CapsuleGeometry(.017, hd * 1.7, 4, 8).rotateX(Math.PI / 2); deco.add(c, mat(xx, by, 0), cream); ink.add(new T.CapsuleGeometry(.017 + fat * .8, hd * 1.7, 4, 8).rotateX(Math.PI / 2).scale(-1, 1, 1), mat(xx, by, 0), K); }
    const wr = Math.max(...wh.map(w => w.r)), ww = clamp(wr * .8, .07, .17), dk = col('#2a2830'); for (const w of wh) deco.add(box(.03, .03, hd * 2), mat(w.x, w.r + .005, 0), dk), deco.add(box(.045, Math.max(.02, b.y0 + lift - w.r), .05), mat(w.x, (b.y0 + lift + w.r) / 2, hd * .55), dk), deco.add(box(.045, Math.max(.02, b.y0 + lift - w.r), .05), mat(w.x, (b.y0 + lift + w.r) / 2, -hd * .55), dk);
    if (!house) deco.add(box(b.w * .8, .03, hd * 1.3), mat((b.x0 + b.x1) / 2, b.y0 - .012, 0), dk);
    const ms = new T.Mesh(side.done(), toon({ map: tex }, this.u)), mw = new T.Mesh(wall.done(), toon({ vertexColors: true, side: T.DoubleSide }, this.u)), md = new T.Mesh(deco.done(), toon({ vertexColors: true }, this.u)), mi = new T.Mesh(ink.done(), new T.MeshBasicMaterial({ color: INK }));
    this.sideMesh = ms; this.wallMesh = mw; [ms, mw, md].forEach(m => m.castShadow = true); this.body.add(ms, mw, md, mi); this.addExtraParts(1, hd * .5, fat, ink); this.addLimbs(hd * .3, fat); this.body.userData.lift = lift;
    const zW = hd + ww * .12; wh.forEach((w, i) => { for (const s of [1, -1]) { const steer = new T.Group(), g = makeWheel(w.r, ww, this.color, this.u); steer.add(g); steer.position.set(w.x, w.r * 1.05, s * zW); this.root.add(steer); this.wheels.push({ steer, g, r: w.r, front: i === wh.length - 1 && wh.length > 1, y: w.r * 1.05, s }); } });
    this.radius = .52;
  }
  addExtraParts(from, z, fat) { for (const p of this.parts.slice(from)) { const g = softMesh(p, this, z * .8); this.body.add(...g(fat)); } }
  addLimbs(z, fat) {
    this.limbObj = []; const c = col(this.kind === 'flower' ? '#3fa356' : this.kind === 'car' ? '#3a3740' : low(this.color, -.13)), main = this.parts[0];
    for (const l0 of this.limbs) {
      let l = l0; if (main && this.near(l[0], main.loop) > this.near(l[l.length - 1], main.loop)) l = l.slice().reverse();
      const o = l[0], q = l.map(p => [p[0] - o[0], p[1] - o[1], 0]), g = new Geo(), k = new Geo(), r = this.kind === 'car' ? .013 : .021; sweep(g, q, r, false, c, 8, .05); sweep(k, q, r + fat, false, col(INK), 8, .05);
      const end = q[q.length - 1]; g.add(new T.SphereGeometry(r * 1.45, 10, 8), mat(...end), c); k.add(new T.SphereGeometry(r * 1.45 + fat, 10, 8), mat(...end), col(INK));
      const grp = new T.Group(), m = new T.Mesh(g.done(), new T.MeshToonMaterial({ vertexColors: true, gradientMap: gradMap() })), h = new T.Mesh(k.done(), new T.MeshBasicMaterial({ color: INK, side: T.BackSide })); m.castShadow = true; grp.add(m, h); grp.position.set(o[0], o[1], 0); this.body.add(grp);
      this.limbObj.push({ grp, down: end[1] < -.03, x: o[0] });
    }
  }
  /* 主な形と縁取りを1組で足す。make(e)=e だけ太らせた形 */
  solid(grp, make, color, e = .009, basic = false) { const m = new T.Mesh(make(0), basic ? new T.MeshBasicMaterial({ color }) : new T.MeshToonMaterial({ color, gradientMap: gradMap() })), o = new T.Mesh(make(e), new T.MeshBasicMaterial({ color: INK, side: T.BackSide })); m.castShadow = true; grp.add(m, o); return m; }
  buildSoft(main, fat) {
    const b = this.bb = main ? bounds([main.loop]) : { x0: -.5, x1: .5, y0: 0, y1: 1, w: 1, h: 1 }, k = this.kind, fish = k === 'fish', plane = k === 'plane', side = fish || plane || k === 'dino' || k === 'bird', fly = k === 'butterfly', noFace = k === 'rocket' || plane;
    // 目: 描かれた小さな丸や点を使う。なければ付ける
    const eyes = [], kk = 1 / this.sh.size; if (!fly) { const cand = []; this.regions.forEach((r, i) => { if (!i) return; r.role = 'deco'; if (this.paint[i] || k === 'flower') return; const w = r.a, L = strokeLength(r.loop.concat([r.loop[0]])), round = 4 * Math.PI * w / (L * L), R = r.rr * kk, edge = main ? this.near([r.x, r.y], main.loop) : 1, q = bounds([r.loop]); if (w < .03 && (round > .55 || r.n < 60) && q.w / q.h < 1.9 && q.h / q.w < 1.9 && edge > R * 1.1 && r.y > b.y0 + b.h * .3) cand.push({ r, R, round: r.n < 60 ? .8 : round }); });
      cand.sort((p, q) => q.r.y - p.r.y); let one = cand[0], two = null; if (!side) outer: for (const p of cand) for (const q of cand) if (p !== q && Math.abs(p.r.y - q.r.y) < b.h * .08 && p.R / q.R < 1.6 && q.R / p.R < 1.6) { one = p; two = q; break outer; } for (const c of [one, two]) if (c) { c.r.role = 'eye'; eyes.push([c.r.x, c.r.y, clamp(c.R * 1.25, .026, .1)]); } }
    else this.regions.forEach((r, i) => { if (i) r.role = 'deco'; });
    if (!eyes.length && !fly && !noFace) this.inner = this.inner.filter(s => { const q = bounds([s]); if (eyes.length < 2 && q.w < .05 && q.h < .05 && (q.y0 + q.y1) / 2 > b.y0 + b.h * .4) { eyes.push([(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, .034]); return false; } return true; });
    if (!eyes.length && main && !fly && k !== 'rocket') {
      if (side) eyes.push([b.x1 - b.w * (fish ? .2 : plane ? .16 : .17), b.y0 + b.h * (fish || plane ? .6 : .82), plane ? .03 : .04]);
      else if (k === 'flower') { const c = this.regions.filter((r, i) => i && r.a > .01).sort((p, q) => Math.hypot(p.x - (b.x0 + b.x1) / 2, p.y - (b.y0 + b.y1) / 2) - Math.hypot(q.x - (b.x0 + b.x1) / 2, q.y - (b.y0 + b.y1) / 2))[0], cx = c ? c.x : (b.x0 + b.x1) / 2, cy = c ? c.y : (b.y0 + b.y1) / 2; eyes.push([cx - .045, cy + .015, .024], [cx + .045, cy + .015, .024]); }
      else { const y = b.y1 - b.h * (b.h > b.w * 1.3 ? .22 : .36), xs = spanAt(main.loop, y), c = (xs[0] + xs[1]) / 2, g = Math.min(.085, (xs[1] - xs[0]) * .2), r = Math.min(.045, (xs[1] - xs[0]) * .16); eyes.push([c - g, y, r], [c + g, y, r]); }
    }
    if (main && !side && !fly && k !== 'rocket' && eyes.length && !this.inner.some(s => { const q = bounds([s]); return strokeLength(s) > .03 && (q.y0 + q.y1) / 2 < eyes[0][1] && (q.y0 + q.y1) / 2 > eyes[0][1] - .2; }) && !this.regions.some((r, i) => i && r.role !== 'eye' && r.a < .012 && r.y < eyes[0][1] && r.y > eyes[0][1] - .2 && Math.abs(r.x - eyes[0][0]) < .2)) { const ex = eyes.reduce((s, e) => s + e[0], 0) / eyes.length; this.smile = [ex, eyes[0][1] - eyes[0][2] * 1.5, eyes[0][2] * .85]; }
    if (main) { sideTexture(this, main.loop, bounds(this.parts.map(p => p.loop))); this.body.add(...softMesh(main, this, this.cfg.z)(fat)); this.addExtraParts(1, this.cfg.z * .8, fat); }
    this.addLimbs(0, fat);
    if (!main && this.limbObj.length) { const tip = this.limbs.flat().reduce((a, p) => p[1] > a[1] ? p : a); eyes.push([tip[0] - .04, tip[1] - .05, .03], [tip[0] + .04, tip[1] - .05, .03]); }
    const both = side || eyes.length === 1; for (const [x, y, r] of eyes) for (const s of both ? [1, -1] : [1]) this.addEye(x, y, r, s, main ? this.zAt ? this.zAt(x, y) : .1 : .03, fat);
    this.eyeAt = eyes;
    if (plane && main) this.addPlane(b); if (k === 'bird' && main) this.addBird(b, eyes[0]); if (k === 'dino' && main) this.addSpikes(main.loop, b); if (fly && main) this.addButterfly(b); if (k === 'rocket' && main) this.addFlame(b);
    if (k === 'flower') { const g = new T.Group(); this.solid(g, e => new T.SphereGeometry(.13 + e, 18, 10, 0, 7, 0, Math.PI / 2).scale(1, .55, 1), '#8a5a36'); this.root.add(g); this.mound = g; }
    this.radius = Math.max(.28, b.w / 2);
  }
  addEye(x, y, r, s, z, fat) { const g = new T.Group(), w = new T.Mesh(new T.SphereGeometry(r, 16, 12), new T.MeshBasicMaterial({ color: '#ffffff' })), o = new T.Mesh(new T.SphereGeometry(r + fat * .9, 16, 12), new T.MeshBasicMaterial({ color: INK, side: T.BackSide })), p = new T.Mesh(new T.SphereGeometry(r * .66, 12, 10), new T.MeshBasicMaterial({ color: INK })), h = new T.Mesh(new T.SphereGeometry(r * .22, 8, 6), new T.MeshBasicMaterial({ color: '#ffffff' })); p.position.set(r * .1, 0, r * .5); h.position.set(r * .3, r * .28, r * 1.07); g.add(w, o, p, h); g.scale.z = .7; g.position.set(x, y, s * (z - r * .05)); if (s < 0) { g.rotation.y = Math.PI; p.position.x *= -1; h.position.x *= -1; } this.body.add(g); this.eyes.push(g); return g; }
  addPlane(b) {
    const c = low(this.color, -.07), y = b.y0 + b.h * .45, cx = b.x0 + b.w * .55; for (const s of [1, -1]) { const grp = plate([[-b.w * .13, 0], [b.w * .13, 0], [b.w * .05, b.w * .44], [-b.w * .1, b.w * .44]], s, c); grp.position.set(cx, y, s * .03); this.body.add(grp); this.flaps.push({ grp, s, a: .1, w: .03, f: 3 }); }
    const pr = new Geo(); for (const a of [0, Math.PI / 2]) pr.add(box(.012, .22, .03), mat(0, 0, 0, a), col(INK)); pr.add(new T.SphereGeometry(.026, 10, 8), mat(.01, 0, 0), col('#d92d22')); this.prop = new T.Mesh(pr.done(), new T.MeshBasicMaterial({ vertexColors: true })); this.prop.position.set(b.x1 + .018, b.y0 + b.h * .5, 0); this.body.add(this.prop);
  }
  addBird(b, e) {
    const q = [[-.13, 0], [.13, 0], [.15, .12], [.08, .27], [-.03, .36], [-.13, .3], [-.17, .15]].map(p => p.map(v => v * b.w * 1.05)); for (const s of [1, -1]) { const grp = plate(q, s, low(this.color, -.08)); grp.position.set(b.x0 + b.w * .56, b.y0 + b.h * .55, s * this.zAt(b.x0 + b.w * .56, b.y0 + b.h * .5) * .8); this.body.add(grp); this.flaps.push({ grp, s, a: 0, w: .7, f: 15, glide: .25 }); }
    const y = e ? e[1] - .05 : b.y0 + b.h * .7, x = spanAt(this.parts[0].loop, y)[1], g = new T.Group(); this.solid(g, d => new T.ConeGeometry(.045 + d, .12 + d * 2, 12).rotateZ(-Math.PI / 2), '#ff9a2a'); g.position.set(x + .035, y, 0); this.body.add(g);
  }
  addSpikes(loop, b) { // 背中のとげ
    let acc = .05; const up = []; const L = T.ShapeUtils.area(loop.map(p => new T.Vector2(...p))) > 0 ? loop : loop.slice().reverse(); for (let i = 0; i < L.length; i++) { const a = L[i], c = L[(i + 1) % L.length], d = Math.hypot(c[0] - a[0], c[1] - a[1]); if (!d) continue; const n = [(c[1] - a[1]) / d, -(c[0] - a[0]) / d]; let t = acc; while (t < d) { const p = [a[0] + (c[0] - a[0]) * t / d, a[1] + (c[1] - a[1]) * t / d]; if (n[1] > .15 && n[0] < .72 && p[0] < b.x1 - b.w * .2) up.push([p, n]); t += .085; } acc = t - d; }
    for (const [p, n] of up) { const t = (p[0] - b.x0) / b.w, s = .034 + .03 * Math.sin(clamp(t * 1.25, 0, 1) * Math.PI), g = new T.Group(); this.solid(g, e => new T.ConeGeometry(s + e, s * 2.1 + e * 2, 4).scale(1, 1, .55), '#ffbf1f'); g.position.set(p[0] + n[0] * s * .7, p[1] + n[1] * s * .7, 0); g.rotation.z = Math.atan2(-n[0], n[1]); this.body.add(g); }
  }
  addButterfly(b) {
    const cx = (b.x0 + b.x1) / 2, g = new T.Group(), y0 = b.y0 + b.h * .2, y1 = b.y0 + b.h * .72; this.u.cx = cx; this.solid(g, e => new T.CapsuleGeometry(.032 + e, y1 - y0, 6, 12), '#4a3b52'); g.children.forEach(m => m.position.y = (y0 + y1) / 2); const h = new T.Group(); this.solid(h, e => new T.SphereGeometry(.07 + e, 18, 14), '#ffd9a8'); h.position.set(0, y1 + .06, .02); g.add(h); g.position.x = cx; this.body.add(g);
    for (const s of [-1, 1]) this.addEye(cx + s * .03, y1 + .07, .021, 1, .08, .007); this.headTop = y1 + .125; this.headX = cx; this.headW = .17;
    if (this.limbObj.length) return; for (const s of [-1, 1]) { const f = new T.Group(), q = new Geo(); sweep(q, [[0, 0, 0], [s * .03, .08, 0], [s * .09, .14, 0]], .009, false, col(INK)); f.add(new T.Mesh(q.done(), new T.MeshBasicMaterial({ color: INK }))); f.position.set(cx + s * .02, y1 + .11, .02); this.body.add(f); }
  }
  addFlame(b) { const g = new T.Group(), cx = (b.x0 + b.x1) / 2, w = Math.min(.15, b.w * .24); [['#ef4a35', 1, .3], ['#ffbf1f', .66, .22], ['#fff6dc', .34, .13]].forEach(([c, k, l], i) => { const m = new T.Mesh(new T.ConeGeometry(w * k, l, 14).rotateZ(Math.PI).translate(0, -l / 2, 0), new T.MeshBasicMaterial({ color: c })); m.position.z = i * .012; g.add(m); if (!i) { const o = new T.Mesh(new T.ConeGeometry(w * k + .014, l + .035, 14).rotateZ(Math.PI).translate(0, -l / 2, 0), new T.MeshBasicMaterial({ color: INK, side: T.BackSide })); g.add(o); } }); g.position.set(cx, b.y0 + .02, 0); g.visible = false; this.body.add(g); this.flame = g; }
  /* ---- かざり ---- */
  headSpot() {
    const b = this.bb, L = this.parts[0]?.loop; if (this.headTop) return { x: this.headX, y: this.headTop, w: this.headW, z: .02 }; const top = x => { const ys = []; if (L) for (let i = 0; i < L.length; i++) { const a = L[i], c = L[(i + 1) % L.length]; if ((a[0] - x) * (c[0] - x) < 0) ys.push(a[1] + (c[1] - a[1]) * (x - a[0]) / (c[0] - a[0])); } return ys.length ? Math.max(...ys) : b.y1; };
    const e = this.eyeAt || []; if (e.length) { const x = e.reduce((s, q) => s + q[0], 0) / e.length, xs = L ? spanAt(L, e[0][1]) : [x - .1, x + .1], w = clamp(Math.min(xs[1] - xs[0], e.length > 1 ? Math.abs(e[1][0] - e[0][0]) * 3.2 : 1), .15, .36); return { x, y: top(x), w, z: 0 }; }
    let x = (b.x0 + b.x1) / 2; if (L) { const m = L.filter(p => p[1] > b.y1 - b.h * .06); x = (Math.min(...m.map(p => p[0])) + Math.max(...m.map(p => p[0]))) / 2; } return { x, y: top(x), w: clamp(b.w * .3, .16, .32), z: 0 };
  }
  addDeco() {
    this.decoWings = []; if (!this.deco.length || !this.bb) return; const h = this.headSpot(), w = h.w, B = this.body, put = (g, x, y, z = h.z) => { g.position.set(x, y, z); B.add(g); return g; }, has = k => this.deco.includes(k);
    if (has('crown')) { const g = new T.Group(), r = w * .36; this.solid(g, e => new T.CylinderGeometry(r + e, r * .92 + e, w * .26 + e * 2, 20), '#ffc928'); for (let i = 0; i < 6; i++) { const a = i / 6 * 2 * Math.PI, q = new T.Group(); this.solid(q, e => new T.ConeGeometry(w * .13 + e, w * .3 + e * 2, 6), '#ffc928'); const j = new T.Mesh(new T.SphereGeometry(w * .055, 8, 6), new T.MeshBasicMaterial({ color: ['#ef4a35', '#2f9fe0', '#3fb55d'][i % 3] })); j.position.y = w * .17; q.add(j); q.position.set(Math.cos(a) * r * .85, w * .24, Math.sin(a) * r * .85); g.add(q); } const j = new T.Mesh(new T.SphereGeometry(w * .07, 10, 8), new T.MeshBasicMaterial({ color: '#ef4a35' })); j.position.set(0, 0, r); g.add(j); put(g, h.x, h.y + w * .08).rotation.x = .08; }
    if (has('hat')) { const g = new T.Group(); this.solid(g, e => new T.ConeGeometry(w * .34 + e, w * .85 + e * 2, 20), '#2f9fe0'); for (const [y, c] of [[-.18, '#ffbf1f'], [.1, '#ef4a35']]) { const k = (.425 - y) / .85; g.add(new T.Mesh(new T.CylinderGeometry(w * .34 * (k - .06) * 1.04, w * .34 * (k + .07) * 1.04, w * .11, 20).translate(0, y * w, 0), new T.MeshToonMaterial({ color: c, gradientMap: gradMap() }))); } const q = new T.Group(); this.solid(q, e => new T.SphereGeometry(w * .12 + e, 12, 10), '#fff6dc'); q.position.y = w * .46; g.add(q); put(g, h.x + (has('crown') ? w * .5 : 0), h.y + w * .34).rotation.z = has('crown') ? -.5 : -.12; }
    if (has('ribbon')) { const g = new T.Group(); for (const s of [1, -1]) { const q = new T.Group(); this.solid(q, e => new T.ConeGeometry(w * .2 + e, w * .36 + e * 2, 12).scale(1, 1, .5).rotateZ(s * Math.PI / 2), '#ef4a8a'); q.position.x = s * w * .18; g.add(q); } const k = new T.Group(); this.solid(k, e => new T.SphereGeometry(w * .1 + e, 12, 10), '#ff8ab8'); k.position.z = w * .06; g.add(k); const x = h.x + (has('crown') || has('hat') || has('horn') ? w * .42 : w * .3); put(g, x, Math.min(h.y, h.y) - w * .05, (this.zAt?.(x, h.y - w * .12) || this.hd || .05) * .8 + .03).rotation.z = -.35; }
    if (has('horn')) { const g = new T.Group(); this.solid(g, e => new T.ConeGeometry(w * .13 + e, w * .7 + e * 2, 14), '#ffe08a'); for (let i = 0; i < 3; i++) { const t = new T.Mesh(new T.TorusGeometry(w * (.1 - i * .03), w * .016, 6, 16).rotateX(Math.PI / 2 - .25), new T.MeshBasicMaterial({ color: '#f27fb0' })); t.position.y = w * (-.2 + i * .17); g.add(t); } put(g, h.x + (this.cfg.front || this.kind === 'car' ? 0 : w * .2), h.y + w * .27, h.z + .01).rotation.z = this.cfg.front ? 0 : -.35; }
    if (has('glasses') && this.eyes.length) { const e = this.eyeAt?.length ? this.eyeAt : this.eyes.map(g => [g.position.x, g.position.y, .03]), pair = e.length > 1; for (const s of pair ? [1] : [1, -1]) { const g = new Geo(); for (const [x, y, r] of e) { const R = r * 1.75, z = s * ((this.headTop ? .1 : this.zAt?.(x, y) || .05) + r * .75); g.add(new T.TorusGeometry(R, r * .3, 8, 22), mat(x, y, z), col('#d92d22')); } if (pair) { const a = e[0], c = e[1], z = (this.headTop ? .1 : this.zAt?.((a[0] + c[0]) / 2, a[1]) || .05) + a[2] * .9, l = Math.abs(a[0] - c[0]) - a[2] * 3.2; if (l > 0) g.add(box(l, a[2] * .5, a[2] * .5), mat((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, z), col('#d92d22')); } const m = new T.Mesh(g.done(), new T.MeshToonMaterial({ vertexColors: true, gradientMap: gradMap() })); B.add(m); } }
    if (has('wings')) { const b = this.bb, front = this.cfg.front, S = clamp(Math.max(b.w, b.h) * .34, .2, .34), q = [[0, -.06], [.35, -.28], [.7, -.2], [.62, .02], [.95, .08], [.84, .3], [1.05, .46], [.7, .62], [.3, .42], [0, .14]].map(p => p.map(v => v * S)); for (const s of [1, -1]) { const g = new T.Group(), shape = e => { const P = q.map(([x, y]) => [x * s, y]), pts = s > 0 ? P : P.slice().reverse(), g2 = new Geo(), F = T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(...p)), []), c = col('#ffffff'); for (const z of [1, -1]) for (const f of F) { const a = (z > 0 ? f : [f[0], f[2], f[1]]).map(i => [...pts[i], z * .008]); g2.tri(...a, [0, 0, z], [0, 0, z], [0, 0, z], c); } return g2.done(); }; const m = new T.Mesh(shape(0), new T.MeshToonMaterial({ color: '#ffffff', gradientMap: gradMap() })); m.castShadow = true; const k = new Geo(); sweep(k, q.map(([x, y]) => [x * s, y, 0]), .009, true, col(INK), 6, .1); g.add(m, new T.Mesh(k.done(), new T.MeshBasicMaterial({ color: INK }))); const y = b.y0 + b.h * (front ? .52 : .72), cx = (b.x0 + b.x1) / 2; if (front) g.position.set(cx + s * Math.min(b.w * .3, .24), y, -.07); else { g.scale.x = -s; g.rotation.order = 'YXZ'; g.rotation.x = s * .45; g.position.set(cx - b.w * .02, y, s * ((this.hd || this.zAt?.(cx, y) || .08) * .9 + .012)); } B.add(g); this.decoWings.push({ g, s, front }); } }
  }
  addLogo() {
    const g = this.opt.logo; if (!g || !this.bb) return; const b = this.bb, car = this.kind === 'car', r = g.width / g.height, h = Math.min(b.h * (car ? .3 : .24), b.w * .34 / r), w = h * r, t = texture(g);
    for (const s of [1, -1]) { const x = b.x0 + b.w * .45, y = b.y0 + b.h * (car ? .25 : .25), m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map: t, transparent: true })); m.position.set(x, y, s * ((car ? this.hd : this.zAt ? this.zAt(x, y) : .1) + .008)); if (s < 0) m.rotation.y = Math.PI; this.body.add(m); }
  }
  /* 区画を塗りかえる。p はローカル座標 */
  paintSpot(p, color) { const { all } = this.sh, kx = 1 / this.sh.size, cx = (all.x0 + all.x1) / 2, u = (p[0] * this.front / kx + cx - all.x0) / all.w, v = (p[1] / kx) / all.h; const hit = this.regions.map((g, i) => ({ i, g })).filter(o => pip(p, o.g.loop)).sort((a, b) => a.g.a - b.g.a)[0]; if (hit) this.spots = this.spots.filter(q => { const n = this.N([all.x0 + q[0] * all.w, all.y0 + q[1] * all.h]); const h = this.regions.map((g, i) => ({ i, g })).filter(o => pip(n, o.g.loop)).sort((a, b) => a.g.a - b.g.a)[0]; return !h || h.i !== hit.i; }); this.spots.push([+u.toFixed(3), +v.toFixed(3), color]); this.build(this.kind, this.front); }
  setColor(c) { this.color = c; if (!c) return; this.build(this.kind, this.front); }
  /* ---- 動き ---- */
  jump(p = 1) { if (this.y < .02) { this.vy = 2.6 * p; this.vs -= 3; return true; } }
  goTo(p) { if (this.cfg.still) { this.jump(.7); return; } this.target = p.clone ? p.clone() : p; this.idle = 0; this.stay = 0; }
  update(dt, env) {
    this.t += dt; const k = this.kind, s = this.size;
    if (this.birth < 1) { this.birth = Math.min(1, this.birth + dt / 1.25); this.pose(env); return; }
    let want = 0, aim = null; const soft = k !== 'car', cf = this.cfg, vmax = Math.max(.01, cf.v) * s * (env.speed || 1); if (env.dance != null || cf.still) this.target = null;
    if (this.rail) { const R = this.rail; this.target = null; this.onRoad = true; this.pos.lerp(R.p, 1 - Math.exp(-dt * 7)); const d = wrap(R.yaw - this.yaw); this.turn = lerp(this.turn, clamp(d * 4, -2, 2), 1 - Math.exp(-dt * 8)); this.yaw += d * (1 - Math.exp(-dt * 7)); want = this.v = R.v; }
    else if (env.road && env.road.length > 3 && !this.noRoad && !cf.still && env.dance == null && (k === 'car' || env.parade)) aim = this.follow(env, s);
    else if (this.target) { aim = this.target; const d = Math.hypot(aim.x - this.pos.x, aim.z - this.pos.z); if (d < s * .42) { this.target = null; aim = null; this.idle = 1.3 + Math.random() * 2; if (k === 'doll') this.spin = 1; if (k === 'car' && Math.abs(this.v) > s * .5) env.sound?.('brake', this); } }
    else if (!env.still && !cf.still && env.dance == null) { this.idle -= dt; if (this.idle < 0 && env.pick) { const p = env.pick(this); if (p) this.target = p; else this.idle = .5; } }
    const v0 = this.v; if (aim) { const d = Math.hypot(aim.x - this.pos.x, aim.z - this.pos.z), a = Math.atan2(-(aim.z - this.pos.z), aim.x - this.pos.x), df = wrap(a - this.yaw), rate = clamp(df * 3.2, -2.6, 2.6) * (soft ? 1 : clamp(Math.abs(this.v) / vmax * 1.7 + .2, 0, 1)); this.yaw += rate * dt; this.turn = lerp(this.turn, rate, 1 - Math.exp(-dt * 8)); want = vmax * (Math.abs(df) > 1 ? .35 : 1) * (this.onRoad ? 1 : clamp(d / (s * .8), .35, 1)); } else this.turn *= Math.exp(-dt * 8);
    const acc = want > this.v ? 2.6 : 5.2; this.v += clamp(want - this.v, -acc * s * dt, acc * s * dt); if (!this.rail) { this.pos.x += Math.cos(this.yaw) * this.v * dt; this.pos.z -= Math.sin(this.yaw) * this.v * dt; }
    const a = (this.v - v0) / dt / s; this.brake = lerp(this.brake, k === 'car' && (a < -1.2 || (!aim && !this.rail && this.v > .02 * s)) ? 1 : 0, 1 - Math.exp(-dt * (a < -1.2 ? 22 : 5)));
    // ばね（沈みこみ・傾き・つぶれ）
    const spring = (x, v, k1, c) => v + (-k1 * x - c * v) * dt, sp = Math.abs(this.v) / vmax; this.vp += a * .32 * dt * 9 * (soft ? .4 : 1); this.vp = spring(this.pitch, this.vp, 120, 9); this.pitch += this.vp * dt; this.vr += -this.turn * sp * (soft ? .2 : .55) * dt * 9; this.vr = spring(this.roll, this.vr, 110, 9); this.roll += this.vr * dt;
    if (!soft) this.vs += (Math.sin(this.t * 31) + Math.sin(this.t * 47.3)) * sp * .55 * dt * 9; this.vs = spring(this.sq, this.vs, 190, 11); this.sq = clamp(this.sq + this.vs * dt, -.3, .3);
    if (this.y > 0 || this.vy > 0) { this.vy -= 9.5 * dt; this.y += this.vy * dt; if (this.y <= 0) { const hit = -this.vy; this.y = 0; this.vy = hit > 1.1 ? hit * .32 : 0; this.vs -= hit * .9; if (hit > .8) env.sound?.('land', this); } }
    if ((k === 'pet' || k === 'dino') && this.v > s * .1 && this.y <= 0 && !this.limbObj.some(l => l.down)) { this.vy = k === 'dino' ? .5 : .95; this.vs += k === 'dino' ? 1.1 : .7; }
    // ロケットは飛びたって、着地する
    if (k === 'rocket') { const go = this.target || this.boost > 0 ? 1 : 0; this.boost = Math.max(0, (this.boost || 0) - dt); this.lift = lerp(this.lift || 0, go, 1 - Math.exp(-dt * (go ? 2.4 : 1.5))); if (this.lift > .04 && env.puff && (this.pf = (this.pf || 0) - dt) < 0) { this.pf = .07; env.puff(this); } }
    if (this.spin > 0) this.spin = Math.max(0, this.spin - dt / .8);
    for (const o of env.toys || []) if (o !== this && o.birth >= 1) { const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z, d = Math.hypot(dx, dz) || .01, m = (this.radius * s + o.radius * o.size) * .78; if (d < m && !this.onRoad && !env.still && env.dance == null) { const q = (m - d) * (cf.still ? 0 : o.cfg.still ? 1 : .5); this.pos.x += dx / d * q; this.pos.z += dz / d * q; if (o.cfg.still && this.target) { this.target = null; this.idle = .6; } if (env.meet && !(this.met > this.t)) { this.met = this.t + 5; o.met = o.t + 5; env.meet(this, o); } if (this.v > s * .5 && o.y <= 0 && !o.cfg.still) { o.jump(.5); env.sound?.('boing', o); this.v *= .5; } } }
    this.pose(env, dt);
  }
  follow(env, s) { // 描いた道をたどる
    const r = env.road, n = r.length; if (this.ri == null || this.road !== r) { this.road = r; let m = 1e9; r.forEach((p, i) => { const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z); if (d < m) { m = d; this.ri = i; } }); this.onRoad = false; this.rd = 1; if (!env.roadClosed && this.ri > n * .6) this.rd = -1; }
    let p = r[this.ri]; const need = s * .38; for (let g = 0; g < 12 && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < need; g++) { this.onRoad = true; let j = this.ri + this.rd; if (env.roadClosed) j = (j + n) % n; else if (j < 0 || j >= n) { this.rd *= -1; env.sound?.('brake', this); this.brake = 1; this.v *= .3; j = this.ri + this.rd; } this.ri = j; p = r[j]; } return p;
  }
  pose(env, dt = .016) {
    const s = this.size, k = this.kind, r = this.root, b = this.body; r.position.copy(this.pos); let yaw = this.yaw, hover = 0;
    const face = env.faceYaw || 0, cf = this.cfg, dn = env.dance != null && this.birth >= 1 ? env.dance + (this.off || 0) : null;
    if (k === 'house') { if (this.homeYaw == null || this.birth < 1) this.homeYaw = (this.front > 0 ? face : face + Math.PI) - .42 * this.front; yaw = this.homeYaw; }
    else if (cf.front) { const fr = this.front > 0 ? face : face + Math.PI, d = wrap(this.yaw - fr); this.lean = lerp(this.lean, clamp(Math.sin(d) * .55, -.55, .55) * (cf.still ? 0 : 1), 1 - Math.exp(-dt * 6)); yaw = fr + this.lean; }
    hover = cf.hover ? cf.hover + Math.sin(this.t * 1.7) * .05 : 0; if (k === 'rocket') hover = (this.lift || 0) * .75;
    if (this.spin > 0) yaw += (1 - sstep(0, 1, 1 - this.spin)) * Math.PI * 2; if (dn != null && !cf.still) { const q = dn % 8; if (q > 6) yaw += sstep(6, 7.8, q) * Math.PI * 2; }
    const sp = Math.abs(this.v) / s, e = this.birth; b.position.set(0, (b.userData.lift || 0) + this.sq * (k === 'car' ? .22 : 0) - (k === 'car' ? .005 : 0), 0); b.rotation.set(0, 0, 0); b.scale.set(1, 1, 1);
    if (k === 'car') { b.rotation.z = this.pitch * .5; b.rotation.x = this.roll * .5; for (const w of this.wheels) { if (dt && e >= 1) w.g.rotation.z -= this.v / s * dt / w.r; w.steer.rotation.y = w.front ? clamp(this.turn * .22, -.5, .5) : 0; w.steer.position.y = w.y + (this.y > 0 ? -.02 : 0); } }
    else {
      const q = this.sq; b.scale.set(1 - q * .35, 1 + q * .7, 1 - q * .35);
      if (k === 'pet' || k === 'doll') { b.rotation.z = Math.sin(this.t * 9) * Math.min(.1, sp * .12); this.u.bend.value = .05 * Math.min(1, sp); this.u.phase.value = this.t * 8; }
      if (k === 'dino') { b.rotation.z = Math.sin(this.t * 7) * Math.min(.09, sp * .16); b.position.y += Math.abs(Math.sin(this.t * 7)) * Math.min(.03, sp * .05); this.u.bend.value = .07 + sp * .05; this.u.phase.value = this.t * 4; }
      if (k === 'fish') { this.u.bend.value = .11 + Math.min(.12, sp * .14); this.u.phase.value = this.t * (5 + sp * 5); b.rotation.x = this.roll; b.rotation.y = Math.sin(this.t * 5) * .06; }
      if (k === 'ghost') { this.u.wave.value = .09; this.u.phase.value = this.t * 4.5; b.rotation.z = Math.sin(this.t * 1.4) * .07; const g = this.boo > this.t ? 1 + .55 * Math.sin(clamp((this.boo - this.t) / .9, 0, 1) * Math.PI) : 1; b.scale.multiplyScalar(g); }
      if (k === 'butterfly') { const f = Math.sin(this.t * (9 + sp * 5)); this.u.fold.value = e < 1 ? 0 : .35 + f * .75; b.rotation.x = -.35 * (e < 1 ? 0 : 1); b.position.y += f * .02; }
      if (k === 'plane') { b.rotation.x = clamp(-this.turn * .28, -.6, .6); b.rotation.z = Math.sin(this.t * 1.6) * .05 - this.pitch * .5; }
      if (k === 'bird') { b.rotation.x = clamp(-this.turn * .22, -.5, .5); b.rotation.z = .06 - this.pitch * .4; }
      if (k === 'rocket') { b.rotation.z = clamp(-(this.v / s) * Math.sin(wrap(this.yaw - face) + Math.PI / 2) * .32 * (this.lift || 0), -.4, .4); if (this.flame) { const on = Math.max(this.lift || 0, this.boost > 0 ? 1 : 0); this.flame.visible = on > .03 && e >= 1; this.flame.scale.set(1, on * (.85 + .3 * Math.sin(this.t * 47) + .15 * Math.sin(this.t * 71)), 1); } }
      if (k === 'flower') { b.rotation.z = Math.sin(this.t * 1.5) * .07; b.rotation.x = Math.sin(this.t * 1.1) * .04; if (this.mound) this.mound.scale.setScalar(sstep(.3, .6, e)); }
      if (k === 'house') for (const g of this.winGlow) g.material.opacity = this.lit ? .8 + .1 * Math.sin(this.t * 9) : 0;
      for (const f of this.flaps) { const fl = f.glide != null && sp > .5 ? Math.sin(this.t * f.f) * .5 : Math.sin(this.t * f.f); f.grp.rotation.x = -f.s * (f.a + (e < 1 ? 0 : fl * f.w)); } if (this.prop) this.prop.rotation.x += dt * 34;
      for (const l of this.limbObj) l.grp.rotation.z = k === 'flower' ? 0 : l.down ? Math.sin(this.t * 11 + (l.x > 0 ? Math.PI : 0)) * Math.min(.6, .05 + sp * .7) : Math.sin(this.t * 4 + l.x * 9) * .14;
      const bl = (this.t % 3.7) < .12 ? .12 : 1; for (const g of this.eyes) g.scale.y = bl;
    }
    for (const w of this.decoWings) { const f = Math.sin(this.t * 7) * .35; if (w.front) w.g.rotation.y = -w.s * (.3 + f); else w.g.rotation.x = w.s * (.5 + f); }
    if (dn != null) { const hop = Math.abs(Math.sin(dn * Math.PI)), sw = Math.sin(dn * Math.PI), m = k === 'car' || k === 'house' ? .45 : 1; b.position.y += hop * .1 * m; b.rotation.z += sw * .2 * m; b.scale.y *= 1 + (hop - .5) * .1; b.scale.x *= 1 - (hop - .5) * .07; for (const l of this.limbObj) if (k !== 'flower') l.grp.rotation.z = Math.sin(dn * Math.PI * (l.down ? 1 : 2) + l.x * 6) * .5; }
    for (const g of this.lampT) { g.material.opacity = this.brake * (.75 + .25 * Math.sin(this.t * 40)); g.visible = this.brake > .03; }
    r.scale.setScalar(s); r.rotation.set(0, yaw, 0); r.position.y = (this.y * .32 + hover * (e < 1 ? sstep(.35, 1, e) : 1)) * s;
    if (e < 1) this.birthPose(e, env, s, yaw);
    this.viewYaw = yaw;
  }
  /* 誕生: 机の線にぴったり重なる平らな絵 → タイヤがぽんっと膨らむ → 体が立体になって跳ねる */
  birthPose(e, env, s, yaw) {
    const r = this.root, el = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t === 0 ? 0 : t === 1 ? 1 : 1 - Math.pow(2, -9 * t) * Math.cos(t * 9.5); }, tilt = (env.tilt || .7) * (1 - sstep(.32, .6, e)), flat = .02, wz = Math.max(flat, el(.02, .5, e)), bz = Math.max(flat, el(.34, .85, e)), car = this.kind === 'car', f0 = (env.faceYaw || 0) + (this.front < 0 ? Math.PI : 0);
    r.rotation.order = 'YXZ'; const show = this.cfg.front ? 0 : -.5 * sstep(.4, .95, e) * this.front; this.yaw = f0 + show; r.rotation.set((this.front < 0 ? 1 : -1) * tilt, this.cfg.front || this.kind === 'house' ? lerp(f0, yaw, sstep(.35, .9, e)) : this.yaw, 0);
    this.body.scale.z = car ? bz : Math.max(flat, el(.1, .7, e)); for (const w of this.wheels) { w.steer.scale.set(1, 1, wz); w.steer.position.z = w.s * (this.hd + .01) * (this.hd ? lerp(.02, 1, clamp(bz, 0, 1.2)) : 1); const q = 1 + .22 * Math.sin(clamp((e - .02) / .3, 0, 1) * Math.PI); w.g.scale.set(q, q, 1); }
    const h = sstep(.36, .56, e) * (1 - sstep(.62, .84, e)); r.position.y += h * .2 * s; const sq = Math.sin(clamp((e - .82) / .18, 0, 1) * Math.PI * 2) * (1 - e) * 2; this.body.scale.y = 1 - sq * .3; if (car) this.body.position.y += -.05 * Math.sin(clamp((e - .82) / .18, 0, 1) * Math.PI); this.lines = e < .34;
  }
  static nameFor(k) { return makeName(k); }
  toJSON() { const q = v => Math.round(v), b = bounds(this.src), k = 900 / Math.max(b.w, b.h, 1e-6); return { v: 1, k: this.kind, f: this.front, c: this.color, n: this.name, q: this.spots.length ? this.spots.map(([u, v, c]) => [Math.round(u * 1000), Math.round(v * 1000), c]) : undefined, d: this.deco.length ? this.deco : undefined, m: this.pattern !== 'plain' ? this.pattern : undefined, s: this.src.map(s => { const o = []; let a = 0, c = 0; simplify(s, 1.6 / k).forEach(([x, y]) => { const X = q((x - b.x0) * k), Y = q((y - b.y0) * k); o.push(X - a, Y - c); a = X; c = Y; }); return o; }) }; }
  static fromJSON(j, opt = {}) { const S = j.s.map(o => { const p = []; let a = 0, b = 0; for (let i = 0; i < o.length; i += 2) { a += o[i]; b += o[i + 1]; p.push([a, b]); } return p; }); const t = new Toy(S, { kind: j.k, front: j.f, color: j.c, name: j.n, spots: (j.q || []).map(([u, v, c]) => [u / 1000, v / 1000, c]), deco: j.d || [], pattern: j.m, ...opt }); if (j.p && !j.q) { const A = t.sh.all; for (const [i, c] of Object.entries(j.p)) { const r = t.sh.regions[i]; if (r) t.spots.push([(r.x - A.x0) / A.w, (r.y - A.y0) / A.h, c]); } t.build(t.kind, t.front); } return t; }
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
const A = ['ぴかぴか', 'もくもく', 'ころころ', 'にこにこ', 'ふわふわ', 'きらきら', 'わくわく', 'ぽかぽか', 'るんるん', 'もちもち', 'ぷるぷる', 'ゆらゆら'], B = { car: ['号', '丸', 'カー'], plane: ['号', '丸'], rocket: ['号', 'ロケット'], house: ['のおうち', 'のおしろ'], flower: ['はな', 'ちゃん'], dino: ['サウルス', 'ザウルス', 'ドン'], doll: ['さん', 'ちゃん', 'くん'] };
export function makeName(k) { const b = B[k] || ['くん', 'ちゃん', 'まる', 'ぽん', 'りん']; return A[Math.random() * A.length | 0] + b[Math.random() * b.length | 0]; }
