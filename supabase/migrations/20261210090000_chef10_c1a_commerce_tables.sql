-- Chef 10 — 10-C.1-A (1/3) : fondations transactionnelles du commerce Stripe.
--
-- Tables seulement (aucune fonction d'écriture ici). Référence de conception :
-- RAPPORT-CONSOLIDATION-10C0-R1 (contrats A à F), corrigé par le courrier
-- d'ouverture 10-C.1-A (corrections A à H).
--
-- Principes :
--  * Trois axes d'état par commande : paiement, droits, finances (contrat D).
--  * Aucune donnée personnelle du fournisseur : ni adresse e-mail, ni nom,
--    ni contenu complet d'événement. Identifiants techniques et montants.
--  * Isolation stricte test / production (correction G) : chaque ligne porte
--    son environnement, toutes les unicités l'incluent, et la base elle-même
--    déclare UN environnement (commerce_settings) que chaque fonction exige.
--  * Aucune clé étrangère en cascade : les traces commerciales survivent à la
--    suppression définitive 11-C (la ligne memorials est la pierre tombale).
--  * RLS active, aucun droit à aucun rôle client NI à service_role : l'accès
--    passe exclusivement par les fonctions SECURITY DEFINER (3/3, 2/3).
--  * Journaux en ajout seul (transitions, écritures financières) : garde-fou
--    par déclencheur.
--  * Aucun identifiant Stripe réel n'est écrit ici.
--
-- Migration ADDITIVE : rien d'existant n'est modifié.

begin;

-- ---------------------------------------------------------------------
-- 0. Environnement de la base (correction G)
-- ---------------------------------------------------------------------
-- Ligne unique. ABSENTE après la migration : tant que la QG ne l'a pas
-- posée, toute fonction commerciale refuse (échec fermé). Une base ne
-- passe que dans un sens : 'test' -> 'live', jamais l'inverse.
create table public.commerce_settings (
  singleton boolean primary key default true check (singleton),
  environment text not null check (environment in ('test', 'live')),
  -- Garde-fou TECHNIQUE provisoire (B5, correction F) : ce n'est pas une
  -- politique commerciale. Une remise au-delà n'active jamais seule.
  discount_cap_basis_points integer not null default 5000
    check (discount_cap_basis_points between 0 and 10000),
  -- Durée de vie d'une session Checkout (A1) : 2 h proposées, plage Stripe
  -- 30 min à 24 h.
  checkout_session_ttl interval not null default interval '2 hours'
    check (checkout_session_ttl between interval '35 minutes' and interval '23 hours'),
  -- Correction C : Stripe conserve une clé d'idempotence AU MOINS 24 h.
  -- Le rejeu n'est permis que dans cette durée diminuée de la marge.
  idempotency_key_retention interval not null default interval '24 hours',
  idempotency_safety_margin interval not null default interval '4 hours',
  -- Stripe refuse une échéance à moins de 30 min de la création : un rejeu
  -- avec la MÊME échéance absolue n'a de sens qu'avant cette borne.
  stripe_min_expiry_lead interval not null default interval '35 minutes',
  -- Une commande 'creating' sans nouvelle depuis ce délai est abandonnée
  -- (processus interrompu) : elle devient 'unknown', jamais 'create_failed'.
  creating_stale_after interval not null default interval '2 minutes',
  -- Marge exigée autour de la fenêtre de création pour une preuve d'absence.
  absence_inventory_margin interval not null default interval '5 minutes',
  -- Réutilisation d'une session ouverte : il doit lui rester au moins ceci.
  reuse_min_remaining interval not null default interval '15 minutes',
  max_event_attempts integer not null default 12 check (max_event_attempts between 1 and 100),
  configured_at timestamptz not null default now(),
  constraint commerce_settings_idempotency_window
    check (idempotency_safety_margin > interval '0' and idempotency_safety_margin < idempotency_key_retention)
);
alter table public.commerce_settings enable row level security;
revoke all on table public.commerce_settings from public, anon, authenticated, service_role;
comment on table public.commerce_settings is
  '10-C.1-A. Environnement commercial DÉCLARÉ de cette base (test | live) et garde-fous techniques. Absent = commerce fermé. Sens unique test -> live. Écrit par la QG (rôle postgres) seulement.';

create function public.guard_commerce_settings_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'commerce environment cannot be removed' using errcode = '23514';
  end if;
  if old.environment = 'live' and new.environment <> 'live' then
    raise exception 'a live commerce database never returns to test' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_commerce_settings_v1() from public, anon, authenticated, service_role;
create trigger commerce_settings_guard
before update or delete on public.commerce_settings
for each row execute function public.guard_commerce_settings_v1();

-- ---------------------------------------------------------------------
-- 1. Promotions autorisées (correction F)
-- ---------------------------------------------------------------------
-- Une remise n'active automatiquement que si son code promotionnel figure
-- ici, pour cet environnement, actif à la date du paiement, et sous les deux
-- plafonds (le sien et le garde-fou technique). Tout le reste : droits
-- 'held' et vérification humaine. Aucun taux de commission ici (C.3).
create table public.commerce_authorized_promotions (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  promotion_code_id text not null check (promotion_code_id ~ '^promo_[A-Za-z0-9]+$'),
  coupon_id text not null check (coupon_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  code_text text not null check (code_text ~ '^[A-Za-z0-9_-]{1,64}$'),
  max_discount_basis_points integer not null check (max_discount_basis_points between 1 and 10000),
  valid_from timestamptz not null,
  valid_until timestamptz,
  authorized_by uuid not null,
  authorized_at timestamptz not null default now(),
  revoked_by uuid,
  revoked_at timestamptz,
  constraint commerce_authorized_promotions_window check (valid_until is null or valid_until > valid_from),
  constraint commerce_authorized_promotions_revocation check ((revoked_at is null) = (revoked_by is null)),
  constraint commerce_authorized_promotions_unique unique (environment, promotion_code_id)
);
alter table public.commerce_authorized_promotions enable row level security;
revoke all on table public.commerce_authorized_promotions from public, anon, authenticated, service_role;
comment on table public.commerce_authorized_promotions is
  '10-C.1-A (correction F). Codes promotionnels autorisés à une activation automatique. Hors liste, révoqué, hors période ou au-delà du plafond : droits held. Plafond technique provisoire, pas une politique commerciale.';

-- ---------------------------------------------------------------------
-- 2. Commandes
-- ---------------------------------------------------------------------
create table public.commerce_orders (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  memorial_id uuid not null references public.memorials(id) on delete restrict,
  owner_id uuid not null references public.owners(id) on delete restrict,

  -- Trois axes (D1).
  payment_state text not null default 'creating' check (payment_state in
    ('creating', 'unknown', 'open', 'processing', 'paid', 'no_charge',
     'failed', 'expired', 'create_failed')),
  grant_state text not null default 'pending' check (grant_state in
    ('pending', 'granted', 'held', 'refused_deleted', 'refused_duplicate',
     'refused_mismatch', 'not_applicable')),
  financial_state text not null default 'none' check (financial_state in
    ('none', 'collected', 'partially_refunded', 'refunded', 'disputed', 'dispute_lost')),

  -- Instantané tarifaire (A1, A2) : jamais modifié après la création.
  price_ref text not null check (price_ref ~ '^price_[A-Za-z0-9]+$'),
  product_ref text not null check (product_ref ~ '^prod_[A-Za-z0-9]+$'),
  price_version text not null check (price_version ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  unit_amount_cents integer not null check (unit_amount_cents > 0),
  currency text not null check (currency = 'eur'),
  tax_behavior text not null check (tax_behavior = 'inclusive'),

  -- Paramètres EXACTS de création (correction C) : figés à la création,
  -- seuls renvoyés lors d'un rejeu, avec la même clé d'idempotence.
  idempotency_key text not null,
  create_params jsonb not null check (jsonb_typeof(create_params) = 'object'),
  requested_expires_at timestamptz not null,
  replay_deadline timestamptz not null,
  create_started_at timestamptz not null,
  create_attempts integer not null default 1 check (create_attempts >= 1),
  last_create_attempt_at timestamptz not null,
  create_failure_code text check (create_failure_code ~ '^[a-z0-9_]{1,64}$'),
  absence_proof jsonb check (absence_proof is null or jsonb_typeof(absence_proof) = 'object'),

  -- Session Stripe.
  checkout_session_id text check (checkout_session_id ~ '^cs_(test|live)_[A-Za-z0-9]+$'),
  checkout_url text check (checkout_url ~ '^https://checkout\.stripe\.com/'),
  session_expires_at timestamptz,
  payment_intent_id text check (payment_intent_id ~ '^pi_[A-Za-z0-9]+$'),

  -- Montants relus (A5), en centimes.
  amount_subtotal integer check (amount_subtotal >= 0),
  amount_discount integer check (amount_discount >= 0),
  amount_tax integer check (amount_tax >= 0),
  amount_total integer check (amount_total >= 0),

  -- Résumé financier, recalculé depuis les objets financiers (D2).
  amount_collected integer not null default 0 check (amount_collected >= 0),
  amount_refunded integer not null default 0 check (amount_refunded >= 0),
  amount_refund_pending integer not null default 0 check (amount_refund_pending >= 0),

  -- Attribution commerciale figée au paiement (F1). Jamais réécrite.
  attribution_frozen_at timestamptz,
  promotion_code_id text check (promotion_code_id ~ '^promo_[A-Za-z0-9]+$'),
  promotion_code_text text check (promotion_code_text ~ '^[A-Za-z0-9_-]{1,64}$'),
  coupon_id text check (coupon_id ~ '^[A-Za-z0-9_-]{1,255}$'),
  discount_authorized boolean,
  partner_ref text check (partner_ref is null),

  -- Arbitrage 4 (rétractation) : emplacement réservé, texte à valider.
  withdrawal_waiver_accepted_at timestamptz,
  withdrawal_waiver_text_version text check (withdrawal_waiver_text_version ~ '^[A-Za-z0-9_.:-]{1,64}$'),

  -- Reprise (A7) : la revendication décale l'échéance, qui sert de bail.
  next_reconcile_at timestamptz not null default now(),
  reconcile_attempts integer not null default 0,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  granted_at timestamptz,
  last_synced_at timestamptz,

  constraint commerce_orders_idempotency_key_format
    check (idempotency_key = 'heritage-checkout:' || id::text),
  constraint commerce_orders_session_env
    check (checkout_session_id is null
           or (environment = 'test' and checkout_session_id like 'cs\_test\_%')
           or (environment = 'live' and checkout_session_id like 'cs\_live\_%')),
  constraint commerce_orders_open_has_session
    check (payment_state not in ('open', 'processing', 'paid', 'no_charge') or checkout_session_id is not null),
  constraint commerce_orders_paid_has_payment
    check (payment_state <> 'paid' or (payment_intent_id is not null and paid_at is not null)),
  constraint commerce_orders_granted_needs_settlement
    check (grant_state <> 'granted' or payment_state in ('paid', 'no_charge')),
  constraint commerce_orders_granted_at
    check ((grant_state = 'granted') = (granted_at is not null)),
  constraint commerce_orders_not_applicable
    check (grant_state <> 'not_applicable' or payment_state in ('failed', 'expired', 'create_failed')),
  constraint commerce_orders_unsettled_pending
    check (payment_state in ('paid', 'no_charge') or grant_state in ('pending', 'not_applicable')),
  constraint commerce_orders_replay_window
    check (replay_deadline <= requested_expires_at and replay_deadline >= create_started_at),
  constraint commerce_orders_waiver_pair
    check ((withdrawal_waiver_accepted_at is null) = (withdrawal_waiver_text_version is null)),
  constraint commerce_orders_idempotency_key_unique unique (idempotency_key),
  constraint commerce_orders_session_unique unique (environment, checkout_session_id),
  constraint commerce_orders_payment_intent_unique unique (environment, payment_intent_id)
);
alter table public.commerce_orders enable row level security;
revoke all on table public.commerce_orders from public, anon, authenticated, service_role;
comment on table public.commerce_orders is
  '10-C.1-A. Une tentative d''achat Stripe Direct. Trois axes (paiement, droits, finances). Survit à la suppression définitive (obligation comptable). Aucune donnée personnelle du fournisseur.';

-- I3 : au plus UNE tentative pré-paiement (création, résultat inconnu,
-- session ouverte, paiement différé) par hommage et par environnement.
-- Les commandes payées non résolues bloquent aussi, mais par la fonction de
-- création sous verrou : un paiement tardif sur une ancienne commande ne doit
-- jamais pouvoir être rejeté par un index (correction B).
create unique index commerce_orders_one_attempt_per_memorial
  on public.commerce_orders (environment, memorial_id)
  where payment_state in ('creating', 'unknown', 'open', 'processing');
-- I4 : au plus UNE commande 'granted' par hommage, tous environnements.
create unique index commerce_orders_one_grant_per_memorial
  on public.commerce_orders (memorial_id)
  where grant_state = 'granted';
create index commerce_orders_memorial on public.commerce_orders (memorial_id);
create index commerce_orders_reconcile on public.commerce_orders (environment, next_reconcile_at)
  where payment_state in ('creating', 'unknown', 'open', 'processing');

-- ---------------------------------------------------------------------
-- 3. Journal des transitions (ajout seul)
-- ---------------------------------------------------------------------
-- Toute transition d'axe, toute correction (paiement tardif, preuve
-- d'absence) et toute décision humaine y est inscrite.
create table public.commerce_order_transitions (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.commerce_orders(id) on delete restrict,
  axis text not null check (axis in ('payment', 'grant', 'financial')),
  from_state text not null,
  to_state text not null,
  kind text not null check (kind in ('normal', 'correction', 'absence_proven', 'decision')),
  cause text not null check (cause ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  actor_auth_user_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  constraint commerce_order_transitions_changes check (from_state <> to_state),
  constraint commerce_order_transitions_decision_actor check (kind <> 'decision' or actor_auth_user_id is not null)
);
alter table public.commerce_order_transitions enable row level security;
revoke all on table public.commerce_order_transitions from public, anon, authenticated, service_role;
create index commerce_order_transitions_order on public.commerce_order_transitions (order_id, id);

-- ---------------------------------------------------------------------
-- 4. Objets financiers et journal financier (correction E)
-- ---------------------------------------------------------------------
-- État COURANT de chaque remboursement et contestation : un même objet
-- Stripe évolue (en attente -> réussi -> échoué ; contestation ouverte ->
-- gagnée / perdue). La dernière relecture fait foi (observed_at croissant).
create table public.commerce_financial_objects (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  order_id uuid not null references public.commerce_orders(id) on delete restrict,
  object_kind text not null check (object_kind in ('refund', 'dispute')),
  stripe_object_id text not null check (stripe_object_id ~ '^(re|pyr|du)_[A-Za-z0-9]+$'),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null check (currency = 'eur'),
  status text not null,
  funds_withdrawn boolean not null default false,
  funds_reinstated boolean not null default false,
  observed_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint commerce_financial_objects_unique unique (environment, stripe_object_id),
  constraint commerce_financial_objects_status check (
    (object_kind = 'refund' and status in ('pending', 'requires_action', 'succeeded', 'failed', 'canceled'))
    or (object_kind = 'dispute' and status in ('warning_needs_response', 'warning_under_review',
        'warning_closed', 'needs_response', 'under_review', 'won', 'lost', 'prevented')))
);
alter table public.commerce_financial_objects enable row level security;
revoke all on table public.commerce_financial_objects from public, anon, authenticated, service_role;
create index commerce_financial_objects_order on public.commerce_financial_objects (order_id);

-- Journal en ajout seul : un mouvement par (objet Stripe, fait observé).
-- Idempotent pour les rejeux, mais chaque ÉVOLUTION légitime d'un même objet
-- (nouveau statut, fonds retirés, fonds restitués) y est une ligne nouvelle.
create table public.commerce_ledger_entries (
  id bigint generated always as identity primary key,
  environment text not null check (environment in ('test', 'live')),
  order_id uuid not null references public.commerce_orders(id) on delete restrict,
  entry_type text not null check (entry_type in
    ('payment', 'refund', 'dispute', 'dispute_funds_withdrawn', 'dispute_funds_reinstated', 'adjustment')),
  stripe_object_id text not null check (stripe_object_id ~ '^(pi|re|pyr|du)_[A-Za-z0-9]+$'),
  object_status text not null check (object_status ~ '^[a-z_]{1,32}$'),
  amount_cents integer not null check (amount_cents >= 0),
  currency text not null check (currency = 'eur'),
  recorded_at timestamptz not null default clock_timestamp(),
  constraint commerce_ledger_entries_unique unique (environment, stripe_object_id, entry_type, object_status)
);
alter table public.commerce_ledger_entries enable row level security;
revoke all on table public.commerce_ledger_entries from public, anon, authenticated, service_role;
create index commerce_ledger_entries_order on public.commerce_ledger_entries (order_id, id);

-- ---------------------------------------------------------------------
-- 5. Journal des événements Stripe (correction D)
-- ---------------------------------------------------------------------
-- Ce qu'il faut pour reprendre durablement (identifiant, type, objet visé,
-- date Stripe) et rien de plus : l'objet est toujours RELU chez Stripe.
create table public.stripe_webhook_events (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  event_id text not null check (event_id ~ '^evt_[A-Za-z0-9]+$'),
  event_type text not null check (event_type ~ '^[a-z_]+(\.[a-z_]+)+$'),
  object_type text check (object_type in ('checkout.session', 'charge', 'refund', 'dispute')),
  object_id text check (object_id ~ '^(cs_(test|live)_|ch_|py_|re_|pyr_|du_)[A-Za-z0-9]+$'),
  stripe_created_at timestamptz not null,
  -- received : inscrit, jamais revendiqué.   claimed : bail en cours.
  -- processed : traité DÉFINITIVEMENT (résultat ci-dessous).
  -- deferred : en attente d'un autre fait (commande encore inconnue...).
  -- retry : échec réessayable.   intervention : incident ouvert.
  state text not null default 'received' check (state in
    ('received', 'claimed', 'processed', 'deferred', 'retry', 'intervention')),
  outcome text check (outcome in ('applied', 'noop', 'ignored_type')),
  attempts integer not null default 0 check (attempts >= 0),
  claim_token uuid,
  lease_until timestamptz,
  next_attempt_at timestamptz not null default now(),
  last_error_code text check (last_error_code ~ '^[a-z0-9_]{1,64}$'),
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint stripe_webhook_events_unique unique (environment, event_id),
  constraint stripe_webhook_events_processed
    check ((state = 'processed') = (processed_at is not null and outcome is not null)),
  constraint stripe_webhook_events_claim
    check ((state = 'claimed') = (claim_token is not null and lease_until is not null)),
  constraint stripe_webhook_events_object
    check (outcome = 'ignored_type' or (object_type is not null and object_id is not null))
);
alter table public.stripe_webhook_events enable row level security;
revoke all on table public.stripe_webhook_events from public, anon, authenticated, service_role;
create index stripe_webhook_events_due on public.stripe_webhook_events (environment, next_attempt_at)
  where state in ('received', 'claimed', 'deferred', 'retry');
comment on table public.stripe_webhook_events is
  '10-C.1-A. Événements Stripe reçus : identifiants, type, objet visé, dates, état de traitement. Jamais le contenu de l''événement (l''objet est relu chez Stripe). Purge de conservation : C.4.';

-- ---------------------------------------------------------------------
-- 6. Incidents
-- ---------------------------------------------------------------------
create table public.commerce_incidents (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  incident_type text not null check (incident_type in (
    'deleted_memorial_payment', 'duplicate_payment', 'payment_mismatch', 'unauthorized_discount',
    'no_payment_required', 'upgrade_refused', 'late_payment_correction', 'session_conflict',
    'orphan_session', 'creation_unresolved', 'event_unprocessable', 'dispute_opened',
    'refund_recorded', 'financial_mismatch')),
  -- Clé d'idempotence de l'incident : commande, objet Stripe ou événement.
  subject_ref text not null check (subject_ref ~ '^[A-Za-z0-9_:-]{1,255}$'),
  order_id uuid references public.commerce_orders(id) on delete restrict,
  memorial_id uuid references public.memorials(id) on delete restrict,
  priority text not null check (priority in ('P1', 'P2', 'P3')),
  state text not null default 'open' check (state in ('open', 'awaiting_po', 'resolved', 'dismissed')),
  -- Correction A : un incident financier incompatible avec un nouvel achat
  -- bloque toute nouvelle tentative pour l'hommage tant qu'il n'est pas clos.
  blocks_new_checkout boolean not null,
  recommended_action text not null check (recommended_action in (
    'refund_full_payment', 'verify_payment', 'review_dispute', 'review_refund',
    'investigate', 'none')),
  stripe_ref text check (stripe_ref ~ '^[A-Za-z0-9_]{1,255}$'),
  decision text check (decision ~ '^[a-z0-9_]{1,64}$'),
  decided_by uuid,
  decided_at timestamptz,
  execution_ref text check (execution_ref ~ '^(re|pyr)_[A-Za-z0-9]+$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint commerce_incidents_unique unique (environment, incident_type, subject_ref),
  constraint commerce_incidents_closed
    check ((state in ('resolved', 'dismissed')) = (decided_at is not null and decided_by is not null and decision is not null))
);
alter table public.commerce_incidents enable row level security;
revoke all on table public.commerce_incidents from public, anon, authenticated, service_role;
create index commerce_incidents_open on public.commerce_incidents (environment, priority, created_at)
  where state in ('open', 'awaiting_po');
create index commerce_incidents_memorial_blocking on public.commerce_incidents (memorial_id)
  where blocks_new_checkout and state in ('open', 'awaiting_po');
comment on table public.commerce_incidents is
  '10-C.1-A. File d''incidents commerciaux. Aucune décision financière automatique : un remboursement recommandé n''est exécuté qu''après validation PO. Notes libres interdites (aucune colonne de texte libre).';

-- ---------------------------------------------------------------------
-- 7. Journaux en ajout seul
-- ---------------------------------------------------------------------
create function public.guard_commerce_append_only_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception '% is append-only', tg_table_name using errcode = '23514';
end;
$$;
revoke all on function public.guard_commerce_append_only_v1() from public, anon, authenticated, service_role;
create trigger commerce_ledger_entries_append_only
before update or delete on public.commerce_ledger_entries
for each row execute function public.guard_commerce_append_only_v1();
create trigger commerce_order_transitions_append_only
before update or delete on public.commerce_order_transitions
for each row execute function public.guard_commerce_append_only_v1();
-- TRUNCATE contourne les déclencheurs de ligne : refusé aussi.
create trigger commerce_ledger_entries_no_truncate
before truncate on public.commerce_ledger_entries
for each statement execute function public.guard_commerce_append_only_v1();
create trigger commerce_order_transitions_no_truncate
before truncate on public.commerce_order_transitions
for each statement execute function public.guard_commerce_append_only_v1();

-- L'instantané tarifaire, les paramètres de création, l'identité de la
-- commande et l'attribution figée ne changent jamais.
create function public.guard_commerce_order_immutables_v1()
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
  -- Un paiement encaissé ne redevient jamais autre chose (seule exception
  -- au sens unique : aucune). Un droit accordé ne se perd qu'en C.4.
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
create trigger commerce_orders_guard_immutables
before update or delete on public.commerce_orders
for each row execute function public.guard_commerce_order_immutables_v1();
create trigger commerce_orders_no_truncate
before truncate on public.commerce_orders
for each statement execute function public.guard_commerce_append_only_v1();

commit;
