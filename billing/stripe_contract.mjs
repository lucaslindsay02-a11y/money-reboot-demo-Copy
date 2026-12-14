/**
 * Stripe billing validation helpers for Money Reboot Plus.
 *
 * Pre-launch code only: NOT a payment endpoint and NOT loaded in the browser.
 * No checkout sessions are created and no entitlements are granted here.
 * All Stripe secrets must remain on a trusted server.
 */
import {createHmac,timingSafeEqual} from "node:crypto";

export const PLUS_MONTHLY_CENTS=1499;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeHttpsUrl(input){
  const url=new URL(input);
  if(url.protocol!=="https:" || url.username || url.password || url.hash)
    throw new Error("Trusted HTTPS redirect URL required");
  return url.toString();
}

export function matchesPlusPrice(price,configuredPriceId){
  return Boolean(
    price?.id===configuredPriceId &&
    /^price_[A-Za-z0-9_]+$/.test(String(configuredPriceId)) &&
    price?.active===true &&
    price?.currency==="usd" &&
    price?.unit_amount===PLUS_MONTHLY_CENTS &&
    price?.recurring?.interval==="month" &&
    price?.recurring?.interval_count===1
  );
}

export function buildPlusCheckoutParams({userId,configuredPriceId,verifiedPrice,successUrl,cancelUrl}){
  if(!uuid.test(String(userId)))throw new Error("Verified Supabase user ID is required");
  if(!matchesPlusPrice(verifiedPrice,configuredPriceId))
    throw new Error("Plus Stripe Price must be active, monthly USD $14.99");
  return {
    mode:"subscription",
    line_items:[{price:configuredPriceId,quantity:1}],
    client_reference_id:userId,
    subscription_data:{metadata:{money_reboot_user_id:userId}},
    success_url:safeHttpsUrl(successUrl),
    cancel_url:safeHttpsUrl(cancelUrl),
    allow_promotion_codes:false
  };
}

/**
 * Verify Stripe's signature BEFORE parsing event JSON.
 * Implements documented HMAC SHA-256 of "timestamp.rawBody", with bounded age.
 * Never use this in browser code or trust an event without verification.
 */
export function verifyStripeWebhook(rawBody,signatureHeader,webhookSecret,opts={}){
  const nowMs=Number.isFinite(opts.nowMs)?opts.nowMs:Date.now();
  const toleranceSeconds=Number.isFinite(opts.toleranceSeconds)?opts.toleranceSeconds:300;
  if(!Buffer.isBuffer(rawBody) && typeof rawBody!=="string")throw new Error("Raw Stripe body required");
  if(typeof signatureHeader!=="string" || !webhookSecret?.startsWith("whsec_"))
    throw new Error("Webhook configuration or signature missing");
  const bytes=Buffer.isBuffer(rawBody)?rawBody:Buffer.from(rawBody,"utf8");
  if(bytes.length===0 || bytes.length>2*1024*1024)throw new Error("Invalid webhook payload length");
  const fields=signatureHeader.split(",").map(x=>x.trim().split("="));
  const timestamp=fields.find(([k])=>k==="t")?.[1];
  if(!timestamp || !/^\d{9,15}$/.test(timestamp))throw new Error("Invalid webhook timestamp");
  const seconds=Number(timestamp);
  if(!Number.isSafeInteger(seconds)||Math.abs(nowMs-seconds*1000)>toleranceSeconds*1000)
    throw new Error("Webhook timestamp outside allowed window");
  const hashes=fields.filter(([k])=>k==="v1").map(([,v])=>v).filter(x=>/^[a-fA-F0-9]{64}$/.test(x));
  if(!hashes.length)throw new Error("Missing valid Stripe v1 signature");
  const signedBody=Buffer.concat([Buffer.from(timestamp+"."),bytes]);
  const expected=createHmac("sha256",webhookSecret).update(signedBody).digest();
  if(!hashes.some(hash=>timingSafeEqual(expected,Buffer.from(hash,"hex"))))
    throw new Error("Webhook signature mismatch");
  const event=JSON.parse(bytes.toString("utf8"));
  if(!event || typeof event!=="object" || typeof event.id!=="string" || typeof event.type!=="string")
    throw new Error("Invalid Stripe event");
  return event;
}

/**
 * Conservative entitlement predicate. A webhook processor must also:
 * 1) verify the event, 2) retrieve the CURRENT subscription from Stripe,
 * 3) ensure the customer maps to a verified Supabase account and has paid,
 * 4) store provider event ids for replay/idempotency protection,
 * 5) update membership through a trusted server role (never browser code).
 */
export function eligiblePlusSubscription(subscription,configuredPriceId,nowSeconds=Math.floor(Date.now()/1000)){
  const items=Array.isArray(subscription?.items?.data)?subscription.items.data:[];
  const matching=items.filter(item=>item?.price?.id===configuredPriceId);
  if(subscription?.status!=="active" || subscription?.pause_collection || matching.length!==1 || items.length!==1)
    return false;
  const periodEnd=Number(matching[0].current_period_end ?? subscription.current_period_end);
  return Number.isFinite(periodEnd) && periodEnd>nowSeconds &&
    matchesPlusPrice(matching[0].price,configuredPriceId);
}
