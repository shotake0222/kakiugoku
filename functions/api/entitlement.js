// GET  /api/entitlement?token=...        購入トークン検証
// POST /api/entitlement {email}          マジックリンク再送（土台。RESEND_API_KEY+MAIL_FROM設定時のみ送信）
// GET  /api/entitlement?magic=...        マジックリンクで新トークン発行
import { json, verifyToken, publicEntitlement, sha256hex, hmacHex, randomToken, loadEntitlementByHash } from "../_lib/stripe.js";

export async function onRequestGet({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "not_configured" }, 503);
  const url = new URL(request.url);
  const magic = url.searchParams.get("magic");
  if (magic) {
    const hash = await sha256hex(magic);
    const raw = await env.ROOM_KV.get(`magic:${hash}`);
    if (!raw) return json({ error: "bad_magic" }, 400);
    await env.ROOM_KV.delete(`magic:${hash}`);
    const { entHash } = JSON.parse(raw);
    const rec = await loadEntitlementByHash(env, entHash);
    if (!rec || rec.status !== "active" || rec.expiresAt <= Date.now() / 1000) return json({ error: "expired" }, 410);
    // 新トークンを発行し、同じ権利レコードへ付け替える
    const token = randomToken();
    const newHash = await sha256hex(token);
    const ttl = Math.max(3600, rec.expiresAt - Math.floor(Date.now() / 1000) + 7 * 86400);
    await env.ROOM_KV.put(`ent:${newHash}`, JSON.stringify(rec), { expirationTtl: ttl });
    await env.ROOM_KV.delete(`ent:${entHash}`);
    if (rec.sessionId) await env.ROOM_KV.put(`ent-session:${rec.sessionId}`, newHash, { expirationTtl: ttl });
    if (rec.subscriptionId) await env.ROOM_KV.put(`ent-sub:${rec.subscriptionId}`, newHash, { expirationTtl: ttl });
    if (rec.emailHash) await env.ROOM_KV.put(`ent-email:${rec.emailHash}`, newHash, { expirationTtl: ttl });
    return json({ token, entitlement: publicEntitlement({ ...rec, active: true }) });
  }
  const rec = await verifyToken(env, url.searchParams.get("token") || "");
  if (!rec) return json({ active: false }, 404);
  return json(publicEntitlement(rec));
}

export async function onRequestPost({ request, env }) {
  if (!env.ROOM_KV) return json({ error: "not_configured" }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const email = String(body.email || "").trim().toLowerCase();
  // 存在有無を漏らさないため、応答は常に同じ
  const accepted = json({ accepted: true, message: "購入記録がある場合は、復旧リンクをメールで送ります。" });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return accepted;
  const pepper = env.TOKEN_SECRET || env.STRIPE_WEBHOOK_SECRET || "kakiugoku";
  const emailHash = await sha256hex(`${pepper}:${email}`);
  const entHash = await env.ROOM_KV.get(`ent-email:${emailHash}`);
  if (!entHash) return accepted;
  const magic = randomToken();
  await env.ROOM_KV.put(`magic:${await sha256hex(magic)}`, JSON.stringify({ entHash }), { expirationTtl: 1800 });
  if (env.RESEND_API_KEY && env.MAIL_FROM) {
    const link = `${new URL(request.url).origin}/checkout/success/?magic=${magic}`;
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: env.MAIL_FROM, to: [email],
        subject: "カキウゴク 購入の復旧リンク",
        text: `カキウゴクの購入をこの端末で有効化するリンクです（30分有効）。\n${link}\n心当たりがない場合は破棄してください。`,
      }),
    }).catch(() => {});
  }
  return accepted;
}
