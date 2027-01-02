// カキウゴク Stripe共通ライブラリ（Pages Functions）
// 価格はサーバー側カタログが正。クライアントから金額は受け取らない。
// 必要なsecret: STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET（任意: TOKEN_SECRET, RESEND_API_KEY, MAIL_FROM）
// KV binding: ROOM_KV（既存を流用。購入トークン・冪等記録を保存）
export const PLANS = {
  personal_pass:    { audience:"personal", name:"カキウゴク スタジオパス（24時間）", amount:300,   mode:"payment",      days:1 },
  personal_monthly: { audience:"personal", name:"カキウゴク スタジオパス（月額）",         amount:480,   mode:"subscription", interval:"month" },
  personal_annual:  { audience:"personal", name:"カキウゴク スタジオパス（年額）",         amount:4800,  mode:"subscription", interval:"year" },
  biz_signage_monthly:{ audience:"business", name:"カキウゴク サイネージプラン（月額・1台）", amount:19800, mode:"subscription", interval:"month" },
  biz_signage_setup:  { audience:"business", name:"カキウゴク サイネージ初期設定（1台）",     amount:29800, mode:"payment", days:365 },
  biz_signage_event:  { audience:"business", name:"カキウゴク サイネージ イベント短期（1日・1台）", amount:49800, mode:"payment", days:365 },
  biz_store_monthly:  { audience:"business", name:"カキウゴク 店舗プラン（月額・1店舗）", amount:9800, mode:"subscription", interval:"month" },
  biz_event_day:      { audience:"business", name:"カキウゴク イベントプラン（1日・1会場）", amount:29800, mode:"payment", days:365 },
  biz_weekend:        { audience:"business", name:"カキウゴク 週末フェアパック（連続2日・1会場）", amount:49800, mode:"payment", days:60 },
  biz_wb_team:        { audience:"business", name:"カキウゴク ホワイトボード チーム（月額）", amount:980,  mode:"subscription", interval:"month" },
  biz_wb_site:        { audience:"business", name:"カキウゴク ホワイトボード 現場（月額）",   amount:2980, mode:"subscription", interval:"month" },
  biz_wb_company:     { audience:"business", name:"カキウゴク ホワイトボード 全社（月額）",   amount:9800, mode:"subscription", interval:"month" },
};

export function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const enc = new TextEncoder();
export function b64url(bytes) {
  let s = "";
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function hmacHex(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(text));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export function randomToken() {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

// Stripe Webhook署名検証（t=...,v1=... / HMAC-SHA256 / 許容誤差300秒）
export async function verifyStripeSignature(payload, header, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  let t = null; const v1 = [];
  for (const part of header.split(",")) {
    const [k, v] = part.split("=", 2);
    if (k === "t") t = v;
    if (k === "v1") v1.push(v);
  }
  if (!t || !v1.length || Math.abs(nowSec - Number(t)) > 300) return false;
  const expected = await hmacHex(secret, `${t}.${payload}`);
  return v1.some((v) => timingSafeEqual(v, expected));
}

export function formEncode(obj, prefix = "", out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((item, i) => formEncode(item, `${key}[${i}]`, out));
    else if (typeof v === "object") formEncode(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out.join("&");
}

export async function stripeApi(env, path, params, method = "POST", fetchImpl = fetch) {
  if (!env.STRIPE_SECRET_KEY) throw Object.assign(new Error("stripe_not_configured"), { status: 503 });
  const res = await fetchImpl(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: method === "GET" ? undefined : formEncode(params || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || "stripe_error"), { status: res.status, stripe: data?.error });
  return data;
}

export function buildCheckoutParams(planId, origin, email) {
  const plan = PLANS[planId];
  if (!plan) return null;
  const priceData = {
    currency: "jpy",
    unit_amount: plan.amount,
    tax_behavior: "inclusive",
    product_data: { name: plan.name, metadata: { plan: planId, audience: plan.audience } },
  };
  if (plan.mode === "subscription") priceData.recurring = { interval: plan.interval };
  const params = {
    mode: plan.mode,
    locale: "ja",
    line_items: [{ price_data: priceData, quantity: 1 }],
    success_url: `${origin}/checkout/success/?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: plan.audience === "business" ? `${origin}/business/#pricing` : `${origin}/lp/#pricing`,
    metadata: { plan: planId, audience: plan.audience, app: "kakiugoku" },
    allow_promotion_codes: true,
  };
  if (email) params.customer_email = email;
  if (plan.mode === "subscription") {
    params.subscription_data = { metadata: { plan: planId, audience: plan.audience, app: "kakiugoku" } };
  } else {
    params.invoice_creation = { enabled: true };
    params.payment_intent_data = { metadata: { plan: planId, audience: plan.audience, app: "kakiugoku" } };
  }
  if (plan.audience === "business") params.billing_address_collection = "required";
  return params;
}

async function emailHash(env, email) {
  if (!email) return null;
  const pepper = env.TOKEN_SECRET || env.STRIPE_WEBHOOK_SECRET || "kakiugoku";
  return sha256hex(`${pepper}:${String(email).trim().toLowerCase()}`);
}

// 購入権利をKVへ保存し、平文トークンを返す（KVにはハッシュのみ保存）
export async function issueEntitlement(env, { planId, customerId, subscriptionId, email, sessionId, expiresAt, status = "active" }) {
  const plan = PLANS[planId] || {};
  const token = randomToken();
  const hash = await sha256hex(token);
  const now = Math.floor(Date.now() / 1000);
  const exp = expiresAt || (plan.days ? now + plan.days * 86400 : now + 35 * 86400);
  const record = {
    plan: planId, audience: plan.audience || null, status,
    customerId: customerId || null, subscriptionId: subscriptionId || null,
    emailHash: await emailHash(env, email), sessionId: sessionId || null,
    issuedAt: now, expiresAt: exp,
  };
  const ttl = Math.max(3600, exp - now + 7 * 86400);
  await env.ROOM_KV.put(`ent:${hash}`, JSON.stringify(record), { expirationTtl: ttl });
  if (sessionId) await env.ROOM_KV.put(`ent-session:${sessionId}`, hash, { expirationTtl: ttl });
  if (subscriptionId) await env.ROOM_KV.put(`ent-sub:${subscriptionId}`, hash, { expirationTtl: ttl });
  if (record.emailHash) await env.ROOM_KV.put(`ent-email:${record.emailHash}`, hash, { expirationTtl: ttl });
  return { token, record };
}

export async function loadEntitlementByHash(env, hash) {
  if (!hash) return null;
  const raw = await env.ROOM_KV.get(`ent:${hash}`);
  return raw ? JSON.parse(raw) : null;
}
export async function verifyToken(env, token) {
  if (!token || typeof token !== "string" || token.length < 20) return null;
  const hash = await sha256hex(token);
  const rec = await loadEntitlementByHash(env, hash);
  if (!rec) return null;
  const now = Math.floor(Date.now() / 1000);
  const active = rec.status === "active" && rec.expiresAt > now;
  return { ...rec, active };
}
export async function updateEntitlementByIndex(env, indexKey, patch) {
  const hash = await env.ROOM_KV.get(indexKey);
  if (!hash) return null;
  const rec = await loadEntitlementByHash(env, hash);
  if (!rec) return null;
  Object.assign(rec, patch);
  const ttl = Math.max(3600, rec.expiresAt - Math.floor(Date.now() / 1000) + 7 * 86400);
  await env.ROOM_KV.put(`ent:${hash}`, JSON.stringify(rec), { expirationTtl: ttl });
  return rec;
}
export function publicEntitlement(rec) {
  if (!rec) return null;
  return { plan: rec.plan, audience: rec.audience, status: rec.status, active: !!rec.active, expiresAt: rec.expiresAt };
}
