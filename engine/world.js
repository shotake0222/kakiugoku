/* カキウゴク 画面まわりの3D部品: 映像の背景・試し机・インクの線・道・はじける線・お手本の手 */
import * as T from '/vendor/three.js';
import { INK, Geo, sweep, col, gradMap } from './toy.js';
const toonRamp = () => { const g = new T.DataTexture(new Uint8Array([190, 190, 190, 255, 255, 255, 255, 255]), 2, 1, T.RGBAFormat); g.minFilter = g.magFilter = T.NearestFilter; g.needsUpdate = true; return g; };
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };

/* 映像をそのまま全画面に貼る板。alphaを渡すと「手だけ」を上に重ねる */
export function screenQuad(tex, alpha) {
  const m = new T.ShaderMaterial({ uniforms: { t: { value: tex }, a: { value: alpha || null }, s: { value: new T.Vector2(1, 1) } }, vertexShader: 'varying vec2 v;uniform vec2 s;void main(){v=(uv-.5)*s+.5;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: alpha ? 'varying vec2 v;uniform sampler2D t,a;void main(){gl_FragColor=vec4(texture2D(t,v).rgb,smoothstep(.25,.75,texture2D(a,vec2(v.x,1.-v.y)).r));}' : 'varying vec2 v;uniform sampler2D t;void main(){gl_FragColor=vec4(texture2D(t,v).rgb,1.);}', depthTest: false, depthWrite: false, transparent: !!alpha });
  const q = new T.Mesh(new T.PlaneGeometry(2, 2), m); q.frustumCulled = false; q.renderOrder = alpha ? 900 : -900; return q;
}

/* 机に貼り付くインク線（画面上の太さを保つ） */
export class Ink {
  constructor(px, color = INK) { this.pts = []; this.mat = new T.ShaderMaterial({ uniforms: { px: { value: px }, res: { value: new T.Vector2(1, 1) }, ref: { value: 10 }, color: { value: new T.Color(color) }, head: { value: 1e9 }, op: { value: 1 }, dash: { value: 0 } }, vertexShader: `attribute vec3 prev,next;attribute float side,len,wd;uniform float px,ref;uniform vec2 res;varying float vl;varying float vs;
    void main(){vl=len;vs=side;vec4 c=projectionMatrix*modelViewMatrix*vec4(position,1.),a=projectionMatrix*modelViewMatrix*vec4(prev,1.),b=projectionMatrix*modelViewMatrix*vec4(next,1.);vec2 d=(b.xy/b.w-a.xy/a.w)*res;float l=length(d);d=l>1e-4?d/l:vec2(1.,0.);vec2 n=vec2(-d.y,d.x);c.xy+=n*side*wd*px*.95*ref/res;vec4 m=modelViewMatrix*vec4(position,1.);m.z+=.16;vec4 k=projectionMatrix*m;c.z=k.z/k.w*c.w;gl_Position=c;}`, fragmentShader: 'uniform vec3 color;uniform float head,op,dash;varying float vl;varying float vs;void main(){if(vl>head||(dash>0.&&mod(vl,dash)>dash*.55))discard;gl_FragColor=vec4(color,op*(1.-smoothstep(.84,1.,abs(vs))));}', transparent: true, depthWrite: false, side: T.DoubleSide }); this.mat.uniforms.color.value.convertLinearToSRGB(); this.mesh = new T.Mesh(new T.BufferGeometry(), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.total = 0; }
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

/* 描いた川。輪にすると池になる */
export class River {
  constructor(pts, width, closed) { this.type = 'river'; this.pts = pts; this.closed = closed; const P = [], E = [], I = [], n = pts.length; let L = 0;
    if (closed) { const q = pts.map(p => new T.Vector2(p.x, p.z)), cx = q.reduce((s, p) => s + p.x, 0) / n, cy = q.reduce((s, p) => s + p.y, 0) / n; this.c = new T.Vector3(cx, 0, cy); const ring = q.map((p, i) => { const a = q[(i + n - 1) % n], b = q[(i + 1) % n], d = b.clone().sub(a).normalize(), s = T.ShapeUtils.area(q) > 0 ? 1 : -1; return new T.Vector2(p.x - d.y * s * .42, p.y + d.x * s * .42); }); q.forEach((p, i) => { P.push(p.x, .006, p.y, ring[i].x, .006, ring[i].y); E.push(0, 0, .42, 0); }); for (let i = 0; i < n; i++) { const a = i * 2, b = (i + 1) % n * 2; I.push(a, b, a + 1, b, b + 1, a + 1); } for (const f of T.ShapeUtils.triangulateShape(ring, [])) I.push(f[0] * 2 + 1, f[1] * 2 + 1, f[2] * 2 + 1); }
    else for (let i = 0; i < n; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], d = b.clone().sub(a).setY(0).normalize(); if (i) L += pts[i].distanceTo(pts[i - 1]); const w = width / 2 * Math.sqrt(Math.min(1, .12 + Math.min(i, n - 1 - i) * .2)) * (1 + .1 * Math.sin(i * .35)); for (const s of [-1, 0, 1]) { P.push(pts[i].x - d.z * s * w, .006, pts[i].z + d.x * s * w); E.push(s ? 0 : w, L); } if (i) for (const k of [0, 1]) { const u = (i - 1) * 3 + k, v = i * 3 + k; I.push(u, u + 1, v, u + 1, v + 1, v); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(E, 2)); g.setIndex(I); this.len = L;
    this.mat = new T.ShaderMaterial({ uniforms: { t: { value: 0 }, head: { value: 0 }, c: { value: closed ? 1 : 0 }, o: { value: this.c || new T.Vector3() } }, side: T.DoubleSide, transparent: true, depthWrite: false, vertexShader: 'varying vec2 v;varying vec3 w;void main(){v=uv;w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 v;varying vec3 w;uniform float t,head,c;uniform vec3 o;void main(){if(c<.5&&v.y>head)discard;if(c>.5&&distance(w,o)>head)discard;float e=v.x+.03*sin(w.x*5.+t*2.)+.03*sin(w.z*6.-t*1.6);vec3 k=vec3(.33,.72,.92);float f=sin(w.x*2.1+sin(w.z*2.6+t)*1.1+t*.8)+sin(w.z*3.3-t*1.3+sin(w.x*1.7)*1.2);if(f>1.25)k=vec3(.62,.88,.97);if(f<-1.35)k=vec3(.24,.62,.86);if(e<.17)k=vec3(.97,.99,1.);if(v.x<.05)k=vec3(.09,.075,.06);gl_FragColor=vec4(k,.95);}` });
    this.mesh = new T.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.t = 0; }
  spot() { const p = this.pts[Math.random() * this.pts.length | 0]; return this.closed ? p.clone().lerp(this.c, .25 + Math.random() * .6) : p.clone(); }
  update(dt) { this.t += dt; this.mat.uniforms.t.value = this.t; this.mat.uniforms.head.value = this.t / .9 * (this.closed ? 9 : this.len + .01); }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

/* 線にそって咲く花 */
const FL = ['#f27fb0', '#ffbf1f', '#ef4a35', '#8d62d9', '#ffffff', '#ff8a2a', '#2f9fe0']; let flowerGeo;
function flowerGeos() { return flowerGeo ||= FL.map((c, i) => { const g = new Geo(), o = new Geo(), n = i % 2 ? 6 : 5, M = new T.Matrix4(), V = (x, y, z) => M.makeTranslation(x, y, z); sweep(g, [[0, 0, 0], [.02, .16, 0], [0, .34, .02]], .022, false, col('#3fa356')); for (const s of [1, -1]) { const q = new T.SphereGeometry(.07, 8, 6).scale(1.25, .35, .7).rotateZ(s * .6); g.add(q, V(s * .08, .12, 0), col('#3fa356')); } for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI; for (const [G, e, C] of [[g, 0, c], [o, .016, INK]]) G.add(new T.SphereGeometry(.082 + e, 10, 8).scale(1, 1, .5), V(Math.cos(a) * .1, .38 + Math.sin(a) * .1, .03), col(C)); } g.add(new T.SphereGeometry(.07, 10, 8).scale(1, 1, .7), V(0, .38, .07), col(c === '#ffbf1f' ? '#a8683a' : '#ffbf1f')); return [g.done(), o.done()]; }); }
export class Flowers {
  constructor(pts) { this.type = 'flowers'; this.pts = pts; this.mesh = new T.Group(); this.items = []; this.t = 0; let L = 0, next = 0; const G = flowerGeos(), m = new T.MeshToonMaterial({ vertexColors: true, gradientMap: gradMap() }), k = new T.MeshBasicMaterial({ color: INK, side: T.BackSide }); let j = 0; for (let i = 0; i < pts.length && j < 30; i++) { if (i) L += pts[i].distanceTo(pts[i - 1]); if (L < next) continue; next = L + .5; const r = q => (Math.sin(j * 91.7 + q * 47.3 + pts[0].x * 13) * 9973 % 1 + 1) % 1, g = new T.Group(), [a, b] = G[Math.floor(r(1) * FL.length)], f = new T.Mesh(a, m), o = new T.Mesh(b, k); f.castShadow = true; g.add(f, o); g.position.set(pts[i].x + (r(2) - .5) * .7, 0, pts[i].z + (r(3) - .5) * .6); g.scale.setScalar(.001); this.mesh.add(g); this.items.push({ g, at: j * .045, s: 1.25 + r(4) * .75, p: r(5) * 6 }); j++; } }
  spot() { return this.items[Math.random() * this.items.length | 0]?.g.position.clone() || this.pts[0].clone(); }
  update(dt, env = {}) { this.t += dt; for (const { g, at, s, p } of this.items) { const u = Math.max(0, Math.min(1, (this.t - at) / .45)), e = u >= 1 ? 1 : u <= 0 ? .001 : 1 - Math.cos(u * 7.5) * Math.exp(-u * 4.5); g.scale.setScalar(s * e); g.rotation.y = env.faceYaw || 0; g.rotation.z = env.dance != null ? Math.sin(env.dance * Math.PI + p * .3) * .28 : Math.sin(this.t * 1.7 + p) * .1; } }
  dispose() { this.mesh.removeFromParent(); }
}

/* 2つの点にかかる虹 */
export class Rainbow {
  constructor(a, b) { this.type = 'rainbow'; const D = Math.max(2.6, a.distanceTo(b)), R1 = D / 2, w = Math.min(.95, R1 * .42), d = .16, P = [], V = [], I = []; this.t = 0; const N = 64, prof = [[R1, d], [R1 - w, d], [R1 - w, -d], [R1, -d]]; for (let f = 0; f < 4; f++) for (let i = 0; i <= N; i++) { const t = i / N; for (const [r, z] of [prof[f], prof[(f + 1) % 4]]) { const q = Math.PI * (1 - t); P.push(Math.cos(q) * r, Math.sin(q) * r * .92, z); V.push(t, (r - R1 + w) / w, f % 2); } if (i) { const k = (f * (N + 1) + i) * 2; I.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('c', new T.Float32BufferAttribute(V, 3)); g.setIndex(I);
    this.mat = new T.ShaderMaterial({ uniforms: { head: { value: 0 } }, side: T.DoubleSide, vertexShader: 'attribute vec3 c;varying vec3 v;void main(){v=c;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 v;uniform float head;void main(){if(v.x>head)discard;float r=(1.-v.y)*6.;vec3 k=r<1.?vec3(.94,.29,.21):r<2.?vec3(1.,.54,.16):r<3.?vec3(1.,.81,.2):r<4.?vec3(.25,.71,.36):r<5.?vec3(.18,.62,.88):vec3(.55,.38,.85);if(v.y>.965||v.y<.035)k=vec3(.09,.075,.06);if(v.z>.5)k=v.y>.5?vec3(.72,.2,.15):vec3(.4,.27,.64);gl_FragColor=vec4(k,1.);}` });
    const m = new T.Mesh(g, this.mat); this.mesh = new T.Group(); this.mesh.add(m); for (const s of [-1, 1]) for (const [x, y, r] of [[0, .16, .36], [.34, .1, .27], [-.32, .11, .28]]) { const c = new T.Group(); for (const [e, mm] of [[0, new T.MeshToonMaterial({ color: '#ffffff', gradientMap: gradMap() })], [.03, new T.MeshBasicMaterial({ color: INK, side: T.BackSide })]]) { const o = new T.Mesh(new T.SphereGeometry(r + e, 16, 12), mm); o.castShadow = !e; c.add(o); } c.position.set(s * (R1 - w / 2) + x, y, .06); this.mesh.add(c); } this.clouds = this.mesh.children.slice(1); this.mesh.position.copy(a).add(b).multiplyScalar(.5).setY(0); this.mesh.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x); this.pts = [a, b]; if (b.x < a.x) this.mesh.rotation.y += Math.PI; }
  spot() { return this.mesh.position.clone(); }
  update(dt) { this.t += dt; this.mat.uniforms.head.value = this.t < .15 ? 0 : this.t / .8 - .15; this.clouds.forEach((c, i) => c.scale.setScalar(Math.max(.001, Math.min(1, (this.t - (i > 2 ? .75 : 0)) / .2)) * (1 + .04 * Math.sin(this.t * 2 + i)))); }
  dispose() { this.mesh.removeFromParent(); this.mat.dispose(); }
}

/* ロケットの煙 */
export class Puff {
  constructor(scene, p, size) { this.t = 0; this.s = size; this.m = new T.Group(); this.m.add(new T.Mesh(new T.SphereGeometry(1, 12, 9), new T.MeshToonMaterial({ color: '#ffffff', gradientMap: gradMap() })), new T.Mesh(new T.SphereGeometry(1.14, 12, 9), new T.MeshBasicMaterial({ color: '#8b8378', side: T.BackSide }))); this.m.position.copy(p); this.v = new T.Vector3(Math.random() - .5, .12, Math.random() - .5).multiplyScalar(size * 4); scene.add(this.m); }
  update(dt) { this.t += dt; const k = this.t / .8; this.m.position.addScaledVector(this.v, dt); this.v.multiplyScalar(Math.exp(-dt * 2)); this.m.scale.setScalar(Math.max(.001, this.s * (k < .25 ? .4 + k * 2.4 : 1 - (k - .25) / .75))); if (k >= 1) { this.m.removeFromParent(); return true; } }
}

/* 上へのぼるハート・音符・きらきら */
const ftex = {}; function floatTex(n) { if (ftex[n]) return ftex[n]; const [c, x] = cv(128, 128); x.lineJoin = x.lineCap = 'round'; x.lineWidth = 9; x.strokeStyle = INK; const p = new Path2D(n === 'heart' ? 'M64 108C10 66 14 22 42 22c12 0 20 8 22 17 2-9 10-17 22-17 28 0 32 44-22 86z' : n === 'star' ? 'M64 12l12 38 40 14-40 14-12 38-12-38-40-14 40-14z' : 'M46 92a16 13 0 1 1-8-12V26l56-10v62a16 13 0 1 1-10-12V40l-38 7z'); x.stroke(p); x.fillStyle = n === 'heart' ? '#ff5c8d' : n === 'star' ? '#ffd84a' : '#2f9fe0'; x.fill(p); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return ftex[n] = t; }
export class Floaty {
  constructor(scene, p, size, kind = 'heart', n = 5) { this.t = 0; this.g = []; for (let i = 0; i < n; i++) { const s = new T.Sprite(new T.SpriteMaterial({ map: floatTex(kind), transparent: true, depthWrite: false })); s.renderOrder = 30; s.position.copy(p).add(new T.Vector3((i / Math.max(1, n - 1) - .5) * size * (n > 1 ? 1 : 0), Math.random() * size * .2, .1)); s.scale.setScalar(.001); scene.add(s); this.g.push({ s, d: i % 3 * .09, v: size * (.6 + Math.random() * .5), k: size * (.2 + (i % 2) * .07), x: s.position.x }); } }
  update(dt) { this.t += dt; let live = false; for (const q of this.g) { const t = this.t - q.d; if (t < 0) { live = true; continue; } const u = t / 1.2; if (u >= 1) { q.s.removeFromParent(); continue; } live = true; q.s.position.y += q.v * dt; q.s.position.x = q.x + Math.sin(t * 6 + q.x) * .07; q.s.scale.setScalar(q.k * Math.min(1, t / .14) * (u > .7 ? (1 - u) / .3 : 1)); } return !live; }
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
