-- Chef 10 — 10-C.1-A-R1 : consolidation transactionnelle.
--
-- Corrige le candidat 10-C.1-A (migrations 20261210090000 à 092000, jamais
-- déployées) sans les éditer (règle d'ajout seul), sur le modèle des
-- corrections 10-B3-C+D-R1/R2 :
--
--  R1. Plusieurs encaissements pour une commande : chaque encaissement est
--      une ligne de commerce_payments (rôle primary | excess | orphan). Les
--      remboursements et contestations se rattachent à l'ENCAISSEMENT, plus
--      seulement au payment_intent principal de la commande. L'incident d'un
--      paiement excédentaire vise CE paiement : sa clôture n'exige jamais le
--      remboursement de l'achat légitime.
--  R2. Encaissement orphelin (aucune commande identifiable) : preuve
--      conservée (identifiant fournisseur, montant et devise RÉELS,
--      environnement), rapprochement ultérieur par session sans double
--      comptabilisation, jamais d'hommage ni de droit.
--  R3. Décision « accorder » sur une commande suspendue : refusée (la
--      commande reste suspendue) si l'encaissement principal est remboursé
--      ou en remboursement, contesté ou perdu, insuffisant, ou dans une autre
--      devise. Le même contrôle protège l'attribution automatique.
--  R4. Aucun Premium Stripe sans paiement légitime : plus de source 'admin'
--      dans le moteur Stripe ; une commande sans paiement reste sans droit.
--  R5. Trois dates distinctes : paiement selon le fournisseur (facultative,
--      jamais inventée), réception de l'événement, traitement. Les
--      promotions s'évaluent à la date du paiement ; sans elle, sur tout
--      l'intervalle possible, sinon arbitrage humain.
--  R6. Un incident bloquant prime sur la réutilisation d'une session ouverte ;
--      la reprise expire ces sessions ; un rejeu de création ambiguë n'est
--      plus permis sur un hommage supprimé, archivé, déjà complet ou sous
--      incident bloquant (rapprochement par inventaire seulement).
--
-- Ordre des verrous inchangé (I1) : memorials, puis commande, puis
-- encaissement, puis écritures et incidents. Un encaissement orphelin n'a
-- ni hommage ni commande : seul son verrou est pris.

begin;

-- ---------------------------------------------------------------------
-- 0. Préflight : le schéma 10-C.1-A n'a jamais été déployé
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.commerce_orders) or exists (select 1 from public.stripe_webhook_events)
     or exists (select 1 from public.commerce_incidents) or exists (select 1 from public.commerce_financial_objects)
     or exists (select 1 from public.commerce_ledger_entries) or exists (select 1 from public.commerce_authorized_promotions) then
    raise exception '10-C.1-A-R1 expects the never-deployed 10-C.1-A commerce schema to be empty' using errcode = '55000';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. Encaissements (R1, R2)
-- ---------------------------------------------------------------------
create table public.commerce_payments (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  payment_intent_id text not null check (payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),
  checkout_session_id text check (checkout_session_id ~ '^cs_(test|live)_[A-Za-z0-9]+$'),
  order_id uuid references public.commerce_orders(id) on delete restrict,
  -- primary : l'achat de la commande.  excess : encaissement de trop pour
  -- une commande (autre session).  orphan : aucune commande identifiée.
  role text not null check (role in ('primary', 'excess', 'orphan')),
  -- Montant et devise RÉELS du fournisseur, jamais convertis.
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  provider_paid_at timestamptz,
  amount_refunded integer not null default 0 check (amount_refunded >= 0),
  amount_refund_pending integer not null default 0 check (amount_refund_pending >= 0),
  financial_state text not null default 'collected' check (financial_state in
    ('collected', 'partially_refunded', 'refunded', 'disputed', 'dispute_lost')),
  reconciled_at timestamptz,
  recorded_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint commerce_payments_unique unique (environment, payment_intent_id),
  constraint commerce_payments_orphan check ((role = 'orphan') = (order_id is null)),
  constraint commerce_payments_session_env check (checkout_session_id is null
    or checkout_session_id like 'cs\_' || environment || '\_%')
);
alter table public.commerce_payments enable row level security;
revoke all on table public.commerce_payments from public, anon, authenticated, service_role;
create unique index commerce_payments_one_primary on public.commerce_payments (order_id) where role = 'primary';
create index commerce_payments_order on public.commerce_payments (order_id);
create index commerce_payments_session on public.commerce_payments (environment, checkout_session_id);
comment on table public.commerce_payments is
  '10-C.1-A-R1. Un encaissement vérifié chez Stripe : achat légitime (primary), paiement excédentaire (excess) ou orphelin sans commande (orphan). Montant et devise réels. Jamais supprimé ; un orphelin ne donne jamais de droit.';

create function public.guard_commerce_payment_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'commerce payments are never deleted' using errcode = '23514';
  end if;
  if new.environment is distinct from old.environment or new.payment_intent_id is distinct from old.payment_intent_id
     or new.amount_cents is distinct from old.amount_cents or new.currency is distinct from old.currency
     or new.recorded_at is distinct from old.recorded_at
     or (old.checkout_session_id is not null and new.checkout_session_id is distinct from old.checkout_session_id)
     or (old.provider_paid_at is not null and new.provider_paid_at is distinct from old.provider_paid_at)
     or (old.order_id is not null and new.order_id is distinct from old.order_id)
     or (old.role <> 'orphan' and new.role is distinct from old.role) then
    raise exception 'commerce payment proof is immutable (only an orphan may be reconciled)' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_commerce_payment_v1() from public, anon, authenticated, service_role;
create trigger commerce_payments_guard
before update or delete on public.commerce_payments
for each row execute function public.guard_commerce_payment_v1();
create trigger commerce_payments_no_truncate
before truncate on public.commerce_payments
for each statement execute function public.guard_commerce_append_only_v1();

-- Journal financier : rattaché à l'encaissement ; commande facultative
-- (orphelin) ; devise réelle.
alter table public.commerce_ledger_entries
  add column payment_id uuid references public.commerce_payments(id) on delete restrict,
  alter column order_id drop not null,
  drop constraint commerce_ledger_entries_currency_check,
  add constraint commerce_ledger_entries_currency_check check (currency ~ '^[a-z]{3}$'),
  add constraint commerce_ledger_entries_subject check (payment_id is not null);
create index commerce_ledger_entries_payment on public.commerce_ledger_entries (payment_id, id);

-- Remboursements et contestations : rattachés à l'encaissement.
alter table public.commerce_financial_objects
  add column payment_id uuid not null references public.commerce_payments(id) on delete restrict,
  alter column order_id drop not null,
  drop constraint commerce_financial_objects_currency_check,
  add constraint commerce_financial_objects_currency_check check (currency ~ '^[a-z]{3}$');
create index commerce_financial_objects_payment on public.commerce_financial_objects (payment_id);

-- Incidents : un incident peut viser un encaissement précis.
alter table public.commerce_incidents
  add column payment_id uuid references public.commerce_payments(id) on delete restrict,
  drop constraint commerce_incidents_incident_type_check,
  add constraint commerce_incidents_incident_type_check check (incident_type in (
    'deleted_memorial_payment', 'duplicate_payment', 'payment_mismatch', 'unauthorized_discount',
    'no_payment_required', 'upgrade_refused', 'late_payment_correction', 'session_conflict',
    'orphan_session', 'creation_unresolved', 'event_unprocessable', 'dispute_opened',
    'refund_recorded', 'financial_mismatch', 'excess_payment', 'financial_incompatibility'));

-- R5 : trois dates distinctes sur la commande. paid_at reste la date de
-- TRAITEMENT (première observation par HERITAGE).
alter table public.commerce_orders
  add column provider_paid_at timestamptz,
  add column payment_event_received_at timestamptz;
comment on column public.commerce_orders.paid_at is
  'Date de TRAITEMENT du paiement par HERITAGE (première observation). Voir provider_paid_at (fournisseur) et payment_event_received_at (réception de l''événement).';
comment on column public.commerce_orders.provider_paid_at is
  '10-C.1-A-R1 (R5). Date du paiement selon Stripe (création de la charge relue), seulement si l''adaptateur la fournit. Jamais inventée.';

create or replace function public.guard_commerce_order_immutables_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'commerce orders are never deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id or new.environment is distinct from old.environment
     or new.memorial_id is distinct from old.memorial_id or new.owner_id is distinct from old.owner_id
     or new.price_ref is distinct from old.price_ref or new.product_ref is distinct from old.product_ref
     or new.price_version is distinct from old.price_version
     or new.unit_amount_cents is distinct from old.unit_amount_cents
     or new.currency is distinct from old.currency or new.tax_behavior is distinct from old.tax_behavior
     or new.idempotency_key is distinct from old.idempotency_key
     or new.create_params is distinct from old.create_params
     or new.requested_expires_at is distinct from old.requested_expires_at
     or new.replay_deadline is distinct from old.replay_deadline
     or new.create_started_at is distinct from old.create_started_at
     or new.created_at is distinct from old.created_at
     or (old.checkout_session_id is not null and new.checkout_session_id is distinct from old.checkout_session_id)
     or (old.payment_intent_id is not null and new.payment_intent_id is distinct from old.payment_intent_id)
     or (old.provider_paid_at is not null and new.provider_paid_at is distinct from old.provider_paid_at)
     or (old.payment_event_received_at is not null and new.payment_event_received_at is distinct from old.payment_event_received_at)
     or (old.attribution_frozen_at is not null and (
           new.attribution_frozen_at is distinct from old.attribution_frozen_at
           or new.promotion_code_id is distinct from old.promotion_code_id
           or new.promotion_code_text is distinct from old.promotion_code_text
           or new.coupon_id is distinct from old.coupon_id
           or new.amount_discount is distinct from old.amount_discount
           or new.amount_subtotal is distinct from old.amount_subtotal
           or new.amount_total is distinct from old.amount_total
           or new.partner_ref is distinct from old.partner_ref
           or new.discount_authorized is distinct from old.discount_authorized))
     or (old.withdrawal_waiver_accepted_at is not null and (
           new.withdrawal_waiver_accepted_at is distinct from old.withdrawal_waiver_accepted_at
           or new.withdrawal_waiver_text_version is distinct from old.withdrawal_waiver_text_version)) then
    raise exception 'commerce order identity, price snapshot and frozen attribution are immutable' using errcode = '23514';
  end if;
  if old.payment_state in ('paid', 'no_charge') and new.payment_state is distinct from old.payment_state then
    raise exception 'a settled payment state is final' using errcode = '23514';
  end if;
  if old.grant_state in ('granted', 'refused_deleted', 'refused_duplicate', 'refused_mismatch')
     and new.grant_state is distinct from old.grant_state then
    raise exception 'a decided grant state is final' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_commerce_order_immutables_v1() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Incidents : catalogue étendu, cible facultative d'un encaissement
-- ---------------------------------------------------------------------
create function public.commerce_open_incident_v2(
  p_environment text, p_type text, p_subject text, p_order_id uuid, p_memorial_id uuid, p_stripe_ref text,
  p_payment_id uuid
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
      ('deleted_memorial_payment',  'P1', true,  'refund_full_payment'),
      ('duplicate_payment',         'P2', true,  'refund_full_payment'),
      ('excess_payment',            'P2', true,  'refund_full_payment'),
      ('payment_mismatch',          'P2', true,  'verify_payment'),
      ('unauthorized_discount',     'P2', true,  'verify_payment'),
      ('no_payment_required',       'P2', true,  'verify_payment'),
      ('upgrade_refused',           'P2', true,  'verify_payment'),
      ('financial_incompatibility', 'P2', true,  'verify_payment'),
      ('late_payment_correction',   'P3', false, 'none'),
      ('session_conflict',          'P1', true,  'investigate'),
      ('orphan_session',            'P1', false, 'investigate'),
      ('creation_unresolved',       'P2', false, 'investigate'),
      ('event_unprocessable',       'P2', false, 'investigate'),
      ('dispute_opened',            'P1', false, 'review_dispute'),
      ('refund_recorded',           'P3', false, 'review_refund'),
      ('financial_mismatch',        'P2', false, 'investigate')
    ) as c(kind, priority, blocks, action)
   where c.kind = p_type;
  if not found then
    raise exception 'unknown commerce incident type' using errcode = '22023';
  end if;
  insert into public.commerce_incidents
    (environment, incident_type, subject_ref, order_id, memorial_id, priority, blocks_new_checkout,
     recommended_action, stripe_ref, payment_id)
  values (p_environment, p_type, p_subject, p_order_id, p_memorial_id, v_priority, v_blocks, v_action, p_stripe_ref, p_payment_id)
  on conflict (environment, incident_type, subject_ref) do nothing
  returning id into v_id;
  if v_id is null then
    select i.id into v_id from public.commerce_incidents i
     where i.environment = p_environment and i.incident_type = p_type and i.subject_ref = p_subject;
  end if;
  return v_id;
end;
$$;
revoke all on function public.commerce_open_incident_v2(text, text, text, uuid, uuid, text, uuid) from public, anon, authenticated, service_role;

create or replace function public.commerce_open_incident_v1(
  p_environment text, p_type text, p_subject text, p_order_id uuid, p_memorial_id uuid, p_stripe_ref text
)
returns uuid language sql security definer set search_path = ''
as $$
  select public.commerce_open_incident_v2(p_environment, p_type, p_subject, p_order_id, p_memorial_id, p_stripe_ref, null);
$$;
revoke all on function public.commerce_open_incident_v1(text, text, text, uuid, uuid, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Encaissement : inscription, rattachement d'un orphelin, état financier
-- ---------------------------------------------------------------------
-- À appeler SOUS les verrous memorials -> commande (ou sans commande pour
-- un orphelin). Idempotent par payment_intent. Un orphelin déjà inscrit est
-- rattaché (sans nouvelle écriture : aucune double comptabilisation).
create function public.commerce_record_payment_v1(
  p_environment text, p_payment_intent_id text, p_session_id text, p_order_id uuid, p_role text,
  p_amount integer, p_currency text, p_provider_paid_at timestamptz
)
returns public.commerce_payments
language plpgsql security definer set search_path = ''
as $$
declare
  p public.commerce_payments%rowtype;
begin
  if p_payment_intent_id is null or p_amount is null or p_amount < 0 or p_currency !~ '^[a-z]{3}$'
     or p_role not in ('primary', 'excess', 'orphan') or ((p_role = 'orphan') <> (p_order_id is null)) then
    raise exception 'invalid commerce payment' using errcode = '22023';
  end if;
  select * into p from public.commerce_payments x
   where x.environment = p_environment and x.payment_intent_id = p_payment_intent_id for update;
  if not found then
    insert into public.commerce_payments
      (environment, payment_intent_id, checkout_session_id, order_id, role, amount_cents, currency, provider_paid_at)
    values (p_environment, p_payment_intent_id, p_session_id, p_order_id, p_role, p_amount, p_currency, p_provider_paid_at)
    returning * into p;
    insert into public.commerce_ledger_entries
      (environment, order_id, payment_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
    values (p_environment, p_order_id, p.id, 'payment', p_payment_intent_id, 'succeeded', p_amount, p_currency);
    return p;
  end if;
  if p.amount_cents <> p_amount or p.currency <> p_currency
     or (p.checkout_session_id is not null and p_session_id is not null and p.checkout_session_id <> p_session_id) then
    raise exception 'commerce payment proof mismatch' using errcode = '22023';
  end if;
  if p.role = 'orphan' and p_order_id is not null then
    update public.commerce_payments
       set order_id = p_order_id, role = p_role, reconciled_at = now(), updated_at = now(),
           checkout_session_id = coalesce(checkout_session_id, p_session_id),
           provider_paid_at = coalesce(provider_paid_at, p_provider_paid_at)
     where id = p.id returning * into p;
    update public.commerce_financial_objects set order_id = p_order_id, updated_at = now()
     where payment_id = p.id and order_id is null;
  elsif p.order_id is distinct from p_order_id and p_order_id is not null then
    raise exception 'commerce payment belongs to another order' using errcode = '22023';
  end if;
  return p;
end;
$$;
revoke all on function public.commerce_record_payment_v1(text, text, text, uuid, text, integer, text, timestamptz) from public, anon, authenticated, service_role;

-- État financier d'UN encaissement, recalculé depuis ses remboursements et
-- contestations ; si c'est l'achat d'une commande, la commande le reflète.
create function public.commerce_recompute_payment_v1(p_payment_id uuid, p_cause text)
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
                    and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review'))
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

-- Compatibilité : le résumé d'une commande = son encaissement principal.
create or replace function public.commerce_recompute_financial_v1(p_order_id uuid, p_cause text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_payment uuid;
begin
  select p.id into v_payment from public.commerce_payments p where p.order_id = p_order_id and p.role = 'primary';
  if v_payment is null then
    return (select financial_state from public.commerce_orders where id = p_order_id);
  end if;
  return public.commerce_recompute_payment_v1(v_payment, p_cause);
end;
$$;
revoke all on function public.commerce_recompute_financial_v1(uuid, text) from public, anon, authenticated, service_role;

-- R3 : l'encaissement principal permet-il un droit ? null = oui ; sinon la
-- raison : no_payment, currency_mismatch, refund_recorded, disputed,
-- dispute_lost, insufficient_payment. Une remise déclarée par la session
-- relève de l'arbitrage commercial, pas de l'insuffisance.
create function public.commerce_payment_incompatibility_v1(p_order_id uuid)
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
                and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review')) then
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
-- 4. Priorité des blocages (R6)
-- ---------------------------------------------------------------------
-- Un paiement à traiter (déjà refus « in_progress »), puis un incident
-- bloquant : il prime sur toute tentative et surtout sur la session ouverte,
-- qui n'est alors JAMAIS réutilisée (begin_checkout_order_v1 refuse
-- 'incident_open'). Puis une tentative incertaine, puis la session ouverte.
create or replace function public.commerce_memorial_checkout_block_v1(p_environment text, p_memorial_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when exists (select 1 from public.commerce_orders o
                  where o.environment = p_environment and o.memorial_id = p_memorial_id
                    and o.payment_state in ('paid', 'no_charge') and o.grant_state in ('pending', 'held'))
      then 'payment_under_review'
    when exists (select 1 from public.commerce_incidents i
                  where i.environment = p_environment and i.memorial_id = p_memorial_id
                    and i.blocks_new_checkout and i.state in ('open', 'awaiting_po'))
      then 'incident_open'
    when exists (select 1 from public.commerce_orders o
                  where o.environment = p_environment and o.memorial_id = p_memorial_id
                    and o.payment_state in ('creating', 'unknown', 'processing'))
      then 'attempt_in_progress'
    when exists (select 1 from public.commerce_orders o
                  where o.environment = p_environment and o.memorial_id = p_memorial_id
                    and o.payment_state = 'open')
      then 'session_open'
  end;
$$;
revoke all on function public.commerce_memorial_checkout_block_v1(text, uuid) from public, anon, authenticated, service_role;

-- Rejeu d'une création ambiguë (R6) : le même appel idempotent peut créer une
-- session NEUVE si l'original n'a jamais abouti. Refusé sur un hommage
-- supprimé, archivé, déjà complet ou sous incident bloquant : seul
-- l'inventaire (preuve d'absence ou découverte de la session) rapproche.
create or replace function public.begin_checkout_replay_v1(p_environment text, p_order_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  m public.memorials%rowtype;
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
  select * into m from public.memorials where id = o.memorial_id;
  if m.permanently_deleted_at is not null or m.status = 'archived' then
    return '{"outcome":"replay_refused","reason":"memorial_closed","payment_state":"unknown"}';
  end if;
  if m.access_level <> 'avis' then
    return '{"outcome":"replay_refused","reason":"already_complete","payment_state":"unknown"}';
  end if;
  if exists (select 1 from public.commerce_incidents i
              where i.environment = p_environment and i.memorial_id = m.id
                and i.blocks_new_checkout and i.state in ('open', 'awaiting_po')) then
    return '{"outcome":"replay_refused","reason":"incident_open","payment_state":"unknown"}';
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

-- Reprise (R6) : must_expire signale une session ouverte qui ne doit plus
-- être payée (hommage supprimé, déjà complet, ou incident bloquant).
drop function public.claim_checkout_orders_for_reconcile_v1(text, integer);
create function public.claim_checkout_orders_for_reconcile_v1(p_environment text, p_limit integer)
returns table (order_id uuid, memorial_id uuid, payment_state text, checkout_session_id text,
               memorial_deleted boolean, replay_open boolean, must_expire boolean, attempts integer)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  s public.commerce_settings%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  s := public.commerce_require_environment_v1(p_environment);
  return query
    with flagged as (
      select c.id,
             (m.permanently_deleted_at is not null or m.status = 'archived' or m.access_level <> 'avis'
              or exists (select 1 from public.commerce_incidents i
                          where i.environment = p_environment and i.memorial_id = m.id
                            and i.blocks_new_checkout and i.state in ('open', 'awaiting_po'))) as closed
        from public.commerce_orders c
        join public.memorials m on m.id = c.memorial_id
       where c.environment = p_environment and c.next_reconcile_at <= v_now
         and c.payment_state in ('creating', 'unknown', 'open', 'processing')
    ), candidates as (
      select c.id
        from public.commerce_orders c
        join flagged f on f.id = c.id
       where (c.payment_state = 'creating' and c.last_create_attempt_at <= v_now - s.creating_stale_after)
          or c.payment_state = 'unknown'
          or (c.payment_state = 'open' and (c.session_expires_at <= v_now or f.closed))
          or (c.payment_state = 'processing'
              and (f.closed or c.last_synced_at is null or c.last_synced_at <= v_now - interval '1 hour'))
       order by c.next_reconcile_at
       limit greatest(1, least(coalesce(p_limit, 20), 100))
       for update of c skip locked
    )
    update public.commerce_orders c
       set next_reconcile_at = v_now + least(interval '5 minutes' * power(2, least(c.reconcile_attempts, 10)), interval '6 hours'),
           reconcile_attempts = c.reconcile_attempts + 1
      from candidates k, flagged f, public.memorials m
     where c.id = k.id and f.id = c.id and m.id = c.memorial_id
    returning c.id, c.memorial_id, c.payment_state, c.checkout_session_id,
              m.permanently_deleted_at is not null,
              c.payment_state = 'unknown' and v_now < c.replay_deadline and not f.closed,
              c.payment_state = 'open' and f.closed,
              c.reconcile_attempts;
end;
$$;
revoke all on function public.claim_checkout_orders_for_reconcile_v1(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_checkout_orders_for_reconcile_v1(text, integer) to service_role;

-- ---------------------------------------------------------------------
-- 5. Point unique d'attribution (R3, R4)
-- ---------------------------------------------------------------------
create or replace function public.commerce_decide_grant_v1(
  p_order_id uuid, p_verified boolean, p_held_type text, p_kind text, p_cause text, p_actor uuid
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  m public.memorials%rowtype;
  v_ref text;
  v_outcome text;
  v_held_type text := p_held_type;
  v_verified boolean := p_verified;
begin
  select * into o from public.commerce_orders where id = p_order_id;
  select * into m from public.memorials where id = o.memorial_id;
  v_ref := 'stripe:' || o.checkout_session_id;

  if m.permanently_deleted_at is not null or m.status = 'archived' then
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'refused_deleted', p_kind, p_cause, p_actor);
    perform public.commerce_open_incident_v1(o.environment, 'deleted_memorial_payment', o.id::text, o.id, o.memorial_id,
      coalesce(o.payment_intent_id, o.checkout_session_id));
    return 'refused_deleted';
  end if;
  -- R4 : jamais de droit Stripe sans paiement légitime.
  if o.payment_state <> 'paid' then
    v_verified := false;
    v_held_type := 'no_payment_required';
  -- R3 : remboursé, contesté, insuffisant ou autre devise : suspendu.
  elsif v_verified and public.commerce_payment_incompatibility_v1(o.id) is not null then
    v_verified := false;
    v_held_type := 'financial_incompatibility';
  end if;
  if not v_verified then
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'held', p_kind, p_cause, p_actor);
    perform public.commerce_open_incident_v1(o.environment, v_held_type, o.id::text, o.id, o.memorial_id,
      coalesce(o.payment_intent_id, o.checkout_session_id));
    return 'held';
  end if;
  if m.access_level = 'complet' then
    if exists (select 1 from public.memorial_access_events ev
                where ev.memorial_id = m.id and ev.external_reference = v_ref and ev.source = 'direct_payment') then
      perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'granted', p_kind, p_cause, p_actor);
      return 'granted';
    end if;
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'refused_duplicate', p_kind, p_cause, p_actor);
    perform public.commerce_open_incident_v1(o.environment, 'duplicate_payment', o.id::text, o.id, o.memorial_id,
      coalesce(o.payment_intent_id, o.checkout_session_id));
    return 'refused_duplicate';
  end if;

  begin
    select u.outcome into v_outcome
      from public.upgrade_memorial_access_v1(m.id, o.owner_id, 'direct_payment', v_ref) u;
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

-- ---------------------------------------------------------------------
-- 6. Application d'une session relue (R1, R2, R5)
-- ---------------------------------------------------------------------
-- Charge normalisée par l'adaptateur. Nouveau champ facultatif :
--   payment_confirmed_at : date du paiement SELON STRIPE (création de la
--   charge la plus récente du PaymentIntent, relue). Absente si
--   l'adaptateur ne l'a pas : jamais remplacée par une date HERITAGE.
-- p_cause = identifiant d'événement ('evt_…') quand l'appel vient d'un
-- événement : sa date de réception est alors reportée sur la commande.
create or replace function public.apply_checkout_session_v1(p_environment text, p_session jsonb, p_cause text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  o public.commerce_orders%rowtype;
  p public.commerce_authorized_promotions%rowtype;
  pay public.commerce_payments%rowtype;
  v_session text := p_session->>'id';
  v_status text := p_session->>'status';
  v_pay text := p_session->>'payment_status';
  v_pi text := p_session->>'payment_intent_id';
  v_amount integer := (p_session->>'amount_total')::integer;
  v_currency text := p_session->>'currency';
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
  v_provider_paid timestamptz;
  v_received timestamptz;
begin
  s := public.commerce_require_environment_v1(p_environment);
  perform public.commerce_check_payload_v1(p_session, '{
    "id":"string","livemode":"boolean","mode":"string","status":"string","payment_status":"string",
    "client_reference_id":"string?","metadata_order_id":"string?","metadata_memorial_id":"string?",
    "metadata_environment":"string?","currency":"string?","line_count":"integer","price_id":"string?",
    "product_id":"string?","quantity":"integer?","amount_subtotal":"integer?","amount_discount":"integer?",
    "amount_tax":"integer?","amount_total":"integer?","payment_intent_id":"string?","discount_count":"integer",
    "promotion_code_id":"string?","promotion_code_text":"string?","coupon_id":"string?",
    "async_payment_failed":"boolean","payment_confirmed_at":"string?"}');
  if v_cause !~ '^[A-Za-z0-9_.:-]{1,128}$'
     or v_status not in ('open', 'complete', 'expired')
     or v_pay not in ('paid', 'unpaid', 'no_payment_required') then
    raise exception 'invalid checkout session' using errcode = '22023';
  end if;
  if (p_session->>'livemode')::boolean is distinct from (p_environment = 'live')
     or v_session !~ ('^cs_' || p_environment || '_[A-Za-z0-9]+$') then
    raise exception 'commerce environment mismatch' using errcode = 'HC403';
  end if;
  -- Un encaissement se prouve par son identifiant, son montant et sa devise
  -- réels : sans eux, rien n'est conclu.
  if v_status = 'complete' and v_pay = 'paid'
     and (v_pi is null or v_amount is null or v_amount < 0 or coalesce(v_currency, '') !~ '^[a-z]{3}$') then
    raise exception 'paid checkout session without payment proof' using errcode = '22023';
  end if;
  v_now := clock_timestamp();
  if p_session->>'payment_confirmed_at' is not null then
    v_provider_paid := (p_session->>'payment_confirmed_at')::timestamptz;
  end if;
  if v_cause ~ '^evt_' then
    select w.received_at into v_received from public.stripe_webhook_events w
     where w.environment = p_environment and w.event_id = v_cause;
  end if;

  if coalesce(p_session->>'client_reference_id', '') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_order_id := (p_session->>'client_reference_id')::uuid;
    o := public.commerce_lock_order_v1(p_environment, v_order_id);
  end if;
  -- R2 : rapprochement par la session quand la référence manque.
  if o.id is null then
    select c.id into v_order_id from public.commerce_orders c
     where c.environment = p_environment and c.checkout_session_id = v_session;
    if v_order_id is not null then
      o := public.commerce_lock_order_v1(p_environment, v_order_id);
    end if;
  end if;
  if o.id is null then
    -- R2 : orphelin. Preuve conservée, montant et devise réels, aucun droit.
    if v_status = 'complete' and v_pay = 'paid' then
      pay := public.commerce_record_payment_v1(p_environment, v_pi, v_session, null, 'orphan', v_amount, v_currency, v_provider_paid);
      if pay.role = 'orphan' then
        perform public.commerce_open_incident_v2(p_environment, 'orphan_session', v_pi, null, null, v_session, pay.id);
      end if;
    end if;
    return '{"outcome":"unknown_order"}';
  end if;

  -- R1 : une autre session payée pour cette commande = encaissement
  -- excédentaire, rattaché, jamais de droit ; incident visant CE paiement.
  if o.checkout_session_id is not null and o.checkout_session_id <> v_session then
    if v_status = 'complete' and v_pay = 'paid' then
      pay := public.commerce_record_payment_v1(p_environment, v_pi, v_session, o.id, 'excess', v_amount, v_currency, v_provider_paid);
      perform public.commerce_recompute_payment_v1(pay.id, v_cause);
      perform public.commerce_open_incident_v2(p_environment, 'excess_payment', v_pi, o.id, o.memorial_id, v_session, pay.id);
    else
      perform public.commerce_open_incident_v1(p_environment, 'session_conflict', v_session, o.id, o.memorial_id, v_session);
    end if;
    return jsonb_build_object('outcome', 'session_conflict', 'payment_state', o.payment_state, 'grant_state', o.grant_state);
  end if;
  if o.payment_intent_id is not null and v_pay = 'paid' and v_pi is distinct from o.payment_intent_id then
    raise exception 'commerce order payment intent mismatch' using errcode = '22023';
  end if;

  v_target := case
    when v_status = 'expired' then 'expired'
    when (p_session->>'async_payment_failed')::boolean then 'failed'
    when v_status = 'complete' and v_pay = 'paid' then 'paid'
    when v_status = 'complete' and v_pay = 'no_payment_required' then 'no_charge'
    when v_status = 'complete' and v_pay = 'unpaid' then 'processing'
    else 'open' end;
  v_from := o.payment_state;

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
  if v_target in ('open', 'processing') and v_from not in ('open', 'processing')
     and exists (select 1 from public.commerce_orders c
                  where c.environment = p_environment and c.memorial_id = o.memorial_id and c.id <> o.id
                    and c.payment_state in ('creating', 'unknown', 'open', 'processing')) then
    perform public.commerce_open_incident_v1(p_environment, 'session_conflict', v_session, o.id, o.memorial_id, v_session);
    v_target := v_from;
  end if;

  update public.commerce_orders
     set checkout_session_id = coalesce(checkout_session_id, v_session),
         payment_intent_id = coalesce(payment_intent_id, case when v_target = 'paid' then v_pi end),
         paid_at = case when v_target = 'paid' then coalesce(paid_at, v_now) else paid_at end,
         provider_paid_at = case when v_target = 'paid' then coalesce(provider_paid_at, v_provider_paid) else provider_paid_at end,
         payment_event_received_at = case when v_target = 'paid' then coalesce(payment_event_received_at, v_received)
                                          else payment_event_received_at end,
         checkout_url = case when v_target in ('open') then checkout_url else null end,
         last_synced_at = v_now
   where id = o.id;

  -- I8 / R1 : l'encaissement est inscrit (ou un orphelin rattaché) avant
  -- toute décision, y compris sur un rejeu.
  if v_target = 'paid' and v_status = 'complete' and v_pay = 'paid' then
    pay := public.commerce_record_payment_v1(p_environment, v_pi, v_session, o.id, 'primary', v_amount, v_currency, v_provider_paid);
    perform public.commerce_recompute_payment_v1(pay.id, v_cause);
  end if;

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
    perform public.commerce_set_order_states_v1(o.id, v_target, 'pending', v_kind, v_cause, null);
    if v_kind = 'correction' then
      perform public.commerce_open_incident_v1(p_environment, 'late_payment_correction', o.id::text, o.id, o.memorial_id, v_session);
    end if;
  end if;

  v_verified := p_session->>'mode' = 'payment'
    and p_session->>'metadata_order_id' is not distinct from o.id::text
    and p_session->>'metadata_memorial_id' is not distinct from o.memorial_id::text
    and p_session->>'metadata_environment' is not distinct from p_environment
    and v_currency is not distinct from o.currency
    and (p_session->>'line_count')::integer = 1
    and p_session->>'price_id' is not distinct from o.price_ref
    and p_session->>'product_id' is not distinct from o.product_ref
    and (p_session->>'quantity')::integer is not distinct from 1
    and (p_session->>'amount_subtotal')::integer is not distinct from o.unit_amount_cents
    and (p_session->>'amount_tax')::integer is not distinct from 0
    and (p_session->>'amount_discount') is not null
    and v_amount is not distinct from
        (p_session->>'amount_subtotal')::integer - (p_session->>'amount_discount')::integer
    -- R5 : une date fournisseur incohérente n'est pas une preuve.
    and (v_provider_paid is null
         or v_provider_paid between o.create_started_at - interval '5 minutes' and v_now + interval '5 minutes');
  v_verified := coalesce(v_verified, false);

  -- F + R5 : promotion évaluée à la date du paiement selon Stripe. Sans
  -- cette date, l'autorisation doit couvrir TOUT l'intervalle possible du
  -- paiement (création de la commande -> traitement) ; sinon arbitrage.
  if coalesce((p_session->>'amount_discount')::integer, 0) > 0
     or (p_session->>'discount_count')::integer > 0 then
    select * into p from public.commerce_authorized_promotions a
     where a.environment = p_environment and a.promotion_code_id = p_session->>'promotion_code_id';
    v_cap := least(s.discount_cap_basis_points, coalesce(p.max_discount_basis_points, 0));
    v_discount_ok := p.id is not null
      and p.coupon_id is not distinct from p_session->>'coupon_id'
      and (p_session->>'discount_count')::integer = 1
      and coalesce(v_amount, 0) > 0
      and (p_session->>'amount_discount')::integer
          <= floor(coalesce((p_session->>'amount_subtotal')::integer, 0)::numeric * v_cap / 10000)
      and case when v_provider_paid is not null then
                 p.valid_from <= v_provider_paid
                 and (p.valid_until is null or v_provider_paid < p.valid_until)
                 and (p.revoked_at is null or v_provider_paid < p.revoked_at)
               else
                 p.valid_from <= o.create_started_at
                 and (p.valid_until is null or v_now < p.valid_until)
                 and p.revoked_at is null
          end;
    v_discount_ok := coalesce(v_discount_ok, false);
  end if;

  update public.commerce_orders
     set amount_subtotal = coalesce(amount_subtotal, (p_session->>'amount_subtotal')::integer),
         amount_discount = coalesce(amount_discount, (p_session->>'amount_discount')::integer),
         amount_tax = coalesce(amount_tax, (p_session->>'amount_tax')::integer),
         amount_total = coalesce(amount_total, v_amount),
         attribution_frozen_at = coalesce(attribution_frozen_at, v_now),
         promotion_code_id = case when attribution_frozen_at is null then p_session->>'promotion_code_id' else promotion_code_id end,
         promotion_code_text = case when attribution_frozen_at is null then p_session->>'promotion_code_text' else promotion_code_text end,
         coupon_id = case when attribution_frozen_at is null then p_session->>'coupon_id' else coupon_id end,
         discount_authorized = case when attribution_frozen_at is null
                                    then (case when coalesce((p_session->>'amount_discount')::integer, 0) > 0 then v_discount_ok end)
                                    else discount_authorized end
   where id = o.id;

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
-- 7. Décision sur une commande suspendue (R3, R4)
-- ---------------------------------------------------------------------
-- 'grant' : jamais sur une commande sans paiement (R4) ; jamais sur un
-- encaissement remboursé, contesté, insuffisant ou dans une autre devise
-- (R3) : la commande RESTE suspendue, la tentative est tracée.
create or replace function public.decide_held_commerce_order_v1(
  p_environment text, p_order_id uuid, p_decision text, p_actor uuid, p_reason_code text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  v_grant text;
  v_blocked text;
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
    if not exists (select 1 from public.memorials m
                    where m.id = o.memorial_id and (m.permanently_deleted_at is not null or m.status = 'archived')) then
      v_blocked := public.commerce_payment_incompatibility_v1(o.id);
    end if;
    if v_blocked is not null then
      insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
      values (p_actor, 'commerce.held_grant_blocked', 'commerce_order', o.id,
              jsonb_build_object('reason', v_blocked, 'reason_code', p_reason_code, 'environment', p_environment));
      return jsonb_build_object('outcome', 'still_held', 'reason', v_blocked, 'grant_state', 'held');
    end if;
    v_grant := public.commerce_decide_grant_v1(o.id, true, 'upgrade_refused', 'decision', 'decide_held', p_actor);
    if v_grant = 'held' then
      raise exception 'held order could not be granted' using errcode = 'HC409';
    end if;
    update public.commerce_incidents
       set state = 'resolved', decision = case when v_grant = 'granted' then 'granted_after_review' else 'superseded_' || v_grant end,
           decided_by = p_actor, decided_at = v_now, updated_at = v_now
     where order_id = o.id and state in ('open', 'awaiting_po') and payment_id is null
       and incident_type in ('payment_mismatch', 'unauthorized_discount', 'no_payment_required', 'upgrade_refused',
                             'financial_incompatibility');
  else
    perform public.commerce_set_order_states_v1(o.id, o.payment_state, 'refused_mismatch', 'decision', 'decide_held', p_actor);
    v_grant := 'refused_mismatch';
    if o.amount_collected > 0 then
      update public.commerce_incidents
         set state = 'awaiting_po', recommended_action = 'refund_full_payment', updated_at = v_now
       where order_id = o.id and state in ('open', 'awaiting_po') and payment_id is null
         and incident_type in ('payment_mismatch', 'unauthorized_discount', 'no_payment_required', 'upgrade_refused',
                               'financial_incompatibility');
    else
      update public.commerce_incidents
         set state = 'resolved', decision = 'refused_nothing_collected', decided_by = p_actor, decided_at = v_now, updated_at = v_now
       where order_id = o.id and state in ('open', 'awaiting_po') and payment_id is null
         and incident_type in ('payment_mismatch', 'unauthorized_discount', 'no_payment_required', 'upgrade_refused',
                               'financial_incompatibility');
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
-- 8. Remboursements et contestations rattachés à l'ENCAISSEMENT (R1, R2)
-- ---------------------------------------------------------------------
create or replace function public.commerce_record_financial_object_v1(
  p_environment text, p_kind text, p_payload jsonb, p_observed_at timestamptz, p_funds_movement text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  pay public.commerce_payments%rowtype;
  f public.commerce_financial_objects%rowtype;
  v_payment uuid;
  v_order uuid;
  v_object text := p_payload->>'object_id';
  v_status text := p_payload->>'status';
  v_amount integer := (p_payload->>'amount')::integer;
  v_currency text := p_payload->>'currency';
  v_state text;
  v_cause text;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_observed_at is null or coalesce(v_currency, '') !~ '^[a-z]{3}$' or v_amount <= 0
     or p_payload->>'payment_intent_id' !~ '^pi_[A-Za-z0-9]+$'
     or (p_funds_movement is not null and (p_kind <> 'dispute' or p_funds_movement not in ('withdrawn', 'reinstated'))) then
    raise exception 'invalid commerce financial object' using errcode = '22023';
  end if;
  select x.id, x.order_id into v_payment, v_order from public.commerce_payments x
   where x.environment = p_environment and x.payment_intent_id = p_payload->>'payment_intent_id';
  if v_payment is null then
    return '{"outcome":"deferred","reason":"payment_unknown"}';
  end if;
  -- I1 : hommage puis commande (si rattaché), puis encaissement.
  if v_order is not null then
    o := public.commerce_lock_order_v1(p_environment, v_order);
  end if;
  select * into pay from public.commerce_payments x where x.id = v_payment for update;
  if pay.order_id is distinct from v_order then
    -- Rattaché entre la lecture et le verrou : on reprend plus tard plutôt
    -- que d'inverser l'ordre des verrous.
    return '{"outcome":"deferred","reason":"payment_reconciling"}';
  end if;
  v_cause := p_kind || ':' || v_object;

  select * into f from public.commerce_financial_objects x
   where x.environment = p_environment and x.stripe_object_id = v_object for update;
  if found and f.payment_id <> pay.id then
    raise exception 'commerce financial object belongs to another payment' using errcode = '22023';
  end if;
  if not found then
    insert into public.commerce_financial_objects
      (environment, order_id, payment_id, object_kind, stripe_object_id, amount_cents, currency, status,
       funds_withdrawn, funds_reinstated, observed_at)
    values (p_environment, pay.order_id, pay.id, p_kind, v_object, v_amount, v_currency, v_status,
            coalesce(p_funds_movement = 'withdrawn', false), coalesce(p_funds_movement = 'reinstated', false), p_observed_at)
    returning * into f;
  else
    update public.commerce_financial_objects
       set status = case when p_observed_at >= f.observed_at then v_status else status end,
           amount_cents = case when p_observed_at >= f.observed_at then v_amount else amount_cents end,
           observed_at = greatest(observed_at, p_observed_at),
           funds_withdrawn = funds_withdrawn or coalesce(p_funds_movement = 'withdrawn', false),
           funds_reinstated = funds_reinstated or coalesce(p_funds_movement = 'reinstated', false),
           order_id = coalesce(order_id, pay.order_id),
           updated_at = now()
     where id = f.id
    returning * into f;
  end if;

  insert into public.commerce_ledger_entries
    (environment, order_id, payment_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
  values (p_environment, pay.order_id, pay.id, p_kind, v_object, v_status, v_amount, v_currency)
  on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
  if p_funds_movement is not null then
    insert into public.commerce_ledger_entries
      (environment, order_id, payment_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
    values (p_environment, pay.order_id, pay.id, 'dispute_funds_' || p_funds_movement, v_object, 'recorded', v_amount, v_currency)
    on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
  end if;

  v_state := public.commerce_recompute_payment_v1(pay.id, v_cause);
  select * into pay from public.commerce_payments x where x.id = pay.id;

  if p_kind = 'dispute' then
    perform public.commerce_open_incident_v2(p_environment, 'dispute_opened', v_object, pay.order_id, o.memorial_id, v_object, pay.id);
  elsif pay.role = 'primary' and o.grant_state = 'granted' then
    perform public.commerce_open_incident_v2(p_environment, 'refund_recorded', v_object, pay.order_id, o.memorial_id, v_object, pay.id);
  end if;
  if v_currency <> pay.currency or pay.amount_refunded + pay.amount_refund_pending > pay.amount_cents then
    perform public.commerce_open_incident_v2(p_environment, 'financial_mismatch', pay.id::text, pay.order_id, o.memorial_id, v_object, pay.id);
  end if;
  return jsonb_build_object('outcome', 'applied', 'financial_state', v_state, 'object_status', f.status, 'payment_role', pay.role);
end;
$$;
revoke all on function public.commerce_record_financial_object_v1(text, text, jsonb, timestamptz, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 9. Clôture d'un incident : vérification sur l'encaissement VISÉ (R1, R2)
-- ---------------------------------------------------------------------
-- Encaissement visé : celui de l'incident (excédentaire, orphelin...), sinon
-- l'achat de la commande. 'resolved' d'un incident à remboursement intégral
-- exige que CET encaissement soit intégralement remboursé, avec une
-- référence de remboursement réussi qui lui appartient. Un orphelin se clôt
-- rapproché (rattaché à sa commande) ou intégralement remboursé.
create or replace function public.resolve_commerce_incident_v1(
  p_environment text, p_incident_id uuid, p_resolution text, p_actor uuid, p_decision text,
  p_execution_ref text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  i public.commerce_incidents%rowtype;
  o public.commerce_orders%rowtype;
  pay public.commerce_payments%rowtype;
  v_now timestamptz;
  v_refund_ok boolean;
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
  if i.memorial_id is not null then
    perform 1 from public.memorials m where m.id = i.memorial_id for update;
  end if;
  if i.order_id is not null then
    select * into o from public.commerce_orders c where c.id = i.order_id for update;
  end if;
  if i.payment_id is not null then
    select * into pay from public.commerce_payments x where x.id = i.payment_id for update;
  elsif o.id is not null then
    select * into pay from public.commerce_payments x where x.order_id = o.id and x.role = 'primary' for update;
  end if;
  select * into i from public.commerce_incidents x where x.id = p_incident_id for update;
  v_now := clock_timestamp();
  if i.state in ('resolved', 'dismissed') then
    return jsonb_build_object('outcome', 'already_closed', 'state', i.state);
  end if;

  if p_resolution = 'awaiting_po' then
    update public.commerce_incidents set state = 'awaiting_po', updated_at = v_now where id = i.id;
  else
    -- Les incidents propres à une commande suspendue attendent la décision ;
    -- ceux d'un encaissement précis (excédentaire, orphelin) n'en dépendent pas.
    if i.payment_id is null and o.id is not null and o.grant_state = 'held' then
      return '{"outcome":"refused","reason":"decide_order_first"}';
    end if;
    v_refund_ok := pay.id is not null and pay.amount_cents > 0
      and pay.amount_refunded >= pay.amount_cents
      and exists (select 1 from public.commerce_financial_objects f
                   where f.payment_id = pay.id and f.object_kind = 'refund'
                     and f.stripe_object_id = p_execution_ref and f.status = 'succeeded');
    if p_resolution = 'resolved' and i.incident_type = 'orphan_session'
       and not (pay.role <> 'orphan' or v_refund_ok) then
      return '{"outcome":"refused","reason":"orphan_not_reconciled_nor_refunded"}';
    end if;
    if p_resolution = 'resolved' and i.recommended_action = 'refund_full_payment'
       and pay.id is not null and pay.amount_cents > 0 and not v_refund_ok then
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

-- Lecture d'administration : encaissements compris.
create or replace function public.read_commerce_order_admin_v1(p_environment text, p_order_id uuid)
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
    'payments', coalesce((select jsonb_agg(jsonb_build_object('payment_intent', p.payment_intent_id, 'role', p.role,
                       'amount', p.amount_cents, 'currency', p.currency, 'financial_state', p.financial_state,
                       'refunded', p.amount_refunded, 'reconciled_at', p.reconciled_at) order by p.recorded_at)
                     from public.commerce_payments p where p.order_id = o.id), '[]'),
    'transitions', coalesce((select jsonb_agg(jsonb_build_object('axis', t.axis, 'from', t.from_state, 'to', t.to_state,
                       'kind', t.kind, 'cause', t.cause, 'at', t.created_at) order by t.id)
                     from public.commerce_order_transitions t where t.order_id = o.id), '[]'),
    'ledger', coalesce((select jsonb_agg(jsonb_build_object('type', l.entry_type, 'object', l.stripe_object_id,
                       'status', l.object_status, 'amount', l.amount_cents, 'currency', l.currency, 'at', l.recorded_at) order by l.id)
                     from public.commerce_ledger_entries l
                    where l.order_id = o.id or l.payment_id in (select p.id from public.commerce_payments p where p.order_id = o.id)), '[]'));
end;
$$;
revoke all on function public.read_commerce_order_admin_v1(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_order_admin_v1(text, uuid) to service_role;

commit;
