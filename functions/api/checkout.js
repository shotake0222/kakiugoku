// POST /api/checkout {plan, email?} -> Stripe Checkout Session作成 {url}
// GET  /api/checkout?session_id=cs_... -> 支払い確認後に購入トークン発行（完了画面用）
import { PLANS, json, buildCheckoutParams, stripeApi, issueEntitlement, loadEntitlementByHash, publicEntitlement } from "../_lib/stripe.js";

export async function onRequestPost({ request, env }) {
  if (!env.STRIPE_SECRET_KEY) return json({ error: "stripe_not_configured", message: "決済は準備中です。相談フォームからお問い合わせください。" }, 503);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const planId = String(body.plan || "");
  if (!PLANS[planId]) return json({ error: "bad_plan" }, 400);
  const email = body.email ? String(body.email).slice(0, 254) : null;
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "bad_email" }, 400);
  const origin = new URL(request.url).origin;
  try {
    const session = await stripeApi(env, "checkout/sessions", buildCheckoutParams(planId, origin, email));
    return json({ url: session.url, sessionId: session.id });
  } catch (e) {
    return json({ error: "stripe_error", message: "決済ページを作成できませんでした。時間をおいて再度お試しください。" }, e.status || 502);
  }
}

export async function onRequestGet({ request, env }) {
  if (!env.STRIPE_SECRET_KEY || !env.ROOM_KV) return json({ error: "not_configured" }, 503);
  const sessionId = new URL(request.url).searchParams.get("session_id") || "";
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return json({ error: "bad_session" }, 400);
  // 既に発行済みなら権利情報だけ返す（平文トークンは再表示しない。復旧はマジックリンク）
  const existingHash = await env.ROOM_KV.get(`ent-session:${sessionId}`);
  if (existingHash) {
    const rec = await loadEntitlementByHash(env, existingHash);
    if (rec) return json({ paid: true, alreadyIssued: true, entitlement: publicEntitlement({ ...rec, active: rec.status === "active" && rec.expiresAt > Date.now() / 1000 }) });
  }
  let session;
  try {
    session = await stripeApi(env, `checkout/sessions/${sessionId}`, null, "GET");
  } catch (e) {
    return json({ error: "stripe_error" }, e.status || 502);
  }
  const paid = session.payment_status === "paid" || session.status === "complete";
  if (!paid) return json({ paid: false, status: session.status, paymentStatus: session.payment_status });
  const planId = session.metadata?.plan;
  if (!PLANS[planId]) return json({ error: "bad_plan" }, 400);
  const { token, record } = await issueEntitlement(env, {
    planId,
    customerId: session.customer || null,
    subscriptionId: session.subscription || null,
    email: session.customer_details?.email || session.customer_email || null,
    sessionId,
  });
  return json({ paid: true, token, entitlement: publicEntitlement({ ...record, active: true }) });
}
