// カキウゴク サイネージ計測API（Pages Functions + KV binding: ROOM_KV）
// POST /api/metrics { displayId, type:"draw"|"born"|"qr"|"session", seconds?, count? }
//   … 日別カウンタ KV 'metrics:YYYY-MM-DD:displayId' に加算する。
//     個人情報は受け取らない（displayId と種別と秒数だけ）。日付は日本時間。
// GET  /api/metrics?days=7 … 直近 days 日（1〜31）の日別集計JSON。
// KVは読み書き競合で加算が競合しうるため、件数は概数として扱う（サイネージ計測用途）。
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const TYPES = new Set(["draw", "born", "qr", "session"]);
const MAX_BODY = 4 * 1024;
const RETENTION_TTL = 60 * 60 * 24 * 400; // 約13か月で自動削除

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
// 日本時間の YYYY-MM-DD（offsetDays 日前）
function jstDate(offsetDays = 0) {
  const now = new Date(Date.now() - offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}
function emptyCounter() {
  return { draw: 0, born: 0, qr: 0, session: 0, seconds: 0 };
}
function cleanCounter(raw) {
  const out = emptyCounter();
  if (!raw) return out;
  try {
    const v = JSON.parse(raw);
    for (const k of Object.keys(out)) {
      const n = Number(v[k]);
      if (Number.isFinite(n) && n > 0) out[k] = Math.floor(n);
    }
  } catch { /* 壊れた値はゼロ扱い */ }
  return out;
}

export async function onRequestPost({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: "too_large" }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, 400); }

  const displayId = String(body.displayId || "default");
  if (!ID_RE.test(displayId)) return json({ error: "bad_display_id" }, 400);
  const type = String(body.type || "");
  if (!TYPES.has(type)) return json({ error: "bad_type" }, 400);
  let count = body.count == null ? 1 : Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > 100) return json({ error: "bad_count" }, 400);
  let seconds = 0;
  if (type === "session") {
    seconds = Number(body.seconds);
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 86400)
      return json({ error: "bad_seconds" }, 400);
    seconds = Math.round(seconds);
    count = 1; // セッションは1回分として数える
  }

  const key = "metrics:" + jstDate(0) + ":" + displayId;
  const counter = cleanCounter(await env.ROOM_KV.get(key));
  counter[type] += count;
  counter.seconds += seconds;
  await env.ROOM_KV.put(key, JSON.stringify(counter), { expirationTtl: RETENTION_TTL });
  return json({ ok: true, date: jstDate(0), displayId, counter });
}

export async function onRequestGet({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const url = new URL(request.url);
  let days = parseInt(url.searchParams.get("days") || "7", 10);
  if (!Number.isFinite(days)) days = 7;
  days = Math.min(31, Math.max(1, days));

  const dates = [];
  for (let i = days - 1; i >= 0; i--) dates.push(jstDate(i));
  const wanted = new Set(dates);
  const byDate = {};
  for (const d of dates) byDate[d] = { date: d, total: emptyCounter(), displays: {} };

  // 期間内の日付プレフィックスだけを引く（全件走査を避ける）
  for (const date of dates) {
    const list = await env.ROOM_KV.list({ prefix: "metrics:" + date + ":" });
    for (const k of list.keys) {
      const displayId = k.name.slice(("metrics:" + date + ":").length);
      if (!ID_RE.test(displayId) || !wanted.has(date)) continue;
      const counter = cleanCounter(await env.ROOM_KV.get(k.name));
      byDate[date].displays[displayId] = counter;
      for (const key of Object.keys(counter)) byDate[date].total[key] += counter[key];
    }
  }
  const totals = emptyCounter();
  for (const d of dates) for (const key of Object.keys(totals)) totals[key] += byDate[d].total[key];
  return json({ ok: true, days, timezone: "Asia/Tokyo", dates: dates.map((d) => byDate[d]), totals });
}
