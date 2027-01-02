/* カキウゴク 効果音（すべてその場で合成。音声ファイルは使わない）
   同じ関数で、画面の音と書き出す動画の音の両方を作る。 */
function noise(c, d) { const b = c.createBuffer(1, Math.ceil(c.sampleRate * d), c.sampleRate), a = b.getChannelData(0); let s = 7; for (let i = 0; i < a.length; i++) { s = (s * 16807) % 2147483647; a[i] = s / 1073741823 - 1; } const n = c.createBufferSource(); n.buffer = b; return n; }
function env(c, o, t, a, d, v) { const g = c.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); g.connect(o); return g; }
function tone(c, o, t, f0, f1, d, v, type = 'sine') { const s = c.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, t); s.frequency.exponentialRampToValueAtTime(f1, t + d); s.connect(env(c, o, t, .008, d, v)); s.start(t); s.stop(t + d + .1); }
function hiss(c, o, t, f, q, d, v, f1) { const n = noise(c, d + .1), b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.setValueAtTime(f, t); if (f1) b.frequency.exponentialRampToValueAtTime(f1, t + d); b.Q.value = q; n.connect(b).connect(env(c, o, t, .01, d, v)); n.start(t); n.stop(t + d + .1); }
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
  bubble: (c, o, t) => { tone(c, o, t, 420, 980, .09, .12); tone(c, o, t + .1, 560, 1300, .08, .09); }
};
export class Sound {
  constructor() { this.on = true; this.listeners = []; this.last = {}; }
  wake() { if (!this.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; this.ctx = new C(); this.out = this.ctx.createDynamicsCompressor(); this.out.connect(this.ctx.destination); } if (this.ctx.state === 'suspended') this.ctx.resume(); }
  play(n, p = {}) { const now = performance.now(), gap = { scratch: 90, land: 120, brake: 500, tick: 40 }[n] || 0; if (now - (this.last[n] || -1e9) < gap) return; this.last[n] = now; for (const f of this.listeners) f(n, p); if (this.on && this.ctx && this.ctx.state === 'running') FX[n]?.(this.ctx, this.out, this.ctx.currentTime + .01, p); }
}
export async function renderSound(events, seconds, rate = 48000) { const C = window.OfflineAudioContext || window.webkitOfflineAudioContext; const c = new C(1, Math.ceil(seconds * rate), rate), o = c.createDynamicsCompressor(); o.connect(c.destination); for (const e of events) if (e.t >= 0 && e.t < seconds - .05) FX[e.n]?.(c, o, e.t, { ...e.p, d: e.p?.d ? Math.min(e.p.d, seconds - e.t) : undefined }); return c.startRendering(); }
