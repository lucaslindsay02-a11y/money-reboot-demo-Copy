-- Applied to the beta project after verifying all existing documents satisfy the stricter check.
-- SQL CHECK accepts NULL, so require the collection predicate to be explicitly TRUE.
alter table public.money_reboot_documents
  add constraint mr_required_collections_present
  check ((
    jsonb_typeof(payload->'tx')='array' and
    jsonb_typeof(payload->'budget')='object' and
    jsonb_typeof(payload->'goal')='array' and
    jsonb_typeof(payload->'debt')='array' and
    jsonb_typeof(payload->'sub')='array' and
    jsonb_typeof(payload->'assets')='array' and
    jsonb_typeof(payload->'bills')='array' and
    jsonb_typeof(payload->'billPaid')='object' and
    jsonb_typeof(payload->'review')='object' and
    jsonb_typeof(payload->'paycheckPlans')='array'
  ) is true);
