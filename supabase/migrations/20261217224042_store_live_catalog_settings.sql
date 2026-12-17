-- A single operator-managed row. Non-secret Stripe identifiers only.
-- API credentials and webhook signing secrets belong in Edge Function secrets.
create table public.money_reboot_live_catalog (
  singleton boolean primary key default true check(singleton),
  account_id text not null check (account_id ~ '^acct_[a-zA-Z0-9]+$'),
  basic_product text not null check (basic_product ~ '^prod_[a-zA-Z0-9]+$'),
  basic_price text not null check (basic_price ~ '^price_[a-zA-Z0-9]+$'),
  plus_product text not null check (plus_product ~ '^prod_[a-zA-Z0-9]+$'),
  plus_price text not null check (plus_price ~ '^price_[a-zA-Z0-9]+$'),
  portal_id text not null check (portal_id ~ '^bpc_[a-zA-Z0-9]+$'),
  endpoint_id text not null check (endpoint_id ~ '^we_[a-zA-Z0-9]+$'),
  tax_code text not null check (tax_code ~ '^txcd_[0-9]{8}$'),
  registration_id text check (registration_id ~ '^taxreg_[a-zA-Z0-9]+$'),
  tax_reviewed boolean not null default false,
  terms_reviewed boolean not null default false,
  check (basic_price<>plus_price and basic_product<>plus_product),
  check (not tax_reviewed or registration_id is not null)
);
alter table public.money_reboot_live_catalog enable row level security;
revoke all on public.money_reboot_live_catalog from public,anon,authenticated,service_role;
grant select on public.money_reboot_live_catalog to service_role;
