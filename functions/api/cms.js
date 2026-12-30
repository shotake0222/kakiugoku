// カキウゴク サイネージCMS API（Pages Functions + KV binding: ROOM_KV）
// GET  /api/cms?display=ID   … 公開。全体設定 cms:config に
//                               ディスプレイ別上書き cms:display:ID を重ねて返す。
// GET  /api/cms?status=1     … 公開。パスコード初期設定済みかどうかだけ返す。
// POST /api/cms              … パスコード認証。初回はパスコードの SHA-256 ハッシュを
//                               KV 'cms:passhash' に登録し、以降は照合する。
//   { passcode, action:"load" }                          … 全体設定＋ディスプレイ一覧を取得
//   { passcode, action:"save", global:{...}, displays:[...] }
//                                                        … 一括保存（全ディスプレイへ配信）
//   { passcode, action:"changePasscode", newPasscode }   … パスコード変更
// 設定項目（global / 各ディスプレイ共通）:
//   attractMain 誘導文 / attractSub サブ文 / themeColor テーマ色(#rrggbb) /
//   logoText ロゴ文字 / openTime 稼働開始(HH:MM) / closeTime 稼働終了(HH:MM) /
//   enabled 有効・無効。ディスプレイは id・name を追加で持つ。
// 空文字の項目は「上書きなし」として全体設定（さらに無ければ既定値）を使う。
const PASSHASH_KEY = "cms:passhash";
const CONFIG_KEY = "cms:config";
const DISPLAY_PREFIX = "cms:display:";
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_BODY = 200 * 1024;
const MAX_DISPLAYS = 100;

const DEFAULTS = {
  attractMain: "👆 指をかざして描いてみよう",
  attractSub: "描いた線からキャラが生まれて、動き出します",
  themeColor: "#173f5f",
  logoText: "カキウゴク",
  openTime: "",
  closeTime: "",
  enabled: true,
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cleanText(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, max);
}
// 設定1件を検証・正規化する。不正なら null。
function cleanSettings(src, { isDisplay = false } = {}) {
  if (!src || typeof src !== "object" || Array.isArray(src)) return null;
  const out = {};
  if (isDisplay) {
    const id = cleanText(src.id, 40);
    if (!ID_RE.test(id)) return null;
    out.id = id;
    out.name = cleanText(src.name, 60) || id;
  }
  out.attractMain = cleanText(src.attractMain, 80);
  out.attractSub = cleanText(src.attractSub, 120);
  const color = cleanText(src.themeColor, 7);
  if (color && !COLOR_RE.test(color)) return null;
  out.themeColor = color.toLowerCase();
  out.logoText = cleanText(src.logoText, 30);
  const open = cleanText(src.openTime, 5);
  const close = cleanText(src.closeTime, 5);
  if ((open && !TIME_RE.test(open)) || (close && !TIME_RE.test(close))) return null;
  out.openTime = open;
  out.closeTime = close;
  out.enabled = src.enabled !== false;
  return out;
}
// 空文字は上書きなしとして重ねる（enabled だけは明示値で上書き）
function mergeSettings(base, over) {
  const out = { ...base };
  if (!over) return out;
  for (const k of ["attractMain", "attractSub", "themeColor", "logoText", "openTime", "closeTime"]) {
    if (over[k]) out[k] = over[k];
  }
  if (typeof over.enabled === "boolean") out.enabled = over.enabled;
  return out;
}

async function loadConfig(env) {
  const raw = await env.ROOM_KV.get(CONFIG_KEY);
  if (!raw) return { global: { ...DEFAULTS }, displays: [], updatedAt: null };
  try {
    const cfg = JSON.parse(raw);
    return {
      global: mergeSettings(DEFAULTS, cleanSettings(cfg.global || {}) || {}),
      displays: Array.isArray(cfg.displays) ? cfg.displays : [],
      updatedAt: cfg.updatedAt || null,
    };
  } catch {
    return { global: { ...DEFAULTS }, displays: [], updatedAt: null };
  }
}

export async function onRequestGet({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const url = new URL(request.url);
  if (url.searchParams.get("status") === "1") {
    const hash = await env.ROOM_KV.get(PASSHASH_KEY);
    return json({ ok: true, initialized: !!hash });
  }
  const displayId = url.searchParams.get("display") || "default";
  if (!ID_RE.test(displayId)) return json({ error: "bad_display_id" }, 400);
  const cfg = await loadConfig(env);
  let over = null;
  const raw = await env.ROOM_KV.get(DISPLAY_PREFIX + displayId);
  if (raw) {
    try { over = cleanSettings(JSON.parse(raw), { isDisplay: true }); } catch { over = null; }
  }
  if (!over) over = cfg.displays.find((d) => d && d.id === displayId) || null;
  const merged = mergeSettings(cfg.global, over);
  return json({
    ok: true,
    displayId,
    found: !!over,
    name: over ? over.name || displayId : displayId,
    ...merged,
    updatedAt: cfg.updatedAt,
  });
}

export async function onRequestPost({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: "too_large" }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "bad_json" }, 400); }

  const passcode = String(body.passcode || "");
  if (passcode.length < 4 || passcode.length > 128) return json({ error: "bad_passcode" }, 400);
  const hash = await sha256Hex(passcode);
  const stored = await env.ROOM_KV.get(PASSHASH_KEY);
  let initialized = false;
  if (!stored) {
    // 初回：このパスコードを管理パスコードとして登録する
    await env.ROOM_KV.put(PASSHASH_KEY, hash);
    initialized = true;
  } else if (!safeEqual(hash, stored)) {
    return json({ error: "unauthorized" }, 401);
  }

  const action = body.action || "save";

  if (action === "load") {
    const cfg = await loadConfig(env);
    return json({ ok: true, initialized, global: cfg.global, displays: cfg.displays, updatedAt: cfg.updatedAt });
  }

  if (action === "changePasscode") {
    const next = String(body.newPasscode || "");
    if (next.length < 4 || next.length > 128) return json({ error: "bad_passcode" }, 400);
    await env.ROOM_KV.put(PASSHASH_KEY, await sha256Hex(next));
    return json({ ok: true, changed: true });
  }

  if (action !== "save") return json({ error: "bad_action" }, 400);

  const global = cleanSettings(body.global || {});
  if (!global) return json({ error: "bad_global" }, 400);
  if (!Array.isArray(body.displays) || body.displays.length > MAX_DISPLAYS)
    return json({ error: "bad_displays" }, 400);
  const displays = [];
  const seen = new Set();
  for (const d of body.displays) {
    const clean = cleanSettings(d, { isDisplay: true });
    if (!clean) return json({ error: "bad_display", id: d && d.id }, 400);
    if (seen.has(clean.id)) return json({ error: "duplicate_display_id", id: clean.id }, 400);
    seen.add(clean.id);
    displays.push(clean);
  }

  const updatedAt = new Date().toISOString();
  await env.ROOM_KV.put(CONFIG_KEY, JSON.stringify({ global, displays, updatedAt }));
  // ディスプレイ別上書きを書き、削除されたディスプレイのキーは消す
  for (const d of displays) await env.ROOM_KV.put(DISPLAY_PREFIX + d.id, JSON.stringify(d));
  const list = await env.ROOM_KV.list({ prefix: DISPLAY_PREFIX });
  for (const k of list.keys) {
    if (!seen.has(k.name.slice(DISPLAY_PREFIX.length))) await env.ROOM_KV.delete(k.name);
  }
  return json({ ok: true, initialized, saved: displays.length, updatedAt });
}
