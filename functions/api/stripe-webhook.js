// POST /api/stripe-webhook  Stripe Webhook受信（署名検証・冪等）
// 登録イベント: checkout.session.completed / checkout.session.async_payment_succeeded /
// invoice.paid / invoice.payment_failed / customer.subscription.updated /
// customer.subscription.deleted / charge.refunded
import { PLANS, json, verifyStripeSignature, issueEntitlement, updateEntitlementByIndex } from "../_lib/stripe.js";

export async function onRequestPost({ request, env }) {
  if (!env.STRIPE_WEBHOOK_SECRET || !env.ROOM_KV) return json({ error: "not_configured" }, 503);
  const payload = await request.text();
  const ok = await verifyStripeSignature(payload, request.headers.get("stripe-signature"), env.STRIPE_WEBHOOK_SECRET);
  if (!ok) return json({ error: "bad_signature" }, 400);
  let event;
  try { event = JSON.parse(payload); } catch { return json({ error: "bad_json" }, 400); }
  // 冪等：処理済みイベントは再処理しない
  const seenKey = `stripe-event:${event.id}`;
  if (await env.ROOM_KV.get(seenKey)) return json({ received: true, duplicate: true });
  const obj = event.data?.object || {};
  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const planId = obj.metadata?.plan;
      const paid = obj.payment_status === "paid" || obj.status === "complete";
      const already = await env.ROOM_KV.get(`ent-session:${obj.id}`);
      if (paid && PLANS[planId] && !already) {
        await issueEntitlement(env, {
          planId, customerId: obj.customer || null, subscriptionId: obj.subscription || null,
          email: obj.customer_details?.email || obj.customer_email || null, sessionId: obj.id,
        });
      }
    } else if (event.type === "invoice.paid") {
      const subId = obj.subscription || obj.parent?.subscription_details?.subscription;
      const periodEnd = obj.lines?.data?.[0]?.period?.end;
      if (subId) await updateEntitlementByIndex(env, `ent-sub:${subId}`, {
        status: "active", ...(periodEnd ? { expiresAt: periodEnd + 3 * 86400 } : {}),
      });
    } else if (event.type === "invoice.payment_failed") {
      const subId = obj.subscription || obj.parent?.subscription_details?.subscription;
      if (subId) await updateEntitlementByIndex(env, `ent-sub:${subId}`, { status: "past_due" });
    } else if (event.type === "customer.subscription.updated") {
      const active = ["active", "trialing"].includes(obj.status);
      await updateEntitlementByIndex(env, `ent-sub:${obj.id}`, {
        status: active ? "active" : obj.status,
        ...(obj.current_period_end ? { expiresAt: obj.current_period_end + 3 * 86400 } : {}),
      });
    } else if (event.type === "customer.subscription.deleted") {
      await updateEntitlementByIndex(env, `ent-sub:${obj.id}`, { status: "canceled" });
    } else if (event.type === "charge.refunded") {
      // 返金時は権利を失効（セッション特定できない場合は顧客索引で辿れないため記録のみ）
      if (obj.metadata?.session_id) {
        await updateEntitlementByIndex(env, `ent-session:${obj.metadata.session_id}`, { status: "refunded" });
      }
    }
  } catch (e) {
    // 失敗時は冪等記録を残さず500を返し、Stripeに再送させる
    return json({ error: "handler_error" }, 500);
  }
  await env.ROOM_KV.put(seenKey, "1", { expirationTtl: 30 * 86400 });
  return json({ received: true });
}
