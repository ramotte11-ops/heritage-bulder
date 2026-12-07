-- Chef 10 — 10-C.1-A (2/3) : cycle de vie d'une commande Stripe Direct.
--
-- Contrats A (paiement et activation), B (double paiement), C (paiement et
-- suppression concurrents), corrigés par le courrier 10-C.1-A :
--  A. Un paiement encaissé dont les droits sont 'pending' OU 'held', ou dont
--     un incident financier bloquant reste ouvert, interdit une nouvelle
--     tentative. La sortie de 'held' est une décision explicite, tracée.
--  B. Un ancien état 'expired', 'failed', 'create_failed' ou 'not_applicable'
--     ne fait jamais perdre un encaissement vérifié plus tard : transition de
--     CORRECTION explicite (journal + incident), jamais de double droit.
--  C. Paramètres exacts de création conservés (même clé, même échéance
--     absolue), rejeu borné par la conservation Stripe moins une marge, un
--     résultat ambigu jamais classé en échec définitif, 'creating' abandonné
--     repris en 'unknown', aucune libération au seul passage du temps.
--  G. Chaque fonction exige l'environnement déclaré par la base.
--
-- Ordre des verrous (I1) : memorials FOR UPDATE, puis commerce_orders
-- FOR UPDATE, puis écritures financières et incidents. Jamais owners ni
-- entitlements. Aucun appel Stripe ici (I2) : l'application relit l'objet
-- chez Stripe AVANT d'appeler ces fonctions, hors de toute transaction.
--
-- Le moteur de droits est celui d'HERITAGE Direct : upgrade_memorial_access_v1
-- (source 'direct_payment', référence 'stripe:<session>'). Aucun second moteur.

begin;

-- ---------------------------------------------------------------------
-- 0. Aides internes (aucun droit d'exécution accordé)
-- ---------------------------------------------------------------------
create function public.commerce_require_environment_v1(p_environment text)
returns public.commerce_settings
language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
begin
  select * into s from public.commerce_settings where singleton;
  if not found then
    raise exception 'commerce environment not configured' using errcode = 'HC403';
  end if;
  if p_environment is distinct from s.environment then
    raise exception 'commerce environment mismatch' using errcode = 'HC403';
  end if;
  return s;
end;
$$;
revoke all on function public.commerce_require_environment_v1(text) from public, anon, authenticated, service_role;

-- Validation stricte d'une charge normalisée par l'application : clés
-- connues seulement, types exacts ; '?' = facultatif (absent ou null).
create function public.commerce_check_payload_v1(p jsonb, p_spec jsonb)
returns void language plpgsql immutable set search_path = ''
as $$
declare
  k text;
  t text;
  v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'invalid commerce payload' using errcode = '22023';
  end if;
  for k in select jsonb_object_keys(p) loop
    if not (p_spec ? k) then
      raise exception 'invalid commerce payload: unknown field %', k using errcode = '22023';
    end if;
  end loop;
  for k, t in select key, value #>> '{}' from jsonb_each(p_spec) loop
    v := p -> k;
    if v is null or jsonb_typeof(v) = 'null' then
      if right(t, 1) <> '?' then
        raise exception 'invalid commerce payload: missing %', k using errcode = '22023';
      end if;
      continue;
    end if;
    t := rtrim(t, '?');
    if (t = 'string' and jsonb_typeof(v) <> 'string')
       or (t = 'boolean' and jsonb_typeof(v) <> 'boolean')
       or (t = 'integer' and (jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^-?[0-9]{1,12}$')) then
      raise exception 'invalid commerce payload: % must be %', k, t using errcode = '22023';
    end if;
  end loop;
end;
$$;
revoke all on function public.commerce_check_payload_v1(jsonb, jsonb) from public, anon, authenticated, service_role;

-- Catalogue des incidents (D3) : priorité, blocage d'un nouvel achat et
-- action recommandée sont DÉRIVÉS du type, jamais fournis par l'appelant.
-- Idempotent par (environnement, type, sujet).
create function public.commerce_open_incident_v1(
  p_environment text, p_type text, p_subject text, p_order_id uuid, p_memorial_id uuid, p_stripe_ref text
)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_priority text;
  v_blocks boolean;
  v_action text;
  v_id uuid;
begin
  select c.priority, c.blocks, c.action into v_priority, v_blocks, v_action
    from (values
      ('deleted_memorial_payment', 'P1', true,  'refund_full_payment'),
      ('duplicate_payment',        'P2', true,  'refund_full_payment'),
      ('payment_mismatch',         'P2', true,  'verify_payment'),
      ('unauthorized_discount',    'P2', true,  'verify_payment'),
      ('no_payment_required',      'P2', true,  'verify_payment'),
      ('upgrade_refused',          'P2', true,  'verify_payment'),
      ('late_payment_correction',  'P3', false, 'none'),
      ('session_conflict',         'P1', true,  'investigate'),
      ('orphan_session',           'P1', false, 'investigate'),
      ('creation_unresolved',      'P2', false, 'investigate'),
      ('event_unprocessable',      'P2', false, 'investigate'),
      ('dispute_opened',           'P1', false, 'review_dispute'),
      ('refund_recorded',          'P3', false, 'review_refund'),
      ('financial_mismatch',       'P2', false, 'investigate')
    ) as c(kind, priority, blocks, action)
   where c.kind = p_type;
  if not found then
    raise exception 'unknown commerce incident type' using errcode = '22023';
  end if;
  insert into public.commerce_incidents
    (environment, incident_type, subject_ref, order_id, memorial_id, priority, blocks_new_checkout,
     recommended_action, stripe_ref)
  values (p_environment, p_type, p_subject, p_order_id, p_memorial_id, v_priority, v_blocks, v_action, p_stripe_ref)
  on conflict (environment, incident_type, subject_ref) do nothing
  returning id into v_id;
  if v_id is null then
    select i.id into v_id from public.commerce_incidents i
     where i.environment = p_environment and i.incident_type = p_type and i.subject_ref = p_subject;
  end if;
  return v_id;
end;
$$;
revoke all on function public.commerce_open_incident_v1(text, text, text, uuid, uuid, text) from public, anon, authenticated, service_role;

-- Pose les états d'une commande DÉJÀ verrouillée et journalise chaque axe
-- qui change. Les déclencheurs de garde refusent toute régression interdite.
create function public.commerce_set_order_states_v1(
  p_order_id uuid, p_payment text, p_grant text, p_kind text, p_cause text, p_actor uuid
)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
begin
  select * into o from public.commerce_orders where id = p_order_id;
  if o.payment_state is distinct from p_payment then
    insert into public.commerce_order_transitions (order_id, axis, from_state, to_state, kind, cause, actor_auth_user_id)
    values (p_order_id, 'payment', o.payment_state, p_payment, p_kind, p_cause, p_actor);
  end if;
  if o.grant_state is distinct from p_grant then
    insert into public.commerce_order_transitions (order_id, axis, from_state, to_state, kind, cause, actor_auth_user_id)
    values (p_order_id, 'grant', o.grant_state, p_grant, p_kind, p_cause, p_actor);
  end if;
  if o.payment_state is distinct from p_payment or o.grant_state is distinct from p_grant then
    update public.commerce_orders
       set payment_state = p_payment, grant_state = p_grant,
           granted_at = case when p_grant = 'granted' then coalesce(granted_at, clock_timestamp()) else granted_at end,
           updated_at = clock_timestamp()
     where id = p_order_id;
  end if;
end;
$$;
revoke all on function public.commerce_set_order_states_v1(uuid, text, text, text, text, uuid) from public, anon, authenticated, service_role;

-- Pourquoi un hommage ne peut pas ouvrir de nouvelle tentative (null = rien).
-- À appeler SOUS le verrou memorials. Exposé aux futures conversions par clé
-- (10-D) : même règle, même ordre des verrous.
create function public.commerce_memorial_checkout_block_v1(p_environment text, p_memorial_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.commerce_orders o
                  where o.environment = p_environment and o.memorial_id = p_memorial_id
                    and o.payment_state in ('creating', 'unknown', 'processing'))
      then 'attempt_in_progress'
    when exists (select 1 from public.commerce_orders o
                  where o.environment = p_environment and o.memorial_id = p_memorial_id
                    and o.payment_state = 'open')
      then 'session_open'
    when exists (select 1 from public.commerce_orders o
                  where o.environment = p_environment and o.memorial_id = p_memorial_id
                    and o.payment_state in ('paid', 'no_charge') and o.grant_state in ('pending', 'held'))
      then 'payment_under_review'
    when exists (select 1 from public.commerce_incidents i
                  where i.environment = p_environment and i.memorial_id = p_memorial_id
                    and i.blocks_new_checkout and i.state in ('open', 'awaiting_po'))
      then 'incident_open'
  end;
$$;
revoke all on function public.commerce_memorial_checkout_block_v1(text, uuid) from public, anon, authenticated, service_role;

-- Verrouille l'hommage PUIS la commande (I1). Renvoie la commande verrouillée.
create function public.commerce_lock_order_v1(p_environment text, p_order_id uuid)
returns public.commerce_orders
language plpgsql security definer set search_path = ''
as $$
declare
  v_memorial uuid;
  o public.commerce_orders%rowtype;
begin
  select c.memorial_id into v_memorial from public.commerce_orders c
   where c.id = p_order_id and c.environment = p_environment;
  if not found then
    return null;
  end if;
  perform 1 from public.memorials m where m.id = v_memorial for update;
  select * into o from public.commerce_orders c where c.id = p_order_id for update;
  return o;
end;
$$;
revoke all on function public.commerce_lock_order_v1(text, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Création d'une tentative (A1 à A3, C2, correction A)
-- ---------------------------------------------------------------------
-- Transaction 1, sans appel Stripe. Renvoie :
--  create        : nouvelle commande ; l'application crée la session avec
--                  EXACTEMENT create_params et idempotency_key.
--  reuse         : session ouverte valable, même tarif : même URL.
--  expire_first  : session ouverte périmée ou d'un autre tarif : l'expirer
--                  chez Stripe, relire, appliquer (apply_checkout_session_v1),
--                  puis recommencer.
--  in_progress   : création incertaine, paiement différé, ou paiement encaissé
--                  en cours de traitement / de vérification.
--  refused       : not_owner, memorial_closed, already_complete,
--                  deletion_pending, incident_open.
create function public.begin_checkout_order_v1(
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
-- 2. Résultat de la création (A1, transaction 2 ; B3 ; correction C)
-- ---------------------------------------------------------------------
-- Session reçue de Stripe (premier appel ou rejeu).
create function public.record_checkout_session_v1(
  p_environment text, p_order_id uuid, p_session_id text, p_checkout_url text, p_session_expires_at timestamptz
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  v_next text;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_session_id is null or p_checkout_url is null or p_session_expires_at is null then
    raise exception 'invalid checkout session' using errcode = '22023';
  end if;
  o := public.commerce_lock_order_v1(p_environment, p_order_id);
  if o.id is null then
    raise exception 'unknown commerce order' using errcode = '22023';
  end if;
  if o.checkout_session_id is not null then
    if o.checkout_session_id = p_session_id then
      return jsonb_build_object('outcome', 'noop', 'payment_state', o.payment_state);
    end if;
    perform public.commerce_open_incident_v1(p_environment, 'session_conflict', p_session_id, o.id, o.memorial_id, p_session_id);
    return jsonb_build_object('outcome', 'conflict', 'payment_state', o.payment_state);
  end if;
  if o.payment_state not in ('creating', 'unknown', 'create_failed') then
    -- Une commande déjà réglée par un autre chemin ne change pas de session.
    perform public.commerce_open_incident_v1(p_environment, 'session_conflict', p_session_id, o.id, o.memorial_id, p_session_id);
    return jsonb_build_object('outcome', 'conflict', 'payment_state', o.payment_state);
  end if;

  update public.commerce_orders
     set checkout_session_id = p_session_id, checkout_url = p_checkout_url,
         session_expires_at = p_session_expires_at, last_synced_at = clock_timestamp(),
         -- Une session ouverte n'est reprise qu'à échéance ou si l'hommage est
         -- supprimé (C4) : elle doit être éligible sans attendre.
         next_reconcile_at = clock_timestamp()
   where id = o.id;
  if p_session_expires_at <> o.requested_expires_at then
    -- Une session réelle existe : elle est suivie, mais l'écart est signalé.
    perform public.commerce_open_incident_v1(p_environment, 'session_conflict', p_session_id, o.id, o.memorial_id, p_session_id);
  end if;

  v_next := 'open';
  if o.payment_state = 'create_failed' then
    -- Absence « prouvée » démentie : correction. Si une autre tentative est
    -- déjà en cours, la session est rattachée sans rouvrir la commande (I3) ;
    -- son éventuel paiement sera traité (correction B) et l'incident signale
    -- la session payable à expirer.
    if exists (select 1 from public.commerce_orders c
                where c.environment = p_environment and c.memorial_id = o.memorial_id and c.id <> o.id
                  and c.payment_state in ('creating', 'unknown', 'open', 'processing')) then
      perform public.commerce_open_incident_v1(p_environment, 'session_conflict', p_session_id, o.id, o.memorial_id, p_session_id);
      return jsonb_build_object('outcome', 'conflict', 'payment_state', o.payment_state);
    end if;
    perform public.commerce_set_order_states_v1(o.id, 'open', 'pending', 'correction', 'record_checkout_session', null);
  else
    perform public.commerce_set_order_states_v1(o.id, 'open', o.grant_state, 'normal', 'record_checkout_session', null);
  end if;
  return jsonb_build_object('outcome', 'recorded', 'payment_state', v_next, 'checkout_url', p_checkout_url);
end;
$$;
revoke all on function public.record_checkout_session_v1(text, uuid, text, text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.record_checkout_session_v1(text, uuid, text, text, timestamptz) to service_role;

-- Aucune réponse (délai, réseau, 5xx, 409, 429) ou 'creating' abandonné :
-- 'unknown', toujours bloquant.
create function public.mark_checkout_order_unknown_v1(p_environment text, p_order_id uuid, p_cause text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  o := public.commerce_lock_order_v1(p_environment, p_order_id);
  if o.id is null then
    raise exception 'unknown commerce order' using errcode = '22023';
  end if;
  if o.payment_state <> 'creating' then
    return jsonb_build_object('outcome', 'noop', 'payment_state', o.payment_state);
  end if;
  perform public.commerce_set_order_states_v1(o.id, 'unknown', o.grant_state, 'normal',
    coalesce(p_cause, 'no_response'), null);
  return '{"outcome":"unknown","payment_state":"unknown"}';
end;
$$;
revoke all on function public.mark_checkout_order_unknown_v1(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mark_checkout_order_unknown_v1(text, uuid, text) to service_role;

-- Erreur DÉFINITIVE de Stripe (4xx hors 409 et 429) au PREMIER appel
-- seulement. Après un résultat ambigu, une erreur de rejeu ne prouve rien
-- (correction C) : refusé, la commande reste 'unknown'.
create function public.mark_checkout_create_failed_v1(p_environment text, p_order_id uuid, p_failure_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_failure_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid failure code' using errcode = '22023';
  end if;
  o := public.commerce_lock_order_v1(p_environment, p_order_id);
  if o.id is null then
    raise exception 'unknown commerce order' using errcode = '22023';
  end if;
  if o.payment_state <> 'creating' or o.create_attempts <> 1 then
    return jsonb_build_object('outcome', 'refused', 'reason', 'ambiguous', 'payment_state', o.payment_state);
  end if;
  update public.commerce_orders set create_failure_code = p_failure_code where id = o.id;
  perform public.commerce_set_order_states_v1(o.id, 'create_failed', 'not_applicable', 'normal', 'create_rejected', null);
  return '{"outcome":"create_failed","payment_state":"create_failed"}';
end;
$$;
revoke all on function public.mark_checkout_create_failed_v1(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.mark_checkout_create_failed_v1(text, uuid, text) to service_role;

-- Rejeu d'une création incertaine : MÊME clé, MÊMES paramètres (échéance
-- absolue comprise). Fermé après replay_deadline (conservation Stripe moins
-- la marge, et échéance moins le délai minimal Stripe) : ensuite, seule la
-- preuve d'absence ou la découverte de la session règlent la commande.
create function public.begin_checkout_replay_v1(p_environment text, p_order_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  v_now timestamptz;
begin
  perform public.commerce_require_environment_v1(p_environment);
  o := public.commerce_lock_order_v1(p_environment, p_order_id);
  if o.id is null then
    raise exception 'unknown commerce order' using errcode = '22023';
  end if;
  v_now := clock_timestamp();
  if o.payment_state <> 'unknown' then
    return jsonb_build_object('outcome', 'not_needed', 'payment_state', o.payment_state);
  end if;
  if v_now >= o.replay_deadline then
    return jsonb_build_object('outcome', 'replay_closed', 'payment_state', o.payment_state);
  end if;
  update public.commerce_orders
     set create_attempts = create_attempts + 1, last_create_attempt_at = v_now, updated_at = v_now
   where id = o.id;
  return jsonb_build_object('outcome', 'replay', 'order_id', o.id, 'idempotency_key', o.idempotency_key,
                            'create_params', o.create_params);
end;
$$;
revoke all on function public.begin_checkout_replay_v1(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.begin_checkout_replay_v1(text, uuid) to service_role;

-- Preuve d'absence (B3) : inventaire COMPLET des sessions créées sur une
-- fenêtre couvrant toutes les tentatives (marge comprise), aucune session
-- rapprochée, rejeu clos ET échéance demandée passée (une session qui aurait
-- échappé à l'inventaire ne serait plus payable). Sinon rien n'est conclu.
create function public.resolve_checkout_order_absent_v1(p_environment text, p_order_id uuid, p_inventory jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  o public.commerce_orders%rowtype;
  v_now timestamptz;
  v_from timestamptz;
  v_to timestamptz;
begin
  s := public.commerce_require_environment_v1(p_environment);
  perform public.commerce_check_payload_v1(p_inventory,
    '{"complete":"boolean","created_from":"string","created_to":"string","sessions_examined":"integer","matched":"integer"}');
  v_from := (p_inventory->>'created_from')::timestamptz;
  v_to := (p_inventory->>'created_to')::timestamptz;
  o := public.commerce_lock_order_v1(p_environment, p_order_id);
  if o.id is null then
    raise exception 'unknown commerce order' using errcode = '22023';
  end if;
  v_now := clock_timestamp();
  if o.payment_state <> 'unknown' then
    return jsonb_build_object('outcome', 'not_needed', 'payment_state', o.payment_state);
  end if;
  if (p_inventory->>'matched')::integer > 0 then
    return jsonb_build_object('outcome', 'session_found', 'payment_state', o.payment_state);
  end if;
  if not (p_inventory->>'complete')::boolean
     or v_from > o.create_started_at - s.absence_inventory_margin
     or v_to < o.last_create_attempt_at + s.absence_inventory_margin
     or v_to > v_now
     or v_now < o.replay_deadline
     or v_now < o.requested_expires_at then
    if v_now >= o.requested_expires_at + interval '1 day' then
      perform public.commerce_open_incident_v1(p_environment, 'creation_unresolved', o.id::text, o.id, o.memorial_id, null);
    end if;
    return jsonb_build_object('outcome', 'insufficient_proof', 'payment_state', o.payment_state);
  end if;
  update public.commerce_orders
     set absence_proof = p_inventory || jsonb_build_object('proven_at', v_now), create_failure_code = 'absence_proven'
   where id = o.id;
  perform public.commerce_set_order_states_v1(o.id, 'create_failed', 'not_applicable', 'absence_proven',
    'absence_inventory', null);
  return '{"outcome":"absent","payment_state":"create_failed"}';
end;
$$;
revoke all on function public.resolve_checkout_order_absent_v1(text, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.resolve_checkout_order_absent_v1(text, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- 3. Attribution des droits, point UNIQUE (A5, I5)
-- ---------------------------------------------------------------------
-- Appelée sous les verrous memorials puis commande, commande payée (ou
-- réglée sans paiement) avec droits 'pending', ou depuis 'held' par décision.
-- Ne publie jamais. Écrit uniquement par upgrade_memorial_access_v1.
create function public.commerce_decide_grant_v1(
  p_order_id uuid, p_verified boolean, p_held_type text, p_kind text, p_cause text, p_actor uuid
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  m public.memorials%rowtype;
  v_ref text;
  v_outcome text;
begin
  select * into o from public.commerce_orders where id = p_order_id;
  select * into m from public.memorials where id = o.memorial_id;
  v_ref := 'stripe:' || o.checkout_session_id;

  -- C3 : la suppression a gagné. Aucune résurrection, aucun droit.
  if m.permanently_deleted_at is not null or m.status = 'archived' then
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'refused_deleted', p_kind, p_cause, p_actor);
    perform public.commerce_open_incident_v1(o.environment, 'deleted_memorial_payment', o.id::text, o.id, o.memorial_id,
      coalesce(o.payment_intent_id, o.checkout_session_id));
    return 'refused_deleted';
  end if;
  if not p_verified then
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'held', p_kind, p_cause, p_actor);
    perform public.commerce_open_incident_v1(o.environment, p_held_type, o.id::text, o.id, o.memorial_id,
      coalesce(o.payment_intent_id, o.checkout_session_id));
    return 'held';
  end if;
  if m.access_level = 'complet' then
    if exists (select 1 from public.memorial_access_events ev
                where ev.memorial_id = m.id and ev.external_reference = v_ref
                  and ev.source in ('direct_payment', 'admin')) then
      perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'granted', p_kind, p_cause, p_actor);
      return 'granted';
    end if;
    -- B4 : un autre canal a converti l'hommage. Le Premium légitime reste
    -- intact ; le paiement excédentaire attend un remboursement validé.
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'refused_duplicate', p_kind, p_cause, p_actor);
    perform public.commerce_open_incident_v1(o.environment, 'duplicate_payment', o.id::text, o.id, o.memorial_id,
      coalesce(o.payment_intent_id, o.checkout_session_id));
    return 'refused_duplicate';
  end if;

  -- Le moteur existant peut refuser par exception : adresse du propriétaire
  -- plus vérifiée entre la création et le paiement (HV403), référence prise
  -- par une transaction concurrente (HD409). Le paiement ne doit jamais s'en
  -- trouver perdu (I8) : sous-transaction, puis droits 'held' et incident.
  begin
    select u.outcome into v_outcome
      from public.upgrade_memorial_access_v1(m.id, o.owner_id,
             case when o.payment_state = 'paid' then 'direct_payment' else 'admin' end, v_ref) u;
  exception when sqlstate 'HV403' or sqlstate 'HD409' then
    v_outcome := 'refused';
  end;
  if v_outcome in ('upgraded', 'already_complete') then
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'granted', p_kind, p_cause, p_actor);
    return 'granted';
  end if;
  perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'held', p_kind, p_cause, p_actor);
  perform public.commerce_open_incident_v1(o.environment, 'upgrade_refused', o.id::text, o.id, o.memorial_id,
    coalesce(o.payment_intent_id, o.checkout_session_id));
  return 'held';
end;
$$;
revoke all on function public.commerce_decide_grant_v1(uuid, boolean, text, text, text, uuid) from public, anon, authenticated, service_role;

-- Résumé financier recalculé depuis les faits (D2) ; journalise l'axe.
create function public.commerce_recompute_financial_v1(p_order_id uuid, p_cause text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  v_collected integer;
  v_refunded integer;
  v_pending integer;
  v_state text;
begin
  select * into o from public.commerce_orders where id = p_order_id;
  select coalesce(sum(l.amount_cents), 0) into v_collected from public.commerce_ledger_entries l
   where l.order_id = o.id and l.entry_type = 'payment' and l.object_status = 'succeeded';
  select coalesce(sum(f.amount_cents) filter (where f.status = 'succeeded'), 0),
         coalesce(sum(f.amount_cents) filter (where f.status in ('pending', 'requires_action')), 0)
    into v_refunded, v_pending
    from public.commerce_financial_objects f where f.order_id = o.id and f.object_kind = 'refund';
  v_state := case
    when v_collected = 0 then 'none'
    when exists (select 1 from public.commerce_financial_objects f
                  where f.order_id = o.id and f.object_kind = 'dispute' and f.status = 'lost') then 'dispute_lost'
    when exists (select 1 from public.commerce_financial_objects f
                  where f.order_id = o.id and f.object_kind = 'dispute'
                    and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review'))
      then 'disputed'
    when v_refunded >= v_collected then 'refunded'
    when v_refunded > 0 then 'partially_refunded'
    else 'collected' end;
  if v_state is distinct from o.financial_state then
    insert into public.commerce_order_transitions (order_id, axis, from_state, to_state, kind, cause)
    values (o.id, 'financial', o.financial_state, v_state, 'normal', p_cause);
  end if;
  update public.commerce_orders
     set financial_state = v_state, amount_collected = v_collected, amount_refunded = v_refunded,
         amount_refund_pending = v_pending, updated_at = clock_timestamp()
   where id = o.id
     and (financial_state, amount_collected, amount_refunded, amount_refund_pending)
         is distinct from (v_state, v_collected, v_refunded, v_pending);
  return v_state;
end;
$$;
revoke all on function public.commerce_recompute_financial_v1(uuid, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Application d'une session RELUE chez Stripe (A4, A5, A6, B, C ; I5-I8)
-- ---------------------------------------------------------------------
-- Même fonction pour le webhook, la page de retour et la reprise. La charge
-- est l'objet session relu, normalisé par l'application (jamais l'événement
-- seul, jamais l'URL).
create function public.apply_checkout_session_v1(p_environment text, p_session jsonb, p_cause text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  o public.commerce_orders%rowtype;
  p public.commerce_authorized_promotions%rowtype;
  v_session text := p_session->>'id';
  v_status text := p_session->>'status';
  v_pay text := p_session->>'payment_status';
  v_order_id uuid;
  v_target text;
  v_from text;
  v_kind text := 'normal';
  v_grant text;
  v_verified boolean;
  v_discount_ok boolean := true;
  v_now timestamptz;
  v_cap integer;
  v_cause text := coalesce(p_cause, 'apply');
begin
  s := public.commerce_require_environment_v1(p_environment);
  perform public.commerce_check_payload_v1(p_session, '{
    "id":"string","livemode":"boolean","mode":"string","status":"string","payment_status":"string",
    "client_reference_id":"string?","metadata_order_id":"string?","metadata_memorial_id":"string?",
    "metadata_environment":"string?","currency":"string?","line_count":"integer","price_id":"string?",
    "product_id":"string?","quantity":"integer?","amount_subtotal":"integer?","amount_discount":"integer?",
    "amount_tax":"integer?","amount_total":"integer?","payment_intent_id":"string?","discount_count":"integer",
    "promotion_code_id":"string?","promotion_code_text":"string?","coupon_id":"string?",
    "async_payment_failed":"boolean"}');
  if v_cause !~ '^[A-Za-z0-9_.:-]{1,128}$'
     or v_status not in ('open', 'complete', 'expired')
     or v_pay not in ('paid', 'unpaid', 'no_payment_required') then
    raise exception 'invalid checkout session' using errcode = '22023';
  end if;
  -- G : une session de l'autre mode n'atteint jamais cette base.
  if (p_session->>'livemode')::boolean is distinct from (p_environment = 'live')
     or v_session !~ ('^cs_' || p_environment || '_[A-Za-z0-9]+$') then
    raise exception 'commerce environment mismatch' using errcode = 'HC403';
  end if;

  if coalesce(p_session->>'client_reference_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_order_id := (p_session->>'client_reference_id')::uuid;
    o := public.commerce_lock_order_v1(p_environment, v_order_id);
  end if;
  if o.id is null then
    -- Aucune commande de CET environnement : rien n'est accordé. Un paiement
    -- encaissé sans commande est un incident P1.
    if v_pay = 'paid' then
      perform public.commerce_open_incident_v1(p_environment, 'orphan_session', v_session, null, null, v_session);
    end if;
    return '{"outcome":"unknown_order"}';
  end if;
  v_now := clock_timestamp();

  -- Une autre session pour cette commande : jamais de droit, mais aucun
  -- encaissement perdu (I8).
  if o.checkout_session_id is not null and o.checkout_session_id <> v_session then
    if v_status = 'complete' and v_pay = 'paid' and p_session->>'payment_intent_id' is not null then
      insert into public.commerce_ledger_entries (environment, order_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
      values (p_environment, o.id, 'payment', p_session->>'payment_intent_id', 'succeeded',
              greatest(coalesce((p_session->>'amount_total')::integer, 0), 0), 'eur')
      on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
      perform public.commerce_recompute_financial_v1(o.id, v_cause);
    end if;
    perform public.commerce_open_incident_v1(p_environment, 'session_conflict', v_session, o.id, o.memorial_id, v_session);
    return jsonb_build_object('outcome', 'session_conflict', 'payment_state', o.payment_state, 'grant_state', o.grant_state);
  end if;

  v_target := case
    when v_status = 'expired' then 'expired'
    when (p_session->>'async_payment_failed')::boolean then 'failed'
    when v_status = 'complete' and v_pay = 'paid' then 'paid'
    when v_status = 'complete' and v_pay = 'no_payment_required' then 'no_charge'
    when v_status = 'complete' and v_pay = 'unpaid' then 'processing'
    else 'open' end;
  v_from := o.payment_state;

  -- Transitions permises (3.1, corrigé par B). Tout le reste : sans effet.
  if v_from in ('paid', 'no_charge') then
    v_target := v_from;
  elsif v_target in ('paid', 'no_charge') then
    if v_from in ('expired', 'failed', 'create_failed') then
      v_kind := 'correction';
    end if;
  elsif v_target = 'processing' and v_from not in ('creating', 'unknown', 'open') then
    v_target := v_from;
  elsif v_target = 'failed' and v_from not in ('creating', 'unknown', 'open', 'processing') then
    v_target := v_from;
  elsif v_target = 'expired' and v_from not in ('creating', 'unknown', 'open') then
    v_target := v_from;
  elsif v_target = 'open' and v_from not in ('creating', 'unknown') then
    v_target := v_from;
  end if;
  -- Rattacher une session à une commande ouverte ailleurs violerait I3.
  if v_target in ('open', 'processing') and v_from not in ('open', 'processing')
     and exists (select 1 from public.commerce_orders c
                  where c.environment = p_environment and c.memorial_id = o.memorial_id and c.id <> o.id
                    and c.payment_state in ('creating', 'unknown', 'open', 'processing')) then
    perform public.commerce_open_incident_v1(p_environment, 'session_conflict', v_session, o.id, o.memorial_id, v_session);
    v_target := v_from;
  end if;

  update public.commerce_orders
     set checkout_session_id = coalesce(checkout_session_id, v_session),
         payment_intent_id = coalesce(payment_intent_id, case when v_target = 'paid' then p_session->>'payment_intent_id' end),
         paid_at = case when v_target = 'paid' then coalesce(paid_at, v_now) else paid_at end,
         checkout_url = case when v_target in ('open') then checkout_url else null end,
         last_synced_at = v_now
   where id = o.id;

  if v_target = v_from then
    if v_target not in ('paid', 'no_charge') or o.grant_state <> 'pending' then
      return jsonb_build_object('outcome', 'noop', 'payment_state', o.payment_state, 'grant_state', o.grant_state);
    end if;
  elsif v_target in ('failed', 'expired') then
    perform public.commerce_set_order_states_v1(o.id, v_target, 'not_applicable', v_kind, v_cause, null);
    return jsonb_build_object('outcome', 'applied', 'payment_state', v_target, 'grant_state', 'not_applicable');
  elsif v_target in ('open', 'processing') then
    perform public.commerce_set_order_states_v1(o.id, v_target, o.grant_state, v_kind, v_cause, null);
    return jsonb_build_object('outcome', 'applied', 'payment_state', v_target, 'grant_state', o.grant_state);
  else
    -- Encaissé (ou réglé sans paiement). Correction B : un ancien
    -- 'not_applicable' redevient 'pending' pour la décision ci-dessous.
    perform public.commerce_set_order_states_v1(o.id, v_target, 'pending', v_kind, v_cause, null);
    if v_kind = 'correction' then
      perform public.commerce_open_incident_v1(p_environment, 'late_payment_correction', o.id::text, o.id, o.memorial_id, v_session);
    end if;
  end if;

  -- Paiement réglé, droits 'pending' : montants, attribution, preuve, décision.
  if v_target = 'paid' and p_session->>'payment_intent_id' is null then
    raise exception 'paid checkout session without payment intent' using errcode = '22023';
  end if;

  v_verified := p_session->>'mode' = 'payment'
    and p_session->>'metadata_order_id' is not distinct from o.id::text
    and p_session->>'metadata_memorial_id' is not distinct from o.memorial_id::text
    and p_session->>'metadata_environment' is not distinct from p_environment
    and p_session->>'currency' is not distinct from o.currency
    and (p_session->>'line_count')::integer = 1
    and p_session->>'price_id' is not distinct from o.price_ref
    and p_session->>'product_id' is not distinct from o.product_ref
    and (p_session->>'quantity')::integer is not distinct from 1
    and (p_session->>'amount_subtotal')::integer is not distinct from o.unit_amount_cents
    and (p_session->>'amount_tax')::integer is not distinct from 0
    and (p_session->>'amount_discount') is not null
    and (p_session->>'amount_total')::integer is not distinct from
        (p_session->>'amount_subtotal')::integer - (p_session->>'amount_discount')::integer;
  v_verified := coalesce(v_verified, false);

  -- F : seule une remise issue d'un code AUTORISÉ, actif, sous les deux
  -- plafonds, avec un total strictement positif, active automatiquement.
  if coalesce((p_session->>'amount_discount')::integer, 0) > 0
     or (p_session->>'discount_count')::integer > 0 then
    select * into p from public.commerce_authorized_promotions a
     where a.environment = p_environment and a.promotion_code_id = p_session->>'promotion_code_id';
    v_cap := least(s.discount_cap_basis_points, coalesce(p.max_discount_basis_points, 0));
    v_discount_ok := p.id is not null and p.revoked_at is null
      and p.valid_from <= v_now and (p.valid_until is null or v_now < p.valid_until)
      and p.coupon_id is not distinct from p_session->>'coupon_id'
      and (p_session->>'discount_count')::integer = 1
      and coalesce((p_session->>'amount_total')::integer, 0) > 0
      and (p_session->>'amount_discount')::integer
          <= floor(coalesce((p_session->>'amount_subtotal')::integer, 0)::numeric * v_cap / 10000);
    v_discount_ok := coalesce(v_discount_ok, false);
  end if;

  update public.commerce_orders
     set amount_subtotal = coalesce(amount_subtotal, (p_session->>'amount_subtotal')::integer),
         amount_discount = coalesce(amount_discount, (p_session->>'amount_discount')::integer),
         amount_tax = coalesce(amount_tax, (p_session->>'amount_tax')::integer),
         amount_total = coalesce(amount_total, (p_session->>'amount_total')::integer),
         attribution_frozen_at = coalesce(attribution_frozen_at, v_now),
         promotion_code_id = case when attribution_frozen_at is null then p_session->>'promotion_code_id' else promotion_code_id end,
         promotion_code_text = case when attribution_frozen_at is null then p_session->>'promotion_code_text' else promotion_code_text end,
         coupon_id = case when attribution_frozen_at is null then p_session->>'coupon_id' else coupon_id end,
         discount_authorized = case when attribution_frozen_at is null
                                    then (case when coalesce((p_session->>'amount_discount')::integer, 0) > 0 then v_discount_ok end)
                                    else discount_authorized end
   where id = o.id;

  -- I8 : la preuve d'encaissement précède toute décision sur les droits.
  if v_target = 'paid' then
    insert into public.commerce_ledger_entries (environment, order_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
    values (p_environment, o.id, 'payment', p_session->>'payment_intent_id', 'succeeded',
            greatest(coalesce((p_session->>'amount_total')::integer, 0), 0), 'eur')
    on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
    perform public.commerce_recompute_financial_v1(o.id, v_cause);
  end if;

  if v_target = 'no_charge' then
    v_grant := public.commerce_decide_grant_v1(o.id, false, 'no_payment_required', v_kind, v_cause, null);
  elsif not v_verified then
    v_grant := public.commerce_decide_grant_v1(o.id, false, 'payment_mismatch', v_kind, v_cause, null);
  else
    v_grant := public.commerce_decide_grant_v1(o.id, v_discount_ok, 'unauthorized_discount', v_kind, v_cause, null);
  end if;
  return jsonb_build_object('outcome', 'applied', 'payment_state', v_target, 'grant_state', v_grant);
end;
$$;
revoke all on function public.apply_checkout_session_v1(text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.apply_checkout_session_v1(text, jsonb, text) to service_role;

-- ---------------------------------------------------------------------
-- 5. Sortie explicite de 'held' (correction A)
-- ---------------------------------------------------------------------
-- Décision humaine (PO / administration), tracée dans le journal des
-- transitions et dans admin_audit_events. 'grant' repasse par le point
-- unique d'attribution (suppression ou conversion concurrente comprises) ;
-- 'refuse' laisse un incident bloquant tant que le remboursement intégral
-- n'est pas vérifié.
create function public.decide_held_commerce_order_v1(
  p_environment text, p_order_id uuid, p_decision text, p_actor uuid, p_reason_code text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  v_grant text;
  v_now timestamptz;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_decision not in ('grant', 'refuse') or p_actor is null or p_reason_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid commerce decision' using errcode = '22023';
  end if;
  o := public.commerce_lock_order_v1(p_environment, p_order_id);
  if o.id is null then
    raise exception 'unknown commerce order' using errcode = '22023';
  end if;
  if o.grant_state <> 'held' then
    return jsonb_build_object('outcome', 'not_held', 'grant_state', o.grant_state);
  end if;
  v_now := clock_timestamp();

  if p_decision = 'grant' then
    -- Même point d'attribution que le paiement : suppression gagnante,
    -- conversion par un autre canal et refus du moteur y sont rejugés.
    v_grant := public.commerce_decide_grant_v1(o.id, true, 'upgrade_refused', 'decision', 'decide_held', p_actor);
    if v_grant = 'held' then
      raise exception 'held order could not be granted' using errcode = 'HC409';
    end if;
    update public.commerce_incidents
       set state = 'resolved', decision = case when v_grant = 'granted' then 'granted_after_review' else 'superseded_' || v_grant end,
           decided_by = p_actor, decided_at = v_now, updated_at = v_now
     where order_id = o.id and state in ('open', 'awaiting_po')
       and incident_type in ('payment_mismatch', 'unauthorized_discount', 'no_payment_required', 'upgrade_refused');
  else
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'refused_mismatch', 'decision', 'decide_held', p_actor);
    v_grant := 'refused_mismatch';
    if o.amount_collected > 0 then
      update public.commerce_incidents
         set state = 'awaiting_po', recommended_action = 'refund_full_payment', updated_at = v_now
       where order_id = o.id and state in ('open', 'awaiting_po')
         and incident_type in ('payment_mismatch', 'unauthorized_discount', 'no_payment_required', 'upgrade_refused');
    else
      update public.commerce_incidents
         set state = 'resolved', decision = 'refused_nothing_collected', decided_by = p_actor, decided_at = v_now, updated_at = v_now
       where order_id = o.id and state in ('open', 'awaiting_po')
         and incident_type in ('payment_mismatch', 'unauthorized_discount', 'no_payment_required', 'upgrade_refused');
    end if;
  end if;

  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'commerce.held_order_decided', 'commerce_order', o.id,
          jsonb_build_object('decision', p_decision, 'reason_code', p_reason_code, 'to_grant_state', v_grant,
                             'environment', p_environment));
  return jsonb_build_object('outcome', 'decided', 'grant_state', v_grant);
end;
$$;
revoke all on function public.decide_held_commerce_order_v1(text, uuid, text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.decide_held_commerce_order_v1(text, uuid, text, uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- 6. Reprise des commandes (A7, C4)
-- ---------------------------------------------------------------------
-- Revendication sous bail (next_reconcile_at décalé, SKIP LOCKED) : aucune
-- attente de verrou, donc aucun interblocage avec le chemin memorials ->
-- commande. Rien n'est libéré ici : la reprise RELIT chez Stripe puis passe
-- par les fonctions ci-dessus.
create function public.claim_checkout_orders_for_reconcile_v1(p_environment text, p_limit integer)
returns table (order_id uuid, memorial_id uuid, payment_state text, checkout_session_id text,
               memorial_deleted boolean, replay_open boolean, attempts integer)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  s public.commerce_settings%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  s := public.commerce_require_environment_v1(p_environment);
  return query
    with candidates as (
      select c.id
        from public.commerce_orders c
        join public.memorials m on m.id = c.memorial_id
       where c.environment = p_environment and c.next_reconcile_at <= v_now
         and ((c.payment_state = 'creating' and c.last_create_attempt_at <= v_now - s.creating_stale_after)
              or c.payment_state = 'unknown'
              or (c.payment_state = 'open' and (c.session_expires_at <= v_now or m.permanently_deleted_at is not null))
              or (c.payment_state = 'processing'
                  and (m.permanently_deleted_at is not null or c.last_synced_at is null
                       or c.last_synced_at <= v_now - interval '1 hour')))
       order by c.next_reconcile_at
       limit greatest(1, least(coalesce(p_limit, 20), 100))
       for update of c skip locked
    )
    update public.commerce_orders c
       set next_reconcile_at = v_now + least(interval '5 minutes' * power(2, least(c.reconcile_attempts, 10)), interval '6 hours'),
           reconcile_attempts = c.reconcile_attempts + 1
      from candidates k, public.memorials m
     where c.id = k.id and m.id = c.memorial_id
    returning c.id, c.memorial_id, c.payment_state, c.checkout_session_id,
              m.permanently_deleted_at is not null,
              c.payment_state = 'unknown' and v_now < c.replay_deadline,
              c.reconcile_attempts;
end;
$$;
revoke all on function public.claim_checkout_orders_for_reconcile_v1(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_checkout_orders_for_reconcile_v1(text, integer) to service_role;

-- ---------------------------------------------------------------------
-- 7. Lecture propriétaire (A8) : l'état en base, rien d'autre
-- ---------------------------------------------------------------------
create function public.read_checkout_order_for_owner_v1(p_environment text, p_order_id uuid, p_owner_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  select * into o from public.commerce_orders c
   where c.id = p_order_id and c.environment = p_environment and c.owner_id = p_owner_id;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  return jsonb_build_object('outcome', 'found', 'memorial_id', o.memorial_id, 'payment_state', o.payment_state,
    'grant_state', o.grant_state,
    'checkout_url', case when o.payment_state = 'open' then o.checkout_url end);
end;
$$;
revoke all on function public.read_checkout_order_for_owner_v1(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_checkout_order_for_owner_v1(text, uuid, uuid) to service_role;

commit;
