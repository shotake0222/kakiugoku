/* カキウゴク 画面まわりの3D部品: 映像の背景・試し机・インクの線・道・はじける線・お手本の手 */
import * as T from '/vendor/three.js';
import { INK } from './toy.js';
const toonRamp = () => { const g = new T.DataTexture(new Uint8Array([190, 190, 190, 255, 255, 255, 255, 255]), 2, 1, T.RGBAFormat); g.minFilter = g.magFilter = T.NearestFilter; g.needsUpdate = true; return g; };
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

/* 映像をそのまま全画面に貼る板。alphaを渡すと「手だけ」を上に重ねる */
export function screenQuad(tex, alpha) {
  const m = new T.ShaderMaterial({ uniforms: { t: { value: tex }, a: { value: alpha || null }, s: { value: new T.Vector2(1, 1) } }, vertexShader: 'varying vec2 v;uniform vec2 s;void main(){v=(uv-.5)*s+.5;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: alpha ? 'varying vec2 v;uniform sampler2D t,a;void main(){gl_FragColor=vec4(texture2D(t,v).rgb,smoothstep(.25,.75,texture2D(a,vec2(v.x,1.-v.y)).r));}' : 'varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=vec4(texture2D(t,v).rgb,1.);}', depthTest: false, depthWrite: false, transparent: !!alpha });
  const q = new T.Mesh(new T.PlaneGeometry(2, 2), m); q.frustumCulled = false; q.renderOrder = alpha ? 900 : -900; return q;
}

/* 机に貼り付くインク線（画面上の太さを保つ） */
export class Ink {
  constructor(px, color = INK) { this.pts = []; this.mat = new T.ShaderMaterial({ uniforms: { px: { value: px }, res: { value: new T.Vector2(1, 1) }, ref: { value: 10 }, color: { value: new T.Color(color) }, head: { value: 1e9 }, op: { value: 1 } }, vertexShader: `attribute vec3 prev,next;attribute float side,len,wd;uniform float px,ref;uniform vec2 res;varying float vl;varying float vs;
    void main(){vl=len;vs=side;vec4 c=projectionMatrix*modelViewMatrix*vec4(position,1.),a=projectionMatrix*modelViewMatrix*vec4(prev,1.),b=projectionMatrix*modelViewMatrix*vec4(next,1.);vec2 d=(b.xy/b.w-a.xy/a.w)*res;float l=length(d);d=l>1e-4?d/l:vec2(1.,0.);vec2 n=vec2(-d.y,d.x);c.xy+=n*side*wd*px*.95*ref/res;vec4 m=modelViewMatrix*vec4(position,1.);m.z+=.16;vec4 k=projectionMatrix*m;c.z=k.z/k.w*c.w;gl_Position=c;}`, fragmentShader: 'uniform vec3 color;uniform float head,op;varying float vl;varying float vs;void main(){if(vl>head)discard;gl_FragColor=vec4(color,op*(1.-smoothstep(.84,1.,abs(vs))));}', transparent: true, depthWrite: false, side: T.DoubleSide }); this.mat.uniforms.color.value.convertLinearToSRGB(); this.mesh = new T.Mesh(new T.BufferGeometry(), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.total = 0; }
  add(p, min = .03) { const l = this.pts[this.pts.length - 1]; if (l && l.distanceTo(p) < min) return false; this.pts.push(p.clone()); this.dirty = true; return true; }
  set(pts) { this.pts = pts; this.dirty = true; }
  update(res) {
    this.mat.uniforms.res.value.copy(res); if (!this.dirty) return; this.dirty = false; const src = this.pts; if (src.length < 2) { this.mesh.visible = false; return; } const P = [], PA = [], PB = [], src1 = src.length - 1; src.forEach((p, i) => { const a = src[Math.max(0, i - 1)], b = src[Math.min(src1, i + 1)], u = p.clone().sub(a), v = b.clone().sub(p), sharp = i && i < src1 && u.dot(v) < .82 * u.length() * v.length(); if (sharp) { const o = u.normalize().multiplyScalar(.035), q = v.normalize().multiplyScalar(-.035); P.push(p.clone().add(o), p, p.clone().add(q)); PA.push(a, a, p.clone().add(q).sub(v)); PB.push(p.clone().add(o).add(u), b, b); } else { P.push(p); PA.push(a); PB.push(b); } }); const n = P.length; if (n < 2) { this.mesh.visible = false; return; } this.mesh.visible = true;
    const pos = new Float32Array(n * 6), pr = new Float32Array(n * 6), nx = new Float32Array(n * 6), sd = new Float32Array(n * 2), ln = new Float32Array(n * 2), wd = new Float32Array(n * 2), ix = []; let L = 0;
    for (let i = 0; i < n; i++) { if (i) L += P[i].distanceTo(P[i - 1]); const a = PA[i], b = PB[i], t = Math.min(1, .5 + Math.min(i, n - 1 - i) * .22) * (1 + .1 * Math.sin(i * .9)); for (let s = 0; s < 2; s++) { const k = i * 2 + s; P[i].toArray(pos, k * 3); a.toArray(pr, k * 3); b.toArray(nx, k * 3); sd[k] = s ? 1 : -1; ln[k] = L; wd[k] = t; } if (i) ix.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2); }
    this.total = L; const g = new T.BufferGeometry(), A = (k, v, c) => g.setAttribute(k, new T.BufferAttribute(v, c)); A('position', pos, 3); A('prev', pr, 3); A('next', nx, 3); A('side', sd, 1); A('len', ln, 1); A('wd', wd, 1); g.setIndex(ix); this.mesh.geometry.dispose(); this.mesh.geometry = g;
  }
  reveal(k) { this.mat.uniforms.head.value = k >= 1 ? 1e9 : this.total * k; }
  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); this.mesh.removeFromParent(); }
}

/* 描いた道 */
export class Road {
  constructor(pts, width, closed) { this.pts = pts; this.closed = closed; const n = pts.length, P = [], U = [], I = [], m = closed ? n + 1 : n; let L = 0; for (let i = 0; i < m; i++) { const p = pts[i % n], a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], d = new T.Vector3().subVectors(b, a).setY(0).normalize(); if (i) L += p.distanceTo(pts[(i - 1) % n]); for (const s of [-1, 1]) { P.push(p.x - d.z * s * width / 2, .004, p.z + d.x * s * width / 2); U.push(s * .5 + .5, L / width); } if (i) I.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); this.len = L / width;
    this.mat = new T.ShaderMaterial({ uniforms: { head: { value: 0 }, L: { value: this.len }, c: { value: closed ? 1 : 0 } }, side: T.DoubleSide, transparent: true, depthWrite: false, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 v;uniform float head,L,c;void main(){if(v.y>head)discard;float e=abs(v.x-.5)*2.;float cap=c>.5?1.:min(v.y,L-v.y);float d=c>.5?0.:smoothstep(0.,.0,0.)+max(0.,.5-cap)*2.;if(c<.5&&cap<.5&&length(vec2(e*.5,.5-cap))>.5)discard;float r=c<.5&&cap<.5?length(vec2(e*.5,.5-cap))*2.:e;vec3 k=vec3(.30,.295,.33);k+=(fract(sin(dot(floor(v*60.),vec2(12.9,78.2)))*43758.5)-.5)*.035;if(r>.74&&r<.81)k=vec3(1.,.965,.86);if(r>.93)k=vec3(.09,.075,.06);if(e<.055&&fract(v.y*1.3)<.55&&r<.7)k=vec3(1.,.75,.12);gl_FragColor=vec4(k,.96);}` });
    this.mesh = new T.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.t = 0; }
  update(dt) { this.t += dt; this.mat.uniforms.head.value = this.len * Math.min(1, this.t / .8) + .01; }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

/* 黄色や赤の、はじける線 */
export class Burst {
  constructor(scene, p, size, color = '#ffd84a', n = 9, face = 0, up = true) { this.g = new T.Group(); this.g.position.copy(p); this.g.rotation.y = face; this.t = 0; this.items = []; const k = new T.MeshBasicMaterial({ color: INK }), c = new T.MeshBasicMaterial({ color }); for (let i = 0; i < n; i++) { const a = up ? Math.PI * (i + .5) / n : i / n * 2 * Math.PI, m = new T.Group(), l = size * (.1 + (i % 3) * .025); m.add(new T.Mesh(new T.BoxGeometry(l + size * .022, size * .046, .01), k)); const f = new T.Mesh(new T.BoxGeometry(l, size * .024, .014), c); f.position.z = .004; m.add(f); m.rotation.z = a; this.g.add(m); this.items.push({ m, a }); } this.size = size; scene.add(this.g); }
  update(dt) { this.t += dt; const k = this.t / .45, e = 1 - (1 - Math.min(1, k)) ** 3; for (const { m, a } of this.items) { const r = this.size * (.5 + e * .32); m.position.set(Math.cos(a) * r, Math.sin(a) * r, 0); m.scale.set(1 - Math.max(0, k - .5) * 2, 1, 1); } if (k >= 1) { this.g.removeFromParent(); return true; } }
}

/* カメラなしで遊べる机。窓の光が差すキッチンのカウンター */
export function makeDesk() {
  const g = new T.Group(), std = (c, r = .6, o = {}) => new T.MeshStandardMaterial({ color: c, roughness: r, ...o }); const add = (geo, m, x, y, z, ry = 0, cast = true) => { const q = new T.Mesh(geo, m); q.position.set(x, y, z); q.rotation.y = ry; q.castShadow = cast; q.receiveShadow = true; g.add(q); return q; };
  const [c, x] = cv(1024, 1024); x.fillStyle = '#d9d2c6'; x.fillRect(0, 0, 1024, 1024); let s = 5; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 6500; i++) { const r = rnd() * 1.7 + .3; x.fillStyle = ['rgba(120,105,90,.34)', 'rgba(255,255,255,.5)', 'rgba(90,85,80,.3)', 'rgba(190,150,110,.36)'][i & 3]; x.beginPath(); x.ellipse(rnd() * 1024, rnd() * 1024, r * (1 + rnd()), r, rnd() * 3, 0, 7); x.fill(); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(9, 9); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; add(new T.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ map: t, roughness: .55 }), 0, 0, 0, 0, false).position.y = -.002;
  // 窓から差す光の帯
  const [lc, lx] = cv(256, 64); const lg = lx.createLinearGradient(0, 0, 0, 64); lg.addColorStop(0, 'rgba(255,250,235,0)'); lg.addColorStop(.5, 'rgba(255,250,235,.85)'); lg.addColorStop(1, 'rgba(255,250,235,0)'); lx.fillStyle = lg; lx.fillRect(0, 0, 256, 64); lx.globalCompositeOperation = 'destination-in'; const l2 = lx.createLinearGradient(0, 0, 256, 0); l2.addColorStop(0, 'rgba(0,0,0,0)'); l2.addColorStop(.25, '#000'); l2.addColorStop(1, '#000'); lx.fillStyle = l2; lx.fillRect(0, 0, 256, 64); for (const [px, pz, w] of [[7.4, 3.6, 1.1], [9, 2.2, .45]]) { const m = new T.Mesh(new T.PlaneGeometry(13, w).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(lc), transparent: true, depthWrite: false })); m.position.set(px, .001, pz); m.rotation.y = -.62; m.renderOrder = 1; g.add(m); }
  // 壁と腰板
  add(new T.BoxGeometry(60, 2.2, .5), new T.MeshStandardMaterial({ map: t, roughness: .6 }), 0, 1.1, -9.6); add(new T.BoxGeometry(60, 16, .4), std('#efe7da', .95), 0, 10, -9.9, 0, false);
  // ケーキ型・粉のびん・パン・ミル・鍋・ボード
  const pan = std('#26262a', .38, { metalness: .5, side: T.DoubleSide }); add(new T.CylinderGeometry(2.1, 2, 1.5, 48, 1, true), pan, -7.6, .75, -3.3); add(new T.CylinderGeometry(2, 2, .05, 48), pan, -7.6, .05, -3.3); add(new T.TorusGeometry(2.1, .06, 10, 60).rotateX(Math.PI / 2), pan, -7.6, 1.5, -3.3);
  add(new T.CylinderGeometry(1.7, 1.7, 3.6, 40), std('#e2c99c', .9), -7.8, 1.8, -7.4); add(new T.CylinderGeometry(1.78, 1.78, .6, 40), std('#2d2b2f', .5), -7.8, 3.85, -7.4);
  for (const [y, h2, w2, k, r2] of [[.3, .6, 4.4, '#2f5d8a', .1], [.83, .46, 4, '#c8452f', .02], [1.28, .44, 3.5, '#e9b53a', .2]]) { add(new T.BoxGeometry(w2, h2, 2.8), std(k, .7), -2.2, y, -7.5, r2); add(new T.BoxGeometry(w2 - .12, h2 * .74, 2.84), std('#f4ecd9', .95), -2.16, y, -7.47, r2); }
  for (const [px, k] of [[5.6, '#1f1e22'], [6.7, '#b98467']]) { add(new T.CylinderGeometry(.42, .46, 2.5, 24), std(k, .45), px, 1.25, -7.9); add(new T.SphereGeometry(.36, 20, 14), std('#2a292d', .35), px, 2.75, -7.9); } add(new T.CylinderGeometry(.72, .72, 3.5, 32), std('#7fa62c', .5), 9.2, 1.75, -7.8); add(new T.CylinderGeometry(.6, .6, .35, 32), std('#dfe3c9', .6), 9.2, 3.65, -7.8);
  add(new T.CylinderGeometry(.66, .66, 1.9, 32), std('#c9821f', .4), 11.3, .95, -6.9); add(new T.CylinderGeometry(.7, .7, .5, 32), std('#f2c21b', .5), 11.3, 2.15, -6.9); add(new T.CylinderGeometry(2.3, 2.2, 2, 48), std('#2b2b30', .4, { metalness: .5 }), 16, 1, -4.6); add(new T.TorusGeometry(2.3, .1, 10, 50).rotateX(Math.PI / 2), std('#9a9aa2', .3, { metalness: .8 }), 16, 2, -4.6);
  // マグと鉛筆
  const mug = std('#2f8796', .45); add(new T.CylinderGeometry(.95, .85, 1.8, 36, 1, true), new T.MeshStandardMaterial({ color: '#2f8796', roughness: .45, side: T.DoubleSide }), -11.5, .9, 1.4); add(new T.CylinderGeometry(.9, .9, .05, 36), std('#4a2c1a', .3), -11.5, 1.45, 1.4); const h = add(new T.TorusGeometry(.5, .13, 12, 26), mug, -10.5, .95, 1.4); h.rotation.y = 0; for (const [px, pz, r, k] of [[11.6, 1.2, .5, '#ef4a35'], [12.2, 2.3, .95, '#ffbf1f']]) { add(new T.CylinderGeometry(.14, .14, 4.4, 6).rotateZ(Math.PI / 2), std(k, .5), px, .14, pz, r); }
  return g;
}

/* お手本の手。指先が原点 */
export function makeHand() {
  const g = new T.Group(), ramp = toonRamp(), skin = new T.MeshToonMaterial({ color: '#f0b48c', gradientMap: ramp }), out = new T.MeshBasicMaterial({ color: INK, side: T.BackSide }), cuff = new T.MeshToonMaterial({ color: '#2f9fe0', gradientMap: ramp }), up = new T.Vector3(0, 1, 0);
  const cap = (a, b, r, m = skin, r2) => { const A = new T.Vector3(...a), B = new T.Vector3(...b), L = A.distanceTo(B), q = new T.Quaternion().setFromUnitVectors(up, B.clone().sub(A).normalize()); for (const [e, mm] of [[0, m], [.045, out]]) { const o = new T.Mesh(r2 ? new T.CylinderGeometry(r2 + e, r + e, L + e * 2, 20) : new T.CapsuleGeometry(r + e, L, 8, 18), mm); o.position.copy(A).add(B).multiplyScalar(.5); o.quaternion.copy(q); if (mm === skin || mm === cuff) o.castShadow = true; g.add(o); } };
  cap([.06, .2, .08], [.55, .95, .62], .2); cap([.55, .95, .62], [1.25, 1.5, 1.35], .23); cap([1.5, 1.5, 1.95], [2.1, 1.62, 2.1], .6);
  for (const [i, x] of [[0, 1.55], [1, 1.95], [2, 2.3]].entries()) { const k = x[1]; cap([k, 1.5 - i * .03, 1.5], [k - .22, 1.02, 1.52], .24 - i * .015); } cap([1.05, 1.2, 2.1], [.95, .95, 1.45], .2); cap([2.05, 1.6, 2.35], [3.6, 2.1, 4.4], .52, skin, .6); cap([3.45, 2.05, 4.2], [15, 5.4, 19], .78, cuff, 1.25);
  g.rotation.y = -.06; g.scale.setScalar(.72); return g;
}
