/* カキウゴク 実物にする
   - ペーパークラフト: 側面2枚＋胴の帯＋タイヤを A4 に割り付けた展開図（のりしろ・折り線つき）
   - 3Dプリント用 STL */
import * as T from '/vendor/three.js';
import { simplifyLoop, bounds } from './shape.js';
import { INK } from './toy.js';
const A4 = [210, 297], f1 = v => (Math.round(v * 100) / 100);
const pts = a => a.map(p => f1(p[0]) + ',' + f1(p[1])).join(' ');

export function paperCraft(toy, { shop = '', coupon = '', url = '' } = {}) {
  const car = toy.kind === 'car', base = toy.parts[0]; if (!base) return null; const b0 = bounds([base.loop]), L = 125, k = L / Math.max(b0.w, b0.h * 1.15); // mm
  let loop = simplifyLoop(base.loop, .012); for (let e = .016; loop.length > 26; e *= 1.25) loop = simplifyLoop(base.loop, e);
  const area = loop.reduce((s, p, i) => { const q = loop[(i + 1) % loop.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0); if (area < 0) loop = loop.slice().reverse();
  const P = loop.map(([x, y]) => [(x - b0.x0) * k, (b0.y1 - y) * k]), W = b0.w * k, H = b0.h * k, D = Math.round(W * (car ? .4 : .22)), n = P.length, tex = toy.sideCanvas.toDataURL('image/jpeg', .88);
  // 側面の絵の置き場所（sideTextureと同じ余白2%）
  const ix = -b0.w * .02 * k, iw = b0.w * 1.04 * k, ih = iw * toy.sideCanvas.height / toy.sideCanvas.width, iy = H + b0.h * .02 * k - ih;
  const side = (ox, oy, flip, id) => `<g transform="translate(${f1(ox)} ${f1(oy)})${flip ? ` translate(${f1(W)} 0) scale(-1 1)` : ''}"><clipPath id="${id}"><polygon points="${pts(P)}"/></clipPath><image href="${tex}" x="${f1(ix)}" y="${f1(iy)}" width="${f1(iw)}" height="${f1(ih)}" preserveAspectRatio="none" clip-path="url(#${id})"/><polygon points="${pts(P)}" fill="none" stroke="${INK}" stroke-width=".9" stroke-linejoin="round"/></g>`;
  const head = (t, i) => `<text x="12" y="14" font-size="5.2" font-weight="800">${esc(t)}</text><text x="198" y="14" font-size="3.2" text-anchor="end">${i}</text>`;
  const pages = []; const mg = 12;
  // 1枚目: 側面。タイヤは絵の外なので別に作る
  let y = 24; const g1 = [head(`「${toy.name}」のペーパークラフト`, '1 側面')]; const sx = (A4[0] - W) / 2; g1.push(side(sx, y, false, 'a'), `<text x="${f1(sx)}" y="${f1(y + H + 6)}" font-size="3.2">そとがわ（みぎ）</text>`); y += H + 14;
  if (y + H < 285) { g1.push(side(sx, y, true, 'b'), `<text x="${f1(sx)}" y="${f1(y + H + 6)}" font-size="3.2">そとがわ（ひだり）</text>`); pages.push(g1); } else { pages.push(g1, [head('もう片方の側面', '1 側面'), side(sx, 24, true, 'b')]); }
  // 2枚目: 胴の帯。下から始めて輪郭をひとまわり
  const tab = 6, col = i => { const a = loop[i], c = loop[(i + 1) % n], nx = c[1] - a[1], ny = -(c[0] - a[0]), m = Math.hypot(nx, ny) || 1, mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]; const glass = car && Math.abs(nx / m) > .38 && ny / m > -.1 && mid[1] > b0.y0 + b0.h * .48 && toy.regions.some(r => r.role === 'glass' && toy.near(mid, r.loop) < .12); if (glass) return '#2f8796'; if (ny / m < -.5) return '#3a3740'; const o = new T.Color(toy.color); return '#' + o.offsetHSL(0, 0, ny / m > .45 ? .05 : -.03).getHexString(); };
  const seg = P.map((p, i) => Math.hypot(P[(i + 1) % n][0] - p[0], P[(i + 1) % n][1] - p[1])); let start = 0, low = -1e9; P.forEach((p, i) => { const m = p[1] + P[(i + 1) % n][1] + seg[i] * .2; if (m > low) { low = m; start = i; } });
  let pg = [head('胴の帯（折って側面のふちに貼る）', '2 胴')], X = mg + tab, Y = 24, part = 1; const col2 = D + tab * 2 + 9; const label = () => pg.push(`<text x="${f1(X)}" y="${f1(Y - 2)}" font-size="3">帯 ${part}</text>`); label(); let run = 0;
  for (let j = 0; j < n; j++) {
    const i = (start + j) % n; let rest = seg[i], first = true; while (rest > .05) {
      const room = 278 - Y - run; if (room < Math.min(8, rest)) { pg.push(glue(X, Y + run, D)); X += col2; run = 0; part++; if (X + D + tab > A4[0] - mg) { pages.push(pg); pg = [head('胴の帯（つづき）', '2 胴')]; X = mg + tab; } label(); continue; }
      const h = Math.min(rest, room), y0 = Y + run, c = col(i); pg.push(`<polygon points="${pts([[X, y0], [X - tab, y0 + Math.min(1.6, h / 3)], [X - tab, y0 + h - Math.min(1.6, h / 3)], [X, y0 + h]])}" fill="#fff" stroke="${INK}" stroke-width=".3"/><polygon points="${pts([[X + D, y0], [X + D + tab, y0 + Math.min(1.6, h / 3)], [X + D + tab, y0 + h - Math.min(1.6, h / 3)], [X + D, y0 + h]])}" fill="#fff" stroke="${INK}" stroke-width=".3"/><rect x="${f1(X)}" y="${f1(y0)}" width="${D}" height="${f1(h)}" fill="${c}" stroke="${INK}" stroke-width=".35"/>`);
      if (c === '#2f8796' && h > 6) pg.push(`<path d="M${f1(X + D * .2)} ${f1(y0 + h * .85)}l${f1(D * .2)} ${f1(-h * .7)}h${f1(D * .1)}l${f1(-D * .2)} ${f1(h * .7)}z" fill="#dff8fb" opacity=".7"/>`);
      if (first && j) pg.push(`<path d="M${f1(X - tab)} ${f1(y0)}H${f1(X + D + tab)}" stroke="#fff" stroke-width=".5" stroke-dasharray="1.6 1.2"/>`); run += h; rest -= h; first = false;
    }
  } pg.push(glue(X, Y + run, D)); pages.push(pg);
  // 3枚目: タイヤ・説明・クーポン
  const g3 = [head(car ? 'タイヤと つくりかた' : 'つくりかた', '3')]; let ty = 24;
  if (car && toy.wheelsIn) { const ws = (toy.wheels.length ? toy.wheels : []).map(w => w.r * k), img = wheelArt(toy.color); let x = mg; const big = Math.max(...ws, 8); ws.forEach(r => { if (x + r * 2 > A4[0] - mg) { x = mg; ty += big * 2 + 5; } g3.push(`<image href="${img}" x="${f1(x)}" y="${f1(ty)}" width="${f1(r * 2)}" height="${f1(r * 2)}"/>`); x += r * 2 + 4; }); ty += big * 2 + 10; g3.push(`<text x="${mg}" y="${f1(ty - 3)}" font-size="3.4">タイヤは厚紙に貼ってから切ると、じょうぶに立ちます。</text>`); ty += 4; }
  ['線のとおりに切る（黒い太線がそとがわ）。', '帯を横線で折り、白いのりしろを内がわへ折る。', '帯を側面のふちに沿って、少しずつ貼っていく。', 'もう片方の側面でふたをする。' + (car ? '最後にタイヤを貼る。' : '')].forEach((t, i) => g3.push(`<circle cx="${mg + 3.4}" cy="${f1(ty + 3 + i * 10)}" r="3.4" fill="${INK}"/><text x="${mg + 3.4}" y="${f1(ty + 4.4 + i * 10)}" font-size="4" font-weight="800" fill="#fff" text-anchor="middle">${i + 1}</text><text x="${mg + 11}" y="${f1(ty + 4.4 + i * 10)}" font-size="4.2">${t}</text>`)); ty += 48;
  if (shop || coupon) { g3.push(`<rect x="${mg}" y="${f1(ty)}" width="186" height="44" rx="4" fill="#fff6dc" stroke="${INK}" stroke-width=".8" stroke-dasharray="3 2"/><text x="${mg + 8}" y="${f1(ty + 15)}" font-size="7" font-weight="800">${esc(shop)}</text><text x="${mg + 8}" y="${f1(ty + 30)}" font-size="5.4">${esc(coupon)}</text>`); ty += 52; }
  if (url) g3.push(`<text x="${mg}" y="${f1(Math.min(ty + 4, 284))}" font-size="3.4">スマホで動かす：${esc(url)}</text>`); g3.push(`<text x="198" y="289" font-size="3" text-anchor="end">カキウゴク kakiugoku.com</text>`); pages.push(g3);
  return pages.map(g => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" font-family="'Hiragino Maru Gothic ProN','BIZ UDPGothic','Noto Sans JP',sans-serif" fill="${INK}"><rect width="210" height="297" fill="#fff"/>${g.join('')}</svg>`);
}
const glue = (x, y, d) => `<polygon points="${pts([[x, y], [x + 2, y + 6], [x + d - 2, y + 6], [x + d, y]])}" fill="#fff" stroke="${INK}" stroke-width=".3"/><text x="${f1(x + d / 2)}" y="${f1(y + 4)}" font-size="2.6" text-anchor="middle">のりしろ</text>`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function wheelArt(accent) { const c = document.createElement('canvas'); c.width = c.height = 300; const x = c.getContext('2d'); x.translate(150, 150); const d = (r, f) => { x.beginPath(); x.arc(0, 0, r, 0, 7); x.fillStyle = f; x.fill(); }; d(149, INK); d(144, '#34333b'); x.strokeStyle = '#5a5967'; x.lineWidth = 7; for (let i = 0; i < 18; i++) { x.save(); x.rotate(i / 18 * 2 * Math.PI); x.beginPath(); x.moveTo(118, 6); x.lineTo(143, 0); x.stroke(); x.restore(); } d(92, INK); d(85, '#fff6dc'); d(76, '#1d1b20'); for (let i = 0; i < 5; i++) { x.save(); x.rotate(i / 5 * 2 * Math.PI); x.fillStyle = '#fff6dc'; x.fillRect(-11, -66, 22, 34); x.restore(); } d(27, INK); d(21, accent); d(8, INK); return c.toDataURL('image/png'); }

export function printPages(pages, title) {
  const w = window.open('', '_blank'); if (!w) return false;
  w.document.write(`<!doctype html><html lang="ja"><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:A4;margin:0}*{margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{background:#8c8880}svg{display:block;width:210mm;height:297mm;margin:6mm auto;background:#fff}@media print{body{background:#fff}svg{margin:0;page-break-after:always}p{display:none}}p{font:700 16px sans-serif;text-align:center;padding:16px;background:#ffbf1f}</style><p>印刷の画面で「実際のサイズ（100%）」を選んでください。PDFとして保存もできます。</p>${pages.join('')}</html>`); w.document.close(); setTimeout(() => { w.focus(); w.print(); }, 700); return true;
}
/* 長さ80mmのSTL（バイナリ） */
export function toSTL(toy, mm = 80) {
  const tri = [], v = new T.Vector3(); const g0 = toy.root.clone; toy.root.updateMatrixWorld(true); const inv = toy.root.matrixWorld.clone().invert();
  toy.root.traverse(o => { if (!o.isMesh || o.material.side === T.BackSide || o.material.transparent) return; const M = inv.clone().multiply(o.matrixWorld), P = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : P.count, a = []; for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(M); a.push(v.x * mm, -v.z * mm, v.y * mm); if (a.length === 9) { tri.push(a.slice()); a.length = 0; } } });
  const b = new DataView(new ArrayBuffer(84 + tri.length * 50)); b.setUint32(80, tri.length, true); let p = 84; for (const t of tri) { const ux = t[3] - t[0], uy = t[4] - t[1], uz = t[5] - t[2], vx = t[6] - t[0], vy = t[7] - t[1], vz = t[8] - t[2]; let N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(...N) || 1; for (const q of N) { b.setFloat32(p, q / l, true); p += 4; } for (const q of t) { b.setFloat32(p, q, true); p += 4; } p += 2; } return new Blob([b.buffer], { type: 'model/stl' });
}
