/**
 * Verified Stripe TEST-MODE catalog, 2026-12-15.
 *
 * Safe to commit: these are public-facing product/price identifiers, NOT secret
 * API credentials. Never use them to identify a paid customer or grant access.
 *
 * The real backend must retrieve each price from Stripe with a TEST secret key,
 * verify amount, currency, interval and tax behavior before opening Checkout.
 * Texas tax classification is provisional; no tax registration exists yet.
 * NO checkout or paid feature access is enabled by this file.
 */
export const STRIPE_SANDBOX_CATALOG = Object.freeze({
  environment: "test",
  accountMode: "sandbox",
  checkoutEnabled: false,
  pricingVersion: "launch_2026_12",
  portalConfigId: "bpc_1UmQQn3sMfEtaFyhU1v0KvOl",
  taxRegistrationVerified: false,
  proposedProductTaxCode: "txcd_10103000",
  pricesIncludeTax: false,
  plans: Object.freeze({
    basic: Object.freeze({
      productId: "prod_Vo2U1aGj90k1xI",
      priceId: "price_1Un2xZ3sMfEtaFyhQo3jK6uu",
      amountCents: 699,
      currency: "usd",
      interval: "month",
      taxBehavior: "exclusive",
    }),
    plus: Object.freeze({
      productId: "prod_Vo2Uhu5OBQC4xJ",
      priceId: "price_1Un2xb3sMfEtaFyhmEIcUJOg",
      amountCents: 1199,
      currency: "usd",
      interval: "month",
      taxBehavior: "exclusive",
    }),
  }),
});

// Prior sandbox subscriptions may renew at their original contracted prices.
// These exact IDs are for existing subscription verification ONLY, not new checkout.
export const LEGACY_SANDBOX_PRICES = Object.freeze({
  basic: Object.freeze({...STRIPE_SANDBOX_CATALOG.plans.basic,priceId:"price_1UmQP33sMfEtaFyh6JNMRyit",amountCents:999}),
  plus: Object.freeze({...STRIPE_SANDBOX_CATALOG.plans.plus,priceId:"price_1UmQP53sMfEtaFyhzLfYkktb",amountCents:1499})
});

export function matchesSandboxBasePrice(price,plan,{allowLegacy=false}={}){
  if(!["basic","plus"].includes(plan))return false;
  const candidates=[STRIPE_SANDBOX_CATALOG.plans[plan],...(allowLegacy?[LEGACY_SANDBOX_PRICES[plan]]:[])];
  const product=typeof price?.product==="string"?price.product:price?.product?.id;
  return candidates.some(p=>price?.livemode===false&&price.active===true&&price.id===p.priceId
    &&product===p.productId&&price.unit_amount===p.amountCents&&price.currency===p.currency
    &&price.tax_behavior===p.taxBehavior&&price.recurring?.interval===p.interval
    &&price.recurring?.interval_count===1&&price.recurring?.usage_type==="licensed"
    &&price.billing_scheme==="per_unit"&&!price.transform_quantity);
}
