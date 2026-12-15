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
