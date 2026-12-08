-- =====================================================================
-- Chef 10 — 10-C.2 : registre tarifaire versionné et autoritatif
-- =====================================================================
--
-- Migration ADDITIVE et ciblée. Elle crée UNE source tarifaire pour l'offre
-- complète, et la raccorde au moteur Checkout existant sans en modifier
-- aucune fonction :
--
--  * commerce_price_versions    une ligne par version de tarif (montant TTC
--                               entier en centimes, devise, références
--                               Stripe, environnement, état, auteurs, dates,
--                               version précédente) ;
--  * commerce_price_transitions historique APPEND-ONLY de chaque transition ;
--  * admin_audit_events         (existante, 015B) : une ligne par décision
--                               administrative, dans la même transaction ;
--  * un déclencheur BEFORE INSERT sur commerce_orders : dès qu'une version a
--    été activée dans un environnement, TOUTE nouvelle commande de cet
--    environnement doit porter exactement la version active (la base le
--    garantit, quel que soit le chemin d'appel) ;
--  * begin_checkout_order_v2 : vérifie le tarif PRÉSENTÉ à la famille,
--    puis délègue à begin_checkout_order_v1, inchangée.
--
-- Unicité : un index unique partiel garantit AU PLUS UNE version active par
-- (environnement, offre, devise), y compris sous concurrence ; un second
-- index garantit au plus UN changement en cours par (environnement, offre,
-- devise). Aucun flottant : montants en `integer` (centimes).
--
-- Stripe : le montant d'un prix Stripe est immuable (documentation officielle
-- et types du SDK épinglé : PriceUpdateParams ne porte pas unit_amount). Un
-- changement de tarif crée donc un NOUVEAU prix Stripe (ou réutilise / adopte
-- un prix existant), le vérifie, puis le désigne comme courant en lui
-- transférant la clé de recherche configurée (transfer_lookup_key). Ce
-- pointeur, tenu par Stripe et non par la base, est un témoin indépendant :
-- après une restauration de la base, un registre revenu en arrière ne
-- correspond plus au pointeur et l'achat devient indisponible au lieu de
-- facturer silencieusement un ancien tarif.
--
-- Aucune transaction ne conserve de verrou pendant un appel réseau : chaque
-- fonction est sa propre transaction ; les appels Stripe ont lieu ENTRE deux
-- fonctions, et chaque état intermédiaire est durable.
--
-- Droits : service_role SEUL. service_role n'est PAS une autorisation
-- métier : l'identité administrateur, la MFA (AAL2), la réauthentification
-- récente et la capacité « commerce.price.manage » sont vérifiées par le
-- serveur (lib/admin/price-access.ts) AVANT chaque appel, et
-- l'auteur est inscrit ici.
--
-- Le déclencheur C3 retire EXECUTE à la création : les droits sont rendus
-- après chaque création.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1. Registre
-- ---------------------------------------------------------------------
create table public.commerce_price_versions (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  offer_code text not null default 'complete' check (offer_code = 'complete'),
  -- Montant TTC en centimes d'euro : entier, de 1 € à 10 000 €.
  amount_cents integer not null check (amount_cents between 100 and 1000000),
  currency text not null default 'eur' check (currency = 'eur'),
  tax_behavior text not null default 'inclusive' check (tax_behavior = 'inclusive'),
  -- Clé de version reportée dans l'instantané des commandes (price_version).
  version_key text generated always as ('pv:' || id::text) stored,
  -- create : nouveau prix Stripe ; reuse : prix d'une version antérieure ;
  -- adopt : prix existant chez Stripe (amorçage, rapprochement).
  source text not null check (source in ('create', 'reuse', 'adopt')),
  reuses_version_id uuid references public.commerce_price_versions(id) on delete restrict,
  stripe_product_ref text not null check (stripe_product_ref ~ '^prod_[A-Za-z0-9]{1,200}$'),
  -- Posée une fois (création confirmée, ou dès la préparation pour reuse/adopt).
  stripe_price_ref text check (stripe_price_ref ~ '^price_[A-Za-z0-9]{1,200}$'),
  -- Clé de recherche PROPRE à la version : retrouver un prix créé dont la
  -- réponse a été perdue, sans recherche approximative.
  stripe_lookup_key text generated always as ('heritage_pv_' || replace(id::text, '-', '')) stored,
  stripe_idempotency_key text generated always as ('heritage-price:' || id::text) stored,
  state text not null default 'prepared' check (state in
    ('prepared', 'provider_pending', 'provider_unknown', 'verified', 'activating',
     'active', 'retired', 'failed', 'abandoned')),
  request_id uuid not null,
  -- Version active au moment de la préparation : base de la comparaison
  -- atomique à l'activation (un autre changement intercalé est refusé).
  previous_active_id uuid references public.commerce_price_versions(id) on delete restrict,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  provider_attempts integer not null default 0 check (provider_attempts between 0 and 100),
  provider_requested_at timestamptz,
  provider_replay_deadline timestamptz,
  verification jsonb check (verification is null or jsonb_typeof(verification) = 'object'),
  verified_at timestamptz,
  failure_code text check (failure_code ~ '^[a-z0-9_,]{1,200}$'),
  activation_requested_by uuid,
  activation_requested_at timestamptz,
  activated_by uuid,
  activated_at timestamptz,
  retired_at timestamptz,
  superseded_by uuid references public.commerce_price_versions(id) on delete restrict,
  closed_by uuid,
  closed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint commerce_price_versions_reuse check ((source = 'reuse') = (reuses_version_id is not null)),
  constraint commerce_price_versions_ref check (source = 'create' or stripe_price_ref is not null),
  constraint commerce_price_versions_verified check (
    state not in ('verified', 'activating', 'active', 'retired')
    or (stripe_price_ref is not null and verified_at is not null and verification is not null)),
  constraint commerce_price_versions_activated check ((state in ('active', 'retired')) = (activated_at is not null)),
  constraint commerce_price_versions_retired check ((state = 'retired') = (retired_at is not null)),
  constraint commerce_price_versions_request unique (environment, request_id)
);
alter table public.commerce_price_versions enable row level security;
revoke all on table public.commerce_price_versions from public, anon, authenticated, service_role;
comment on table public.commerce_price_versions is
  '10-C.2. Registre tarifaire versionné, source unique du prix de l''offre complète. Une version active au plus par (environnement, offre, devise) ; un changement en cours au plus. Écrit par les fonctions du registre seulement.';

-- Au plus UNE version applicable aux nouvelles commandes.
create unique index commerce_price_versions_one_active
  on public.commerce_price_versions (environment, offer_code, currency) where state = 'active';
-- Au plus UN changement en cours (deux administrateurs ne préparent pas deux
-- tarifs concurrents).
create unique index commerce_price_versions_one_change
  on public.commerce_price_versions (environment, offer_code, currency)
  where state in ('prepared', 'provider_pending', 'provider_unknown', 'verified', 'activating');
create index commerce_price_versions_history
  on public.commerce_price_versions (environment, created_at desc, id desc);

create table public.commerce_price_transitions (
  id bigint generated always as identity primary key,
  version_id uuid not null references public.commerce_price_versions(id) on delete restrict,
  environment text not null check (environment in ('test', 'live')),
  from_state text,
  to_state text not null,
  actor_kind text not null check (actor_kind in ('admin', 'system')),
  actor_id uuid,
  reason text not null check (reason ~ '^[a-z0-9_,]{1,200}$'),
  facts jsonb not null default '{}' check (jsonb_typeof(facts) = 'object'),
  at timestamptz not null default clock_timestamp(),
  constraint commerce_price_transitions_actor check ((actor_kind = 'admin') = (actor_id is not null))
);
alter table public.commerce_price_transitions enable row level security;
revoke all on table public.commerce_price_transitions from public, anon, authenticated, service_role;
create index commerce_price_transitions_version on public.commerce_price_transitions (version_id, id);
comment on table public.commerce_price_transitions is
  '10-C.2. Historique append-only des transitions du registre tarifaire (auteur, motif, faits observés). Jamais modifié ni supprimé.';

-- ---------------------------------------------------------------------
-- 2. Gardes : immutabilité, transitions permises, historique inaltérable
-- ---------------------------------------------------------------------
create function public.guard_commerce_price_version_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'commerce price versions are never deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id or new.environment is distinct from old.environment
     or new.offer_code is distinct from old.offer_code or new.amount_cents is distinct from old.amount_cents
     or new.currency is distinct from old.currency or new.tax_behavior is distinct from old.tax_behavior
     or new.source is distinct from old.source or new.reuses_version_id is distinct from old.reuses_version_id
     or new.stripe_product_ref is distinct from old.stripe_product_ref
     or new.request_id is distinct from old.request_id or new.previous_active_id is distinct from old.previous_active_id
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
     or (old.stripe_price_ref is not null and new.stripe_price_ref is distinct from old.stripe_price_ref)
     or (old.activated_at is not null and new.activated_at is distinct from old.activated_at) then
    raise exception 'commerce price version identity and amount are immutable' using errcode = '23514';
  end if;
  if new.state is distinct from old.state and not (
       (old.state = 'prepared' and new.state in ('provider_pending', 'verified', 'failed', 'abandoned'))
    or (old.state = 'provider_pending' and new.state in ('provider_unknown', 'verified', 'failed', 'abandoned'))
    or (old.state = 'provider_unknown' and new.state in ('provider_pending', 'verified', 'failed', 'abandoned'))
    or (old.state = 'verified' and new.state in ('failed', 'activating', 'abandoned'))
    or (old.state = 'activating' and new.state in ('active', 'verified'))
    or (old.state = 'active' and new.state = 'retired')) then
    raise exception 'commerce price version transition % -> % is not allowed', old.state, new.state using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_commerce_price_version_v1() from public, anon, authenticated, service_role;
create trigger commerce_price_versions_guard
before update or delete on public.commerce_price_versions
for each row execute function public.guard_commerce_price_version_v1();

create function public.guard_commerce_price_transition_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'commerce price history is append-only' using errcode = '23514';
end;
$$;
revoke all on function public.guard_commerce_price_transition_v1() from public, anon, authenticated, service_role;
create trigger commerce_price_transitions_guard
before update or delete on public.commerce_price_transitions
for each row execute function public.guard_commerce_price_transition_v1();

-- ---------------------------------------------------------------------
-- 3. Aides internes (aucun droit d'exécution)
-- ---------------------------------------------------------------------
-- Empreinte de confirmation : ce que l'administrateur a vu (version,
-- montant, devise, prix Stripe vérifié, tarif remplacé). Elle change si l'un
-- de ces faits change : une confirmation ancienne ne vaut plus.
create function public.commerce_price_confirmation_v1(p_version_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select encode(sha256(convert_to(concat_ws('|', 'heritage-price-confirmation-v1', v.id::text, v.environment,
           v.amount_cents::text, v.currency, coalesce(v.stripe_price_ref, '-'),
           coalesce(p.id::text, 'none'), coalesce(p.amount_cents::text, '-')), 'UTF8')), 'hex')
    from public.commerce_price_versions v
    left join public.commerce_price_versions p on p.id = v.previous_active_id
   where v.id = p_version_id
$$;
revoke all on function public.commerce_price_confirmation_v1(uuid) from public, anon, authenticated, service_role;

-- Projection lisible d'une version (aucune clé d'idempotence, aucun secret).
create function public.commerce_price_version_json_v1(p_version_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'version_id', v.id, 'version_key', v.version_key, 'offer', v.offer_code,
    'amount_cents', v.amount_cents, 'currency', v.currency, 'tax_behavior', v.tax_behavior,
    'state', v.state, 'source', v.source, 'reuses_version_id', v.reuses_version_id,
    'stripe_product_ref', v.stripe_product_ref, 'stripe_price_ref', v.stripe_price_ref,
    'stripe_lookup_key', v.stripe_lookup_key,
    'previous_active_id', v.previous_active_id,
    'previous_amount_cents', p.amount_cents,
    'created_at', v.created_at, 'created_by', v.created_by,
    'provider_attempts', v.provider_attempts, 'provider_replay_deadline', v.provider_replay_deadline,
    'verified_at', v.verified_at, 'failure_code', v.failure_code,
    'activation_requested_at', v.activation_requested_at,
    'activated_at', v.activated_at, 'activated_by', v.activated_by,
    'retired_at', v.retired_at, 'superseded_by', v.superseded_by,
    'closed_at', v.closed_at, 'closed_by', v.closed_by,
    'confirmation', case when v.state = 'verified' then public.commerce_price_confirmation_v1(v.id) end)
    from public.commerce_price_versions v
    left join public.commerce_price_versions p on p.id = v.previous_active_id
   where v.id = p_version_id
$$;
revoke all on function public.commerce_price_version_json_v1(uuid) from public, anon, authenticated, service_role;

-- Journal d'une transition déjà écrite : historique, et (décision
-- administrative) audit 015B dans la même transaction.
create function public.commerce_price_log_v1(
  p_version_id uuid, p_from text, p_to text, p_actor uuid, p_reason text, p_facts jsonb default '{}', p_audit text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
begin
  select * into v from public.commerce_price_versions where id = p_version_id;
  insert into public.commerce_price_transitions (version_id, environment, from_state, to_state, actor_kind, actor_id, reason, facts)
  values (v.id, v.environment, p_from, p_to, case when p_actor is null then 'system' else 'admin' end, p_actor, p_reason, coalesce(p_facts, '{}'));
  if p_audit is not null then
    insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
    values (p_actor, p_audit, 'commerce.price_version', v.id,
            jsonb_build_object('environment', v.environment, 'amount_cents', v.amount_cents, 'currency', v.currency,
                               'from_state', p_from, 'to_state', p_to));
  end if;
end;
$$;
revoke all on function public.commerce_price_log_v1(uuid, text, text, uuid, text, jsonb, text) from public, anon, authenticated, service_role;

-- Une transition simple : état, puis journal.
create function public.commerce_price_move_v1(
  p_version_id uuid, p_to text, p_actor uuid, p_reason text, p_facts jsonb default '{}', p_audit text default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_from text;
begin
  select state into v_from from public.commerce_price_versions where id = p_version_id;
  update public.commerce_price_versions set state = p_to, updated_at = clock_timestamp() where id = p_version_id;
  perform public.commerce_price_log_v1(p_version_id, v_from, p_to, p_actor, p_reason, p_facts, p_audit);
end;
$$;
revoke all on function public.commerce_price_move_v1(uuid, text, uuid, text, jsonb, text) from public, anon, authenticated, service_role;

create function public.commerce_price_require_actor_v1(p_actor uuid)
returns void language plpgsql immutable set search_path = ''
as $$
begin
  if p_actor is null then
    raise exception 'invalid price request: actor required' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.commerce_price_require_actor_v1(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Lectures
-- ---------------------------------------------------------------------
-- Le tarif en vigueur : une lecture d'index unique, sans appel Stripe.
create function public.read_commerce_active_price_v1(p_environment text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  select * into v from public.commerce_price_versions
   where environment = p_environment and offer_code = 'complete' and currency = 'eur' and state = 'active';
  if not found then
    return jsonb_build_object('outcome', 'none',
      'engaged', exists (select 1 from public.commerce_price_versions where environment = p_environment and activated_at is not null));
  end if;
  return jsonb_build_object('outcome', 'active', 'version_id', v.id, 'version_key', v.version_key,
    'amount_cents', v.amount_cents, 'currency', v.currency, 'tax_behavior', v.tax_behavior,
    'stripe_price_ref', v.stripe_price_ref, 'stripe_product_ref', v.stripe_product_ref, 'activated_at', v.activated_at);
end;
$$;
revoke all on function public.read_commerce_active_price_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_active_price_v1(text) to service_role;

-- Le tarif présenté à UNE famille pour UN hommage : celui d'une session déjà
-- engagée et encore réutilisable (son instantané contractuel), sinon le tarif
-- en vigueur. `last_attempt` : l'instantané de la dernière tentative.
create function public.read_commerce_family_quote_v1(p_environment text, p_owner_id uuid, p_memorial_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  o public.commerce_orders%rowtype;
  l public.commerce_orders%rowtype;
  v public.commerce_price_versions%rowtype;
  v_owner uuid;
  v_applicable jsonb;
begin
  s := public.commerce_require_environment_v1(p_environment);
  if p_owner_id is null or p_memorial_id is null then
    raise exception 'invalid quote request' using errcode = '22023';
  end if;
  select m.owner_id into v_owner from public.memorials m where m.id = p_memorial_id;
  if not found or v_owner is distinct from p_owner_id then
    return '{"outcome":"not_found"}';
  end if;
  select * into o from public.commerce_orders c
   where c.environment = p_environment and c.memorial_id = p_memorial_id and c.payment_state = 'open'
     and c.checkout_url is not null and c.session_expires_at > clock_timestamp() + s.reuse_min_remaining
   order by c.created_at desc limit 1;
  if found then
    v_applicable := jsonb_build_object('source', 'order', 'version', o.price_version, 'amount_cents', o.unit_amount_cents,
                                       'currency', o.currency, 'tax_behavior', o.tax_behavior);
  else
    select * into v from public.commerce_price_versions
     where environment = p_environment and offer_code = 'complete' and currency = 'eur' and state = 'active';
    if found then
      v_applicable := jsonb_build_object('source', 'registry', 'version', v.version_key, 'amount_cents', v.amount_cents,
                                         'currency', v.currency, 'tax_behavior', v.tax_behavior,
                                         'stripe_price_ref', v.stripe_price_ref, 'stripe_product_ref', v.stripe_product_ref);
    end if;
  end if;
  select * into l from public.commerce_orders c
   where c.environment = p_environment and c.memorial_id = p_memorial_id
   order by c.created_at desc limit 1;
  return jsonb_build_object('outcome', 'quote', 'applicable', v_applicable,
    'last_attempt', case when l.id is null then null
                         else jsonb_build_object('version', l.price_version, 'amount_cents', l.unit_amount_cents, 'currency', l.currency) end);
end;
$$;
revoke all on function public.read_commerce_family_quote_v1(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_family_quote_v1(text, uuid, uuid) to service_role;

-- L'état d'un changement, avec son historique borné (100 transitions) et
-- l'étape suivante attendue.
create function public.read_commerce_price_change_v1(p_environment text, p_version_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_version_id is null then
    raise exception 'invalid price request' using errcode = '22023';
  end if;
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  return jsonb_build_object('outcome', 'found',
    'change', public.commerce_price_version_json_v1(v.id),
    'next_step', case
      when v.state = 'prepared' and v.source = 'create' then 'create_at_provider'
      when v.state = 'prepared' then 'verify_at_provider'
      when v.state = 'provider_pending' then 'confirm_provider_result'
      when v.state = 'provider_unknown' then 'reconcile_provider'
      when v.state = 'verified' and v.verified_at > clock_timestamp() - interval '15 minutes' then 'confirm_activation'
      when v.state = 'verified' then 'verify_again'
      when v.state = 'activating' then 'resume_activation'
      else 'none' end,
    'history', coalesce((select jsonb_agg(jsonb_build_object('from_state', t.from_state, 'to_state', t.to_state,
                                 'actor_kind', t.actor_kind, 'actor_id', t.actor_id, 'reason', t.reason,
                                 'facts', t.facts, 'at', t.at) order by t.id)
                           from (select * from public.commerce_price_transitions x where x.version_id = v.id order by x.id limit 100) t), '[]'),
    'history_total', (select count(*) from public.commerce_price_transitions x where x.version_id = v.id));
end;
$$;
revoke all on function public.read_commerce_price_change_v1(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_price_change_v1(text, uuid) to service_role;

-- Historique paginé des versions (de 1 à 50 par page, plus récentes d'abord).
create function public.list_commerce_price_versions_v1(
  p_environment text, p_limit integer default 20, p_after_created_at timestamptz default null, p_after_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  r record;
  v_items jsonb := '[]';
  v_n integer := 0;
  v_more boolean := false;
  v_last_at timestamptz;
  v_last_id uuid;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_limit is null or p_limit < 1 or p_limit > 50 then
    raise exception 'invalid limit' using errcode = '22023';
  end if;
  if (p_after_created_at is null) <> (p_after_id is null) then
    raise exception 'invalid cursor' using errcode = '22023';
  end if;
  for r in select v.id, v.created_at from public.commerce_price_versions v
            where v.environment = p_environment
              and (p_after_id is null or (v.created_at, v.id) < (p_after_created_at, p_after_id))
            order by v.created_at desc, v.id desc
            limit p_limit + 1 loop
    v_n := v_n + 1;
    if v_n > p_limit then
      v_more := true;
      exit;
    end if;
    v_items := v_items || jsonb_build_array(public.commerce_price_version_json_v1(r.id));
    v_last_at := r.created_at;
    v_last_id := r.id;
  end loop;
  return jsonb_build_object('outcome', 'ok', 'items', v_items,
    'next_cursor', case when v_more then jsonb_build_object('after_created_at', v_last_at, 'after_id', v_last_id) end);
end;
$$;
revoke all on function public.list_commerce_price_versions_v1(text, integer, timestamptz, uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_commerce_price_versions_v1(text, integer, timestamptz, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 5. Préparation d'un changement
-- ---------------------------------------------------------------------
-- Idempotente par p_request_id : la même demande rejouée rend la même
-- version ; une demande différente sous le même identifiant est refusée.
create function public.prepare_commerce_price_change_v1(
  p_environment text, p_actor uuid, p_request_id uuid, p_source text, p_amount_cents integer,
  p_currency text, p_product_ref text, p_stripe_price_ref text default null, p_reuse_version_id uuid default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  a public.commerce_price_versions%rowtype;
  r public.commerce_price_versions%rowtype;
  e public.commerce_price_versions%rowtype;
  v_ref text := p_stripe_price_ref;
  v_id uuid := gen_random_uuid();
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  if p_request_id is null or p_source is null or p_source not in ('create', 'reuse', 'adopt')
     or p_amount_cents is null or p_amount_cents < 100 or p_amount_cents > 1000000
     or p_currency is distinct from 'eur'
     or p_product_ref is null or p_product_ref !~ '^prod_[A-Za-z0-9]{1,200}$'
     or (p_source = 'create' and (p_stripe_price_ref is not null or p_reuse_version_id is not null))
     or (p_source = 'adopt' and (p_stripe_price_ref is null or p_stripe_price_ref !~ '^price_[A-Za-z0-9]{1,200}$' or p_reuse_version_id is not null))
     or (p_source = 'reuse' and (p_reuse_version_id is null or p_stripe_price_ref is not null)) then
    raise exception 'invalid price change request' using errcode = '22023';
  end if;

  select * into e from public.commerce_price_versions where environment = p_environment and request_id = p_request_id;
  if found then
    if e.source = p_source and e.amount_cents = p_amount_cents and e.currency = p_currency
       and e.stripe_product_ref = p_product_ref and e.reuses_version_id is not distinct from p_reuse_version_id
       and (p_source <> 'adopt' or e.stripe_price_ref = p_stripe_price_ref) then
      return jsonb_build_object('outcome', 'existing', 'change', public.commerce_price_version_json_v1(e.id));
    end if;
    raise exception 'invalid price change request: request conflict' using errcode = '22023';
  end if;

  select * into a from public.commerce_price_versions
   where environment = p_environment and offer_code = 'complete' and currency = p_currency and state = 'active'
   for update;

  if p_source = 'reuse' then
    select * into r from public.commerce_price_versions where id = p_reuse_version_id and environment = p_environment;
    if not found or r.stripe_price_ref is null or r.activated_at is null then
      return '{"outcome":"refused","reason":"reuse_not_eligible"}';
    end if;
    if r.amount_cents <> p_amount_cents or r.currency <> p_currency or r.stripe_product_ref <> p_product_ref then
      return '{"outcome":"refused","reason":"reuse_mismatch"}';
    end if;
    v_ref := r.stripe_price_ref;
  end if;
  if a.id is not null and ((p_source = 'create' and a.amount_cents = p_amount_cents)
                           or (p_source <> 'create' and a.stripe_price_ref = v_ref)) then
    return '{"outcome":"refused","reason":"same_as_active"}';
  end if;

  begin
    insert into public.commerce_price_versions
      (id, environment, amount_cents, currency, source, reuses_version_id, stripe_product_ref, stripe_price_ref,
       request_id, previous_active_id, created_by)
    values (v_id, p_environment, p_amount_cents, p_currency, p_source, p_reuse_version_id, p_product_ref, v_ref,
            p_request_id, a.id, p_actor);
  exception when unique_violation then
    return '{"outcome":"refused","reason":"change_in_progress"}';
  end;
  perform public.commerce_price_log_v1(v_id, null, 'prepared', p_actor, 'prepared',
    jsonb_build_object('source', p_source, 'previous_amount_cents', a.amount_cents), 'commerce.price.prepared');
  return jsonb_build_object('outcome', 'prepared', 'change', public.commerce_price_version_json_v1(v_id));
end;
$$;
revoke all on function public.prepare_commerce_price_change_v1(text, uuid, uuid, text, integer, text, text, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.prepare_commerce_price_change_v1(text, uuid, uuid, text, integer, text, text, text, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 6. Synchronisation Stripe (création, rejeu, échec, observation)
-- ---------------------------------------------------------------------
-- Inscrit DURABLEMENT l'intention d'appel AVANT l'appel : une interruption
-- laisse « provider_pending », jamais un état muet. Rejeu permis avec la
-- MÊME clé d'idempotence jusqu'à l'échéance (Stripe conserve une clé au
-- moins 24 h ; marge de 4 h).
create function public.begin_commerce_price_provider_request_v1(p_environment text, p_version_id uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment for update;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  if v.source <> 'create' or v.state not in ('prepared', 'provider_pending', 'provider_unknown') then
    return jsonb_build_object('outcome', 'not_needed', 'state', v.state);
  end if;
  if v.state = 'prepared' then
    update public.commerce_price_versions
       set provider_attempts = 1, provider_requested_at = v_now, provider_replay_deadline = v_now + interval '20 hours'
     where id = v.id;
    perform public.commerce_price_move_v1(v.id, 'provider_pending', p_actor, 'provider_request');
    return jsonb_build_object('outcome', 'request', 'idempotency_key', v.stripe_idempotency_key,
                              'change', public.commerce_price_version_json_v1(v.id));
  end if;
  if v_now >= v.provider_replay_deadline or v.provider_attempts >= 100 then
    return jsonb_build_object('outcome', 'replay_closed', 'change', public.commerce_price_version_json_v1(v.id));
  end if;
  update public.commerce_price_versions set provider_attempts = provider_attempts + 1 where id = v.id;
  if v.state = 'provider_unknown' then
    perform public.commerce_price_move_v1(v.id, 'provider_pending', p_actor, 'provider_replay');
  end if;
  return jsonb_build_object('outcome', 'replay', 'idempotency_key', v.stripe_idempotency_key,
                            'change', public.commerce_price_version_json_v1(v.id));
end;
$$;
revoke all on function public.begin_commerce_price_provider_request_v1(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.begin_commerce_price_provider_request_v1(text, uuid, uuid) to service_role;

-- Échec fournisseur : `definitive` n'est un échec prouvé qu'au PREMIER appel ;
-- `unknown` (réseau, délai, 5xx, réponse perdue) ne conclut jamais à
-- l'échec ; `absent` exige l'échéance de rejeu passée ET une recherche par la
-- clé propre à la version, active et archivée, revenue vide.
create function public.record_commerce_price_provider_failure_v1(
  p_environment text, p_version_id uuid, p_actor uuid, p_kind text, p_code text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  if p_kind is null or p_kind not in ('definitive', 'unknown', 'absent') or p_code is null or p_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid provider failure' using errcode = '22023';
  end if;
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment for update;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  if v.state not in ('provider_pending', 'provider_unknown') then
    return jsonb_build_object('outcome', 'not_applicable', 'state', v.state);
  end if;
  if p_kind = 'definitive' and v.state = 'provider_pending' and v.provider_attempts = 1 then
    update public.commerce_price_versions set failure_code = p_code where id = v.id;
    perform public.commerce_price_move_v1(v.id, 'failed', p_actor, 'provider_refused', jsonb_build_object('code', p_code));
    return jsonb_build_object('outcome', 'failed', 'change', public.commerce_price_version_json_v1(v.id));
  end if;
  if p_kind = 'absent' then
    if clock_timestamp() < v.provider_replay_deadline then
      return jsonb_build_object('outcome', 'refused', 'reason', 'replay_window_open');
    end if;
    update public.commerce_price_versions set failure_code = 'provider_absent' where id = v.id;
    perform public.commerce_price_move_v1(v.id, 'failed', p_actor, 'provider_absent', jsonb_build_object('code', p_code));
    return jsonb_build_object('outcome', 'failed', 'change', public.commerce_price_version_json_v1(v.id));
  end if;
  if v.state = 'provider_pending' then
    perform public.commerce_price_move_v1(v.id, 'provider_unknown', p_actor, 'provider_unknown', jsonb_build_object('code', p_code));
  end if;
  return jsonb_build_object('outcome', 'unknown', 'change', public.commerce_price_version_json_v1(v.id));
end;
$$;
revoke all on function public.record_commerce_price_provider_failure_v1(text, uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.record_commerce_price_provider_failure_v1(text, uuid, uuid, text, text) to service_role;

-- Observation d'un prix relu chez Stripe : la base décide seule de sa
-- conformité (produit, montant, devise, paiement unique, TTC, disponibilité,
-- environnement, appartenance à la version pour un prix créé).
create function public.record_commerce_price_observation_v1(
  p_environment text, p_version_id uuid, p_actor uuid, p_observed jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
  v_issues text[] := '{}';
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  perform public.commerce_check_payload_v1(p_observed,
    '{"price_id":"string","product_id":"string","product_active":"boolean","active":"boolean","type":"string","billing_scheme":"string","currency":"string","unit_amount":"integer?","tax_behavior":"string?","livemode":"boolean","metadata_version":"string?"}');
  if (p_observed->>'price_id') !~ '^price_[A-Za-z0-9]{1,200}$' then
    raise exception 'invalid price observation' using errcode = '22023';
  end if;
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment for update;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  if v.state not in ('prepared', 'provider_pending', 'provider_unknown', 'verified')
     or (v.state = 'prepared' and v.source = 'create') then
    return jsonb_build_object('outcome', 'not_applicable', 'state', v.state);
  end if;
  if v.stripe_price_ref is not null and v.stripe_price_ref <> (p_observed->>'price_id') then v_issues := array_append(v_issues, 'price_id'); end if;
  if (p_observed->>'product_id') is distinct from v.stripe_product_ref then v_issues := array_append(v_issues, 'product'); end if;
  if (p_observed->>'product_active')::boolean is not true then v_issues := array_append(v_issues, 'product_inactive'); end if;
  if (p_observed->>'active')::boolean is not true then v_issues := array_append(v_issues, 'price_inactive'); end if;
  if (p_observed->>'type') is distinct from 'one_time' then v_issues := array_append(v_issues, 'not_one_time'); end if;
  if (p_observed->>'billing_scheme') is distinct from 'per_unit' then v_issues := array_append(v_issues, 'billing_scheme'); end if;
  if (p_observed->>'currency') is distinct from v.currency then v_issues := array_append(v_issues, 'currency'); end if;
  if (p_observed->>'unit_amount')::bigint is distinct from v.amount_cents::bigint then v_issues := array_append(v_issues, 'amount'); end if;
  if (p_observed->>'tax_behavior') is distinct from v.tax_behavior then v_issues := array_append(v_issues, 'tax_behavior'); end if;
  if (p_observed->>'livemode')::boolean is distinct from (p_environment = 'live') then v_issues := array_append(v_issues, 'livemode'); end if;
  if v.source = 'create' and (p_observed->>'metadata_version') is distinct from v.version_key then
    v_issues := array_append(v_issues, 'not_this_version');
  end if;

  if cardinality(v_issues) = 0 then
    update public.commerce_price_versions
       set stripe_price_ref = coalesce(stripe_price_ref, p_observed->>'price_id'),
           verification = p_observed || jsonb_build_object('checked_at', clock_timestamp()),
           verified_at = clock_timestamp(), failure_code = null
     where id = v.id;
    if v.state = 'verified' then
      perform public.commerce_price_log_v1(v.id, 'verified', 'verified', p_actor, 'verified_again');
    else
      perform public.commerce_price_move_v1(v.id, 'verified', p_actor, 'verified',
        jsonb_build_object('stripe_price_ref', p_observed->>'price_id'));
    end if;
    return jsonb_build_object('outcome', 'verified', 'change', public.commerce_price_version_json_v1(v.id));
  end if;
  update public.commerce_price_versions set failure_code = array_to_string(v_issues, ',') where id = v.id;
  perform public.commerce_price_move_v1(v.id, 'failed', p_actor, 'verification_failed',
    jsonb_build_object('issues', to_jsonb(v_issues)));
  return jsonb_build_object('outcome', 'failed', 'issues', to_jsonb(v_issues),
                            'change', public.commerce_price_version_json_v1(v.id));
end;
$$;
revoke all on function public.record_commerce_price_observation_v1(text, uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.record_commerce_price_observation_v1(text, uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------
-- 7. Confirmation et activation
-- ---------------------------------------------------------------------
-- Étape 1 : la confirmation explicite. Exige une vérification de moins de
-- 15 minutes, l'empreinte exacte de ce que l'administrateur a vu, et que le
-- tarif remplacé soit toujours celui de la préparation. Passe en
-- « activating » : l'intention est durable avant le transfert du pointeur.
create function public.begin_commerce_price_activation_v1(
  p_environment text, p_version_id uuid, p_actor uuid, p_confirmation text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
  a public.commerce_price_versions%rowtype;
  p public.commerce_price_versions%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  if p_confirmation is null or p_confirmation !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid confirmation' using errcode = '22023';
  end if;
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment for update;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  select * into p from public.commerce_price_versions where id = v.previous_active_id;
  if v.state = 'active' then
    return jsonb_build_object('outcome', 'already_active', 'change', public.commerce_price_version_json_v1(v.id));
  end if;
  if v.state = 'activating' then
    return jsonb_build_object('outcome', 'activating', 'stripe_price_ref', v.stripe_price_ref,
                              'previous_stripe_price_ref', p.stripe_price_ref,
                              'change', public.commerce_price_version_json_v1(v.id));
  end if;
  if v.state <> 'verified' then
    return jsonb_build_object('outcome', 'refused', 'reason', 'not_verified', 'state', v.state);
  end if;
  if p_confirmation <> public.commerce_price_confirmation_v1(v.id) then
    return '{"outcome":"refused","reason":"confirmation_mismatch"}';
  end if;
  if v.verified_at <= clock_timestamp() - interval '15 minutes' then
    return '{"outcome":"refused","reason":"verification_stale"}';
  end if;
  select * into a from public.commerce_price_versions
   where environment = p_environment and offer_code = v.offer_code and currency = v.currency and state = 'active'
   for update;
  if a.id is distinct from v.previous_active_id then
    return '{"outcome":"refused","reason":"active_changed"}';
  end if;
  update public.commerce_price_versions
     set activation_requested_by = p_actor, activation_requested_at = clock_timestamp()
   where id = v.id;
  perform public.commerce_price_move_v1(v.id, 'activating', p_actor, 'activation_confirmed', '{}', 'commerce.price.activation_confirmed');
  return jsonb_build_object('outcome', 'activating', 'stripe_price_ref', v.stripe_price_ref,
                            'previous_stripe_price_ref', p.stripe_price_ref,
                            'change', public.commerce_price_version_json_v1(v.id));
end;
$$;
revoke all on function public.begin_commerce_price_activation_v1(text, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.begin_commerce_price_activation_v1(text, uuid, uuid, text) to service_role;

-- Étape 2 : après le transfert du pointeur chez Stripe, RELU. L'activation
-- n'a lieu que si le pointeur désigne bien le prix de la version. L'ancienne
-- version est retirée dans la même transaction (index unique : jamais deux
-- versions actives).
create function public.complete_commerce_price_activation_v1(
  p_environment text, p_version_id uuid, p_actor uuid, p_pointer_price_ref text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
  a public.commerce_price_versions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment for update;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  if v.state = 'active' then
    return jsonb_build_object('outcome', 'already_active', 'change', public.commerce_price_version_json_v1(v.id));
  end if;
  if v.state <> 'activating' then
    return jsonb_build_object('outcome', 'refused', 'reason', 'not_activating', 'state', v.state);
  end if;
  if p_pointer_price_ref is distinct from v.stripe_price_ref then
    return '{"outcome":"refused","reason":"pointer_mismatch"}';
  end if;
  select * into a from public.commerce_price_versions
   where environment = p_environment and offer_code = v.offer_code and currency = v.currency and state = 'active'
   for update;
  if a.id is distinct from v.previous_active_id then
    return '{"outcome":"refused","reason":"active_changed"}';
  end if;
  if a.id is not null then
    update public.commerce_price_versions
       set state = 'retired', retired_at = v_now, superseded_by = v.id, updated_at = v_now where id = a.id;
    perform public.commerce_price_log_v1(a.id, 'active', 'retired', p_actor, 'superseded', jsonb_build_object('by', v.id));
  end if;
  update public.commerce_price_versions
     set state = 'active', activated_by = p_actor, activated_at = v_now, updated_at = v_now where id = v.id;
  perform public.commerce_price_log_v1(v.id, 'activating', 'active', p_actor, 'activated',
    jsonb_build_object('previous_amount_cents', a.amount_cents, 'stripe_price_ref', v.stripe_price_ref), 'commerce.price.activated');
  return jsonb_build_object('outcome', 'activated', 'change', public.commerce_price_version_json_v1(v.id));
end;
$$;
revoke all on function public.complete_commerce_price_activation_v1(text, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.complete_commerce_price_activation_v1(text, uuid, uuid, text) to service_role;

-- Retour arrière d'une activation non aboutie : seulement si le pointeur,
-- RELU, ne désigne pas le nouveau prix (il désigne encore, ou de nouveau,
-- l'ancien ; ou rien quand aucun tarif n'était actif).
create function public.cancel_commerce_price_activation_v1(
  p_environment text, p_version_id uuid, p_actor uuid, p_pointer_price_ref text, p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
  p public.commerce_price_versions%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  if p_reason is null or p_reason !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment for update;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  if v.state <> 'activating' then
    return jsonb_build_object('outcome', 'refused', 'reason', 'not_activating', 'state', v.state);
  end if;
  select * into p from public.commerce_price_versions where id = v.previous_active_id;
  if p_pointer_price_ref is not distinct from v.stripe_price_ref
     or (p.id is not null and p_pointer_price_ref is distinct from p.stripe_price_ref) then
    return '{"outcome":"refused","reason":"pointer_not_restored"}';
  end if;
  perform public.commerce_price_move_v1(v.id, 'verified', p_actor, p_reason, '{}', 'commerce.price.activation_cancelled');
  return jsonb_build_object('outcome', 'cancelled', 'change', public.commerce_price_version_json_v1(v.id));
end;
$$;
revoke all on function public.cancel_commerce_price_activation_v1(text, uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.cancel_commerce_price_activation_v1(text, uuid, uuid, text, text) to service_role;

-- Abandon d'un changement non activé. Un prix Stripe éventuellement créé
-- reste inutilisé : il n'est jamais désigné par le pointeur.
create function public.abandon_commerce_price_change_v1(
  p_environment text, p_version_id uuid, p_actor uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_price_require_actor_v1(p_actor);
  if p_reason is null or p_reason !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  select * into v from public.commerce_price_versions where id = p_version_id and environment = p_environment for update;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  if v.state = 'abandoned' then
    return jsonb_build_object('outcome', 'already_abandoned', 'change', public.commerce_price_version_json_v1(v.id));
  end if;
  if v.state = 'activating' then
    return '{"outcome":"refused","reason":"activation_in_progress"}';
  end if;
  if v.state not in ('prepared', 'provider_pending', 'provider_unknown', 'verified') then
    return jsonb_build_object('outcome', 'refused', 'reason', 'closed', 'state', v.state);
  end if;
  update public.commerce_price_versions set closed_by = p_actor, closed_at = clock_timestamp() where id = v.id;
  perform public.commerce_price_move_v1(v.id, 'abandoned', p_actor, p_reason, '{}', 'commerce.price.abandoned');
  return jsonb_build_object('outcome', 'abandoned', 'change', public.commerce_price_version_json_v1(v.id));
end;
$$;
revoke all on function public.abandon_commerce_price_change_v1(text, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.abandon_commerce_price_change_v1(text, uuid, uuid, text) to service_role;

-- ---------------------------------------------------------------------
-- 8. Garde des nouvelles commandes
-- ---------------------------------------------------------------------
-- Dès qu'un tarif a été activé dans un environnement, la base refuse toute
-- commande dont l'instantané n'est pas la version active, quel que soit le
-- chemin (begin_checkout_order_v1 appelée directement comprise). La ligne
-- active est verrouillée en partage : une activation concurrente attend la
-- fin de la création de commande, puis la commande suivante voit le nouveau
-- tarif. Les commandes EXISTANTES ne sont jamais relues ni réécrites.
create function public.guard_commerce_order_price_v1()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v public.commerce_price_versions%rowtype;
begin
  if not exists (select 1 from public.commerce_price_versions
                  where environment = new.environment and activated_at is not null) then
    return new;
  end if;
  select * into v from public.commerce_price_versions
   where environment = new.environment and offer_code = 'complete' and currency = new.currency and state = 'active'
   for share;
  if not found or new.price_version is distinct from v.version_key or new.price_ref is distinct from v.stripe_price_ref
     or new.product_ref is distinct from v.stripe_product_ref or new.unit_amount_cents is distinct from v.amount_cents
     or new.tax_behavior is distinct from v.tax_behavior then
    raise exception 'order price is not the active price version' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_commerce_order_price_v1() from public, anon, authenticated, service_role;
create trigger commerce_orders_price_registry
before insert on public.commerce_orders
for each row execute function public.guard_commerce_order_price_v1();

-- ---------------------------------------------------------------------
-- 9. Départ vers le paiement : le tarif présenté
-- ---------------------------------------------------------------------
-- p_presented : {"version": text, "amount_cents": integer} — ce que l'écran a
-- MONTRÉ à la famille, ou null. Jamais une autorité : si le tarif applicable
-- diffère (changement intervenu pendant la consultation), AUCUNE commande
-- n'est créée et le nouveau tarif est rendu pour une nouvelle confirmation.
-- Une session déjà engagée et réutilisable garde SON instantané. Sinon,
-- p_price doit être la version active telle que relue chez Stripe par le
-- serveur. Tout le reste appartient à begin_checkout_order_v1, inchangée.
create function public.begin_checkout_order_v2(
  p_environment text, p_owner_id uuid, p_memorial_id uuid, p_presented jsonb, p_price jsonb,
  p_success_url text, p_cancel_url text, p_waiver_accepted_at timestamptz default null, p_waiver_text_version text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  o public.commerce_orders%rowtype;
  v public.commerce_price_versions%rowtype;
  v_owner uuid;
  v_quote jsonb;
  v_price jsonb;
begin
  s := public.commerce_require_environment_v1(p_environment);
  if p_owner_id is null or p_memorial_id is null
     or (p_presented is not null and jsonb_typeof(p_presented) <> 'null'
         and (jsonb_typeof(p_presented) <> 'object' or jsonb_typeof(p_presented->'version') <> 'string'
              or jsonb_typeof(p_presented->'amount_cents') <> 'number'
              or (p_presented->>'amount_cents') !~ '^[0-9]{1,9}$' or length(p_presented->>'version') > 64
              or (select count(*) from jsonb_object_keys(p_presented)) <> 2)) then
    raise exception 'invalid checkout request' using errcode = '22023';
  end if;
  select m.owner_id into v_owner from public.memorials m where m.id = p_memorial_id;
  if not found or v_owner is distinct from p_owner_id then
    return '{"outcome":"refused","reason":"not_owner"}';
  end if;

  select * into o from public.commerce_orders c
   where c.environment = p_environment and c.memorial_id = p_memorial_id and c.payment_state = 'open'
     and c.checkout_url is not null and c.session_expires_at > clock_timestamp() + s.reuse_min_remaining
   order by c.created_at desc limit 1;
  if found then
    v_quote := jsonb_build_object('source', 'order', 'version', o.price_version, 'amount_cents', o.unit_amount_cents, 'currency', o.currency);
    v_price := jsonb_build_object('price_id', o.price_ref, 'product_id', o.product_ref, 'unit_amount', o.unit_amount_cents,
                                  'currency', o.currency, 'tax_behavior', o.tax_behavior, 'version', o.price_version);
  else
    select * into v from public.commerce_price_versions
     where environment = p_environment and offer_code = 'complete' and currency = 'eur' and state = 'active'
     for share;
    if not found then
      return '{"outcome":"refused","reason":"price_unavailable"}';
    end if;
    v_quote := jsonb_build_object('source', 'registry', 'version', v.version_key, 'amount_cents', v.amount_cents, 'currency', v.currency);
    v_price := jsonb_build_object('price_id', v.stripe_price_ref, 'product_id', v.stripe_product_ref, 'unit_amount', v.amount_cents,
                                  'currency', v.currency, 'tax_behavior', v.tax_behavior, 'version', v.version_key);
  end if;

  if p_presented is null or jsonb_typeof(p_presented) = 'null'
     or (p_presented->>'version') is distinct from (v_quote->>'version')
     or (p_presented->>'amount_cents')::integer is distinct from (v_quote->>'amount_cents')::integer then
    return jsonb_build_object('outcome', 'price_changed', 'quote', v_quote);
  end if;
  if v.id is not null and (p_price is null or p_price is distinct from v_price) then
    return '{"outcome":"in_progress","reason":"price_unverified"}';
  end if;
  return public.begin_checkout_order_v1(p_environment, p_owner_id, p_memorial_id, v_price,
                                        p_success_url, p_cancel_url, p_waiver_accepted_at, p_waiver_text_version);
end;
$$;
revoke all on function public.begin_checkout_order_v2(text, uuid, uuid, jsonb, jsonb, text, text, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function public.begin_checkout_order_v2(text, uuid, uuid, jsonb, jsonb, text, text, timestamptz, text) to service_role;

commit;
