// カキウゴク「みんなで見る／みんなで書く」ルームAPI（Pages Functions + KV binding: ROOM_KV）
// 送るのはストローク座標とキャラのシードだけ。カメラ映像・写真は受け取らない。
// 競合対策：イベントはバッチごとに別KVキーへ追記し、読み出し時にキー順で合成する
// （単一キーの読み書き競合で他人のストロークを上書きしないため）。
// ルームは一時利用：イベントTTL 2時間、参加者TTL 2分（ハートビートで延長）。
const ROOM_RE = /^[A-Z0-9]{4,10}$/;
const EVENT_TTL = 60 * 60 * 2;
const PARTICIPANT_TTL = 120;
const MAX_EVENTS_PER_POST = 50;
const MAX_BODY = 200 * 1024;
const ALLOWED_TYPES = new Set(["snapshot", "mode", "stroke", "undo", "clear", "grid", "born"]);
const PALETTE = ["#e4572e", "#1b998b", "#7b4ba8", "#f2b705", "#e5488c", "#173f5f", "#2e9e4f", "#d64541", "#3a7bd5", "#8a5a2b"];

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
function metaKey(room) { return "room:" + room + ":meta"; }
function evPrefix(room) { return "room:" + room + ":ev:"; }
function pPrefix(room) { return "room:" + room + ":p:"; }

async function loadMeta(env, room) {
  const raw = await env.ROOM_KV.get(metaKey(room));
  return raw ? JSON.parse(raw) : null;
}
async function saveMeta(env, room, meta) {
  await env.ROOM_KV.put(metaKey(room), JSON.stringify(meta), { expirationTtl: EVENT_TTL });
}
async function participants(env, room) {
  const list = await env.ROOM_KV.list({ prefix: pPrefix(room) });
  const out = [];
  for (const k of list.keys) {
    const raw = await env.ROOM_KV.get(k.name);
    if (raw) out.push(JSON.parse(raw));
  }
  return out;
}
function cleanPid(v) {
  const s = String(v || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return s.length >= 6 ? s : null;
}

export async function onRequestGet({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const url = new URL(request.url);
  const room = (url.searchParams.get("room") || "").toUpperCase();
  const since = url.searchParams.get("since") || "";
  if (!ROOM_RE.test(room)) return json({ error: "bad_room" }, 400);
  const meta = await loadMeta(env, room);
  if (!meta) return json({ error: "room_not_found", events: [], seq: since, perm: "view", count: 0 }, 404);
  const list = await env.ROOM_KV.list({ prefix: evPrefix(room) });
  const names = list.keys.map((k) => k.name).sort();
  const fresh = names.filter((n) => n > since);
  const events = [];
  for (const name of fresh.slice(-200)) {
    const raw = await env.ROOM_KV.get(name);
    if (raw) events.push(...JSON.parse(raw));
  }
  const ps = await participants(env, room);
  return json({
    events,
    seq: names.length ? names[names.length - 1] : since,
    perm: meta.perm || "view",
    count: ps.length,
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: "too_large" }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, 400); }
  const room = String(body.room || "").toUpperCase();
  if (!ROOM_RE.test(room)) return json({ error: "bad_room" }, 400);
  const pid = cleanPid(body.pid);

  // ルーム作成（作成者トークンで権限切替を許可）
  if (body.action === "create") {
    const hostToken = String(body.hostToken || "").slice(0, 64);
    if (hostToken.length < 12) return json({ error: "bad_token" }, 400);
    const existing = await loadMeta(env, room);
    if (existing && existing.hostToken !== hostToken) return json({ error: "room_exists" }, 409);
    const meta = {
      perm: body.perm === "draw" ? "draw" : "view",
      hostToken,
      created: new Date().toISOString(),
    };
    await saveMeta(env, room, meta);
    return json({ ok: true, perm: meta.perm });
  }

  const meta = await loadMeta(env, room);
  if (!meta) return json({ error: "room_not_found" }, 404);
  const isHost = !!body.hostToken && body.hostToken === meta.hostToken;

  // 権限切替（作成者のみ）
  if (body.action === "perm") {
    if (!isHost) return json({ error: "forbidden" }, 403);
    meta.perm = body.perm === "draw" ? "draw" : "view";
    await saveMeta(env, room, meta);
    return json({ ok: true, perm: meta.perm });
  }

  // 参加（色の自動割当）／ハートビート
  if (body.action === "join" || body.action === "heartbeat") {
    if (!pid) return json({ error: "bad_pid" }, 400);
    const key = pPrefix(room) + pid;
    let me = null;
    const raw = await env.ROOM_KV.get(key);
    if (raw) me = JSON.parse(raw);
    if (!me) {
      const ps = await participants(env, room);
      const used = new Set(ps.map((p) => p.color));
      const color = PALETTE.find((c) => !used.has(c)) || PALETTE[ps.length % PALETTE.length];
      me = { pid, color, host: isHost };
    }
    me.lastSeen = Date.now();
    await env.ROOM_KV.put(key, JSON.stringify(me), { expirationTtl: PARTICIPANT_TTL });
    const ps = await participants(env, room);
    return json({ ok: true, color: me.color, perm: meta.perm, count: ps.length });
  }

  // イベント追記（ストローク単位）
  const events = Array.isArray(body.events) ? body.events : null;
  if (!events || events.length === 0 || events.length > MAX_EVENTS_PER_POST)
    return json({ error: "bad_events" }, 400);
  if (meta.perm !== "draw" && !isHost) return json({ error: "view_only" }, 403);
  for (const ev of events) {
    if (!ev || !ALLOWED_TYPES.has(ev.t)) return json({ error: "bad_event_type" }, 400);
    if (ev.t === "snapshot" && !isHost) return json({ error: "snapshot_host_only" }, 403);
  }
  const stamp = String(Date.now()).padStart(14, "0");
  const rand = Math.random().toString(36).slice(2, 8);
  const key = evPrefix(room) + stamp + "-" + rand;
  await env.ROOM_KV.put(key, JSON.stringify(events), { expirationTtl: EVENT_TTL });
  // 参加者の生存もついでに延長
  if (pid) {
    const pkey = pPrefix(room) + pid;
    const raw = await env.ROOM_KV.get(pkey);
    if (raw) await env.ROOM_KV.put(pkey, raw, { expirationTtl: PARTICIPANT_TTL });
  }
  return json({ ok: true });
}
