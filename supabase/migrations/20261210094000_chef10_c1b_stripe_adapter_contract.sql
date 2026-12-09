-- Chef 10 — 10-C.1-B : adaptations SQL INDISPENSABLES à la connexion Stripe.
--
-- Additive et ciblée : les quatre migrations 10-C.1-A / R1 ne sont pas
-- éditées (règle d'ajout seul). Chaque point est justifié par la version
-- d'API épinglée (stripe-node 23.2.0, API 2026-11-18.endive) ou par
-- l'orchestration serveur :
--
--  1. Contestations : l'API expose désormais les statuts
--     `appeal_needs_response` et `appeal_under_review` (stripe-node 23.1.0,
--     API 2026-10-28.endive). Sans eux, une contestation en appel serait
--     REFUSÉE par le contrat et son événement finirait en intervention. Ils
--     sont acceptés et comptés comme contestation OUVERTE.
--  2. Événement `refund.failed` (distinct de `refund.updated`) suivi : un
--     échec de remboursement relu ne doit pas être ignoré.
--  3. Paramètres de création conservés en base (rejeu identique) : deux
--     paramètres fixes s'ajoutent, pour que le paiement reste en EUR et par
--     carte (portefeuilles Apple Pay / Google Pay compris) :
--       adaptive_pricing = { enabled: false }  (pas de conversion de devise)
--       allowed_payment_method_types = ['card']
--     `payment_method_types` n'existe plus à la création dans cette version.
--  4. CI-11-01 : `commerce_checkout_offerable_v1`, point d'adaptation UNIQUE
--     consulté par le serveur avant de remettre une adresse de paiement :
--     une session créée « en vol » pendant une fermeture n'est jamais
--     proposée ; elle est expirée. Les états B.5 du Chef 11 s'y brancheront
--     lors de la recette commune, sans toucher à ses fonctions.
--  5. Reprise des encaissements orphelins : revendication bornée sous bail
--     (SKIP LOCKED), pour relire leur session et les rapprocher.
--
-- Ordre des verrous inchangé (I1). Aucun appel fournisseur en base.

begin;

-- ---------------------------------------------------------------------
-- 1. Statuts d'appel des contestations
-- ---------------------------------------------------------------------
alter table public.commerce_financial_objects
  drop constraint commerce_financial_objects_status,
  add constraint commerce_financial_objects_status check (
    (object_kind = 'refund' and status in ('pending', 'requires_action', 'succeeded', 'failed', 'canceled'))
    or (object_kind = 'dispute' and status in ('warning_needs_response', 'warning_under_review',
        'warning_closed', 'needs_response', 'under_review', 'appeal_needs_response', 'appeal_under_review',
        'won', 'lost', 'prevented')));

create or replace function public.record_commerce_dispute_v1(
  p_environment text, p_dispute jsonb, p_observed_at timestamptz, p_funds_movement text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.commerce_check_payload_v1(p_dispute,
    '{"object_id":"string","payment_intent_id":"string","amount":"integer","currency":"string","status":"string"}');
  if p_dispute->>'object_id' !~ '^du_[A-Za-z0-9]+$'
     or p_dispute->>'status' not in ('warning_needs_response', 'warning_under_review', 'warning_closed',
                                     'needs_response', 'under_review', 'appeal_needs_response',
                                     'appeal_under_review', 'won', 'lost', 'prevented') then
    raise exception 'invalid commerce dispute' using errcode = '22023';
  end if;
  return public.commerce_record_financial_object_v1(p_environment, 'dispute', p_dispute, p_observed_at, p_funds_movement);
end;
$$;
revoke all on function public.record_commerce_dispute_v1(text, jsonb, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function public.record_commerce_dispute_v1(text, jsonb, timestamptz, text) to service_role;

create or replace function public.commerce_recompute_payment_v1(p_payment_id uuid, p_cause text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  p public.commerce_payments%rowtype;
  o public.commerce_orders%rowtype;
  v_refunded integer;
  v_pending integer;
  v_state text;
begin
  select * into p from public.commerce_payments where id = p_payment_id;
  select coalesce(sum(f.amount_cents) filter (where f.status = 'succeeded'), 0),
         coalesce(sum(f.amount_cents) filter (where f.status in ('pending', 'requires_action')), 0)
    into v_refunded, v_pending
    from public.commerce_financial_objects f where f.payment_id = p.id and f.object_kind = 'refund';
  v_state := case
    when exists (select 1 from public.commerce_financial_objects f
                  where f.payment_id = p.id and f.object_kind = 'dispute' and f.status = 'lost') then 'dispute_lost'
    when exists (select 1 from public.commerce_financial_objects f
                  where f.payment_id = p.id and f.object_kind = 'dispute'
                    and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review',
                         'appeal_needs_response', 'appeal_under_review'))
      then 'disputed'
    when v_refunded >= p.amount_cents and p.amount_cents > 0 then 'refunded'
    when v_refunded > 0 then 'partially_refunded'
    else 'collected' end;
  update public.commerce_payments
     set amount_refunded = v_refunded, amount_refund_pending = v_pending, financial_state = v_state, updated_at = now()
   where id = p.id
     and (amount_refunded, amount_refund_pending, financial_state) is distinct from (v_refunded, v_pending, v_state);

  if p.role = 'primary' then
    select * into o from public.commerce_orders where id = p.order_id;
    if v_state is distinct from o.financial_state then
      insert into public.commerce_order_transitions (order_id, axis, from_state, to_state, kind, cause)
      values (o.id, 'financial', o.financial_state, v_state, 'normal', p_cause);
    end if;
    update public.commerce_orders
       set financial_state = v_state, amount_collected = p.amount_cents, amount_refunded = v_refunded,
           amount_refund_pending = v_pending, updated_at = clock_timestamp()
     where id = o.id
       and (financial_state, amount_collected, amount_refunded, amount_refund_pending)
           is distinct from (v_state, p.amount_cents, v_refunded, v_pending);
  end if;
  return v_state;
end;
$$;
revoke all on function public.commerce_recompute_payment_v1(uuid, text) from public, anon, authenticated, service_role;

create or replace function public.commerce_payment_incompatibility_v1(p_order_id uuid)
returns text language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  p public.commerce_payments%rowtype;
begin
  select * into o from public.commerce_orders where id = p_order_id;
  select * into p from public.commerce_payments x where x.order_id = o.id and x.role = 'primary';
  if o.payment_state <> 'paid' or p.id is null or p.amount_cents <= 0 then
    return 'no_payment';
  end if;
  if p.currency <> o.currency then
    return 'currency_mismatch';
  end if;
  if exists (select 1 from public.commerce_financial_objects f
              where f.payment_id = p.id and f.object_kind = 'dispute' and f.status = 'lost') then
    return 'dispute_lost';
  end if;
  if exists (select 1 from public.commerce_financial_objects f
              where f.payment_id = p.id and f.object_kind = 'dispute'
                and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review',
                             'appeal_needs_response', 'appeal_under_review')) then
    return 'disputed';
  end if;
  if p.amount_refunded > 0 or p.amount_refund_pending > 0 then
    return 'refund_recorded';
  end if;
  if p.amount_cents < o.unit_amount_cents - coalesce(o.amount_discount, 0) then
    return 'insufficient_payment';
  end if;
  return null;
end;
$$;
revoke all on function public.commerce_payment_incompatibility_v1(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Événements suivis : refund.failed
-- ---------------------------------------------------------------------
create or replace function public.record_stripe_event_v1(
  p_environment text, p_event_id text, p_event_type text, p_object_type text, p_object_id text,
  p_stripe_created_at timestamptz, p_livemode boolean
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e public.stripe_webhook_events%rowtype;
  v_tracked boolean;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_livemode is distinct from (p_environment = 'live') then
    raise exception 'commerce environment mismatch' using errcode = 'HC403';
  end if;
  if p_event_id is null or p_event_type is null or p_stripe_created_at is null then
    raise exception 'invalid stripe event' using errcode = '22023';
  end if;
  v_tracked := p_event_type in (
    'checkout.session.completed', 'checkout.session.async_payment_succeeded',
    'checkout.session.async_payment_failed', 'checkout.session.expired',
    'charge.refunded', 'refund.created', 'refund.updated', 'refund.failed',
    'charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed',
    'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated');
  if v_tracked and (p_object_type is null or p_object_id is null
      or (p_object_type = 'checkout.session' and p_object_id !~ ('^cs_' || p_environment || '_'))) then
    raise exception 'invalid stripe event' using errcode = '22023';
  end if;

  if not v_tracked then
    insert into public.stripe_webhook_events
      (environment, event_id, event_type, stripe_created_at, state, outcome, processed_at)
    values (p_environment, p_event_id, p_event_type, p_stripe_created_at, 'processed', 'ignored_type', now())
    on conflict (environment, event_id) do nothing;
    return '{"action":"ignore"}';
  end if;

  insert into public.stripe_webhook_events
    (environment, event_id, event_type, object_type, object_id, stripe_created_at)
  values (p_environment, p_event_id, p_event_type, p_object_type, p_object_id, p_stripe_created_at)
  on conflict (environment, event_id) do nothing;
  select * into e from public.stripe_webhook_events w
   where w.environment = p_environment and w.event_id = p_event_id;
  if e.event_type is distinct from p_event_type or e.object_id is distinct from p_object_id then
    raise exception 'stripe event identity mismatch' using errcode = '22023';
  end if;
  return jsonb_build_object('action', case e.state
    when 'processed' then 'done' when 'intervention' then 'intervention' else 'process' end,
    'state', e.state);
end;
$$;
revoke all on function public.record_stripe_event_v1(text, text, text, text, text, timestamptz, boolean) from public, anon, authenticated, service_role;
grant execute on function public.record_stripe_event_v1(text, text, text, text, text, timestamptz, boolean) to service_role;

-- ---------------------------------------------------------------------
-- 3. Paramètres de création : EUR seulement, carte seulement
-- ---------------------------------------------------------------------
create or replace function public.begin_checkout_order_v1(
  p_environment text,
  p_owner_id uuid,
  p_memorial_id uuid,
  p_price jsonb,
  p_success_url text,
  p_cancel_url text,
  p_waiver_accepted_at timestamptz default null,
  p_waiver_text_version text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  m public.memorials%rowtype;
  o public.commerce_orders%rowtype;
  v_block text;
  v_now timestamptz;
  v_id uuid := gen_random_uuid();
  v_expires timestamptz;
  v_params jsonb;
begin
  s := public.commerce_require_environment_v1(p_environment);
  perform public.commerce_check_payload_v1(p_price,
    '{"price_id":"string","product_id":"string","unit_amount":"integer","currency":"string","tax_behavior":"string","version":"string"}');
  if p_owner_id is null or p_memorial_id is null
     or (p_price->>'currency') <> 'eur' or (p_price->>'tax_behavior') <> 'inclusive'
     or (p_price->>'unit_amount')::bigint <= 0
     or p_success_url !~ '^https?://[^[:space:]]+$' or p_cancel_url !~ '^https?://[^[:space:]]+$'
     or length(p_success_url) > 2000 or length(p_cancel_url) > 2000
     or (p_waiver_accepted_at is null) <> (p_waiver_text_version is null) then
    raise exception 'invalid checkout request' using errcode = '22023';
  end if;

  select * into m from public.memorials where id = p_memorial_id for update;
  if not found or m.owner_id is distinct from p_owner_id then
    return '{"outcome":"refused","reason":"not_owner"}';
  end if;
  v_now := clock_timestamp();
  if m.permanently_deleted_at is not null or m.status = 'archived' then
    return '{"outcome":"refused","reason":"memorial_closed"}';
  end if;
  if m.access_level <> 'avis' then
    return '{"outcome":"refused","reason":"already_complete"}';
  end if;
  -- Invariant QG-004B : le passage à l'offre complète exige une adresse
  -- vérifiée (déclencheur HV403). Refus AVANT tout encaissement. Lecture
  -- simple, aucun verrou sur owners (I1).
  if not public.owner_email_verified_v1(p_owner_id) then
    return '{"outcome":"refused","reason":"email_not_verified"}';
  end if;
  -- C2 : lecture SANS verrou de l'intention 11-C (table du Chef 11, inchangée).
  if exists (select 1 from public.memorial_deletion_intents i
              where i.memorial_id = m.id and i.expires_at > v_now) then
    return '{"outcome":"refused","reason":"deletion_pending"}';
  end if;

  v_block := public.commerce_memorial_checkout_block_v1(p_environment, m.id);
  if v_block = 'session_open' then
    select * into o from public.commerce_orders c
     where c.environment = p_environment and c.memorial_id = m.id and c.payment_state = 'open';
    if o.checkout_url is not null and o.session_expires_at > v_now + s.reuse_min_remaining
       and o.price_ref = p_price->>'price_id' and o.product_ref = p_price->>'product_id'
       and o.unit_amount_cents = (p_price->>'unit_amount')::integer and o.price_version = p_price->>'version' then
      return jsonb_build_object('outcome', 'reuse', 'order_id', o.id, 'checkout_url', o.checkout_url);
    end if;
    return jsonb_build_object('outcome', 'expire_first', 'order_id', o.id, 'session_id', o.checkout_session_id);
  elsif v_block in ('attempt_in_progress', 'payment_under_review') then
    return jsonb_build_object('outcome', 'in_progress', 'reason', v_block);
  elsif v_block is not null then
    return jsonb_build_object('outcome', 'refused', 'reason', v_block);
  end if;

  -- Échéance ABSOLUE, à la seconde (Stripe attend un horodatage Unix) :
  -- elle sera renvoyée à l'identique à chaque rejeu.
  v_expires := date_trunc('second', v_now + s.checkout_session_ttl);
  v_params := jsonb_build_object(
    'mode', 'payment',
    'line_items', jsonb_build_array(jsonb_build_object('price', p_price->>'price_id', 'quantity', 1)),
    'client_reference_id', v_id::text,
    'metadata', jsonb_build_object('heritage_order_id', v_id::text, 'heritage_memorial_id', m.id::text,
                                   'heritage_price_version', p_price->>'version', 'heritage_environment', p_environment),
    'payment_intent_data', jsonb_build_object('metadata', jsonb_build_object('heritage_order_id', v_id::text)),
    'allow_promotion_codes', true,
    'adaptive_pricing', jsonb_build_object('enabled', false),
    'allowed_payment_method_types', jsonb_build_array('card'),
    'expires_at', extract(epoch from v_expires)::bigint,
    'success_url', p_success_url,
    'cancel_url', p_cancel_url);

  insert into public.commerce_orders
    (id, environment, memorial_id, owner_id, price_ref, product_ref, price_version, unit_amount_cents,
     currency, tax_behavior, idempotency_key, create_params, requested_expires_at, replay_deadline,
     create_started_at, create_attempts, last_create_attempt_at,
     withdrawal_waiver_accepted_at, withdrawal_waiver_text_version, next_reconcile_at, created_at, updated_at)
  values
    (v_id, p_environment, m.id, p_owner_id, p_price->>'price_id', p_price->>'product_id', p_price->>'version',
     (p_price->>'unit_amount')::integer, 'eur', 'inclusive', 'heritage-checkout:' || v_id::text, v_params,
     v_expires,
     least(v_now + s.idempotency_key_retention - s.idempotency_safety_margin, v_expires - s.stripe_min_expiry_lead),
     v_now, 1, v_now, p_waiver_accepted_at, p_waiver_text_version,
     v_now + s.creating_stale_after, v_now, v_now);

  return jsonb_build_object('outcome', 'create', 'order_id', v_id,
                            'idempotency_key', 'heritage-checkout:' || v_id::text, 'create_params', v_params);
end;
$$;
revoke all on function public.begin_checkout_order_v1(text, uuid, uuid, jsonb, text, text, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function public.begin_checkout_order_v1(text, uuid, uuid, jsonb, text, text, timestamptz, text) to service_role;

-- ---------------------------------------------------------------------
-- 4. CI-11-01 : une session peut-elle encore être PROPOSÉE ?
-- ---------------------------------------------------------------------
-- Consulté par le serveur juste après l'inscription d'une session (création
-- autorisée avant une fermeture mais revenue après) : si la réponse est
-- négative, l'adresse n'est jamais remise au navigateur et la session est
-- expirée chez Stripe. Lecture seule, sans verrou (I1).
-- Point d'adaptation de la recette commune CI-11-01 : les états du contrat
-- B.5 du Chef 11 (préparation, fermeture des accès, reçu, finalisation) se
-- brancheront ICI, sans modifier ses fonctions.
create function public.commerce_checkout_offerable_v1(p_environment text, p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  m public.memorials%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  select * into o from public.commerce_orders c where c.id = p_order_id and c.environment = p_environment;
  if not found then
    return '{"offerable":false,"reason":"unknown_order"}';
  end if;
  select * into m from public.memorials where id = o.memorial_id;
  if m.permanently_deleted_at is not null or m.status = 'archived' then
    return '{"offerable":false,"reason":"memorial_closed"}';
  end if;
  if m.access_level <> 'avis' then
    return '{"offerable":false,"reason":"already_complete"}';
  end if;
  if exists (select 1 from public.memorial_deletion_intents i
              where i.memorial_id = m.id and i.expires_at > clock_timestamp()) then
    return '{"offerable":false,"reason":"deletion_pending"}';
  end if;
  if exists (select 1 from public.commerce_incidents i
              where i.environment = p_environment and i.memorial_id = m.id
                and i.blocks_new_checkout and i.state in ('open', 'awaiting_po')) then
    return '{"offerable":false,"reason":"incident_open"}';
  end if;
  if o.payment_state <> 'open' or o.checkout_url is null
     or o.session_expires_at <= clock_timestamp() + interval '1 minute' then
    return jsonb_build_object('offerable', false, 'reason', 'not_open', 'payment_state', o.payment_state);
  end if;
  return jsonb_build_object('offerable', true, 'checkout_url', o.checkout_url);
end;
$$;
revoke all on function public.commerce_checkout_offerable_v1(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.commerce_checkout_offerable_v1(text, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 5. Reprise des encaissements orphelins (B6)
-- ---------------------------------------------------------------------
alter table public.commerce_payments add column next_check_at timestamptz not null default now();
alter table public.commerce_payments add column check_attempts integer not null default 0 check (check_attempts >= 0);
create index commerce_payments_orphan_due on public.commerce_payments (environment, next_check_at) where role = 'orphan';

-- Lot borné d'orphelins à relire (bail par report de next_check_at, attente
-- croissante plafonnée à 6 heures). Ne modifie aucune preuve.
create function public.claim_commerce_orphan_payments_v1(p_environment text, p_limit integer)
returns table (payment_intent_id text, checkout_session_id text, recorded_at timestamptz, attempts integer)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := clock_timestamp();
begin
  perform public.commerce_require_environment_v1(p_environment);
  return query
    with due as (
      select p.id from public.commerce_payments p
       where p.environment = p_environment and p.role = 'orphan' and p.next_check_at <= v_now
       order by p.next_check_at
       limit greatest(1, least(coalesce(p_limit, 20), 100))
       for update skip locked
    )
    update public.commerce_payments p
       set next_check_at = v_now + least(interval '5 minutes' * power(2, least(p.check_attempts, 10)), interval '6 hours'),
           check_attempts = p.check_attempts + 1
      from due
     where p.id = due.id
    returning p.payment_intent_id, p.checkout_session_id, p.recorded_at, p.check_attempts;
end;
$$;
revoke all on function public.claim_commerce_orphan_payments_v1(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_commerce_orphan_payments_v1(text, integer) to service_role;

commit;
