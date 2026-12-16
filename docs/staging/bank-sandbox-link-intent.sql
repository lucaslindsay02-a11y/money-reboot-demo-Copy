-- STAGING ONLY; requires bank-sandbox-store.sql. No hosted grants or migration.
begin;
create function bank_sandbox_private.valid_envelope(v jsonb)
returns boolean language sql immutable security invoker set search_path='' as $$
 select coalesce(jsonb_typeof(v)='object' and v ?& array['version','iv','ciphertext']
 and v-array['version','iv','ciphertext']='{}'::jsonb and v->'version'='1'::jsonb
 and jsonb_typeof(v->'iv')='string' and v->>'iv' ~ '^[A-Za-z0-9_-]{16}$'
 and jsonb_typeof(v->'ciphertext')='string' and length(v->>'ciphertext') between 23 and 1024
 and v->>'ciphertext' ~ '^[A-Za-z0-9_-]+$',false);
$$;
create table bank_sandbox_private.link_intents (
 intent_id uuid primary key,
 owner_id uuid not null references auth.users(id) on delete restrict,
 session_id uuid not null,
 state text not null default 'reserved' check(state in ('reserved','ready','exchanging','connected','review','abandoned')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '10 minutes',
 last_checked timestamptz,
 sealed_link jsonb check(sealed_link is null or bank_sandbox_private.valid_envelope(sealed_link)),
 review_item text check(review_item is null or length(review_item) between 1 and 256),
 review_access jsonb check(review_access is null or bank_sandbox_private.valid_envelope(review_access)),
 check((review_item is null)=(review_access is null)),
 check(review_item is null or state='review'),
 check(state <> 'ready' or sealed_link is not null)
);
create unique index bank_sandbox_one_open_link on bank_sandbox_private.link_intents(owner_id)
 where state in ('reserved','ready','exchanging','review');
create index bank_sandbox_link_rate on bank_sandbox_private.link_intents(owner_id,created_at);
alter table bank_sandbox_private.link_intents enable row level security;
alter table bank_sandbox_private.link_intents force row level security;
-- Service RPCs only, session derived from verified Auth bearer, never browser.
-- Reserve before the provider call. At most one connection per fictional owner
-- pending more comprehensive duplicate account detection and revocation work.
create function public.money_reboot_bank_link_reserve(p_owner uuid,p_session uuid,p_intent uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if p_intent is null then raise exception 'Invalid intent' using errcode='23514'; end if;
 -- Reserved means no URL has been returned to the user. A crashed reservation
 -- can expire safely. Ready/exchanging/review never auto-reset or re-exchange.
 update bank_sandbox_private.link_intents set state='abandoned'
 where owner_id=p_owner and state='reserved' and expires_at<=now();
 if exists(select 1 from bank_sandbox_private.connections where owner_id=p_owner)
 or exists(select 1 from bank_sandbox_private.link_intents where owner_id=p_owner and state in ('reserved','ready','exchanging','review'))
 or (select count(*) from bank_sandbox_private.link_intents where owner_id=p_owner and created_at>now()-interval '24 hours')>=5
 then return false; end if;
 insert into bank_sandbox_private.link_intents(intent_id,owner_id,session_id) values(p_intent,p_owner,p_session);
 return true;
end;
$$;
create function public.money_reboot_bank_link_ready(p_owner uuid,p_session uuid,p_intent uuid,p_sealed jsonb,p_expires timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 if not bank_sandbox_private.valid_envelope(p_sealed) or p_expires is null or p_expires<=now() or p_expires>now()+interval '11 minutes' then raise exception 'Invalid Link result' using errcode='23514'; end if;
 update bank_sandbox_private.link_intents set state='ready',sealed_link=p_sealed,expires_at=least(expires_at,p_expires)
 where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state='reserved' and expires_at>now();
 return found;
end;
$$;
-- Owner/session guard and five-second polling throttle. Return only the sealed
-- link to the trusted service; the browser receives sanitized status.
create function public.money_reboot_bank_link_inspect(p_owner uuid,p_session uuid,p_intent uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r bank_sandbox_private.link_intents%rowtype;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 select * into r from bank_sandbox_private.link_intents where owner_id=p_owner and session_id=p_session and intent_id=p_intent for update;
 if not found then return null; end if;
 if r.state='ready' and r.expires_at<=now() then
  update bank_sandbox_private.link_intents set state='review' where intent_id=p_intent;
  return jsonb_build_object('state','review');
 end if;
 if r.state<>'ready' then return jsonb_build_object('state',r.state); end if;
 if r.last_checked is not null and r.last_checked>now()-interval '5 seconds' then return jsonb_build_object('state','throttled'); end if;
 update bank_sandbox_private.link_intents set last_checked=now() where intent_id=p_intent;
 return jsonb_build_object('state','ready','sealed',r.sealed_link);
end;
$$;
-- Recover the current same-session intent after browser reload, without
-- returning the capability URL, provider IDs, credentials or bank records.
create function public.money_reboot_bank_link_resume(p_owner uuid,p_session uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r bank_sandbox_private.link_intents%rowtype;
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 select * into r from bank_sandbox_private.link_intents where owner_id=p_owner and session_id=p_session and state in ('reserved','ready','exchanging','review','connected') order by created_at desc limit 1 for update;
 if not found then return null; end if;
 if r.state='ready' and r.expires_at<=now() then
  update bank_sandbox_private.link_intents set state='review' where intent_id=r.intent_id;
  r.state:='review';
 end if;
 return jsonb_build_object('intentId',r.intent_id,'state',r.state);
end;
$$;
-- Critical one-way compare-and-swap. No retry of a provider exchange after
-- entering exchanging, even if the response is lost or the runtime crashes.
create function public.money_reboot_bank_link_claim(p_owner uuid,p_session uuid,p_intent uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform bank_sandbox_private.assert_active(p_owner,p_session);
 update bank_sandbox_private.link_intents set state='exchanging'
 where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state='ready' and expires_at>now();
 return found;
end;
$$;
-- Internal service recovery only. If authorization changes after exchange,
-- retain encrypted result privately for revocation; never make it active.
-- If the database is unreachable, the exchanging row remains a durable hold.
create function public.money_reboot_bank_link_finish(p_owner uuid,p_session uuid,p_intent uuid,p_item text,p_sealed jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare active boolean:=true;
begin
 if p_owner is null or p_session is null or p_intent is null or p_item is null or length(p_item) not between 1 and 256 or not bank_sandbox_private.valid_envelope(p_sealed) then raise exception 'Invalid token result' using errcode='23514'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,191216));
 begin perform bank_sandbox_private.assert_active(p_owner,p_session); exception when insufficient_privilege then active:=false; end;
 perform 1 from bank_sandbox_private.link_intents where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state='exchanging' for update;
 if not found then return 'conflict'; end if;
 if active and not exists(select 1 from bank_sandbox_private.connections where owner_id=p_owner) then
  insert into bank_sandbox_private.connections(connection_id,owner_id,item_id,sealed) values(p_intent,p_owner,p_item,p_sealed) on conflict do nothing;
  if found then
   update bank_sandbox_private.link_intents set state='connected',sealed_link=null where intent_id=p_intent;
   return 'connected';
  end if;
 end if;
 -- A duplicate could be an existing legitimate Item: never revoke blindly.
 update bank_sandbox_private.link_intents set state='review',review_item=p_item,review_access=p_sealed where intent_id=p_intent;
 return 'review';
end;
$$;
create function public.money_reboot_bank_link_review(p_owner uuid,p_session uuid,p_intent uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_owner is null or p_session is null or p_intent is null then return false; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text,191216));
 update bank_sandbox_private.link_intents set state='review'
 where owner_id=p_owner and session_id=p_session and intent_id=p_intent and state in ('ready','exchanging');
 return found;
end;
$$;
revoke all on bank_sandbox_private.link_intents from public,anon,authenticated,service_role;
revoke all on function bank_sandbox_private.valid_envelope(jsonb) from public,anon,authenticated,service_role;
revoke all on function public.money_reboot_bank_link_reserve(uuid,uuid,uuid),public.money_reboot_bank_link_ready(uuid,uuid,uuid,jsonb,timestamptz),public.money_reboot_bank_link_inspect(uuid,uuid,uuid),public.money_reboot_bank_link_claim(uuid,uuid,uuid),public.money_reboot_bank_link_finish(uuid,uuid,uuid,text,jsonb),public.money_reboot_bank_link_review(uuid,uuid,uuid),public.money_reboot_bank_link_resume(uuid,uuid) from public,anon,authenticated,service_role;
commit;
