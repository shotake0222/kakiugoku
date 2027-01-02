/* カキウゴク 本体 */
import * as T from '/vendor/three.js';
import { DeskTracker, initialPose } from './tracker.js';
import { HandPen } from './hand.js';
import { Toy, COLORS, INK, glow } from './toy.js';
import { findWheels, strokeLength, smooth, resample, bounds } from './shape.js';
import { screenQuad, Ink, Road, Burst, makeDesk, makeHand } from './world.js';
import { Sound } from './sound.js';
import { Director, canDirect } from './director.js';
import { paperCraft, printPages, toSTL } from './craft.js';

const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), body = document.body, MANUAL = Q.has('manual'), KIOSK = Q.has('kiosk');
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };
const track = (e, d = {}) => { (window.dataLayer = window.dataLayer || []).push({ event: e, ...d }); };
const KINDS = { car: 'くるま', pet: 'いきもの', fish: 'さかな', plane: 'ひこうき' };

/* ---------- 3Dの準備 ---------- */
const canvas = $('gl'), R = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: MANUAL, powerPreference: 'high-performance' });
R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap; R.toneMapping = T.NoToneMapping;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, .1, 200);
scene.add(new T.HemisphereLight('#ffffff', '#dccfbd', 1.95)); const sun = new T.DirectionalLight('#fffaf0', 1.75); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 7; sun.shadow.bias = -.0006; sun.shadow.normalBias = .03; Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); scene.add(sun, sun.target);
const floor = new T.Mesh(new T.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), new T.ShadowMaterial({ opacity: .3, color: '#3a2c20' })); floor.receiveShadow = true; floor.renderOrder = 3; scene.add(floor);
const desk = makeDesk(); scene.add(desk); scene.background = new T.Color('#e9e0d2');
const world = new T.Group(); scene.add(world);
const tipGlow = glow('#ffa21f'), tipCore = glow('#fff3c8'); for (const g of [tipGlow, tipCore]) { g.visible = false; g.renderOrder = 950; g.material.depthTest = false; scene.add(g); }
const redPool = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: glow('#fff').material.map, color: '#ff3a24', transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 })); redPool.position.y = .01; scene.add(redPool);
const handModel = makeHand(); handModel.visible = false; scene.add(handModel);

/* ---------- 状態 ---------- */
const S = { screen: 'title', cam: false, color: COLORS[0], strokes: [], cur: null, toys: [], sel: null, road: null, roadMode: false, bursts: [], time: 0, film: null, pen: 'auto', penDown: false, tip: null, orbit: { yaw: 0, pitch: .64, dist: 10, at: new T.Vector3() }, demo: null, lastTouch: 0, brand: store.get('kakiBrand', {}), paint: null };
const snd = new Sound(); snd.on = store.get('kakiSound', true); const director = new Director(() => { const b = window.KakiBilling, paid = !!b?.isPaid(), biz = licensed(); return { hd: paid && !isSmall(), mark: !(paid || biz), shop: S.brand.name || '', logo: logoCanvas, live: 11, onState: filmState }; });
snd.listeners.push((n, p) => director.sound(n, p));
const isSmall = () => (navigator.deviceMemory || 4) < 4, licensed = () => { const b = window.KakiBilling, i = b?.getInfo?.(); return !!(b?.isPaid() && /^biz_(store|event|weekend|signage)/.test(i?.plan || '')); }, isPro = () => !!window.KakiBilling?.isPaid();
let logoCanvas = null; if (S.brand.logo) { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); logoCanvas = c; const e = document.createElement('img'); e.src = S.brand.logo; e.alt = S.brand.name || 'ロゴ'; $('brandName').replaceWith(e); }; im.src = S.brand.logo; } else if (S.brand.name) $('brandName').textContent = S.brand.name;

/* ---------- 画面とカメラ ---------- */
const view = { w: 1, h: 1, vw: 1, vh: 1, f: 1, res: new T.Vector2() };
function resize() { const w = innerWidth, h = innerHeight, dpr = MANUAL ? 1 : Math.min(devicePixelRatio || 1, Math.max(1, 1700 / Math.max(w, h))); R.setPixelRatio(Math.min(dpr, 2)); R.setSize(w, h, false); view.w = w; view.h = h; R.getDrawingBufferSize(view.res); optics(); }
function optics() { // 映像の画角と画面の切り抜きを合わせる
  const { w, h } = view, V = S.cam && video.videoWidth ? [video.videoWidth, video.videoHeight] : [w, h], k = Math.max(w / V[0], h / V[1]); view.k = k; view.V = V; view.f = .76 * Math.max(V[0], V[1]) * k; cam.fov = T.MathUtils.radToDeg(2 * Math.atan(h / 2 / view.f)); cam.aspect = w / h; cam.updateProjectionMatrix(); const s = bg.material.uniforms.s.value; s.set(w / (V[0] * k), h / (V[1] * k)); fg.material.uniforms.s.value.copy(s);
}
const toPx = p => { const v = p.clone().project(cam); return { x: (v.x + 1) / 2 * view.w, y: (1 - v.y) / 2 * view.h, z: v.z }; };
const ray = new T.Raycaster(), plane0 = new T.Vector3(), ndc = new T.Vector2();
function toDesk(x, y, far = 60) { ndc.set(x / view.w * 2 - 1, 1 - y / view.h * 2); ray.setFromCamera(ndc, cam); const d = ray.ray.direction, o = ray.ray.origin; if (d.y > -.03) return null; const t = -o.y / d.y; return t > far ? null : plane0.copy(o).addScaledVector(d, t).clone().setY(0); }
function setPose({ R: r, t }) { // 追跡の姿勢（y下・z奥）→ three（y上・z手前）
  const m = new T.Matrix4().set(r[0], r[1], r[2], t[0], -r[3], -r[4], -r[5], -t[1], -r[6], -r[7], -r[8], -t[2], 0, 0, 0, 1); cam.matrixAutoUpdate = false; cam.matrixWorldInverse.copy(m); cam.matrixWorld.copy(m).invert(); cam.matrix.copy(cam.matrixWorld); cam.matrixWorld.decompose(cam.position, cam.quaternion, cam.scale);
}
function orbitCam(dt) {
  const o = S.orbit, portrait = view.h > view.w, t = S.time; cam.matrixAutoUpdate = true; if (S.screen === 'play' || S.demo) { const q = S.demo?.look || S.sel; if (q && q.birth >= 1 && !S.roadMode && !S.road) { const k = 1 - Math.exp(-dt * 1.7); o.at.x += (q.pos.x * .82 - o.at.x) * k; o.at.z += (Math.min(1.5, q.pos.z * .7) - o.at.z) * k; } else if (S.roadMode || S.road) o.at.multiplyScalar(Math.exp(-dt * 2)); } else o.at.multiplyScalar(Math.exp(-dt * 3));
  const d = o.dist * (portrait ? 1.12 : 1), sw = reduced ? 0 : 1, p = o.pitch + Math.sin(t * .7) * .006 * sw, y = o.yaw + Math.sin(t * .53) * .009 * sw; cam.position.set(o.at.x + Math.sin(y) * Math.cos(p) * d, Math.sin(p) * d, o.at.z + Math.cos(y) * Math.cos(p) * d); cam.lookAt(o.at.x, S.screen === 'title' ? -.0 : 0, o.at.z + (S.shiftZ || 0)); cam.rotateZ(Math.sin(t * .41) * .004 * sw); cam.updateMatrixWorld();
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const viewPitch = () => { const d = new T.Vector3(); cam.getWorldDirection(d); return Math.asin(-d.y); };

/* ---------- カメラ映像 ---------- */
const video = $('cam'), small = document.createElement('canvas'), sx = small.getContext('2d', { willReadFrequently: true }); const vtex = new T.Texture(video); vtex.minFilter = vtex.magFilter = T.LinearFilter; vtex.generateMipmaps = false; vtex.colorSpace = T.NoColorSpace;
const mtex = new T.DataTexture(new Uint8Array(4), 2, 2, T.RedFormat); mtex.minFilter = mtex.magFilter = T.LinearFilter; const bg = screenQuad(vtex), fg = screenQuad(vtex, mtex); bg.visible = fg.visible = false; scene.add(bg, fg);
const hand = new HandPen(); let tracker = null, gyro = null, lastVideo = -1, lastVAt = 0, lostAt = 0;
addEventListener('deviceorientation', e => { if (e.beta != null) gyro = Math.asin(Math.max(-1, Math.min(1, Math.cos(e.beta * Math.PI / 180) * Math.cos(e.gamma * Math.PI / 180)))); });
const pitch0 = () => Math.min(1.3, Math.max(.38, gyro ?? .74));
async function startCam() {
  snd.wake(); const b = $('startCam'); b.disabled = true; tip('カメラを準備しています…', 0);
  try { const D = window.DeviceOrientationEvent; if (D?.requestPermission) D.requestPermission().catch(() => { }); } catch { }
  try {
    const dev = S.brand.camera, s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(dev ? { deviceId: { ideal: dev } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } }); video.srcObject = s; await video.play(); await new Promise(r => { const w = () => video.videoWidth ? r() : setTimeout(w, 40); w(); });
  } catch (e) { b.disabled = false; tip(e.name === 'NotAllowedError' ? 'カメラが許可されていません。ブラウザの設定で許可するか、「カメラなしでためす」で遊べます。' : 'カメラを開けませんでした。「カメラなしでためす」で遊べます。', 6000); return; }
  b.disabled = false; beginCam(); track('camera_start'); tip('机の上で指を一瞬止めると、光って描きはじめます', 6000);
}
function beginCam() {
  stopDemo(); S.cam = true; desk.visible = false; bg.visible = fg.visible = true; sun.intensity = 1.6; optics(); initTracker(); go('draw'); $('inkBtn').hidden = false;
  hand.load().catch(() => { tip('指の認識を読み込めませんでした。画面をなぞって描けます。', 6000); });
}
function initTracker() { const W = video.videoWidth, H = video.videoHeight; video.width = W; video.height = H; vtex.dispose(); const k = 320 / Math.max(W, H); small.width = Math.round(W * k / 4) * 4; small.height = Math.round(H * k / 4) * 4; tracker = new DeskTracker(small.width, small.height, .76 * Math.max(small.width, small.height)); tracker.reset(pitch0()); mtex.dispose(); mtex.image = { data: new Uint8Array((small.width >> 1) * (small.height >> 1)), width: small.width >> 1, height: small.height >> 1 }; mtex.unpackAlignment = 1; mtex.needsUpdate = true; view.sig = W + 'x' + H; }
function stopCam() { video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; S.cam = false; bg.visible = fg.visible = false; desk.visible = true; $('inkBtn').hidden = true; optics(); }
function cameraFrame(now) {
  if (video.readyState < 2 || video.currentTime === lastVideo) return; if (video.videoWidth + 'x' + video.videoHeight !== view.sig) { optics(); initTracker(); }
  lastVideo = video.currentTime; const dt = Math.min(.1, Math.max(.008, (now - lastVAt) / 1000)); lastVAt = now; const w = small.width, h = small.height; sx.drawImage(video, 0, 0, w, h); const px = sx.getImageData(0, 0, w, h).data, g = new Float32Array(w * h); for (let i = 0, k = 0; i < g.length; i++, k += 4) g[i] = px[k] * .3 + px[k + 1] * .59 + px[k + 2] * .11; vtex.needsUpdate = true;
  if (!S.strokes.length && !S.cur && !S.toys.length) { tracker.reset(pitch0()); } // まだ何も置いていない間は、今の向きを基準にし直す
  const r = tracker.step(g, (x, y) => hand.blocks(x, y)); setPose(r.pose); if (r.state === 'lost') { if (!lostAt) lostAt = now; else if (now - lostAt > 900) { tip('机をうつすと、つづきから動きます', 1200); } } else lostAt = 0;
  const t = hand.frame(video, tracker.before, tracker.pyr, w, h, now, dt, px); const m = hand.mask(px); mtex.image.data.set(m); mtex.needsUpdate = true; fg.visible = !!t;
  if (t && (S.screen === 'draw' || S.roadMode) && r.state !== 'lost') { const k = view.V[0] * view.k / w, x = (t.x - w / 2) * k + view.w / 2, y = (t.y - h / 2) * k + view.h / 2, p = toDesk(x, y); const down = S.pen === 'hold' ? S.penDown : autoPen(t.ink, x, y, now); if (t.leap && S.cur?.by === 'finger') endStroke(); if (p && down) { if (!S.cur) beginStroke(p, 'finger'); else if (S.cur.by === 'finger') extend(p); } else if (S.cur?.by === 'finger') endStroke(); S.tip = p && { p, down }; }
  else { S.tip = null; if (S.cur?.by === 'finger') endStroke(); AP.on = false; }
}
/* 机に触れたかどうかは映像では分からないので、動きで書く・離すを決める。
   指を一瞬止める=書き始め / 形が閉じる・長く止める=離す / 指を丸める=離す */
const AP = { on: false, moved: true, ax: 0, ay: 0, at: 0, sx: 0, sy: 0, far: 0, len: 0 };
function autoPen(pointing, x, y, now) {
  const u = Math.max(view.w, view.h); if (!pointing) { AP.on = false; AP.moved = true; AP.at = now; AP.ax = x; AP.ay = y; return false; }
  const d = Math.hypot(x - AP.ax, y - AP.ay); if (d > u * .013) { AP.ax = x; AP.ay = y; AP.at = now; } const still = now - AP.at;
  if (!AP.on) { if (Math.hypot(x - AP.sx, y - AP.sy) > u * .03) AP.moved = true; if (AP.moved && still > 230) { AP.on = true; AP.sx = AP.px = x; AP.sy = AP.py = y; AP.far = AP.len = 0; snd.play('tick'); } }
  else { AP.len += Math.hypot(x - AP.px, y - AP.py); AP.px = x; AP.py = y; const s = Math.hypot(x - AP.sx, y - AP.sy); AP.far = Math.max(AP.far, s); if ((AP.far > u * .045 && AP.len > u * .13 && s < Math.max(u * .016, AP.far * .17)) || (still > 620 && AP.len > u * .03)) { if (s < AP.far * .17 && S.cur) S.cur.ink.add(S.cur.ink.pts[0], 0); AP.on = false; AP.moved = false; AP.sx = x; AP.sy = y; AP.at = now; snd.play('tick'); } }
  return AP.on;
}

/* ---------- 描く ---------- */
const inkPx = () => Math.max(5.5, Math.max(view.w, view.h) * .0088) * R.getPixelRatio();
function newInk(c) { const k = new Ink(inkPx(), c); k.mat.uniforms.ref.value = cam.position.length(); world.add(k.mesh); return k; }
function beginStroke(p, by) { if (S.cur) endStroke(); if (!S.strokes.length && !S.roadMode && !S.toys.length) director.reset(); if (!S.roadMode && !S.strokes.length) director.begin(canvas); S.cur = { ink: newInk(S.roadMode ? '#4a4752' : INK), by }; S.cur.ink.add(p); S.dirtyAt = S.time; if (S.screen === 'draw') tip(''); }
function extend(p) { const k = S.cur.ink, l = k.pts[k.pts.length - 1]; if (l.distanceTo(p) > 4) return; if (k.add(p, S.cur.by === 'finger' ? .085 : .035)) { S.dirtyAt = S.time; snd.play('scratch'); } }
function endStroke() {
  const c = S.cur; S.cur = null; if (!c) return; const P = c.ink.pts; let L = 0; for (let i = 1; i < P.length; i++) L += P[i].distanceTo(P[i - 1]); if (P.length < 3 || L < (c.by === 'finger' ? .4 : .12)) { c.ink.dispose(); return; }
  if (c.by === 'finger') { const q = tidy(P.map(p => [p.x, p.z])).map(p => new T.Vector3(p[0], 0, p[1])); c.ink.set(q); }
  if (S.roadMode) return layRoad(c.ink);
  S.strokes.push({ ink: c.ink, len: L }); assist(); syncDraw();
}
/* 指の線のガタつきを取る: 飛び出した点を除き、等間隔にして、角は残しつつならす */
function tidy(p) { for (let k = 0; k < 3; k++) p = p.filter((v, i) => { if (!i || i === p.length - 1) return true; const a = p[i - 1], b = p[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]); return Math.hypot(v[0] - a[0], v[1] - a[1]) + Math.hypot(v[0] - b[0], v[1] - b[1]) < d * 1.7 + .05; }); return smooth(resample(p, .09), 7); }
const scr = ink => ink.pts.map(p => { const v = p.clone().applyMatrix4(cam.matrixWorldInverse); return [view.f * v.x / -v.z, view.f * v.y / -v.z]; });
/* 描き足し補助: 丸が2つ並んだらタイヤとみなし、スポークと溝が自動で描かれる */
function assist() {
  const list = S.strokes.filter(s => !s.auto), px = list.map(s => scr(s.ink)), W = findWheels(px); if (W.length < 2 && !(W.length && list.length > 1)) return;
  W.forEach(({ i, c }, n) => {
    const s = list[i]; if (s.deco) return; s.deco = []; const un = ([x, y]) => toDesk(x + view.w / 2, view.h / 2 - y), ring = px[i]; // ゆがんだ丸をすこし整える
    const from = s.ink.pts.map(p => p.clone()), to = ring.map(([x, y]) => { const a = Math.atan2((y - c.y) / c.ry, (x - c.x) / c.rx); return un([x + (c.x + Math.cos(a) * c.r - x) * .75, y + (c.y + Math.sin(a) * c.r - y) * .75]); }); to.push(to[0]); from.push(from[0].clone()); if (to.every(Boolean)) S.anims.push({ t: 0, d: .3, f: k => s.ink.set(from.map((p, j) => p.clone().lerp(to[j], k))) });
    const arc = (r, a, b, m = 14) => Array.from({ length: m + 1 }, (_, j) => { const q = a + (b - a) * j / m; return [c.x + Math.cos(q) * c.r * r, c.y + Math.sin(q) * c.r * r]; }), L = []; for (let j = 0; j < 12; j++) { const a = j / 12 * 2 * Math.PI + .1; L.push([[.93, 0], [.86, .05], [.77, .1]].map(([q, d]) => [c.x + Math.cos(a + d) * c.r * q, c.y + Math.sin(a + d) * c.r * q])); } L.push(arc(.66, .3, 3.1), arc(.66, 3.4, 6.2)); for (let j = 0; j < 5; j++) { const a = j / 5 * 2 * Math.PI + .3; L.push(Array.from({ length: 6 }, (_, q) => { const r = .1 + q * .1; return [c.x + Math.cos(a + r * .35) * c.r * r, c.y + Math.sin(a + r * .35) * c.r * r]; })); }
    L.forEach((l, j) => { const P = l.map(un); if (!P.every(Boolean)) return; const k = newInk(INK); k.mat.uniforms.px.value *= .72; k.set(P); k.reveal(0); const o = { ink: k, auto: true, by: s }; s.deco.push(o); S.strokes.push(o); S.anims.push({ t: -.16 - j * .03 - n * .12, d: .12, f: v => { k.reveal(v); S.dirtyAt = S.time; if (v === 1) snd.play('tick'); } }); });
  });
}
S.anims = [];
function syncDraw() { const n = S.strokes.filter(s => !s.auto).length, b = $('btnGo'); b.disabled = !n; b.classList.toggle('ready', n > 1); }
function undo() { const u = S.strokes.filter(s => !s.auto), l = u[u.length - 1]; if (!l) return; for (const s of [l, ...(l.deco || [])]) s.ink.dispose(); S.strokes = S.strokes.filter(s => s !== l && s.by !== l); syncDraw(); }
function clearDraw() { for (const s of S.strokes) s.ink.dispose(); S.strokes = []; if (S.cur) { S.cur.ink.dispose(); S.cur = null; } syncDraw(); }

/* ---------- 誕生 ---------- */
function birth(opt = {}) {
  const user = S.strokes.filter(s => !s.auto); if (!user.length) return null; const px = user.map(s => scr(s.ink)), b = bounds(px), long = Math.max(b.w, b.h), foot = toDesk((b.x0 + b.x1) / 2 + view.w / 2, view.h / 2 - b.y0) || new T.Vector3(); const depth = -foot.clone().applyMatrix4(cam.matrixWorldInverse).z;
  const t = new Toy(px, { color: S.color, size: Math.min(7, long * depth / view.f), logo: logoCanvas, ...opt }); t.pos.copy(foot); t.birth = 0; t.fromInk = S.strokes; S.strokes = []; addToy(t); S.road && S.road.dispose(); director.goLive(); snd.play('pop'); setTimer(.42, () => snd.play('birth')); setTimer(1.05, () => snd.play('land'));
  for (const w of t.wheels.filter(w => w.s > 0)) setTimer(.12, () => S.bursts.push(new Burst(world, new T.Vector3(t.pos.x + (w.steer.position.x) * t.size * t.front, w.r * t.size * .8, t.pos.z + .1), w.r * t.size * 2.5, '#ffe06a', 9, faceYaw(t), false))); if (!t.wheels.length) setTimer(.2, () => S.bursts.push(new Burst(world, t.pos.clone().add(new T.Vector3(0, t.size * .3, .1)), t.size, '#ffe06a', 13, faceYaw(t), false)));
  track('kaki_born', { kind: t.kind }); metric('born'); go('play'); return t;
}
function addToy(t) { world.add(t.root); S.toys.push(t); S.sel = t; while (S.toys.length > 6) removeToy(S.toys[0]); t.root.traverse(o => { if (o.isSprite) o.renderOrder = 20; }); }
function removeToy(t) { t.root.removeFromParent(); S.toys = S.toys.filter(o => o !== t); if (S.sel === t) S.sel = S.toys[S.toys.length - 1] || null; }
const timers = []; function setTimer(s, f) { timers.push({ at: S.time + s, f }); }
function faceYaw(t) { return Math.atan2(cam.position.x - t.pos.x, cam.position.z - t.pos.z); }
function pick(t) { for (let i = 0; i < 14; i++) { const m = .17, x = view.w * (m + Math.random() * (1 - 2 * m)), y = view.h * (.3 + Math.random() * .4), p = toDesk(x, y, 24); if (p && keep(p, t.size * .5).distanceTo(t.pos) > t.size * .9 && p.length() < 13) return p; } return null; }
function engineSound(t) { if (t.kind === 'car' && !t.eng && Math.abs(t.v) > t.size * .35) { t.eng = true; snd.play('engine', { d: 1.5 }); setTimer(1.45, () => t.eng = false); } }

/* ---------- 道 ---------- */
function layRoad(ink) { const P = ink.pts, a = P[0], b = P[P.length - 1]; let L = 0; for (let i = 1; i < P.length; i++) L += P[i].distanceTo(P[i - 1]); const closed = a.distanceTo(b) < Math.max(1.3, L * .14) && L > 6; let q = resample(smooth(P.map(p => [p.x, p.z]), 6), .22); if (closed) { { const m = q.length - 1, ex = q[0][0] - q[m][0], ez = q[0][1] - q[m][1]; q = q.map((v, i) => { const k = i / m; return [v[0] + ex * (k - .5), v[1] + ez * (k - .5)]; }); q.pop(); } q = q.concat([q[0]]); q = resample(q, .22); q.pop(); for (let k = 0; k < 10; k++) q = q.map((v, i) => { const u = q[(i + q.length - 1) % q.length], w = q[(i + 1) % q.length]; return [(u[0] + 2 * v[0] + w[0]) / 4, (u[1] + 2 * v[1] + w[1]) / 4]; }); } ink.dispose(); S.road?.dispose(); const car = S.toys.filter(t => t.kind === 'car')[0]; S.road = new Road(q.map(v => new T.Vector3(v[0], 0, v[1])), Math.min(2.4, (car ? car.size : 2.6) * .66), closed); world.add(S.road.mesh); snd.play('boing'); roadMode(false); for (const t of S.toys) { t.road = null; t.target = null; } if (!car) tip('くるまを描くと、この道を走ります', 3500); track('road'); }
function roadMode(on) { S.roadMode = on; $('btnRoad').classList.toggle('on', on); if (on) tip('机に線を引くと道になります。輪にするとぐるぐる走ります', 4500); else tip(''); }

/* ---------- 毎コマ ---------- */
/* 試し机では置物にぶつからないようにする */
function keep(p, r = 0) { if (S.cam) return p; p.z = Math.max(-4.1 + r, Math.min(5.5, p.z)); p.x = Math.max(-9.5, Math.min(11, p.x)); for (const [x, z, q] of [[-7.6, -3.3, 2.3], [-11.5, 1.4, 1.2], [11.9, 1.8, 1.6]]) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz) || .01, m = q + r; if (d < m) { p.x = x + dx / d * m; p.z = z + dz / d * m; } } return p; }
const env = { pick, sound: (n, t) => { snd.play(n); if (n === 'brake' && t) S.bursts.push(new Burst(world, t.pos.clone().add(new T.Vector3(-Math.cos(t.yaw) * t.size * .55, t.size * .3, Math.sin(t.yaw) * t.size * .55)), t.size * .5, '#ff5a48', 5, faceYaw(t), false)); } };
function step(dt, now) {
  S.time += dt; for (let i = timers.length - 1; i >= 0; i--) if (timers[i].at <= S.time) timers.splice(i, 1)[0].f(); if (S.cam) cameraFrame(now); else orbitCam(dt); S.demo?.step(dt);
  S.anims = S.anims.filter(a => { a.t += dt; if (a.t < 0) return true; const k = Math.min(1, a.t / a.d); a.f(k); return k < 1; });
  env.tilt = viewPitch(); env.toys = S.toys; env.road = S.road?.pts; env.roadClosed = S.road?.closed; env.still = S.roadMode || S.screen === 'draw' || S.hold; for (const t of S.toys) { env.faceYaw = faceYaw(t); t.update(dt, env); keep(t.pos, t.birth < 1 ? -9 : t.size * .35); engineSound(t); if (t.fromInk) { const e = t.birth; for (const s of t.fromInk) s.ink.mat.uniforms.op.value = Math.max(0, 1 - e / .1); if (e > .12) { t.fromInk.forEach(s => s.ink.dispose()); t.fromInk = null; } } }
  const br = S.toys.reduce((a, t) => t.brake > (a?.brake || .05) ? t : a, null); redPool.material.opacity = br ? br.brake * .34 : 0; if (br) { redPool.position.set(br.pos.x - Math.cos(br.yaw) * br.size * .72, .012, br.pos.z + Math.sin(br.yaw) * br.size * .72); redPool.scale.setScalar(br.size * .8); }
  S.road?.update(dt); S.bursts = S.bursts.filter(b => !b.update(dt)); for (const s of S.strokes) s.ink.update(view.res); S.cur?.ink.update(view.res); for (const t of S.toys) t.fromInk?.forEach(s => s.ink.update(view.res));
  const c = S.cam ? S.sel?.pos : S.orbit.at; if (c) { sun.target.position.set(c.x, 0, c.z); sun.position.set(c.x - 4, 11, c.z + 4.5); }
  const g = S.tip; tipGlow.visible = tipCore.visible = !!g; if (g) { const z = cam.position.distanceTo(g.p) / 10, k = g.down ? 1 + Math.sin(S.time * 30) * .12 : .55; tipGlow.position.copy(g.p); tipCore.position.copy(g.p); tipGlow.scale.setScalar(.95 * z * k); tipCore.scale.setScalar(.42 * z * k); }
  R.render(scene, cam); director.capture(canvas, now, S.cur || S.time - (S.dirtyAt || -9) < .25); label();
}
let prevT = 0; function loop(now) { requestAnimationFrame(loop); if (document.hidden) return; const dt = Math.min(.05, (now - prevT) / 1000 || .016); prevT = now; try { step(dt, now); } catch (e) { if (!loop.e) { loop.e = 1; console.error(e); } } }
function label() { const e = $('tag'), t = S.sel; if (!t || S.screen !== 'play' || S.time > (S.tagUntil || 0) || t.birth < 1) { e.hidden = true; return; } const p = toPx(t.pos.clone().setY(t.size * (t.top + .42) + t.root.position.y)); e.hidden = false; e.textContent = t.name; e.style.left = Math.max(70, Math.min(view.w - 70, p.x)) + 'px'; e.style.top = Math.max(110, p.y) + 'px'; }

/* ---------- 指・マウス ---------- */
const ptr = new Map(); let pinch = null;
canvas.addEventListener('pointerdown', e => {
  snd.wake(); S.lastTouch = performance.now(); if (S.demo && S.screen !== 'title') stopDemo(); ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now() }); try { canvas.setPointerCapture(e.pointerId); } catch { }
  if (S.screen === 'title') return; if (ptr.size === 2) { if (S.cur?.by === 'touch') { S.cur.ink.dispose(); S.cur = null; } pinch = null; return; }
  if (S.screen === 'draw' || S.roadMode) { const p = toDesk(e.clientX, e.clientY); if (p) { beginStroke(p, 'touch'); S.tip = { p, down: true }; } }
});
canvas.addEventListener('pointermove', e => {
  const q = ptr.get(e.pointerId); if (!q) return; const dx = e.clientX - q.x, dy = e.clientY - q.y; q.x = e.clientX; q.y = e.clientY; if (S.screen === 'title') return;
  if (ptr.size === 2 && !S.cam) { const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) S.orbit.dist = Math.min(18, Math.max(6, S.orbit.dist * pinch / d)); pinch = d; return; }
  if (S.cur?.by === 'touch') { const many = e.getCoalescedEvents?.(); for (const c of many?.length ? many : [e]) { const p = toDesk(c.clientX, c.clientY); if (p) { extend(p); S.tip = { p, down: true }; } } return; }
  if (S.screen === 'play' && !S.cam && ptr.size === 1 && Math.hypot(q.x - q.x0, q.y - q.y0) > 12) { q.drag = true; S.orbit.yaw -= dx * .005; S.orbit.pitch = Math.min(1.25, Math.max(.32, S.orbit.pitch + dy * .004)); }
});
function up(e) { const q = ptr.get(e.pointerId); ptr.delete(e.pointerId); pinch = null; if (!q) return; if (S.cur?.by === 'touch') { S.tip = null; endStroke(); return; } if (S.screen === 'play' && !S.roadMode && !q.drag && performance.now() - q.t < 450) tap(q.x, q.y); }
canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('wheel', e => { if (!S.cam && S.screen !== 'title') S.orbit.dist = Math.min(18, Math.max(6, S.orbit.dist * (1 + e.deltaY * .001))); }, { passive: true });
function tap(x, y) {
  let hit = null, hd = 1e9; for (const t of S.toys) { const c = toPx(t.pos.clone().setY(t.size * t.top * .5 + t.root.position.y)), depth = cam.position.distanceTo(t.pos), r = t.radius * t.size * view.f / depth, d = Math.hypot(c.x - x, c.y - y); if (d < r * .95 && d < hd) { hd = d; hit = t; } }
  if (hit) { S.sel = hit; S.tagUntil = S.time + 2.5; if (S.paint && hit.sideMesh) { ndc.set(x / view.w * 2 - 1, 1 - y / view.h * 2); ray.setFromCamera(ndc, cam); const h = ray.intersectObject(hit.sideMesh)[0]; if (h?.uv) { const u = h.uv; paintUV(hit, u); return; } } hit.jump(1); snd.play(hit.kind === 'car' ? 'horn' : hit.kind === 'fish' ? 'bubble' : 'boing'); kindsUI(); return; }
  const p = toDesk(x, y); if (p && S.sel) { S.sel.goTo(keep(p, S.sel.size * .45)); S.sel.road = null; S.bursts.push(new Burst(world, p.clone().setY(.03), .7, '#ffd84a', 7, faceYaw(S.sel))); snd.play('tick'); }
}
function paintUV(t, u) { const b = t.uvOf([0, 0]), c = t.uvOf([1, 1]), p = [(u.x - b[0]) / (c[0] - b[0]), (u.y - b[1]) / (c[1] - b[1])]; const orig = t.uvOf; t.uvOf = q => q; t.regions.length && (() => { const r = t.regions.map((g, i) => ({ i, g })).filter(o => inPoly(p, o.g.loop)).sort((a, d) => (a.g.a || 0) - (d.g.a || 0))[0]; t.uvOf = orig; if (r && r.i) { t.paint[r.i] = S.paint; t.build(t.kind, t.front); } else t.setColor(S.paint); })(); t.uvOf = t.uvOf || orig; snd.play('pop'); }
const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

/* ---------- 画面の切りかえ ---------- */
function go(s) { S.screen = s; body.dataset.screen = s; S.hold = false; if (s === 'play') { kindsUI(); S.tagUntil = S.time + 4; S.paint = null; } if (s === 'draw') { syncDraw(); } S.shiftZ = 0; optics(); }
let tipT; function tip(m, ms = 2600) { const e = $('tip'); clearTimeout(tipT); if (!m) { e.classList.remove('on'); return; } e.textContent = m; e.classList.add('on'); if (ms) tipT = setTimeout(() => e.classList.remove('on'), ms); }
COLORS.forEach((c, i) => { const b = document.createElement('button'); b.style.background = c; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', !i); b.setAttribute('aria-label', ['きいろ', 'あか', 'あお', 'みどり', 'ピンク', 'むらさき', 'オレンジ', 'しろ'][i]); b.onclick = () => { S.color = c;[...$('sw1').children].forEach(k => k.setAttribute('aria-checked', k === b)); }; $('sw1').append(b); });
function kindsUI() { const k = $('kinds'), t = S.sel; k.replaceChildren(); if (!t || KIOSK) return; for (const [id, n] of Object.entries(KINDS)) { const b = document.createElement('button'); b.textContent = n; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', t.kind === id); b.onclick = () => { if (t.kind === id) return; t.build(id); t.root.traverse(o => { if (o.isSprite) o.renderOrder = 20; }); t.jump(1.1); snd.play('pop'); S.bursts.push(new Burst(world, t.pos.clone().setY(t.size * .3), t.size, '#ffe06a', 12, faceYaw(t), false)); kindsUI(); }; k.append(b); } const f = document.createElement('button'); f.textContent = '色・むき'; f.onclick = editSheet; k.append(f); }
$('startCam').onclick = startCam; $('startDesk').onclick = () => { snd.wake(); stopDemo(); go('draw'); tip('丸を2つ描いてから、車のかたちを描いてみて', 6000); track('desk_start'); };
$('btnUndo').onclick = undo; $('btnClear').onclick = clearDraw; $('btnGo').onclick = () => { if (S.cur) endStroke(); birth(); };
$('btnMore').onclick = () => { roadMode(false); go('draw'); tip('あいている所に、つぎのおもちゃを描こう', 3000); }; $('btnRoad').onclick = () => { if (S.road && !S.roadMode) { S.road.dispose(); S.road = null; for (const t of S.toys) { t.road = null; t.onRoad = false; } } roadMode(!S.roadMode); };
$('btnTake').onclick = () => takeSheet(); $('btnMenu').onclick = menuSheet; $('btnBox').onclick = boxSheet;
{ const b = $('inkBtn'), st = () => { $('inkState').textContent = S.pen === 'auto' ? 'じどう' : 'おす間だけ'; b.classList.toggle('on', S.pen === 'auto'); }; let at = 0; st(); b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); at = performance.now(); S.penDown = true; S.was = S.pen; S.pen = 'hold'; b.classList.add('down'); }; b.onpointerup = b.onpointercancel = () => { S.penDown = false; b.classList.remove('down'); if (performance.now() - at < 260) { S.pen = S.was === 'auto' ? 'hold' : 'auto'; tip(S.pen === 'auto' ? '指を一瞬止めると描きはじめ、形が閉じると離れます' : 'このボタンを押している間だけ、インクが出ます', 3200); } st(); }; b.oncontextmenu = e => e.preventDefault(); }

/* ---------- シート（下から出る画面） ---------- */
const sheet = $('sheet'), sb = $('sheetBody'); let back = null; function open(html) { sb.innerHTML = html; sheet.hidden = false; back = document.activeElement; $('sheetX').focus({ preventScroll: true }); S.hold = false; } function close() { sheet.hidden = true; const v = sb.querySelector('video'); if (v) v.pause(); sb.innerHTML = ''; back?.focus?.({ preventScroll: true }); }
$('sheetX').onclick = close; sheet.onclick = e => { if (e.target === sheet) close(); }; addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) close(); });
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';'); const ico = n => `<svg><use href="#i-${n}"/></svg>`; const pro = () => isPro() ? '' : '<span class="pro">スタジオパス</span>'; const needPro = f => { if (isPro()) return f(); track('paywall_open'); window.KakiBilling?.openPaywall(); };
function editSheet() { const t = S.sel; if (!t) return; open(`<h2>「${esc(t.name)}」の色とむき</h2><p>色をえらぶと全体が変わります。「部分をぬる」をつけると、おもちゃの窓やもようをタップして塗れます。</p><div class="sw" id="sw2"></div><div class="form"><label for="nm">なまえ</label><input id="nm" maxlength="16" value="${esc(t.name)}"></div><div class="acts"><button class="mid" id="flip">むきを反対にする</button><button class="mid" id="part">部分をぬる</button><button class="mid" id="away">かたづける</button></div>`); COLORS.concat('#3a3740').forEach(c => { const b = document.createElement('button'); b.style.background = c; b.setAttribute('aria-label', c); b.onclick = () => { S.partColor = c; t.setColor(c);[...$('sw2').children].forEach(k => k.setAttribute('aria-checked', k === b)); snd.play('tick'); }; $('sw2').append(b); }); $('nm').oninput = e => { t.name = e.target.value || t.name; }; $('flip').onclick = () => { t.build(t.kind, -t.front); close(); }; $('part').onclick = () => { S.paint = S.partColor || '#ffffff'; close(); tip('おもちゃの塗りたい所をタップ（もう一度「色・むき」で終わり）', 4000); }; $('away').onclick = () => { removeToy(t); close(); kindsUI(); if (!S.toys.length) go('draw'); }; S.paint = null; }

/* 動画 */
let film = null; function filmState(s, blob) { const l = $('filmLabel'), b = $('btnFilm'); b.classList.toggle('rec', director.state === 'on'); if (s === 'making') l.textContent = '作成中…'; if (s === 'done') { film = blob; l.textContent = 'できた！'; b.classList.add('on'); metric('film'); if (!KIOSK) tip('動画ができました。「できた！」から見られます', 4000); S.onFilm?.(blob); } if (s === 'failed') l.textContent = '動画'; }
$('btnFilm').onclick = async () => { if (!canDirect() || director.off) { tip('このブラウザは動画づくりに対応していません。最新のChromeかSafariでお試しください。', 5000); return; } if (film) return filmSheet(); if (director.state === 'on') { if (director.live && director.time - director.liveBase < 1.2) { tip('撮影中です。もう少し動かしてね'); return; } const f = await director.finish(); if (f) filmSheet(); return; } if (director.state === 'idle') { await director.begin(canvas); director.goLive(); if (director.state === 'on') { $('filmLabel').textContent = '撮影中'; $('btnFilm').classList.add('rec'); tip('撮影をはじめました。もう一度押すと止まります'); } } };
function filmSheet() { const u = URL.createObjectURL(film); open(`<h2>動画ができました</h2><video src="${u}" controls playsinline loop autoplay></video><div class="acts"><button class="big" id="shareV">送る・保存する</button><button class="mid" id="again">撮りなおす</button></div>${isPro() || licensed() ? '' : `<p style="margin-top:14px">すみに「カキウゴク」の名前が入ります。スタジオパスなら名前なしで、画質も上がります。</p><button class="mid" id="nomark">スタジオパスを見る</button>`}`); $('shareV').onclick = async () => { const f = new File([film], 'kakiugoku.mp4', { type: 'video/mp4' }); track('film_share'); if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], text: '机に描いた線が、立体になって走りだした！ #カキウゴク https://kakiugoku.com/' }); return; } catch (e) { if (e.name === 'AbortError') return; } } save(film, 'kakiugoku.mp4'); }; $('again').onclick = () => { film = null; $('filmLabel').textContent = '動画'; $('btnFilm').classList.remove('on'); close(); $('btnFilm').click(); }; if ($('nomark')) $('nomark').onclick = () => needPro(() => { }); }
function save(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

/* もちかえる */
function takeSheet() { const t = S.sel; if (!t) return; open(`<h2>「${esc(t.name)}」をもちかえる</h2><div class="cards"><button class="card-b" id="tLink">${ico('gift')}<span><b>リンクで渡す</b><small>受けとった人の机でも、このおもちゃが走ります</small></span></button><button class="card-b" id="tPaper">${ico('pen')}<span><b>ペーパークラフトにする</b><small>A4に印刷して、切って貼ると本物のおもちゃに</small></span>${pro()}</button><button class="card-b" id="t3d">${ico('box')}<span><b>3Dプリント用データ</b><small>長さ8cmのSTLファイル</small></span>${pro()}</button><button class="card-b" id="tBox">${ico('box')}<span><b>おもちゃ箱に入れる</b><small>${isPro() ? 'いくつでも入ります' : 'この端末に3つまで無料で入ります'}</small></span></button></div>`); $('tLink').onclick = () => linkSheet(t); $('tPaper').onclick = () => paperSheet(t); $('t3d').onclick = () => needPro(() => { save(toSTL(t), 'kakiugoku.stl'); track('stl'); }); $('tBox').onclick = () => { const a = store.get('kakiToys', []); if (a.length >= (isPro() ? 60 : 3)) { if (isPro()) tip('おもちゃ箱がいっぱいです'); else needPro(() => { }); return; } a.unshift({ ...t.toJSON(), z: +t.size.toFixed(2), i: thumb(t) }); if (store.set('kakiToys', a)) { close(); tip('おもちゃ箱に入れました'); } else tip('この端末の保存場所がいっぱいです'); }; }
function thumb(t) { const c = document.createElement('canvas'), k = t.sideCanvas; c.width = 160; c.height = 120; const x = c.getContext('2d'), b = bounds([...t.parts.map(p => p.loop), ...(t.wheelsIn || []).map(w => [[w.x - w.r, w.y - w.r], [w.x + w.r, w.y + w.r]]), ...t.limbs]), s = Math.min(148 / b.w, 108 / b.h), f = ([X, Y]) => [80 + (X - (b.x0 + b.x1) / 2) * s * t.front, 60 - (Y - (b.y0 + b.y1) / 2) * s]; x.lineJoin = x.lineCap = 'round'; x.strokeStyle = INK; x.lineWidth = 4; for (const p of t.parts) { x.beginPath(); p.loop.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](...f(q))); x.closePath(); x.fillStyle = t.color; x.fill(); x.stroke(); } for (const r of t.regions.filter(r => r.role !== 'main')) { x.beginPath(); r.loop.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](...f(q))); x.closePath(); x.fillStyle = r.role === 'glass' ? '#2f8796' : '#fff'; x.fill(); x.lineWidth = 2; x.stroke(); } for (const l of t.limbs) { x.lineWidth = 5; x.beginPath(); l.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](...f(q))); x.stroke(); } for (const w of t.wheelsIn || []) { const [X, Y] = f([w.x, w.y]); for (const [r, c2] of [[1, INK], [.6, '#fff6dc'], [.28, t.color]]) { x.beginPath(); x.arc(X, Y, w.r * s * r, 0, 7); x.fillStyle = c2; x.fill(); } } return c.toDataURL('image/png'); }
const b64 = { enc: u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), dec: s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)) };
async function pipe(u, s) { return new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(s)).arrayBuffer()); }
async function toyUrl(t) { const j = { ...t.toJSON(), z: +t.size.toFixed(2) }; if (S.brand.name) j.w = S.brand.name.slice(0, 30); try { const r = await fetch('/api/toy', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(j) }); const d = await r.json(); if (r.ok && d.id) return location.origin + '/?t=' + d.id; } catch { } return location.origin + '/#t=' + b64.enc(await pipe(new TextEncoder().encode(JSON.stringify(j)), new CompressionStream('deflate-raw'))); }
async function linkSheet(t) { open('<h2>リンクを作っています…</h2>'); const u = await toyUrl(t); if (sheet.hidden) return; open(`<h2>「${esc(t.name)}」を渡す</h2><div class="qr"><canvas id="qrc"></canvas><div><p>スマホのカメラでQRコードを読むと、その人の机にこのおもちゃが出てきます。</p><p>送られるのは描いた線と色だけです。カメラの映像は送りません。${u.includes('?t=') ? 'リンクは180日使えます。' : ''}</p></div></div><div class="acts"><button class="big" id="shU">リンクを送る</button><button class="mid" id="cpU">リンクをコピー</button></div>`); try { window.KakiQR.draw($('qrc'), u); } catch { $('qrc').hidden = true; } $('shU').onclick = async () => { track('toy_share'); if (navigator.share) { try { await navigator.share({ url: u, text: `「${t.name}」を机で走らせてみて！` }); return; } catch (e) { if (e.name === 'AbortError') return; } } copy(u); }; $('cpU').onclick = () => copy(u); }
function copy(u) { navigator.clipboard.writeText(u).then(() => tip('コピーしました'), () => tip('コピーできませんでした')); }
function paperSheet(t) { const P = paperCraft(t, { shop: S.brand.name, coupon: S.brand.coupon }); if (!P) { tip('線だけのおもちゃは、ペーパークラフトにできません'); return; } open(`<h2>ペーパークラフト</h2><p>A4用紙${P.length}枚。切って、折って、貼ると、机の上に本物が立ちます。</p><div class="pvs">${P.map(p => `<div>${p}</div>`).join('')}</div><div class="acts"><button class="big" id="pr">印刷する・PDFにする</button></div>${isPro() ? '' : '<p style="margin-top:12px">印刷にはスタジオパス（24時間300円から）が必要です。</p>'}`); $('pr').onclick = () => needPro(() => { track('paper_print'); metric('print'); if (!printPages(P, t.name + ' ペーパークラフト')) tip('印刷画面を開けませんでした。ポップアップを許可してください。', 5000); }); }
function boxSheet() { const a = store.get('kakiToys', []); open(`<h2>おもちゃ箱</h2>${a.length ? '<p>タップすると机に出てきます。</p>' : '<p>まだ空っぽです。おもちゃを作って「もちかえる」から入れると、いつでも呼び出せます。</p>'}<div class="grid">${a.map((j, i) => `<div class="toyc"><button class="call" data-i="${i}"><img src="${esc(j.i || '')}" alt="">${esc(j.n || '')}</button><button class="del" data-d="${i}" aria-label="${esc(j.n || '')}をすてる">${ico('x')}</button></div>`).join('')}</div>`); sb.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { close(); summon(a[b.dataset.i]); }); sb.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { a.splice(+b.dataset.d, 1); store.set('kakiToys', a); boxSheet(); }); }
function summon(j, at) { clearDraw(); const t = Toy.fromJSON(j, { size: Math.min(6, Math.max(1.2, +j.z || 3)), logo: logoCanvas }); const p = at || toDesk(view.w * (.35 + Math.random() * .3), view.h * .55) || new T.Vector3(); t.pos.copy(p); t.birth = 1; t.y = 1.6; t.vy = .1; addToy(t); snd.play('birth'); S.bursts.push(new Burst(world, p.clone().setY(t.size * .3), t.size, '#ffe06a', 13, faceYaw(t), false)); t.yaw = faceYaw(t) + (t.front < 0 ? Math.PI : 0) - .45 * t.front; go('play'); return t; }
function menuSheet() { open(`<h2>メニュー</h2><div class="cards"><button class="card-b" id="mCam">${ico('cam')}<span><b>${S.cam ? 'カメラをとめる' : 'カメラで机に描く'}</b><small>${S.cam ? '試し机にもどります' : 'いまのおもちゃは片づきます'}</small></span></button><button class="card-b" id="mSnd">${ico('snd')}<span><b>音：${snd.on ? 'あり' : 'なし'}</b><small>タップで切りかえ</small></span></button><button class="card-b" id="mPlan">${ico('film')}<span><b>スタジオパス</b><small>${isPro() ? '有効です' : '名前なし動画・紙工作・3Dデータ。24時間300円から'}</small></span></button></div><div class="links"><a href="/guide/">使い方</a><a href="/lp/">できること・料金</a><a href="/business/">お店・イベントで使う</a><a href="/?kiosk=1&setup=1">お店の設定</a><a href="/classic/">従来版（ホワイトボード・図鑑）</a><a href="/privacy/">プライバシー</a><a href="/terms/">規約・特商法表示</a></div>`); $('mCam').onclick = () => { close(); reset(); if (S.cam) { stopCam(); go('draw'); } else startCam(); }; $('mSnd').onclick = () => { snd.on = !snd.on; store.set('kakiSound', snd.on); menuSheet(); }; $('mPlan').onclick = () => { close(); window.KakiBilling?.openPaywall(); }; }
function reset() { clearDraw(); for (const t of S.toys.slice()) removeToy(t); S.road?.dispose(); S.road = null; roadMode(false); director.reset(); film = null; $('filmLabel').textContent = '動画'; $('btnFilm').classList.remove('on', 'rec'); S.orbit.at.set(0, 0, 0); }

/* ---------- お店モード ---------- */
const DID = S.brand.id || 'shop'; function metric(type) { if (!KIOSK || !['born', 'draw'].includes(type)) return; fetch('/api/metrics', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ displayId: DID, type }) }).catch(() => { }); }
async function setupSheet() {
  let cams = []; try { cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch { } const b = S.brand; open(`<h2>お店の設定</h2><p>この端末だけに保存されます。お店プラン・イベントプランを購入した端末では「お試し中」の表示と、動画のカキウゴクの名前が消えます。</p><div class="form"><label for="fN">お店・イベントの名前</label><input id="fN" maxlength="30" value="${esc(b.name || '')}"><label for="fL">ロゴ（おもちゃの側面・動画・画面に入ります）</label><input id="fL" type="file" accept="image/png,image/jpeg,image/webp"><label for="fC">紙工作に入れるひとこと（特典など）</label><input id="fC" maxlength="40" value="${esc(b.coupon || '')}" placeholder="例：この紙を見せるとステッカー進呈"><label for="fI">計測用の番号（半角英数）</label><input id="fI" maxlength="40" value="${esc(b.id || '')}" placeholder="shop01"><label for="fV">使うカメラ</label><select id="fV"><option value="">自動（背面カメラ）</option>${cams.map((c, i) => `<option value="${esc(c.deviceId)}" ${c.deviceId === b.camera ? 'selected' : ''}>${esc(c.label || 'カメラ' + (i + 1))}</option>`).join('')}</select></div><div class="acts"><button class="big" id="fS">保存してはじめる</button><a class="mid" href="/business/#pricing">料金を見る</a></div>`);
  $('fS').onclick = async () => { const n = { name: $('fN').value.trim(), coupon: $('fC').value.trim(), id: $('fI').value.replace(/[^\w-]/g, ''), camera: $('fV').value, logo: b.logo }; const f = $('fL').files[0]; if (f) { const im = await createImageBitmap(f), k = Math.min(1, 480 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); n.logo = c.toDataURL('image/png'); } if (!store.set('kakiBrand', n)) { tip('保存できませんでした。ロゴを小さくしてください。'); return; } location.href = '/?kiosk=1'; };
}
let kq; async function kioskQR(t) { kq?.remove(); const u = await toyUrl(t); if (!S.toys.includes(t)) return; kq = document.createElement('div'); kq.className = 'kioskqr'; const c = document.createElement('canvas'); kq.append(c, 'スマホにもちかえる'); try { window.KakiQR.draw(c, u); body.append(kq); } catch { } }
if (KIOSK) { const n = document.createElement('div'); n.className = 'kiosk-note'; n.textContent = 'お試し中'; const show = () => { n.hidden = licensed(); }; body.append(n); setInterval(() => { show(); const idle = performance.now() - Math.max(S.lastTouch, hand.at); if (S.screen !== 'title' && idle > 45000) { reset(); kq?.remove(); if (S.cam) { go('draw'); tip('机に指で描いてみてね', 0); } else { go('title'); startDemo(); } S.lastTouch = performance.now(); } const t = S.sel; if (t && !t.qr && S.screen === 'play' && t.birth >= 1) { t.qr = 1; kioskQR(t); } }, 1000); addEventListener('load', show); }

/* ---------- お手本（タイトル画面で流れる） ---------- */
const C = (x, y, r, a0 = 1.9, n = 34) => Array.from({ length: n + 1 }, (_, i) => [x + r * Math.cos(a0 - i / n * 6.34), y + r * Math.sin(a0 - i / n * 6.34)]);
export const SAMPLES = {
  truck: { color: 0, s: [C(-1.15, -.95, .62), C(1.05, -.95, .62), [[-1.95, -.2], [1.75, -.17], [1.84, -.05], [1.82, .38], [1.7, .5], [.75, .56], [.3, 1.33], [.16, 1.42], [-.72, 1.42], [-.84, 1.34], [-.92, .5], [-1.9, .42], [-1.96, .3], [-1.95, -.2]], [[-.62, .62], [-.58, 1.16], [.08, 1.16], [.42, .62], [-.62, .62]], [[-.1, .42], [-.42, .14], [-.16, .16], [-.38, -.08], [.16, .22], [-.1, .2], [.1, .42], [-.1, .42]]] },
  fish: { color: 2, s: [[[1.7, .1], [1.1, .75], [.2, .95], [-.7, .6], [-1.15, .15], [-1.8, .8], [-1.75, -.65], [-1.15, -.05], [-.6, -.5], [.3, -.75], [1.2, -.5], [1.7, .1]], C(1.0, .25, .13)] },
  bear: { color: 6, s: [[[-.75, 1.0], [-1.05, 1.55], [-.45, 1.45], [0, 1.52], [.45, 1.45], [1.05, 1.55], [.75, 1.0], [.95, .4], [.7, -.3], [0, -.55], [-.7, -.3], [-.95, .4], [-.75, 1.0]], C(-.33, .55, .12), C(.33, .55, .12), [[-.4, -.45], [-.42, -1.3], [-.55, -1.32]], [[.4, -.45], [.42, -1.3], [.55, -1.32]]] },
  bus: { color: 1, s: [C(-1.25, -.75, .42), C(1.15, -.75, .42), [[-2.0, -.35], [-2.0, 1.15], [-1.9, 1.3], [1.6, 1.3], [1.85, 1.1], [2.0, .3], [2.0, -.35], [-2.0, -.35]], [[-1.75, .35], [-1.75, .98], [-.95, .98], [-.95, .35], [-1.75, .35]], [[-.7, .35], [-.7, .98], [.1, .98], [.1, .35], [-.7, .35]], [[.35, .35], [.35, .98], [1.3, .98], [1.5, .35], [.35, .35]]] }
};
class Demo {
  constructor(names, o = {}) { this.names = names; this.n = 0; this.o = o; this.g = this.run(); this.wait = .5; }
  step(dt) { this.wait -= dt; let guard = 0; while (this.wait <= 0 && guard++ < 60) { const r = this.g.next(); if (r.done) { this.done = true; S.demo = null; handModel.visible = false; return; } this.wait += r.value; } }
  *run() {
    const o = this.o; do {
      const sm = SAMPLES[this.names[this.n++ % this.names.length]], por = view.h > view.w, k = o.scale || (por ? view.w * .2 : Math.min(view.w * .105, view.h * .165)), cx = view.w * (o.x ?? .5), cy = view.h * (o.y ?? (por ? .36 : .4)), P = ([x, y]) => toDesk(cx + x * k, cy - y * k); S.color = COLORS[sm.color]; handModel.visible = o.hand !== false; const sp = o.speed || 1;
      for (const s of sm.s) { const q = resample(s, .07), a = P(q[0]); yield* this.move(a, .22 / sp); beginStroke(a, 'demo'); for (const v of q.slice(1)) { const p = P(v); if (!p) break; this.hand(p); S.tip = { p, down: true }; if (S.cur) extend(p); yield .0165 / sp; } S.tip = null; endStroke(); yield .1 / sp; }
      yield .55; for (let i = 0; i < 14; i++) { handModel.position.x += .32; handModel.position.y += .12; handModel.position.z += .3; yield .016; } handModel.visible = false; const t = birth(); S.screen = body.dataset.screen; if (o.title) go('title'); this.look = o.follow === false ? null : t; if (o.after) { yield* o.after(t); } else { yield 1.5; for (const [x, y] of [[.72, .46], [.3, .5], [.62, .36], [.5, .5]]) { const p = toDesk(view.w * x, view.h * y); if (p) t.goTo(keep(p, t.size * .5)); yield 2.3; } } if (o.loop) { yield .4; while (S.toys.length) { removeToy(S.toys[0]); } this.look = null; yield .5; }
    } while (o.loop);
  }
  hand(p) { handModel.position.copy(p); } *move(p, d) { const a = handModel.position.clone(), n = 9; for (let i = 1; i <= n; i++) { const t = i / n, e = t * t * (3 - 2 * t); handModel.position.lerpVectors(a, p, e); handModel.position.y = Math.sin(t * Math.PI) * .5; yield d / n; } handModel.position.copy(p); }
}
function startDemo() { S.demo = new Demo(['truck', 'fish', 'bus', 'bear'], { loop: true, title: true }); } function stopDemo() { if (!S.demo) return; S.demo = null; handModel.visible = false; S.tip = null; S.cur = null; reset(); timers.length = 0; S.anims = []; }

/* ---------- はじまり ---------- */
resize(); addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 250));
async function boot() {
  let j = null; const id = Q.get('t'), h = location.hash.match(/^#t=([\w-]+)$/); try { if (id && /^[\w-]{6,16}$/.test(id)) { const r = await fetch('/api/toy?id=' + id); if (r.ok) j = await r.json(); else tip('このおもちゃのリンクは期限が切れています', 5000); } else if (h) j = JSON.parse(new TextDecoder().decode(await pipe(b64.dec(h[1]), new DecompressionStream('deflate-raw')))); } catch { tip('おもちゃを読みこめませんでした', 4000); }
  if (j && Array.isArray(j.s)) { try { const t = summon(j); tip(`${j.w ? j.w + 'から、' : ''}「${t.name}」がやってきた！ タップしてみて`, 5000); track('toy_open'); } catch (e) { console.warn(e); startDemo(); } } else if (!MANUAL) startDemo();
  if (Q.has('setup')) setupSheet(); if (!MANUAL) requestAnimationFrame(loop);
}
window.KAKI = { S, snd, step, go, birth, toDesk, beginStroke, extend, endStroke, Demo, SAMPLES, summon, hand, director, reset, startCam, beginCam, video, view, cam, layRoad, roadMode, takeSheet, paperSheet, paperCraft, toSTL, Toy, T, world, get tracker() { return tracker; }, get film() { return film; }, setHandColor() { } };
boot();
