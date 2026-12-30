// カキウゴク キャラ生成API（Pages Functions + KV binding: ROOM_KV）
// GET  /api/life?seed=123&color=%23e4572e&format=json|svg
//   シードから決定的にキャラを生成する。同じ seed + color なら常に同じキャラ。
//   線画は受け取らない（体形もシードからプロシージャル生成）。個人情報は扱わない。
// POST /api/life {action:"issue"} でAPIキーを発行する。
//   キーは KV "apikey:KEY" に {created, uses, plan} を保存し、レスポンスでのみ返す。
// レート制限（簡易・KVカウンタの読み書きのため競合時は多少ずれる）:
//   キーなし: IP単位 30回/日 / キーあり（無料枠）: 1,000回/月
//   キー発行: IP単位 5件/日
const ANON_DAILY_LIMIT = 30;
const KEY_MONTHLY_LIMIT = 1000;
const ISSUE_DAILY_LIMIT = 5;
const KEY_RE = /^kaki_[0-9a-f]{40}$/;
const DEFAULT_COLOR = "#e4572e";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type, x-api-key",
  "access-control-max-age": "86400",
};

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS, ...extra },
  });
}

export function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

/* ---------- 決定的乱数・色（life.js と同じ方式） ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  const d = mx - mn;
  if (d) {
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s * 100, l * 100];
}
function hsl(h, s, l) {
  return "hsl(" + (((h % 360) + 360) % 360).toFixed(0) + "," +
    Math.max(0, Math.min(100, s)).toFixed(0) + "%," +
    Math.max(0, Math.min(100, l)).toFixed(0) + "%)";
}
function escXml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/* ---------- 語彙（life.js と共通） ---------- */
const SYL = ["ポ","ル","タ","ミ","ク","ラ","ノ","セ","リ","ユ","カ","モ","チ","ワ","ソ","ヒ","ヌ","ケ","ロ","ア","イ","ウ","エ","オ","サ","シ","ス","テ","ト","ナ","ニ","ネ","ハ","フ","ヘ","マ","ム","メ","ヤ","ヨ","レ","ロン","ピ","プ","ペ","ボ","ド","ゴ","ズ","バ","ビ","ブ","ガ","ギ","グ","ザ","ジ","ダ","ヂ","ヅ","パ","パイ","モコ","フワ","キラ","ポヨ","グル","バタ","ピコ","モチ","ユラ","コロ","サラ","トル","ミル","ノル","ハル","ユキ","ソラ","ウミ","ホシ","ツキ","カゼ","アメ","ユメ","モリ"];
const TITLES = ["疾走する","漂う","跳ねる","回る","泳ぐ","舞う","うたう","光る","眠らない","笑う","駆ける","揺れる","瞬く","転がる","浮かぶ","踊る","叫ぶ","囁く","跳ぶ","流れる"];
const SUFFIX = ["","・2世","・3世","・7世","・Jr.","・改","・零式","・最終形態","・未完成","・初号機","・極","・mini","・MAX","・Z","・Ω"];
const MOVE_WORD = { run: "疾走種", fly: "飛行種", swim: "遊泳種", hop: "跳躍種", spin: "回転種", drift: "漂流種", bounce: "反発種", wave: "波動種" };
const PART_WORD = { wheel: "車輪型", leg: "脚型", fin: "ひれ型", wing: "翼型", propeller: "回転翼型", tail: "尾型", antenna: "触角型", horn: "角型", ear: "耳型", arm: "腕型", spike: "棘型", leaf: "葉型" };
function shapeWord(aspect) {
  if (aspect > 1.7) return "横長";
  if (aspect > 1.25) return "やや横長";
  if (aspect < 0.62) return "縦長";
  if (aspect < 0.85) return "やや縦長";
  return "丸型";
}

/* ---------- キャラの生成（シード決定的・線画なし） ---------- */
function buildLife(seed, baseColor) {
  const rnd = mulberry32(seed);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const range = (a, b) => a + rnd() * (b - a);
  const chance = (p) => rnd() < p;
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;

  // 色：基準色から色相を回して配色（life.js と同じスキーム）
  const base = hexToHsl(baseColor);
  const hueShift = pick([0, 0, 30, -30, 60, -60, 120, 180, range(-180, 180)]);
  const h0 = base[0] + hueShift;
  const scheme = pick(["analogous", "complementary", "triad", "pastel", "vivid", "sunset", "ocean", "candy"]);
  const palettes = {
    analogous: [h0, h0 + 35, h0 - 35], complementary: [h0, h0 + 180, h0 + 20],
    triad: [h0, h0 + 120, h0 + 240], pastel: [h0, h0 + 60, h0 + 150],
    vivid: [h0, h0 + 90, h0 + 200], sunset: [18, 42, 340], ocean: [195, 165, 220], candy: [330, 275, 190],
  };
  const hues = palettes[scheme];
  const sat = scheme === "pastel" ? range(55, 75) : range(68, 92);
  const cMain = hsl(hues[0], sat, range(48, 62));
  const cSub = hsl(hues[1], sat, range(50, 66));
  const cAcc = hsl(hues[2], Math.min(95, sat + 8), range(55, 70));
  const cDark = "#173f5f";
  const cLight = hsl(hues[0], 60, 90);

  // 体形：シードから楕円ベースのブロブ輪郭を生成（300x190 内に収める）
  const cx = 150, cy = 95;
  const rx = range(58, 86);
  const aspect = range(1.15, 1.9); // 横長寄り（life.js の体形分布に寄せる）
  const ry = Math.max(38, Math.min(52, rx / aspect));
  const bx = cx - rx, bx2 = cx + rx, by = cy - ry, by2 = cy + ry;
  const bodyW = rx * 2, bodyH = ry * 2;
  const nPts = 10 + Math.floor(rnd() * 5);
  const pts = [];
  for (let i = 0; i < nPts; i++) {
    const a = (i / nPts) * Math.PI * 2;
    const j = range(0.82, 1.08);
    pts.push([cx + Math.cos(a) * rx * j, cy + Math.sin(a) * ry * j]);
  }
  // 中点を経由する二次ベジェで滑らかな閉曲線にする
  let bodyPath = "";
  for (let i = 0; i < nPts; i++) {
    const p = pts[i], q = pts[(i + 1) % nPts];
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
    bodyPath += (i === 0 ? "M" + mx.toFixed(1) + " " + my.toFixed(1) : " Q" + p[0].toFixed(1) + " " + p[1].toFixed(1) + " " + mx.toFixed(1) + " " + my.toFixed(1));
  }
  bodyPath += " Z";

  // パーツ：移動系1つ＋追加1〜3個
  const loco = pick(["wheel", "leg", "fin", "wing", "propeller"]);
  const extras = Object.keys(PART_WORD).filter((k) => k !== loco);
  const parts = [loco];
  const nExtra = 1 + Math.floor(rnd() * 3);
  for (let i = 0; i < nExtra && extras.length; i++) {
    const k = extras.splice(Math.floor(rnd() * extras.length), 1)[0];
    parts.push(k);
  }

  // 動き
  const move = pick(aspect > 1.4 ? ["run", "swim", "fly", "wave"] : ["hop", "drift", "wave", "spin", "bounce", "fly"]);
  const motion = {
    type: move, word: MOVE_WORD[move],
    ax: r2(range(0.1, 0.3)), ay: r2(range(0.03, 0.16)),
    rot: r1(range(2, 14) * (chance(0.5) ? 1 : -1)),
    squash: r2(range(0.03, 0.13)), speed: r2(range(0.7, 1.8)),
  };

  // 名前・称号・種別
  const name = pick(SYL) + pick(SYL) + (chance(0.45) ? pick(SYL) : "") + (chance(0.3) ? pick(SUFFIX) : "");
  const title = pick(TITLES);
  const species = shapeWord(bodyW / bodyH) + "・" + PART_WORD[loco] + "の" + MOVE_WORD[move];

  // 模様
  const pattern = pick(["dots", "stripes", "stars", "spots", "rings", "none", "dots", "stripes"]);
  const patId = "klpat" + seed.toString(36), gradId = "klgrad" + seed.toString(36);
  let patDef = "";
  if (pattern === "dots") patDef = '<pattern id="' + patId + '" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="7" cy="7" r="' + range(3, 6).toFixed(1) + '" fill="' + cAcc + '" opacity=".55"/><circle cx="20" cy="20" r="' + range(2, 4).toFixed(1) + '" fill="#ffffff" opacity=".5"/></pattern>';
  else if (pattern === "stripes") patDef = '<pattern id="' + patId + '" width="24" height="24" patternUnits="userSpaceOnUse" patternTransform="rotate(' + range(-40, 40).toFixed(0) + ')"><rect width="11" height="24" fill="' + cAcc + '" opacity=".45"/></pattern>';
  else if (pattern === "stars") patDef = '<pattern id="' + patId + '" width="34" height="34" patternUnits="userSpaceOnUse"><path d="M17 4 L20 13 L29 13 L22 19 L24 28 L17 22 L10 28 L12 19 L5 13 L14 13Z" fill="' + cAcc + '" opacity=".6"/></pattern>';
  else if (pattern === "spots") patDef = '<pattern id="' + patId + '" width="44" height="38" patternUnits="userSpaceOnUse"><ellipse cx="12" cy="12" rx="' + range(6, 11).toFixed(0) + '" ry="' + range(4, 8).toFixed(0) + '" fill="' + cSub + '" opacity=".5"/><ellipse cx="34" cy="29" rx="' + range(5, 9).toFixed(0) + '" ry="' + range(4, 7).toFixed(0) + '" fill="' + cAcc + '" opacity=".45"/></pattern>';
  else if (pattern === "rings") patDef = '<pattern id="' + patId + '" width="36" height="36" patternUnits="userSpaceOnUse"><circle cx="18" cy="18" r="12" fill="none" stroke="' + cAcc + '" stroke-width="4" opacity=".5"/></pattern>';

  // パーツSVG（life.js の簡易版・bbox基準）
  function partSVG(k) {
    let s = "";
    if (k === "wheel") {
      const n = chance(0.5) ? 2 : 3;
      for (let j = 0; j < n; j++) {
        const wx = bx + bodyW * (n === 2 ? (j ? 0.78 : 0.22) : 0.18 + 0.32 * j), wr = range(13, 18);
        s += '<g class="kl-spin"><circle cx="' + wx.toFixed(0) + '" cy="' + (by2 + 4).toFixed(0) + '" r="' + wr.toFixed(0) + '" fill="' + cDark + '"/><circle cx="' + wx.toFixed(0) + '" cy="' + (by2 + 4).toFixed(0) + '" r="' + (wr * 0.45).toFixed(0) + '" fill="#fff"/><path d="M' + (wx - wr).toFixed(0) + " " + (by2 + 4).toFixed(0) + " H" + (wx + wr).toFixed(0) + " M" + wx.toFixed(0) + " " + (by2 + 4 - wr).toFixed(0) + " V" + (by2 + 4 + wr).toFixed(0) + '" stroke="' + cAcc + '" stroke-width="3"/></g>';
      }
    } else if (k === "leg") {
      const n2 = 2 + Math.floor(rnd() * 3);
      for (let j2 = 0; j2 < n2; j2++) {
        const lx = bx + bodyW * (0.2 + (0.6 * j2) / (n2 - 1));
        s += '<path class="kl-leg" style="animation-delay:' + (j2 * 0.18).toFixed(2) + 's" d="M' + lx.toFixed(0) + " " + by2.toFixed(0) + " l" + range(-8, 8).toFixed(0) + ' 24 l14 0" stroke="' + cDark + '" stroke-width="7" fill="none" stroke-linecap="round"/>';
      }
    } else if (k === "fin") {
      s += '<path class="kl-flap" d="M' + (bx2 - 6).toFixed(0) + " " + cy + " L" + (bx2 + 32).toFixed(0) + " " + (cy - 28) + " Q" + (bx2 + 20).toFixed(0) + " " + cy + " " + (bx2 + 32).toFixed(0) + " " + (cy + 28) + ' Z" fill="' + cSub + '" stroke="' + cDark + '" stroke-width="3"/>';
      s += '<path class="kl-flap" d="M' + cx + " " + (by2 - 8).toFixed(0) + " Q" + (cx - 26) + " " + (by2 + 20).toFixed(0) + " " + (cx + 16) + " " + (by2 + 12).toFixed(0) + " Q" + (cx + 8) + " " + (by2 - 2).toFixed(0) + " " + cx + " " + (by2 - 8).toFixed(0) + 'Z" fill="' + cAcc + '" opacity=".9"/>';
    } else if (k === "wing") {
      s += '<path class="kl-flap" d="M' + cx + " " + (by + bodyH * 0.35).toFixed(0) + " Q" + (cx - bodyW * 0.55).toFixed(0) + " " + (by - 32).toFixed(0) + " " + (bx - 14).toFixed(0) + " " + (by + 6).toFixed(0) + " Q" + (cx - bodyW * 0.25).toFixed(0) + " " + (by + bodyH * 0.3).toFixed(0) + " " + cx + " " + (by + bodyH * 0.35).toFixed(0) + 'Z" fill="' + cSub + '" stroke="' + cDark + '" stroke-width="3" opacity=".95"/>';
    } else if (k === "propeller") {
      s += '<g class="kl-spin"><ellipse cx="' + cx + '" cy="' + (by - 18).toFixed(0) + '" rx="44" ry="8" fill="' + cAcc + '" opacity=".85"/><ellipse cx="' + cx + '" cy="' + (by - 18).toFixed(0) + '" rx="8" ry="18" fill="' + cSub + '" opacity=".7"/></g><path d="M' + cx + " " + (by - 14).toFixed(0) + " V" + (by + 8).toFixed(0) + '" stroke="' + cDark + '" stroke-width="6" stroke-linecap="round"/>';
    } else if (k === "tail") {
      s += '<path class="kl-wag" d="M' + bx.toFixed(0) + " " + (cy + 6) + " Q" + (bx - 38).toFixed(0) + " " + (cy - 16) + " " + (bx - 28).toFixed(0) + " " + (cy - 40) + '" stroke="' + cSub + '" stroke-width="9" fill="none" stroke-linecap="round"/><circle cx="' + (bx - 28).toFixed(0) + '" cy="' + (cy - 42) + '" r="9" fill="' + cAcc + '"/>';
    } else if (k === "antenna") {
      const ax2 = cx + range(-bodyW * 0.2, bodyW * 0.2);
      s += '<path class="kl-wag" d="M' + ax2.toFixed(0) + " " + by.toFixed(0) + " Q" + (ax2 + 14).toFixed(0) + " " + (by - 28).toFixed(0) + " " + (ax2 + 28).toFixed(0) + " " + (by - 32).toFixed(0) + '" stroke="' + cDark + '" stroke-width="5" fill="none" stroke-linecap="round"/><circle cx="' + (ax2 + 30).toFixed(0) + '" cy="' + (by - 32).toFixed(0) + '" r="8" fill="' + cAcc + '"/>';
    } else if (k === "horn") {
      s += '<path d="M' + (bx + bodyW * 0.3).toFixed(0) + " " + by.toFixed(0) + " Q" + (bx + bodyW * 0.22).toFixed(0) + " " + (by - 32).toFixed(0) + " " + (bx + bodyW * 0.42).toFixed(0) + " " + (by - 28).toFixed(0) + " Q" + (bx + bodyW * 0.4).toFixed(0) + " " + (by - 12).toFixed(0) + " " + (bx + bodyW * 0.46).toFixed(0) + " " + by.toFixed(0) + 'Z" fill="' + cLight + '" stroke="' + cDark + '" stroke-width="3"/>';
      if (chance(0.6)) s += '<path d="M' + (bx + bodyW * 0.62).toFixed(0) + " " + by.toFixed(0) + " Q" + (bx + bodyW * 0.7).toFixed(0) + " " + (by - 32).toFixed(0) + " " + (bx + bodyW * 0.82).toFixed(0) + " " + (by - 26).toFixed(0) + " Q" + (bx + bodyW * 0.78).toFixed(0) + " " + (by - 10).toFixed(0) + " " + (bx + bodyW * 0.8).toFixed(0) + " " + by.toFixed(0) + 'Z" fill="' + cLight + '" stroke="' + cDark + '" stroke-width="3"/>';
    } else if (k === "ear") {
      s += '<path d="M' + (bx + bodyW * 0.22).toFixed(0) + " " + (by + 6).toFixed(0) + " L" + (bx + bodyW * 0.16).toFixed(0) + " " + (by - 26).toFixed(0) + " L" + (bx + bodyW * 0.42).toFixed(0) + " " + (by - 2).toFixed(0) + 'Z" fill="' + cSub + '" stroke="' + cDark + '" stroke-width="3"/><path d="M' + (bx + bodyW * 0.62).toFixed(0) + " " + (by - 2).toFixed(0) + " L" + (bx + bodyW * 0.8).toFixed(0) + " " + (by - 26).toFixed(0) + " L" + (bx + bodyW * 0.84).toFixed(0) + " " + (by + 8).toFixed(0) + 'Z" fill="' + cSub + '" stroke="' + cDark + '" stroke-width="3"/>';
    } else if (k === "arm") {
      s += '<path class="kl-wag" d="M' + (bx2 - 4).toFixed(0) + " " + (cy + 4) + " Q" + (bx2 + 28).toFixed(0) + " " + (cy - 14) + " " + (bx2 + 32).toFixed(0) + " " + (cy - 36) + '" stroke="' + cDark + '" stroke-width="7" fill="none" stroke-linecap="round"/><circle cx="' + (bx2 + 32).toFixed(0) + '" cy="' + (cy - 38) + '" r="8" fill="' + cMain + '"/>';
    } else if (k === "spike") {
      for (let j3 = 0; j3 < 4; j3++) {
        const sx2 = bx + bodyW * (0.2 + 0.2 * j3);
        s += '<path d="M' + sx2.toFixed(0) + " " + by.toFixed(0) + " L" + (sx2 + 10).toFixed(0) + " " + (by - 22).toFixed(0) + " L" + (sx2 + 22).toFixed(0) + " " + by.toFixed(0) + 'Z" fill="' + cAcc + '" stroke="' + cDark + '" stroke-width="2.5"/>';
      }
    } else if (k === "leaf") {
      s += '<path class="kl-wag" d="M' + cx + " " + by.toFixed(0) + " Q" + (cx - 4) + " " + (by - 24).toFixed(0) + " " + (cx + 20) + " " + (by - 32).toFixed(0) + " Q" + (cx + 24) + " " + (by - 10).toFixed(0) + " " + cx + " " + by.toFixed(0) + 'Z" fill="#1b998b" stroke="' + cDark + '" stroke-width="3"/>';
    }
    return s;
  }

  // 顔
  const eyeN = pick([1, 2, 2, 2, 3]);
  const faceX = bx + bodyW * range(0.55, 0.75), faceY = by + bodyH * range(0.32, 0.48);
  const eyeR = Math.max(5, Math.min(11, bodyW * 0.045));
  let face = "";
  for (let e = 0; e < eyeN; e++) {
    const ex = faceX + (e - (eyeN - 1) / 2) * eyeR * 2.6;
    const ey = faceY + (eyeN === 3 && e === 1 ? -eyeR * 1.6 : 0);
    face += '<circle cx="' + ex.toFixed(0) + '" cy="' + ey.toFixed(0) + '" r="' + eyeR.toFixed(0) + '" fill="#fff" stroke="' + cDark + '" stroke-width="2.5"/><circle cx="' + (ex + eyeR * 0.25).toFixed(0) + '" cy="' + ey.toFixed(0) + '" r="' + (eyeR * 0.45).toFixed(1) + '" fill="' + cDark + '"/>';
  }
  const mouth = pick(["smile", "open", "cat", "flat", "fang"]);
  const mx = faceX, my = faceY + eyeR * 2.1;
  if (mouth === "smile") face += '<path d="M' + (mx - 12).toFixed(0) + " " + my.toFixed(0) + " Q" + mx.toFixed(0) + " " + (my + 13).toFixed(0) + " " + (mx + 12).toFixed(0) + " " + my.toFixed(0) + '" stroke="' + cDark + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
  else if (mouth === "open") face += '<ellipse cx="' + mx.toFixed(0) + '" cy="' + (my + 4).toFixed(0) + '" rx="9" ry="11" fill="' + cDark + '"/><ellipse cx="' + mx.toFixed(0) + '" cy="' + (my + 9).toFixed(0) + '" rx="5" ry="4" fill="#e5488c"/>';
  else if (mouth === "cat") face += '<path d="M' + (mx - 13).toFixed(0) + " " + my.toFixed(0) + " Q" + (mx - 6).toFixed(0) + " " + (my + 9).toFixed(0) + " " + mx.toFixed(0) + " " + my.toFixed(0) + " Q" + (mx + 6).toFixed(0) + " " + (my + 9).toFixed(0) + " " + (mx + 13).toFixed(0) + " " + my.toFixed(0) + '" stroke="' + cDark + '" stroke-width="4" fill="none" stroke-linecap="round"/>';
  else if (mouth === "fang") face += '<path d="M' + (mx - 13).toFixed(0) + " " + my.toFixed(0) + " Q" + mx.toFixed(0) + " " + (my + 12).toFixed(0) + " " + (mx + 13).toFixed(0) + " " + my.toFixed(0) + '" stroke="' + cDark + '" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M' + (mx - 8).toFixed(0) + " " + (my + 5).toFixed(0) + ' l4 9 l4 -8Z" fill="#fff" stroke="' + cDark + '" stroke-width="1.5"/>';
  else face += '<path d="M' + (mx - 10).toFixed(0) + " " + my.toFixed(0) + " H" + (mx + 10).toFixed(0) + '" stroke="' + cDark + '" stroke-width="4" stroke-linecap="round"/>';
  if (chance(0.65)) face += '<circle cx="' + (faceX - eyeR * 2.6).toFixed(0) + '" cy="' + (faceY + eyeR * 1.7).toFixed(0) + '" r="' + (eyeR * 0.85).toFixed(0) + '" fill="#e5488c" opacity=".45"/><circle cx="' + (faceX + eyeR * 2.6).toFixed(0) + '" cy="' + (faceY + eyeR * 1.7).toFixed(0) + '" r="' + (eyeR * 0.85).toFixed(0) + '" fill="#e5488c" opacity=".45"/>';

  const behind = parts.filter((k) => k === "wing" || k === "tail" || k === "fin").map(partSVG).join("");
  const front = parts.filter((k) => k !== "wing" && k !== "tail" && k !== "fin").map(partSVG).join("");
  const style = "<style>.kl-spin{transform-box:fill-box;transform-origin:center;animation:klSpin 1.1s linear infinite}" +
    ".kl-flap{transform-box:fill-box;transform-origin:80% 20%;animation:klFlap .55s ease-in-out infinite alternate}" +
    ".kl-wag{transform-box:fill-box;transform-origin:0% 100%;animation:klWag .7s ease-in-out infinite alternate}" +
    ".kl-leg{transform-box:fill-box;transform-origin:50% 0%;animation:klLeg .45s ease-in-out infinite alternate}" +
    "@keyframes klSpin{to{transform:rotate(360deg)}}@keyframes klFlap{from{transform:rotate(-9deg)}to{transform:rotate(13deg)}}" +
    "@keyframes klWag{from{transform:rotate(-7deg)}to{transform:rotate(9deg)}}@keyframes klLeg{from{transform:rotate(-13deg)}to{transform:rotate(13deg)}}" +
    "@media(prefers-reduced-motion:reduce){.kl-spin,.kl-flap,.kl-wag,.kl-leg{animation:none}}</style>";
  const svg = '<svg viewBox="0 0 300 190" xmlns="http://www.w3.org/2000/svg" role="img">' +
    "<title>" + escXml(title + "「" + name + "」" + species) + "</title>" + style +
    "<defs><linearGradient id=\"" + gradId + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + cMain + '"/><stop offset="1" stop-color="' + cSub + '"/></linearGradient>' + patDef + "</defs>" +
    '<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -4;0 0" dur="' + (2.4 / motion.speed).toFixed(2) + 's" repeatCount="indefinite"/>' +
    behind +
    '<path d="' + bodyPath + '" fill="url(#' + gradId + ')" opacity=".92"/>' +
    (pattern === "none" ? "" : '<path d="' + bodyPath + '" fill="url(#' + patId + ')"/>') +
    '<path d="' + bodyPath + '" fill="none" stroke="' + cDark + '" stroke-width="4.5" stroke-linejoin="round"/>' +
    front + face + "</g></svg>";

  return {
    seed, name, title, species, scheme, pattern,
    color: { base: baseColor, main: cMain, sub: cSub, acc: cAcc, dark: cDark, light: cLight },
    parts: parts.map((k) => ({ key: k, label: PART_WORD[k] })),
    motion,
    params: { eyes: eyeN, mouth, aspect: r2(bodyW / bodyH), body: { width: Math.round(bodyW), height: Math.round(bodyH) } },
    svg,
  };
}

/* ---------- 入力の正規化 ---------- */
function parseSeed(raw) {
  if (raw == null || raw === "") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0];
  }
  if (/^-?\d+$/.test(raw)) return parseInt(raw, 10) >>> 0;
  return fnv1a(raw); // 文字列シードも可（同じ文字列→同じキャラ）
}
function parseColor(raw) {
  if (raw == null || raw === "") return DEFAULT_COLOR;
  const m = /^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(raw.trim());
  if (!m) return null;
  let hex = m[1].toLowerCase();
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  return "#" + hex;
}
function clientIp(request) {
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf;
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return "unknown";
}

/* ---------- レート制限（KVカウンタ） ---------- */
// 戻り値: {ok, limit, remaining, resetAt} / 超過時は ok:false
async function bumpCounter(env, key, limit, ttlSec, resetAt) {
  const raw = await env.ROOM_KV.get(key);
  const count = raw ? parseInt(raw, 10) || 0 : 0;
  if (count >= limit) return { ok: false, limit, remaining: 0, resetAt };
  await env.ROOM_KV.put(key, String(count + 1), { expirationTtl: ttlSec });
  return { ok: true, limit, remaining: limit - count - 1, resetAt };
}
function rateHeaders(rate) {
  return {
    "x-ratelimit-limit": String(rate.limit),
    "x-ratelimit-remaining": String(rate.remaining),
    "x-ratelimit-reset": rate.resetAt,
  };
}
function tooMany(rate) {
  const retry = Math.max(1, Math.ceil((Date.parse(rate.resetAt) - Date.now()) / 1000));
  return json(
    { error: "rate_limited", limit: rate.limit, remaining: 0, resetAt: rate.resetAt },
    429,
    { ...rateHeaders(rate), "retry-after": String(retry) }
  );
}

/* ---------- GET /api/life ---------- */
export async function onRequestGet({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const url = new URL(request.url);
  const format = (url.searchParams.get("format") || "json").toLowerCase();
  if (format !== "json" && format !== "svg") return json({ error: "bad_format" }, 400);
  const color = parseColor(url.searchParams.get("color"));
  if (!color) return json({ error: "bad_color" }, 400);
  const seed = parseSeed(url.searchParams.get("seed"));

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const month = now.toISOString().slice(0, 7);
  const apiKey = request.headers.get("x-api-key");

  let rate;
  if (apiKey) {
    if (!KEY_RE.test(apiKey)) return json({ error: "invalid_api_key" }, 401);
    const raw = await env.ROOM_KV.get("apikey:" + apiKey);
    if (!raw) return json({ error: "invalid_api_key" }, 401);
    const rec = JSON.parse(raw);
    // カウンタキーに生キーを残さないようハッシュで識別する
    const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
    rate = await bumpCounter(env, "ratelimit:key:" + fnv1a(apiKey).toString(36) + ":" + month, KEY_MONTHLY_LIMIT, 60 * 60 * 24 * 40, resetAt);
    if (!rate.ok) return tooMany(rate);
    rec.uses = (rec.uses || 0) + 1;
    rec.lastUsed = now.toISOString();
    await env.ROOM_KV.put("apikey:" + apiKey, JSON.stringify(rec));
  } else {
    const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
    rate = await bumpCounter(env, "ratelimit:ip:" + clientIp(request) + ":" + day, ANON_DAILY_LIMIT, 60 * 60 * 48, resetAt);
    if (!rate.ok) return tooMany(rate);
  }

  const life = buildLife(seed, color);
  if (format === "svg") {
    return new Response(life.svg, {
      status: 200,
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        // seed+color で決定的なので強くキャッシュしてよい（キャッシュヒット分は課金カウント対象外）
        "cache-control": "public, max-age=86400, immutable",
        ...CORS, ...rateHeaders(rate),
      },
    });
  }
  return json(
    {
      ok: true,
      seed: life.seed, name: life.name, title: life.title, species: life.species,
      color: life.color, scheme: life.scheme, pattern: life.pattern,
      parts: life.parts, motion: life.motion, params: life.params,
      svg: life.svg,
      svgUrl: "/api/life?seed=" + life.seed + "&color=" + encodeURIComponent(color) + "&format=svg",
    },
    200,
    rateHeaders(rate)
  );
}

/* ---------- POST /api/life（キー発行） ---------- */
export async function onRequestPost({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const text = await request.text();
  if (text.length > 4096) return json({ error: "too_large" }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, 400); }
  if (!body || body.action !== "issue") return json({ error: "bad_action" }, 400);

  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
  const rate = await bumpCounter(env, "ratelimit:issue:" + clientIp(request) + ":" + day, ISSUE_DAILY_LIMIT, 60 * 60 * 48, resetAt);
  if (!rate.ok) return tooMany(rate);

  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  const apiKey = "kaki_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const rec = { created: now.toISOString(), uses: 0, plan: "free" };
  const label = typeof body.label === "string" ? body.label.slice(0, 60) : "";
  if (label) rec.label = label;
  await env.ROOM_KV.put("apikey:" + apiKey, JSON.stringify(rec));

  return json(
    {
      ok: true,
      apiKey,
      plan: "free",
      limits: { monthly: KEY_MONTHLY_LIMIT },
      note: "APIキーはこのレスポンスでのみ表示されます。大切に保管してください。",
    },
    201,
    rateHeaders(rate)
  );
}
