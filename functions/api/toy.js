// カキウゴク おもちゃの受け渡し（Pages Functions + KV binding: ROOM_KV）
// POST /api/toy {v,k,f,c,n,p,q,d,m,s,z,w} -> {id}   描いた線と色だけを180日保存する。写真・映像は受け取らない。
// GET  /api/toy?id=...                -> 上のJSON
const TTL = 60 * 60 * 24 * 180, MAX = 24 * 1024;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": status === 200 ? "private, max-age=60" : "no-store" } });
const KINDS = new Set(["car", "pet", "fish", "plane", "dino", "butterfly", "bird", "doll", "ghost", "flower", "house", "rocket"]), DECO = new Set(["crown", "ribbon", "hat", "glasses", "wings", "horn"]), PAT = new Set(["dots", "stripe", "rainbow", "star", "heart"]), HEX = /^#[0-9a-f]{6}$/i;
const text = (v, n) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").slice(0, n);
export function clean(b) {
  if (!b || typeof b !== "object" || !KINDS.has(b.k) || !HEX.test(b.c) || !Array.isArray(b.s) || !b.s.length || b.s.length > 80) return null;
  let total = 0; const s = [];
  for (const line of b.s) { if (!Array.isArray(line) || line.length < 4 || line.length % 2 || line.length > 1200) return null; total += line.length; if (!line.every(n => Number.isInteger(n) && Math.abs(n) <= 2000)) return null; s.push(line); }
  if (total > 8000) return null;
  const o = { v: 1, k: b.k, f: b.f === -1 ? -1 : 1, c: b.c, n: text(b.n, 16), s, z: Math.min(7, Math.max(.5, Number(b.z) || 3)) };
  if (b.p && typeof b.p === "object") { const p = {}; for (const [k, v] of Object.entries(b.p).slice(0, 40)) if (/^\d{1,2}$/.test(k) && HEX.test(v)) p[k] = v; if (Object.keys(p).length) o.p = p; }
  if (Array.isArray(b.q)) { const q = b.q.slice(0, 40).filter(e => Array.isArray(e) && e.length === 3 && [e[0], e[1]].every(n => Number.isInteger(n) && n >= -200 && n <= 1200) && (HEX.test(e[2]) || e[2] === "#glass")); if (q.length) o.q = q; } // ぬった場所と色
  if (Array.isArray(b.d)) { const d = [...new Set(b.d)].filter(e => DECO.has(e)); if (d.length) o.d = d; }
  if (PAT.has(b.m)) o.m = b.m;
  if (b.w) o.w = text(b.w, 30);
  return o;
}
export async function onRequestPost({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const raw = await request.text(); if (raw.length > MAX) return json({ error: "too_large" }, 413);
  let b; try { b = JSON.parse(raw); } catch { return json({ error: "bad_json" }, 400); }
  const o = clean(b); if (!o) return json({ error: "bad_toy" }, 400);
  const body = JSON.stringify(o), h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)));
  const id = btoa(String.fromCharCode(...h.slice(0, 8))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, ""); // 同じ絵は同じ番号
  try { if (!(await env.ROOM_KV.get("toy:" + id))) await env.ROOM_KV.put("toy:" + id, body, { expirationTtl: TTL }); } catch { return json({ error: "busy" }, 503); }
  return json({ id });
}
export async function onRequestGet({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "kv_not_configured" }, 503);
  const id = new URL(request.url).searchParams.get("id") || ""; if (!/^[\w-]{6,16}$/.test(id)) return json({ error: "bad_id" }, 400);
  const v = await env.ROOM_KV.get("toy:" + id); return v ? json(JSON.parse(v)) : json({ error: "not_found" }, 404);
}
