/**
 * Money Reboot subscription contract (server-only, pre-launch).
 * This module is NOT a checkout endpoint and does NOT activate payment or memberships.
 * Stripe API keys and webhook secrets must remain on a trusted server.
 */
import {createHmac,timingSafeEqual} from "node:crypto";
export const BASIC_MONTHLY_CENTS=999;
export const PLUS_MONTHLY_CENTS=1499;
export const MONTHLY_PLANS=Object.freeze({basic:BASIC_MONTHLY_CENTS,plus:PLUS_MONTHLY_CENTS});

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const trustedOrigin="https://money-reboot-demo.onrender.com";
function safeCheckoutUrl(input){
  const url=new URL(input);
  if(url.origin!==trustedOrigin||url.username||url.password||url.hash)
    throw new Error("Checkout redirect must use the approved Money Reboot HTTPS origin");
  return url.toString();
}

/* Tax behavior must be explicitly confirmed before Stripe Price creation.
 * Both 'exclusive' and 'inclusive' can be calculated by Stripe Tax; unspecified
 * without an account default can prevent automatic tax checkout from working.
 */
export function matchesPlanPrice(price,configuredPriceId,plan){
  const amount=MONTHLY_PLANS[plan];
  return Boolean(amount &&
    price?.id===configuredPriceId &&
    /^price_[A-Za-z0-9_]+$/.test(String(configuredPriceId)) &&
    price?.active===true &&
    price?.currency==="usd" &&
    price?.unit_amount===amount &&
    price?.recurring?.interval==="month" &&
    price?.recurring?.interval_count===1 &&
    ["exclusive","inclusive"].includes(price?.tax_behavior)
  );
}

export function matchesPlusPrice(price,priceId){
  return matchesPlanPrice(price,priceId,"plus");
}

/**
 * Parameters prepared for a server-side Stripe Checkout Session create call.
 * User ID MUST come from a verified Supabase JWT, not an untrusted JSON body.
 * The price MUST be freshly retrieved from Stripe by the server.
 * No checkout is currently exposed to the app.
 */
export function buildCheckoutParams({plan,userId,configuredPriceId,verifiedPrice,successUrl,cancelUrl}){
  if(!uuid.test(String(userId)))throw new Error("Verified Supabase user ID is required");
  if(!matchesPlanPrice(verifiedPrice,configuredPriceId,plan))
    throw new Error("Stripe Price must match a verified Basic $9.99 or Plus $14.99 USD monthly product and tax behavior");
  return {
    mode:"subscription",
    line_items:[{price:configuredPriceId,quantity:1}],
    client_reference_id:userId,
    subscription_data:{metadata:{money_reboot_user_id:userId,money_reboot_plan:plan}},
    success_url:safeCheckoutUrl(successUrl),
    cancel_url:safeCheckoutUrl(cancelUrl),
    automatic_tax:{enabled:true},
    billing_address_collection:"required",
    allow_promotion_codes:false
  };
}

export function buildPlusCheckoutParams(options){
  return buildCheckoutParams({...options,plan:"plus"});
}

/** Verify Stripe v1 HMAC signature of the exact raw payload BEFORE parsing JSON. */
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
 * The latest paid invoice must be retrieved/expanded from Stripe by a trusted
 * webhook handler. This predicate alone NEVER grants membership. Handler must
 * independently verify webhook, exact account/subscription mapping, current
 * Stripe subscription, idempotency, and the verified payment state.
 */
export function eligibleSubscription(subscription,configuredPriceId,plan,nowSeconds=Math.floor(Date.now()/1000)){
  const items=Array.isArray(subscription?.items?.data)?subscription.items.data:[];
  const matching=items.filter(item=>item?.price?.id===configuredPriceId);
  const invoice=subscription?.latest_invoice;
  if(subscription?.status!=="active" || subscription?.pause_collection ||
    matching.length!==1 || items.length!==1 ||
    !invoice || typeof invoice!=="object" || invoice.status!=="paid")
    return false;
  const periodEnd=Number(matching[0].current_period_end ?? subscription.current_period_end);
  return Number.isFinite(periodEnd)&&periodEnd>nowSeconds &&
    matchesPlanPrice(matching[0].price,configuredPriceId,plan);
}

export function eligiblePlusSubscription(subscription,priceId,nowSeconds){
  return eligibleSubscription(subscription,priceId,"plus",nowSeconds);
}
