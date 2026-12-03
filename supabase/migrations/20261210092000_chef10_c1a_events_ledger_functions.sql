-- Chef 10 — 10-C.1-A (3/3) : journal des événements Stripe, journal
-- financier, incidents et promotions autorisées.
--
-- Corrections du courrier 10-C.1-A :
--  D. États distincts : reçu, revendiqué, traité définitivement, différé,
--     échec réessayable, intervention (incident). Un événement différé ou en
--     échec n'est JAMAIS « traité ». Seuls l'identifiant, le type, l'objet
--     visé et les dates sont conservés : l'objet est relu chez Stripe.
--  E. Remboursements et contestations évoluent : état courant par objet
--     (dernière relecture), journal en ajout seul d'un mouvement par fait
--     observé. Idempotent, sans ignorer les évolutions légitimes.
--     Aucun effet automatique sur les droits ; aucun remboursement automatique.
--  F. Registre des promotions autorisées (aucun taux de commission).
--
-- Ordre des verrous (I1) : le journal des événements est écrit SANS verrou
-- d'hommage ; les mouvements financiers prennent memorials puis commande.

begin;

-- ---------------------------------------------------------------------
-- 1. Événements Stripe (A4, A7, correction D)
-- ---------------------------------------------------------------------
-- Enregistrement durable AVANT tout traitement. action :
--   process  : à traiter (revendiquer puis appliquer) ;
--   done     : déjà traité définitivement (réponse 2xx sans effet) ;
--   ignore   : type non suivi, inscrit comme tel (2xx) ;
--   intervention : déjà remis à un humain (2xx, incident ouvert).
create function public.record_stripe_event_v1(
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
    'charge.refunded', 'refund.created', 'refund.updated',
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

-- Revendication en ligne d'UN événement (réception webhook) : sans attendre
-- de verrou ; un bail expiré se reprend. Renvoie null si indisponible.
create function public.claim_stripe_event_v1(p_environment text, p_event_id text, p_lease_seconds integer default 120)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  e public.stripe_webhook_events%rowtype;
  v_now timestamptz := clock_timestamp();
  v_token uuid := gen_random_uuid();
begin
  perform public.commerce_require_environment_v1(p_environment);
  select * into e from public.stripe_webhook_events w
   where w.environment = p_environment and w.event_id = p_event_id
     and (w.state in ('received', 'deferred', 'retry') or (w.state = 'claimed' and w.lease_until <= v_now))
   for update skip locked;
  if not found then
    return null;
  end if;
  update public.stripe_webhook_events
     set state = 'claimed', claim_token = v_token,
         lease_until = v_now + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 120), 900))),
         attempts = attempts + 1, updated_at = v_now
   where id = e.id;
  return jsonb_build_object('claim_token', v_token, 'event_type', e.event_type, 'object_type', e.object_type,
                            'object_id', e.object_id, 'attempts', e.attempts + 1);
end;
$$;
revoke all on function public.claim_stripe_event_v1(text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_stripe_event_v1(text, text, integer) to service_role;

-- Revendication par lot pour la reprise (A7) : événements dus, jamais
-- traités définitivement, bail expiré compris.
create function public.claim_stripe_events_v1(p_environment text, p_limit integer, p_lease_seconds integer default 300)
returns table (event_id text, event_type text, object_type text, object_id text, claim_token uuid, attempts integer)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := clock_timestamp();
begin
  perform public.commerce_require_environment_v1(p_environment);
  return query
    with due as (
      select w.id
        from public.stripe_webhook_events w
       where w.environment = p_environment
         and ((w.state in ('received', 'deferred', 'retry') and w.next_attempt_at <= v_now)
              or (w.state = 'claimed' and w.lease_until <= v_now))
       order by w.next_attempt_at
       limit greatest(1, least(coalesce(p_limit, 20), 100))
       for update skip locked
    )
    update public.stripe_webhook_events w
       set state = 'claimed', claim_token = gen_random_uuid(),
           lease_until = v_now + make_interval(secs => greatest(30, least(coalesce(p_lease_seconds, 300), 900))),
           attempts = w.attempts + 1, updated_at = v_now
      from due
     where w.id = due.id
    returning w.event_id, w.event_type, w.object_type, w.object_id, w.claim_token, w.attempts;
end;
$$;
revoke all on function public.claim_stripe_events_v1(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_stripe_events_v1(text, integer, integer) to service_role;

-- Clôture d'une revendication. p_result :
--   applied | noop | ignored_type -> traité définitivement ;
--   deferred | retry              -> reprogrammé (attente croissante),
--   au-delà du plafond d'essais   -> intervention + incident.
-- Un détenteur dont le bail a été repris par un autre ne clôt rien.
create function public.finish_stripe_event_v1(
  p_environment text, p_event_id text, p_claim_token uuid, p_result text, p_error_code text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  e public.stripe_webhook_events%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  s := public.commerce_require_environment_v1(p_environment);
  if p_result not in ('applied', 'noop', 'ignored_type', 'deferred', 'retry')
     or (p_error_code is not null and p_error_code !~ '^[a-z0-9_]{1,64}$') then
    raise exception 'invalid stripe event result' using errcode = '22023';
  end if;
  select * into e from public.stripe_webhook_events w
   where w.environment = p_environment and w.event_id = p_event_id for update;
  if not found or e.state <> 'claimed' or e.claim_token is distinct from p_claim_token then
    return jsonb_build_object('outcome', 'lost_claim', 'state', e.state);
  end if;
  if p_result in ('applied', 'noop', 'ignored_type') then
    update public.stripe_webhook_events
       set state = 'processed', outcome = p_result, processed_at = v_now, claim_token = null, lease_until = null,
           last_error_code = null, updated_at = v_now
     where id = e.id;
    return '{"outcome":"processed","state":"processed"}';
  end if;
  if e.attempts >= s.max_event_attempts then
    update public.stripe_webhook_events
       set state = 'intervention', claim_token = null, lease_until = null,
           last_error_code = coalesce(p_error_code, p_result), updated_at = v_now
     where id = e.id;
    perform public.commerce_open_incident_v1(p_environment, 'event_unprocessable', e.event_id, null, null, e.object_id);
    return '{"outcome":"intervention","state":"intervention"}';
  end if;
  update public.stripe_webhook_events
     set state = p_result, claim_token = null, lease_until = null,
         next_attempt_at = v_now + least(interval '30 seconds' * power(2, least(e.attempts, 12)), interval '6 hours'),
         last_error_code = coalesce(p_error_code, p_result), updated_at = v_now
   where id = e.id;
  return jsonb_build_object('outcome', 'rescheduled', 'state', p_result);
end;
$$;
revoke all on function public.finish_stripe_event_v1(text, text, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.finish_stripe_event_v1(text, text, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------
-- 2. Remboursements et contestations (D2, correction E)
-- ---------------------------------------------------------------------
-- Commun : objet relu chez Stripe, rattaché par payment_intent. Commande
-- encore inconnue (désordre) -> 'deferred', rien n'est écrit. Relecture plus
-- ancienne que l'état connu -> l'état courant ne recule pas, le fait est
-- tout de même journalisé (idempotent).
create function public.commerce_record_financial_object_v1(
  p_environment text, p_kind text, p_payload jsonb, p_observed_at timestamptz, p_funds_movement text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  f public.commerce_financial_objects%rowtype;
  v_order uuid;
  v_object text := p_payload->>'object_id';
  v_status text := p_payload->>'status';
  v_amount integer := (p_payload->>'amount')::integer;
  v_state text;
  v_cause text;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_observed_at is null or p_payload->>'currency' <> 'eur' or v_amount <= 0
     or p_payload->>'payment_intent_id' !~ '^pi_[A-Za-z0-9]+$'
     or (p_funds_movement is not null and (p_kind <> 'dispute' or p_funds_movement not in ('withdrawn', 'reinstated'))) then
    raise exception 'invalid commerce financial object' using errcode = '22023';
  end if;
  select c.id into v_order from public.commerce_orders c
   where c.environment = p_environment and c.payment_intent_id = p_payload->>'payment_intent_id';
  if not found then
    return '{"outcome":"deferred","reason":"order_unknown"}';
  end if;
  o := public.commerce_lock_order_v1(p_environment, v_order);
  v_cause := p_kind || ':' || v_object;

  select * into f from public.commerce_financial_objects x
   where x.environment = p_environment and x.stripe_object_id = v_object for update;
  if found and f.order_id <> o.id then
    raise exception 'commerce financial object belongs to another order' using errcode = '22023';
  end if;
  if not found then
    insert into public.commerce_financial_objects
      (environment, order_id, object_kind, stripe_object_id, amount_cents, currency, status,
       funds_withdrawn, funds_reinstated, observed_at)
    values (p_environment, o.id, p_kind, v_object, v_amount, 'eur', v_status,
            coalesce(p_funds_movement = 'withdrawn', false), coalesce(p_funds_movement = 'reinstated', false), p_observed_at)
    returning * into f;
  else
    update public.commerce_financial_objects
       set status = case when p_observed_at >= f.observed_at then v_status else status end,
           amount_cents = case when p_observed_at >= f.observed_at then v_amount else amount_cents end,
           observed_at = greatest(observed_at, p_observed_at),
           funds_withdrawn = funds_withdrawn or coalesce(p_funds_movement = 'withdrawn', false),
           funds_reinstated = funds_reinstated or coalesce(p_funds_movement = 'reinstated', false),
           updated_at = now()
     where id = f.id
    returning * into f;
  end if;

  insert into public.commerce_ledger_entries (environment, order_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
  values (p_environment, o.id, p_kind, v_object, v_status, v_amount, 'eur')
  on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
  if p_funds_movement is not null then
    insert into public.commerce_ledger_entries (environment, order_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
    values (p_environment, o.id, 'dispute_funds_' || p_funds_movement, v_object, 'recorded', v_amount, 'eur')
    on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
  end if;

  v_state := public.commerce_recompute_financial_v1(o.id, v_cause);

  -- Aucun effet sur les droits ni remboursement automatique : signalement.
  if p_kind = 'dispute' then
    perform public.commerce_open_incident_v1(p_environment, 'dispute_opened', v_object, o.id, o.memorial_id, v_object);
  elsif o.grant_state = 'granted' then
    perform public.commerce_open_incident_v1(p_environment, 'refund_recorded', v_object, o.id, o.memorial_id, v_object);
  end if;
  if (select c.amount_refunded + c.amount_refund_pending > c.amount_collected from public.commerce_orders c where c.id = o.id) then
    perform public.commerce_open_incident_v1(p_environment, 'financial_mismatch', o.id::text, o.id, o.memorial_id, v_object);
  end if;
  return jsonb_build_object('outcome', 'applied', 'financial_state', v_state, 'object_status', f.status);
end;
$$;
revoke all on function public.commerce_record_financial_object_v1(text, text, jsonb, timestamptz, text) from public, anon, authenticated, service_role;

create function public.record_commerce_refund_v1(p_environment text, p_refund jsonb, p_observed_at timestamptz)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.commerce_check_payload_v1(p_refund,
    '{"object_id":"string","payment_intent_id":"string","amount":"integer","currency":"string","status":"string"}');
  if p_refund->>'object_id' !~ '^(re|pyr)_[A-Za-z0-9]+$'
     or p_refund->>'status' not in ('pending', 'requires_action', 'succeeded', 'failed', 'canceled') then
    raise exception 'invalid commerce refund' using errcode = '22023';
  end if;
  return public.commerce_record_financial_object_v1(p_environment, 'refund', p_refund, p_observed_at, null);
end;
$$;
revoke all on function public.record_commerce_refund_v1(text, jsonb, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.record_commerce_refund_v1(text, jsonb, timestamptz) to service_role;

create function public.record_commerce_dispute_v1(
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
                                     'needs_response', 'under_review', 'won', 'lost', 'prevented') then
    raise exception 'invalid commerce dispute' using errcode = '22023';
  end if;
  return public.commerce_record_financial_object_v1(p_environment, 'dispute', p_dispute, p_observed_at, p_funds_movement);
end;
$$;
revoke all on function public.record_commerce_dispute_v1(text, jsonb, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function public.record_commerce_dispute_v1(text, jsonb, timestamptz, text) to service_role;

-- ---------------------------------------------------------------------
-- 3. Clôture d'un incident : explicite, vérifiée, tracée (D3, correction A)
-- ---------------------------------------------------------------------
-- 'resolved' d'un incident qui recommande un remboursement intégral exige
-- un remboursement RÉUSSI de cette commande ET un état financier 'refunded'.
-- Les incidents d'une commande 'held' attendent d'abord la décision sur les
-- droits (decide_held_commerce_order_v1).
create function public.resolve_commerce_incident_v1(
  p_environment text, p_incident_id uuid, p_resolution text, p_actor uuid, p_decision text,
  p_execution_ref text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  i public.commerce_incidents%rowtype;
  o public.commerce_orders%rowtype;
  v_now timestamptz;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_resolution not in ('awaiting_po', 'resolved', 'dismissed') or p_actor is null
     or p_decision !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid incident resolution' using errcode = '22023';
  end if;
  select * into i from public.commerce_incidents x where x.id = p_incident_id and x.environment = p_environment;
  if not found then
    raise exception 'unknown commerce incident' using errcode = '22023';
  end if;
  -- I1 : hommage, puis commande, puis incident.
  if i.memorial_id is not null then
    perform 1 from public.memorials m where m.id = i.memorial_id for update;
  end if;
  if i.order_id is not null then
    select * into o from public.commerce_orders c where c.id = i.order_id for update;
  end if;
  select * into i from public.commerce_incidents x where x.id = p_incident_id for update;
  v_now := clock_timestamp();
  if i.state in ('resolved', 'dismissed') then
    return jsonb_build_object('outcome', 'already_closed', 'state', i.state);
  end if;
  if p_resolution = 'awaiting_po' then
    update public.commerce_incidents set state = 'awaiting_po', updated_at = v_now where id = i.id;
  else
    if o.id is not null and o.grant_state = 'held' then
      return '{"outcome":"refused","reason":"decide_order_first"}';
    end if;
    if p_resolution = 'resolved' and i.recommended_action = 'refund_full_payment' and o.amount_collected > 0
       and not (o.financial_state = 'refunded'
                and exists (select 1 from public.commerce_financial_objects f
                             where f.order_id = o.id and f.object_kind = 'refund'
                               and f.stripe_object_id = p_execution_ref and f.status = 'succeeded')) then
      return '{"outcome":"refused","reason":"refund_not_verified"}';
    end if;
    update public.commerce_incidents
       set state = p_resolution, decision = p_decision, decided_by = p_actor, decided_at = v_now,
           execution_ref = p_execution_ref, updated_at = v_now
     where id = i.id;
  end if;
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'commerce.incident_' || p_resolution, 'commerce_incident', i.id,
          jsonb_build_object('incident_type', i.incident_type, 'decision', p_decision,
                             'has_execution_ref', p_execution_ref is not null, 'environment', p_environment));
  return jsonb_build_object('outcome', 'updated', 'state', p_resolution);
end;
$$;
revoke all on function public.resolve_commerce_incident_v1(text, uuid, text, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.resolve_commerce_incident_v1(text, uuid, text, uuid, text, text) to service_role;

-- ---------------------------------------------------------------------
-- 4. Promotions autorisées (correction F)
-- ---------------------------------------------------------------------
create function public.authorize_commerce_promotion_v1(
  p_environment text, p_promotion jsonb, p_actor uuid
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_check_payload_v1(p_promotion,
    '{"promotion_code_id":"string","coupon_id":"string","code_text":"string","max_discount_basis_points":"integer","valid_from":"string","valid_until":"string?"}');
  if p_actor is null then
    raise exception 'invalid commerce promotion' using errcode = '22023';
  end if;
  insert into public.commerce_authorized_promotions
    (environment, promotion_code_id, coupon_id, code_text, max_discount_basis_points, valid_from, valid_until, authorized_by)
  values (p_environment, p_promotion->>'promotion_code_id', p_promotion->>'coupon_id', p_promotion->>'code_text',
          (p_promotion->>'max_discount_basis_points')::integer, (p_promotion->>'valid_from')::timestamptz,
          (p_promotion->>'valid_until')::timestamptz, p_actor)
  on conflict (environment, promotion_code_id) do nothing
  returning id into v_id;
  if v_id is null then
    return '{"outcome":"already_registered"}';
  end if;
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'commerce.promotion_authorized', 'commerce_promotion', v_id,
          jsonb_build_object('max_discount_basis_points', (p_promotion->>'max_discount_basis_points')::integer,
                             'environment', p_environment));
  return jsonb_build_object('outcome', 'authorized', 'id', v_id);
end;
$$;
revoke all on function public.authorize_commerce_promotion_v1(text, jsonb, uuid) from public, anon, authenticated, service_role;
grant execute on function public.authorize_commerce_promotion_v1(text, jsonb, uuid) to service_role;

create function public.revoke_commerce_promotion_v1(p_environment text, p_promotion_code_id text, p_actor uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_actor is null then
    raise exception 'invalid commerce promotion' using errcode = '22023';
  end if;
  update public.commerce_authorized_promotions
     set revoked_at = now(), revoked_by = p_actor
   where environment = p_environment and promotion_code_id = p_promotion_code_id and revoked_at is null
  returning id into v_id;
  if v_id is null then
    return '{"outcome":"noop"}';
  end if;
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'commerce.promotion_revoked', 'commerce_promotion', v_id, jsonb_build_object('environment', p_environment));
  return '{"outcome":"revoked"}';
end;
$$;
revoke all on function public.revoke_commerce_promotion_v1(text, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.revoke_commerce_promotion_v1(text, text, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 5. Lectures d'administration (remise au Chef 12 en fin de C.1)
-- ---------------------------------------------------------------------
create function public.read_commerce_incidents_v1(p_environment text, p_include_closed boolean default false)
returns table (incident_id uuid, incident_type text, priority text, state text, blocks_new_checkout boolean,
               recommended_action text, order_id uuid, memorial_id uuid, stripe_ref text,
               decision text, created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  perform public.commerce_require_environment_v1(p_environment);
  return query
    select i.id, i.incident_type, i.priority, i.state, i.blocks_new_checkout, i.recommended_action,
           i.order_id, i.memorial_id, i.stripe_ref, i.decision, i.created_at
      from public.commerce_incidents i
     where i.environment = p_environment
       and (coalesce(p_include_closed, false) or i.state in ('open', 'awaiting_po'))
     order by i.priority, i.created_at;
end;
$$;
revoke all on function public.read_commerce_incidents_v1(text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_incidents_v1(text, boolean) to service_role;

create function public.read_commerce_order_admin_v1(p_environment text, p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  select * into o from public.commerce_orders c where c.id = p_order_id and c.environment = p_environment;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  return jsonb_build_object(
    'outcome', 'found',
    'order', to_jsonb(o) - 'checkout_url' - 'create_params',
    'transitions', coalesce((select jsonb_agg(jsonb_build_object('axis', t.axis, 'from', t.from_state, 'to', t.to_state,
                       'kind', t.kind, 'cause', t.cause, 'at', t.created_at) order by t.id)
                     from public.commerce_order_transitions t where t.order_id = o.id), '[]'),
    'ledger', coalesce((select jsonb_agg(jsonb_build_object('type', l.entry_type, 'object', l.stripe_object_id,
                       'status', l.object_status, 'amount', l.amount_cents, 'at', l.recorded_at) order by l.id)
                     from public.commerce_ledger_entries l where l.order_id = o.id), '[]'));
end;
$$;
revoke all on function public.read_commerce_order_admin_v1(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_order_admin_v1(text, uuid) to service_role;

commit;
