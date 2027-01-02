/* カキウゴク 実物にする
   - ペーパークラフト: 側面2枚＋胴の帯＋タイヤを A4 に割り付けた展開図（のりしろ・折り線つき）
   - 3Dプリント用 STL */
import * as T from '/vendor/three.js';
import { simplifyLoop, bounds } from './shape.js';
import { INK } from './toy.js';
const A4 = [210, 297], f1 = v => (Math.round(v * 100) / 100);
const pts = a => a.map(p => f1(p[0]) + ',' + f1(p[1])).join(' ');

let serial = 0;
/* 車以外: 表と裏を切って貼り、下を折ると立つ1枚もの。かざりも描かれる */
function standUp(toy, { shop = '', coupon = '' } = {}) {
  const loops = toy.parts.map(p => p.loop), hs = toy.headSpot(), w = hs.w, D = [], has = k => toy.deco.includes(k), put = (q, x, y, fill, back) => D.push({ q: q.map(([a, b]) => [x + a * w, y + b * w]), fill, back });
  const bb = toy.bb || bounds(loops), cx = (bb.x0 + bb.x1) / 2;
  if (has('wings')) { const S = Math.max(.2, Math.min(.34, Math.max(bb.w, bb.h) * .34)) / w, W = [[0, -.06], [.35, -.28], [.7, -.2], [.62, .02], [.95, .08], [.84, .3], [1.05, .46], [.7, .62], [.3, .42], [0, .14]].map(([a, b]) => [a * S, b * S]), fr = toy.cfg.front; for (const s of fr ? [1, -1] : [-1]) put(W.map(([a, b]) => [a * s, b]), cx + (fr ? s * Math.min(bb.w * .3, .24) : 0), bb.y0 + bb.h * (fr ? .52 : .6), '#ffffff', fr); }
  if (has('crown')) put([[-.38, -.12], [.38, -.12], [.44, .42], [.2, .16], [0, .5], [-.2, .16], [-.44, .42]], hs.x, hs.y + w * .08, '#ffc928');
  if (has('hat')) put([[-.34, -.42], [.34, -.42], [0, .46]], hs.x + (has('crown') ? w * .5 : 0), hs.y + w * .34, '#2f9fe0');
  if (has('horn')) put([[-.13, -.35], [.13, -.35], [0, .4]], hs.x + (toy.cfg.front ? 0 : w * .2), hs.y + w * .27, '#ffe08a');
  if (has('ribbon')) put([[-.36, .2], [0, .05], [.36, .2], [.36, -.2], [0, -.05], [-.36, -.2]], hs.x + w * .32, hs.y - w * .05, '#ef4a8a');
  const A = bounds([...loops, ...toy.limbs, ...D.map(d => d.q)]), k = Math.min(150 / A.w, 88 / A.h), W = A.w * k, H = A.h * k, M = ([x, y]) => [(x - A.x0) * k, (A.y1 - y) * k], b = bounds(loops), m = 3.2, gw = Math.max(34, Math.min(W * .8, 90)), gx = M([(b.x0 + b.x1) / 2, 0])[0] - gw / 2;
  const tex = toy.sideCanvas.toDataURL('image/jpeg', .9), [ix, iy1] = M([b.x0 - b.w * .02, b.y0 - b.h * .02]), iw = b.w * 1.04 * k, ih = iw * toy.sideCanvas.height / toy.sideCanvas.width, limb = toy.kind === 'flower' ? '#3fa356' : '#' + new T.Color(toy.color).offsetHSL(0, 0, -.1).getHexString(), lw = 4.2;
  const body = loops.map(l => `<polygon points="${pts(l.map(M))}"/>`).join(''), arms = toy.limbs.map(l => `<polyline points="${pts(l.map(M))}"/>`).join(''), deco = f => D.filter(f).map(d => `<polygon points="${pts(d.q.map(M))}" fill="${d.fill}" stroke="${INK}" stroke-width=".9" stroke-linejoin="round"/>`).join(''), all = D.map(d => `<polygon points="${pts(d.q.map(M))}"/>`).join('') + body, ground = `<rect x="${f1(gx)}" y="${f1(H - 3)}" width="${f1(gw)}" height="9" rx="2"/>`;
  const eyes = (toy.headTop ? [[-.03, .021], [.03, .021]].map(([d, r]) => [toy.headX + d, toy.headTop - .055, r]) : toy.eyeAt || []).map(([x, y, r]) => { const [u, v] = M([x, y]), R = Math.max(1.1, r * k); return `<circle cx="${f1(u)}" cy="${f1(v)}" r="${f1(R)}" fill="#fff" stroke="${INK}" stroke-width=".7"/><circle cx="${f1(u + R * .1)}" cy="${f1(v)}" r="${f1(R * .6)}" fill="${INK}"/><circle cx="${f1(u + R * .3)}" cy="${f1(v - R * .25)}" r="${f1(R * .2)}" fill="#fff"/>`; }).join('');
  const bug = toy.headTop ? (() => { const [u, v] = M([toy.headX, toy.headTop - .065]), q = M([toy.headX, bb.y0 + bb.h * .2]); return `<path d="M${f1(u)} ${f1(v)}V${f1(q[1])}" stroke="#4a3b52" stroke-width="${f1(.06 * k)}" stroke-linecap="round"/><circle cx="${f1(u)}" cy="${f1(v)}" r="${f1(.07 * k)}" fill="#ffd9a8" stroke="${INK}" stroke-width=".8"/>`; })() : '';
  const card = (oy, flip, id) => `<g transform="translate(${f1((A4[0] - W) / 2)} ${f1(oy)})${flip ? ` translate(${f1(W)} 0) scale(-1 1)` : ''}">
    <g stroke-linejoin="round" stroke-linecap="round"><g fill="${INK}" stroke="${INK}" stroke-width="${f1(m * 2 + .7)}">${all}${ground}</g><g fill="none" stroke="${INK}" stroke-width="${f1(lw + m * 2 + .7)}">${arms}</g><g fill="#fff" stroke="#fff" stroke-width="${f1(m * 2)}">${all}${ground}</g><g fill="none" stroke="#fff" stroke-width="${f1(lw + m * 2)}">${arms}</g></g>
    <path d="M${f1(gx)} ${f1(H + 9.3)}l3 13h${f1(gw - 6)}l3 -13z" fill="#fff" stroke="${INK}" stroke-width=".35"/><path d="M${f1(gx)} ${f1(H + 9.3)}h${f1(gw)}" stroke="#fff" stroke-width=".9"/><path d="M${f1(gx)} ${f1(H + 9.3)}h${f1(gw)}" stroke="${INK}" stroke-width=".4" stroke-dasharray="1.8 1.3"/><rect x="${f1(gx)}" y="${f1(H - 1)}" width="${f1(gw)}" height="6" rx="2" fill="#9bd07a"/>
    ${deco(d => d.back)}<g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="${INK}" stroke-width="${lw + 1.5}">${arms}</g><g stroke="${limb}" stroke-width="${lw}">${arms}</g></g><clipPath id="${id}">${body}</clipPath><image href="${tex}" x="${f1(ix)}" y="${f1(iy1 - ih)}" width="${f1(iw)}" height="${f1(ih)}" preserveAspectRatio="none" clip-path="url(#${id})"/><g fill="none" stroke="${INK}" stroke-width=".9" stroke-linejoin="round">${body}</g>${bug}${eyes}${deco(d => !d.back)}</g>
    <text x="${f1(A4[0] / 2)}" y="${f1(oy + H + 17)}" font-size="3" text-anchor="middle">${flip ? 'うしろへ折る' : 'まえへ折る'}</text>`;
  const uid = ++serial, y1 = 30, y2 = y1 + H + 38, yb = y2 + H + 32, g = [`<text x="12" y="14" font-size="5.2" font-weight="800">${esc('「' + toy.name + '」のペーパークラフト')}</text>`, card(y1, false, 'sa' + uid), card(y2, true, 'sb' + uid)];
  ['外がわの線で切る', '2枚をうら合わせに貼る', '下を前とうしろに折って立てる'].forEach((t, i) => g.push(`<circle cx="${15.4 + i * 58}" cy="${f1(yb)}" r="3.4" fill="${INK}"/><text x="${15.4 + i * 58}" y="${f1(yb + 1.4)}" font-size="3.9" font-weight="800" fill="#fff" text-anchor="middle">${i + 1}</text><text x="${21 + i * 58}" y="${f1(yb + 1.4)}" font-size="3.9">${t}</text>`));
  if (shop || coupon) g.push(`<rect x="12" y="${f1(yb + 8)}" width="186" height="17" rx="3" fill="#fff6dc" stroke="${INK}" stroke-width=".6" stroke-dasharray="2.4 1.6"/><text x="18" y="${f1(yb + 15)}" font-size="4.6" font-weight="800">${esc(shop)}</text><text x="18" y="${f1(yb + 21.5)}" font-size="4">${esc(coupon)}</text>`);
  g.push(`<text x="198" y="14" font-size="3" text-anchor="end">カキウゴク kakiugoku.com</text>`); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" font-family="'Hiragino Maru Gothic ProN','BIZ UDPGothic','Noto Sans JP',sans-serif" fill="${INK}"><rect width="210" height="297" fill="#fff"/>${g.join('')}</svg>`;
}

export function paperCraft(toy, { shop = '', coupon = '', url = '' } = {}) {
  const car = toy.kind === 'car', base = toy.parts[0]; if (!base) return null; if (!car) return [standUp(toy, { shop, coupon })]; const b0 = bounds([base.loop]), L = 125, k = L / Math.max(b0.w, b0.h * 1.15); // mm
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
