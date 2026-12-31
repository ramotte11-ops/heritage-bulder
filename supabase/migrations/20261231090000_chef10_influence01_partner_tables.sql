-- Chef 10 — INFLUENCE-01 (1/2) : programme de partenariats, tables.
--
-- Ce que ces tables NE font PAS :
--  * aucun second moteur commercial : une vente reste une commande de
--    commerce_orders, une remise reste une ligne de
--    commerce_authorized_promotions, un remboursement reste un objet de
--    commerce_financial_objects. Rien de cela n'est recopié comme source ;
--  * aucun droit Premium : aucune table de droits, aucun journal S2 n'est lu,
--    écrit ou étendu ici ;
--  * aucune donnée familiale : ni adresse, ni nom, ni hommage dans une vente
--    partenaire. Seul lien : la commande (partner_sales.order_id), jamais
--    rendue à un partenaire ;
--  * aucune coordonnée bancaire.
--
-- Source de vérité de l'attribution : le code promotionnel RÉELLEMENT
-- appliqué au paiement, relu chez Stripe et figé sur la commande
-- (commerce_orders.promotion_code_id). Chaque version de conditions possède
-- SON code promotionnel Stripe : une vente désigne donc toujours les
-- conditions en vigueur au moment où la remise a été appliquée. Un changement
-- ultérieur crée une nouvelle version et ne touche jamais une vente passée.
--
-- Écriture : uniquement par les fonctions de 20261231100000. RLS active et
-- aucun privilège pour anon, authenticated, service_role.

begin;

-- ---------------------------------------------------------------------
-- 1. Réglages (une ligne)
-- ---------------------------------------------------------------------
create table public.partner_settings (
  singleton boolean primary key default true check (singleton),
  -- Valeurs PROPOSÉES à la création d'un partenaire ; chaque partenaire garde les siennes.
  default_discount_basis_points integer not null default 1000 check (default_discount_basis_points between 1 and 9995),
  default_commission_basis_points integer not null default 2000 check (default_commission_basis_points between 1 and 10000),
  -- INF-A02 : validation automatique N jours après l'encaissement confirmé, si rien ne bloque. NULL : manuelle.
  validation_delay_days integer default 30 check (validation_delay_days between 0 and 365),
  -- INF-A03 : solde net à partir duquel un versement est enregistrable. Sans objet en fin de partenariat.
  payout_threshold_cents integer not null default 5000 check (payout_threshold_cents between 0 and 100000),
  -- INF-A01 : régime ENVISAGÉ (0 = franchise en base). Il prépare la saisie ; il n'autorise ni ne calcule rien.
  planned_vat_basis_points integer not null default 0 check (planned_vat_basis_points between 0 and 3000),
  -- Durée pendant laquelle un code retenu pour un hommage est reproposé à la famille.
  referral_days integer not null default 90 check (referral_days between 1 and 365),
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into public.partner_settings default values;

-- ---------------------------------------------------------------------
-- 2. Régimes de TVA confirmés (ajout seul)
-- ---------------------------------------------------------------------
-- Les paiements HERITAGE ne portent pas de taxe ventilée par Stripe
-- (amount_tax = 0) : le hors taxes ne peut pas être « observé ». Une ligne
-- n'existe qu'après CONFIRMATION fiscale, avec sa date et son origine ; sans
-- elle, aucun partenaire ne peut être activé. Jamais rétroactif.
-- 0 : franchise en base. Une taxe réellement observée sur la commande
-- l'emporte toujours sur ce régime.
create table public.partner_vat_regimes (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  rate_basis_points integer not null check (rate_basis_points between 0 and 3000),
  effective_from timestamptz not null,
  -- Qui l'a confirmé (expert-comptable, service des impôts, courrier...) et quand.
  evidence text not null check (length(evidence) between 3 and 300),
  confirmed_on date not null,
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default now(),
  constraint partner_vat_regimes_unique unique (environment, effective_from)
);

-- ---------------------------------------------------------------------
-- 3. Partenaires
-- ---------------------------------------------------------------------
create table public.partners (
  id uuid primary key default gen_random_uuid(),
  display_name text not null check (display_name = btrim(display_name) and length(display_name) between 1 and 80),
  contact_email text not null check (contact_email = lower(contact_email) and length(contact_email) <= 254
                                     and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  -- INF-A04 : professionnels déclarés seulement. Trois informations, aucune pièce, aucune coordonnée bancaire.
  legal_name text check (length(legal_name) between 1 and 160),
  established_in_france boolean not null default true,
  business_id text check (length(business_id) between 1 and 40),
  billing_address text check (length(billing_address) between 1 and 400),
  profile_url text check (profile_url ~ '^https://[^[:space:]]{3,300}$'),
  internal_note text check (length(internal_note) between 1 and 1000),
  -- Vérification faite À LA MAIN par la fondatrice, préalable à toute activation.
  business_verified_at timestamptz,
  business_verified_by uuid,
  business_evidence text check (length(business_evidence) between 3 and 300),
  status text not null default 'draft' check (status in ('draft', 'active', 'suspended', 'closed')),
  -- Conditions des PROCHAINES ventes, appliquées seulement à l'activation.
  planned_code text not null check (planned_code ~ '^[A-Z0-9][A-Z0-9-]{1,22}[A-Z0-9]$'),
  planned_discount_basis_points integer not null check (planned_discount_basis_points between 1 and 9995),
  planned_commission_basis_points integer not null check (planned_commission_basis_points between 1 and 10000),
  -- Compte de l'espace partenaire, lié par une invitation acceptée. Jamais choisi par le navigateur.
  auth_user_id uuid unique,
  access_linked_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now(),
  constraint partners_access_pair check ((auth_user_id is null) = (access_linked_at is null)),
  constraint partners_siret check (not established_in_france or business_id ~ '^[0-9]{14}$'),
  constraint partners_business_verification check (
    (business_verified_at is null) = (business_verified_by is null) and (business_verified_at is null) = (business_evidence is null)
    and (business_verified_at is null or (legal_name is not null and business_id is not null and billing_address is not null)))
);
create unique index partners_contact_email_open on public.partners (contact_email) where status <> 'closed';

-- ---------------------------------------------------------------------
-- 4. Versions de conditions (historisées, jamais modifiées)
-- ---------------------------------------------------------------------
create table public.partner_terms (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  partner_id uuid not null references public.partners(id) on delete restrict,
  version integer not null check (version >= 1),
  code_text text not null check (code_text ~ '^[A-Z0-9][A-Z0-9-]{1,22}[A-Z0-9]$'),
  discount_basis_points integer not null check (discount_basis_points between 1 and 9995),
  commission_basis_points integer not null check (commission_basis_points between 1 and 10000),
  -- preparing : enregistrée, codes Stripe en cours de création (reprenable).
  -- active : proposée aux familles.  retired : remplacée, suspendue ou fermée.
  -- abandoned : jamais activée.
  state text not null default 'preparing' check (state in ('preparing', 'active', 'retired', 'abandoned')),
  coupon_id text not null check (coupon_id ~ '^hhp-[0-9a-f]{32}$'),
  promotion_code_id text check (promotion_code_id ~ '^promo_[A-Za-z0-9]+$'),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  activated_at timestamptz,
  retired_at timestamptz,
  -- Preuve que le code promotionnel est désactivé chez Stripe (relecture).
  promotion_deactivated_at timestamptz,
  constraint partner_terms_version_unique unique (environment, partner_id, version),
  constraint partner_terms_coupon_unique unique (environment, coupon_id),
  constraint partner_terms_promotion_unique unique (environment, promotion_code_id),
  constraint partner_terms_state_dates check (
    (state in ('active', 'retired')) = (activated_at is not null)
    and (state = 'retired') = (retired_at is not null)
    and (state <> 'active' or promotion_code_id is not null)
    and (state <> 'active' or promotion_deactivated_at is null))
);
create unique index partner_terms_one_active on public.partner_terms (environment, partner_id) where state = 'active';
create unique index partner_terms_one_preparing on public.partner_terms (environment, partner_id) where state = 'preparing';
-- Un code désigne au plus un partenaire actif (l'unicité entre partenaires, préparations comprises, est vérifiée sous verrou).
create unique index partner_terms_live_code on public.partner_terms (environment, code_text) where state = 'active';
create index partner_terms_partner on public.partner_terms (partner_id, version);

-- ---------------------------------------------------------------------
-- 5. Invitations (jeton haché, usage unique, durée bornée)
-- ---------------------------------------------------------------------
create table public.partner_invitations (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references public.partners(id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  constraint partner_invitations_window check (expires_at > created_at and expires_at <= created_at + interval '30 days'),
  constraint partner_invitations_outcome check (accepted_at is null or revoked_at is null)
);
create unique index partner_invitations_one_open on public.partner_invitations (partner_id)
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------
-- 6. Code retenu pour un hommage (reprise de l'atelier, autre appareil)
-- ---------------------------------------------------------------------
-- Rien d'autre que le code, son origine et son échéance : ni date de clic, ni
-- adresse, ni appareil. Jamais montré au partenaire. Ce n'est PAS une vente.
create table public.partner_referrals (
  memorial_id uuid primary key references public.memorials(id) on delete cascade,
  code_text text not null check (code_text ~ '^[A-Z0-9][A-Z0-9-]{1,22}[A-Z0-9]$'),
  -- link : lien accepté par la famille.  code : code saisi et confirmé (l'emporte).
  source text not null check (source in ('link', 'code')),
  confirmed_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint partner_referrals_window check (expires_at > confirmed_at)
);
create index partner_referrals_expiry on public.partner_referrals (expires_at);

-- ---------------------------------------------------------------------
-- 7. Ventes attribuées : une par commande, au plus
-- ---------------------------------------------------------------------
create table public.partner_sales (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  order_id uuid not null unique references public.commerce_orders(id) on delete restrict,
  partner_id uuid not null references public.partners(id) on delete restrict,
  terms_id uuid not null references public.partner_terms(id) on delete restrict,
  -- Référence montrée au partenaire : empreinte de l'identifiant (aléatoire)
  -- de commande. Stable après une reconstruction, sans rien révéler.
  reference text not null unique check (reference ~ '^HH-[0-9A-F]{10}$'),
  sold_at timestamptz not null,
  -- Instantané des conditions et de la fiscalité, figé à la première inscription.
  discount_basis_points integer not null,
  commission_basis_points integer not null,
  vat_source text not null check (vat_source in ('observed', 'declared')),
  vat_basis_points integer check (vat_basis_points between 0 and 10000),
  vat_regime_id uuid references public.partner_vat_regimes(id) on delete restrict,
  list_cents integer not null check (list_cents >= 0),
  discount_cents integer not null check (discount_cents >= 0),
  collected_cents integer not null check (collected_cents >= 0),
  observed_tax_cents integer not null default 0 check (observed_tax_cents >= 0),
  -- Faits financiers courants, relus dans le moteur commercial.
  refunded_cents integer not null default 0 check (refunded_cents >= 0),
  dispute_lost_cents integer not null default 0 check (dispute_lost_cents >= 0),
  refund_pending_cents integer not null default 0 check (refund_pending_cents >= 0),
  disputed boolean not null default false,
  -- La famille acheteuse est le partenaire lui-même : signalé, jamais tranché seul.
  self_purchase boolean not null default false,
  -- Échéance de la validation automatique, figée avec la vente. NULL : décision manuelle.
  validates_at timestamptz,
  validated_at timestamptz,
  validated_by uuid,
  validation_kind text check (validation_kind in ('manual', 'delay')),
  validation_reason text check (length(validation_reason) between 3 and 300),
  -- Anomalies commerciales antérieures examinées par la fondatrice ; une anomalie plus récente bloque de nouveau.
  anomaly_reviewed_at timestamptz,
  rejected_at timestamptz,
  rejected_by uuid,
  reject_reason text check (length(reject_reason) between 3 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint partner_sales_vat check ((vat_source = 'declared') = (vat_basis_points is not null)
    and (vat_source = 'declared') = (vat_regime_id is not null)),
  constraint partner_sales_validation check (
    (validated_at is null) = (validation_kind is null)
    and (validation_kind is distinct from 'manual' or (validated_by is not null and validation_reason is not null))),
  constraint partner_sales_rejection check (
    (rejected_at is null) = (rejected_by is null) and (rejected_at is null) = (reject_reason is null))
);
create index partner_sales_partner on public.partner_sales (environment, partner_id, sold_at desc, id);

-- ---------------------------------------------------------------------
-- 8. Journal des commissions (ajout seul, montants signés)
-- ---------------------------------------------------------------------
-- INF-A05 : extinction d'un solde négatif, avec motif. La dette d'origine et
-- le versement restent au journal ; une écriture de sens contraire s'y ajoute.
--   waiver    : renonciation exceptionnelle de la fondatrice.
--   repayment : somme rendue par le partenaire (constatée, jamais prélevée).
create table public.partner_debt_settlements (
  id uuid primary key default gen_random_uuid(),
  environment text not null check (environment in ('test', 'live')),
  partner_id uuid not null references public.partners(id) on delete restrict,
  kind text not null check (kind in ('waiver', 'repayment')),
  amount_cents integer not null check (amount_cents > 0),
  reason text not null check (length(reason) between 3 and 300),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp()
);
create index partner_debt_settlements_partner on public.partner_debt_settlements (environment, partner_id, recorded_at desc);

create table public.partner_commission_entries (
  id bigint generated always as identity primary key,
  sale_id uuid not null references public.partner_sales(id) on delete restrict,
  partner_id uuid not null references public.partners(id) on delete restrict,
  -- commission et regularisation : ce que la vente rapporte.  waiver et repayment : extinction d'une dette.
  kind text not null check (kind in ('commission', 'regularisation', 'waiver', 'repayment')),
  amount_cents integer not null check (amount_cents <> 0),
  settlement_id uuid references public.partner_debt_settlements(id) on delete restrict,
  -- Preuve du calcul au moment de l'écriture.
  net_gross_cents integer not null check (net_gross_cents >= 0),
  net_excl_tax_cents integer not null check (net_excl_tax_cents >= 0),
  target_cents integer not null check (target_cents >= 0),
  cause text not null check (cause ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  created_at timestamptz not null default clock_timestamp(),
  constraint partner_commission_entries_first check (kind <> 'commission' or amount_cents = target_cents),
  constraint partner_commission_entries_settlement check (settlement_id is null or (kind in ('waiver', 'repayment') and amount_cents > 0))
);
create index partner_commission_entries_sale on public.partner_commission_entries (sale_id, id);
create unique index partner_commission_entries_one_commission on public.partner_commission_entries (sale_id) where kind = 'commission';

-- ---------------------------------------------------------------------
-- 9. Versements enregistrés (virements faits à la main par la fondatrice)
-- ---------------------------------------------------------------------
create table public.partner_payouts (
  -- Identifiant de la DEMANDE, fourni par l'écran : un double envoi retrouve le même versement.
  id uuid primary key,
  environment text not null check (environment in ('test', 'live')),
  partner_id uuid not null references public.partners(id) on delete restrict,
  amount_cents integer not null check (amount_cents > 0),
  paid_on date not null,
  reference text not null check (reference = btrim(reference) and length(reference) between 3 and 120),
  note text check (length(note) between 1 and 500),
  -- Virement ancien ressaisi depuis le relevé bancaire, après une restauration ou un oubli.
  recovered boolean not null default false,
  recorded_by uuid not null,
  recorded_at timestamptz not null default now(),
  -- Annulation d'une saisie : jamais une suppression.
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text check (length(cancel_reason) between 3 and 300),
  constraint partner_payouts_cancellation check (
    (cancelled_at is null) = (cancelled_by is null) and (cancelled_at is null) = (cancel_reason is null))
);
create unique index partner_payouts_reference on public.partner_payouts (environment, partner_id, lower(reference))
  where cancelled_at is null;
create index partner_payouts_partner on public.partner_payouts (environment, partner_id, paid_on desc);

create table public.partner_payout_items (
  payout_id uuid not null references public.partner_payouts(id) on delete restrict,
  entry_id bigint not null references public.partner_commission_entries(id) on delete restrict,
  released_at timestamptz,
  primary key (payout_id, entry_id)
);
-- Une écriture n'est réglée que par UN versement en vigueur : barrière ultime contre le double versement.
create unique index partner_payout_items_one_active on public.partner_payout_items (entry_id) where released_at is null;

-- Ouverture des versements après rapprochement. recovery_ref vient de la
-- garde de reprise Chef 11, HORS de cette base (identifiant d'incident et
-- projet) : une base restaurée ne contient pas l'attestation de la reprise en
-- cours, donc tout nouveau versement y est refusé. Fermé par défaut.
create table public.partner_payout_clearances (
  environment text not null check (environment in ('test', 'live')),
  recovery_ref text not null check (recovery_ref ~ '^[0-9a-f]{32}$'),
  evidence text not null check (length(evidence) between 3 and 300),
  cleared_by uuid not null,
  cleared_at timestamptz not null default clock_timestamp(),
  primary key (environment, recovery_ref)
);

-- ---------------------------------------------------------------------
-- 10. Commissions à recalculer (une erreur ne bloque jamais un paiement)
-- ---------------------------------------------------------------------
create table public.partner_sync_failures (
  order_id uuid primary key references public.commerce_orders(id) on delete restrict,
  error_code text not null check (error_code ~ '^[A-Za-z0-9_]{1,64}$'),
  attempts integer not null default 1,
  first_at timestamptz not null default clock_timestamp(),
  last_at timestamptz not null default clock_timestamp()
);

-- ---------------------------------------------------------------------
-- 11. RLS, privilèges, immuabilité
-- ---------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['partner_settings', 'partner_vat_regimes', 'partners', 'partner_terms', 'partner_invitations',
    'partner_referrals', 'partner_sales', 'partner_commission_entries', 'partner_payouts', 'partner_payout_items',
    'partner_sync_failures', 'partner_debt_settlements', 'partner_payout_clearances'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', t);
  end loop;
end;
$$;
revoke all on sequence public.partner_commission_entries_id_seq from public, anon, authenticated, service_role;

create function public.guard_partner_records_v1()
returns trigger language plpgsql set search_path = ''
as $$
declare
  v_old jsonb;
  v_new jsonb;
  v_mutable text[];
begin
  if tg_op <> 'UPDATE' then
    raise exception '% records are never deleted', tg_table_name using errcode = '23514';
  end if;
  v_old := to_jsonb(old);
  v_new := to_jsonb(new);
  v_mutable := case tg_table_name
    when 'partner_terms' then array['state', 'promotion_code_id', 'activated_at', 'retired_at', 'promotion_deactivated_at']
    when 'partner_sales' then array['refunded_cents', 'dispute_lost_cents', 'refund_pending_cents', 'disputed', 'self_purchase',
      'validated_at', 'validated_by', 'validation_kind', 'validation_reason', 'anomaly_reviewed_at', 'rejected_at', 'rejected_by', 'reject_reason', 'updated_at']
    when 'partner_payouts' then array['cancelled_at', 'cancelled_by', 'cancel_reason']
    when 'partner_payout_items' then array['released_at']
    else array[]::text[] end;
  if (v_old - v_mutable) is distinct from (v_new - v_mutable) then
    raise exception '% history is immutable', tg_table_name using errcode = '23514';
  end if;
  if tg_table_name = 'partner_terms' then
    if (old.promotion_code_id is not null and new.promotion_code_id is distinct from old.promotion_code_id)
       or (old.activated_at is not null and new.activated_at is distinct from old.activated_at)
       or (old.retired_at is not null and new.retired_at is distinct from old.retired_at)
       or (new.state <> old.state and (old.state, new.state) not in
            (('preparing', 'active'), ('preparing', 'abandoned'), ('active', 'retired'))) then
      raise exception 'partner terms are immutable' using errcode = '23514';
    end if;
  elsif tg_table_name = 'partner_payouts' then
    if old.cancelled_at is not null then
      raise exception 'a cancelled payout is final' using errcode = '23514';
    end if;
  elsif tg_table_name = 'partner_payout_items' then
    if old.released_at is not null then
      raise exception 'a released payout item is final' using errcode = '23514';
    end if;
  elsif tg_table_name = 'partner_sales' then
    if old.validated_at is not null and new.validated_at is distinct from old.validated_at then
      raise exception 'a validation is final' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_partner_records_v1() from public, anon, authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array['partner_terms', 'partner_sales', 'partner_payouts', 'partner_payout_items'] loop
    execute format('create trigger %I before update or delete on public.%I for each row execute function public.guard_partner_records_v1()', t || '_guard', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.guard_commerce_append_only_v1()', t || '_no_truncate', t);
  end loop;
  foreach t in array array['partner_commission_entries', 'partner_vat_regimes', 'partner_debt_settlements', 'partner_payout_clearances'] loop
    execute format('create trigger %I before update or delete on public.%I for each row execute function public.guard_commerce_append_only_v1()', t || '_append_only', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function public.guard_commerce_append_only_v1()', t || '_no_truncate', t);
  end loop;
end;
$$;

comment on table public.partner_terms is
  'INFLUENCE-01. Versions de conditions. Chacune a son coupon et son code promotionnel Stripe : le code appliqué au paiement désigne la version, sans rétroactivité.';
comment on table public.partner_commission_entries is
  'INFLUENCE-01. Journal signé des commissions, en ajout seul. La somme des écritures d''une vente est sa commission due ; une régularisation est une nouvelle ligne.';
comment on table public.partner_vat_regimes is
  'INFLUENCE-01. Régime de TVA dont la fondatrice a enregistré la confirmation fiscale : date, origine, jamais rétroactif. Vide : aucun partenaire ne peut être activé.';
comment on table public.partner_payout_clearances is
  'INFLUENCE-01. Attestation, par identifiant de reprise externe, que les versements bancaires réels ont été rapprochés. Sans elle, aucun nouveau versement.';

commit;
