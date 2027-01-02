/* カキウゴク 自動ディレクター
   描いている所は早回し、立体になってからは等速。遊んでいるだけで約10秒の動画ができる。
   映像も音も端末の中で作り、どこにも送らない。 */
import { Muxer, ArrayBufferTarget } from '/vendor/mp4-muxer.js';
import { renderSound } from './sound.js';
const FPS = 30;
export const canDirect = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
export class Director {
  constructor(opt) { this.opt = opt; this.reset(); }
  reset() { try { if (this.enc && this.enc.state !== 'closed') this.enc.close(); } catch { } this.enc = null; this.time = 0; this.frames = 0; this.events = []; this.state = 'idle'; this.live = false; this.lastCap = -1e9; }
  async begin(src) { // 描き始めで呼ぶ
    if (!canDirect() || this.state !== 'idle') return; this.state = 'starting'; const o = this.opt(), long = o.hd ? 1920 : 1280, short = o.hd ? 1080 : 720, wide = src.width >= src.height; this.w = wide ? long : short; this.h = wide ? short : long; this.brand = o;
    this.cv = document.createElement('canvas'); this.cv.width = this.w; this.cv.height = this.h; this.x = this.cv.getContext('2d', { alpha: false }); const rate = o.hd ? 9e6 : 5e6;
    for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'vp09.00.40.08']) { const cfg = { codec, width: this.w, height: this.h, bitrate: rate, framerate: FPS, latencyMode: 'realtime' }; try { const s = await VideoEncoder.isConfigSupported(cfg); if (s.supported) { this.cfg = cfg; break; } } catch { } }
    if (!this.cfg || this.state !== 'starting') { this.state = 'idle'; this.off = !this.cfg; return; }
    this.chunks = []; this.enc = new VideoEncoder({ output: (c, m) => this.chunks.push([c, m]), error: () => { this.state = 'idle'; } }); this.enc.configure(this.cfg); this.state = 'on';
  }
  sound(n, p) { if (this.state === 'on') this.events.push({ n, p, t: this.time }); }
  goLive() { if (this.state !== 'on') return; this.live = true; this.liveAt = null; this.liveBase = this.time; }
  /* 描画直後に呼ぶ。busy=線が動いているか */
  capture(src, now, busy) {
    if (this.state !== 'on' || this.enc.encodeQueueSize > 6) return; let t;
    if (this.live) { if (this.liveAt == null) this.liveAt = now; t = this.liveBase + (now - this.liveAt) / 1000; if (t - this.time < .6 / FPS) return; if (t - this.liveBase > (this.brand.live || 11)) { this.finish(); return; } }
    else { if (!busy) return; const gap = 1000 / FPS * (2 + this.time * 1.6); if (now - this.lastCap < gap) return; this.lastCap = now; t = this.time + 1 / FPS; }
    const { w, h, x } = this, k = Math.max(w / src.width, h / src.height), sw = w / k, sh = h / k; x.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, w, h); this.mark(x, w, h);
    const f = new VideoFrame(this.cv, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / FPS) }); this.enc.encode(f, { keyFrame: this.frames % 60 === 0 }); f.close(); this.frames++; this.time = t;
  }
  mark(x, w, h) {
    const b = this.brand, u = Math.min(w, h) / 720; x.save(); x.textBaseline = 'middle'; x.lineJoin = 'round';
    if (b.logo) { const r = b.logo.width / b.logo.height, H = 74 * u, W = Math.min(H * r, w * .34); x.drawImage(b.logo, 28 * u, 28 * u, W, W / r); } else if (b.shop) { x.font = `800 ${34 * u}px sans-serif`; x.lineWidth = 8 * u; x.strokeStyle = '#17130f'; x.fillStyle = '#fff6dc'; x.strokeText(b.shop, 30 * u, 52 * u); x.fillText(b.shop, 30 * u, 52 * u); }
    if (b.mark) { const t = 'カキウゴク  kakiugoku.com'; x.font = `800 ${24 * u}px sans-serif`; const m = x.measureText(t).width; x.lineWidth = 7 * u; x.strokeStyle = '#17130f'; x.fillStyle = '#ffbf1f'; x.strokeText(t, w - m - 26 * u, h - 34 * u); x.fillText(t, w - m - 26 * u, h - 34 * u); } x.restore();
  }
  async finish() {
    if (this.state !== 'on') return null; this.state = 'finishing'; this.opt().onState?.('making'); let blob = null;
    try {
      await this.enc.flush(); const len = this.time + 1 / FPS, vp9 = this.cfg.codec.startsWith('vp09'); let aud = null, ac = null, chunks = [];
      if (typeof AudioEncoder !== 'undefined') { for (const c of ['mp4a.40.2', 'opus']) { const q = { codec: c, sampleRate: 48000, numberOfChannels: 1, bitrate: 96000 }; try { if ((await AudioEncoder.isConfigSupported(q)).supported) { ac = q; break; } } catch { } } }
      if (ac) { const buf = await renderSound(this.events, len), d = buf.getChannelData(0), e = new AudioEncoder({ output: (c, m) => chunks.push([c, m]), error: () => { } }); e.configure(ac); for (let i = 0; i < d.length; i += 4800) { const s = d.subarray(i, i + 4800), a = new AudioData({ format: 'f32', sampleRate: 48000, numberOfFrames: s.length, numberOfChannels: 1, timestamp: Math.round(i / 48000 * 1e6), data: s.slice() }); e.encode(a); a.close(); } await e.flush(); e.close(); aud = chunks.length ? { codec: ac.codec === 'opus' ? 'opus' : 'aac', sampleRate: 48000, numberOfChannels: 1 } : null; }
      const m = new Muxer({ target: new ArrayBufferTarget(), video: { codec: vp9 ? 'vp9' : 'avc', width: this.w, height: this.h }, audio: aud || undefined, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
      for (const [c, i] of this.chunks) m.addVideoChunk(c, i); if (aud) for (const [c, i] of chunks) m.addAudioChunk(c, i); m.finalize(); blob = new Blob([m.target.buffer], { type: 'video/mp4' }); this.enc.close();
    } catch (e) { console.warn('video', e); }
    this.chunks = []; this.state = 'idle'; this.enc = null; this.live = false; this.time = 0; this.frames = 0; this.events = []; this.opt().onState?.(blob ? 'done' : 'failed', blob); return blob;
  }
}
