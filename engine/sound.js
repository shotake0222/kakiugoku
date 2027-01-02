/* カキウゴク 効果音（すべてその場で合成。音声ファイルは使わない）
   同じ関数で、画面の音と書き出す動画の音の両方を作る。 */
function noise(c, d) { const b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), a = b.getChannelData(0); let s = 7; for (let i = 0; i < a.length; i++) { s = (s * 16807) % 2147483647; a[i] = s / 1073741823 - 1; } const n = c.createBufferSource(); n.buffer = b; return n; }
function env(c, o, t, a, d, v) { const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(o); return g; }
function tone(c, o, t, f0, f1, d, v, type = 'sine') { const s = c.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(f1, t + d); s.connect(env(c, o, t, .008, d, v)); s.start(t); s.stop(t + d + .1); }
function hiss(c, o, t, f, q, d, v, f1) { const n = noise(c, d + .1), b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.setValueAtTime(f, t); if (f1) b.frequency.exponentialRampToValueAtTime(f1, t + d); b.Q.value = q; n.connect(b).connect(env(c, o, t, .01, d, v)); n.start(t); n.stop(t + d + .1); }
const N = null, TUNE = [[4, 7, N, 7, 9, 7, 4, N], [2, 4, 2, N, -1, N, 2, N], [0, 4, 9, N, 7, 4, 0, N], [2, N, N, 7, 7, N, N, N], [4, 7, N, 7, 12, N, 9, 7], [11, 9, 7, N, 2, N, 7, N], [9, N, 12, 9, 7, 4, 0, 2], [0, N, 7, N, 12, N, N, N]], ROOT = [0, -5, -3, -5, 0, -5, -7, 0];
const FX = {
  scratch: (c, o, t) => hiss(c, o, t, 2600 + (t * 977 % 1) * 1400, 1.1, .11, .07),
  tick: (c, o, t) => tone(c, o, t, 1500, 1900, .05, .08, 'triangle'),
  pop: (c, o, t) => { tone(c, o, t, 240, 760, .13, .35); hiss(c, o, t, 1800, .8, .05, .15); },
  birth: (c, o, t) => { [392, 523, 659, 784].forEach((f, i) => tone(c, o, t + i * .07, f, f * 1.01, .22, .16, 'triangle')); tone(c, o, t + .05, 130, 420, .4, .25); hiss(c, o, t + .32, 5200, .7, .35, .06); },
  land: (c, o, t) => { tone(c, o, t, 150, 62, .18, .5); tone(c, o, t + .05, 300, 190, .16, .1, 'triangle'); },
  boing: (c, o, t) => { tone(c, o, t, 190, 520, .16, .3); tone(c, o, t + .13, 420, 260, .2, .14); },
  brake: (c, o, t) => { hiss(c, o, t, 2300, 7, .34, .28, 1700); tone(c, o, t, 1250, 980, .3, .035, 'sawtooth'); },
  horn: (c, o, t) => { for (const d of [0, .16]) { tone(c, o, t + d, 466, 466, .11, .13, 'square'); tone(c, o, t + d, 587, 587, .11, .11, 'square'); } },
  engine: (c, o, t, p) => { const d = p.d || 1, s = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); s.type = 'sawtooth'; s.frequency.setValueAtTime(46, t); s.frequency.linearRampToValueAtTime(92, t + Math.min(.7, d * .5)); s.frequency.linearRampToValueAtTime(54, t + d); f.type = 'lowpass'; f.frequency.value = 420; g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(.12, t + .12); g.gain.setValueAtTime(.12, t + Math.max(.13, d - .15)); g.gain.linearRampToValueAtTime(.0001, t + d); const l = c.createOscillator(), lg = c.createGain(); l.frequency.value = 23; lg.gain.value = 9; l.connect(lg).connect(s.frequency); l.start(t); l.stop(t + d); s.connect(f).connect(g).connect(o); s.start(t); s.stop(t + d); },
  cute: (c, o, t) => { tone(c, o, t, 620, 1050, .1, .16, 'triangle'); tone(c, o, t + .13, 900, 640, .16, .13, 'triangle'); },
  roar: (c, o, t) => { tone(c, o, t, 210, 78, .5, .22, 'sawtooth'); tone(c, o, t + .03, 150, 62, .55, .2, 'square'); hiss(c, o, t, 420, .9, .5, .3, 190); },
  tweet: (c, o, t) => { for (const d of [0, .12, .2]) tone(c, o, t + d, 2100, 3100, .07, .1); },
  flutter: (c, o, t) => { [1047, 1319, 1568].forEach((f, i) => tone(c, o, t + i * .06, f, f * 1.02, .16, .09)); },
  boo: (c, o, t) => { tone(c, o, t, 300, 560, .28, .2); tone(c, o, t + .26, 560, 230, .42, .2); tone(c, o, t + .02, 303, 566, .28, .1, 'triangle'); },
  spark: (c, o, t) => { [1568, 2093, 2637, 3136].forEach((f, i) => tone(c, o, t + i * .05, f, f, .24, .07)); },
  blast: (c, o, t) => { hiss(c, o, t, 300, .6, 1.1, .5, 1900); tone(c, o, t, 70, 190, .9, .2, 'sawtooth'); },
  bell: (c, o, t) => { tone(c, o, t, 880, 878, .7, .16); tone(c, o, t, 1320, 1318, .4, .07); tone(c, o, t + .28, 660, 659, .8, .16); },
  splash: (c, o, t) => { hiss(c, o, t, 900, .8, .35, .25, 3200); tone(c, o, t + .05, 420, 980, .12, .1); tone(c, o, t + .2, 560, 1300, .1, .08); },
  song: (c, o, t, p) => { const b = (p.bar || 0) % 8, e = .25, R = ROOT[b]; const g = c.createGain(); g.gain.value = .8; g.connect(o); // 120BPM・1小節2秒のオリジナル曲
    TUNE[b].forEach((m, i) => { if (m == null) return; const f = 523.25 * 2 ** (m / 12); tone(c, g, t + i * e, f, f, .24, .13, 'triangle'); tone(c, g, t + i * e, f * 2, f * 2, .1, .035); });
    for (let i = 0; i < 4; i++) { const f = 130.81 * 2 ** ((i % 2 ? R + 7 : R) / 12); tone(c, g, t + i * .5, f, f, .22, .2, 'triangle'); tone(c, g, t + i * .5, 130, 48, .12, .34); hiss(c, g, t + i * .5 + .25, 7000, .8, .045, .07); if (i % 2) hiss(c, g, t + i * .5, 1700, .9, .1, .2); } for (const q of [0, 4, 7]) for (const i of [1, 3, 5, 7]) { const f = 261.63 * 2 ** ((R + (q === 4 && R === -3 ? 3 : q)) / 12); tone(c, g, t + i * e, f, f, .1, .035, 'square'); } },
  bubble: (c, o, t) => { tone(c, o, t, 420, 980, .09, .12); tone(c, o, t + .1, 560, 1300, .08, .09); }
};
export class Sound {
  constructor() { this.on = true; this.listeners = []; this.last = {}; }
  wake() { if (!this.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; this.ctx = new C(); this.out = this.ctx.createDynamicsCompressor(); this.out.connect(this.ctx.destination); } if (this.ctx.state === 'suspended') this.ctx.resume(); }
  play(n, p = {}) { const now = performance.now(), gap = { scratch: 90, land: 120, brake: 500, tick: 40 }[n] || 0; if (now - (this.last[n] || -1e9) < gap) return; this.last[n] = now; for (const f of this.listeners) f(n, p); if (this.on && this.ctx && this.ctx.state === 'running') FX[n]?.(this.ctx, this.out, this.ctx.currentTime + .01 + (p.at || 0), p); }
}
export async function renderSound(events, seconds, rate = 48000) { const C = window.OfflineAudioContext || window.webkitOfflineAudioContext; const c = new C(1, Math.ceil(seconds * rate), rate), o = c.createDynamicsCompressor(); o.connect(c.destination); for (const e of events) if (e.t >= 0 && e.t < seconds - .05) FX[e.n]?.(c, o, e.t + (e.p?.at || 0), { ...e.p, d: e.p?.d ? Math.min(e.p.d, seconds - e.t) : undefined }); return c.startRendering(); }
