-- Chef 10 — INFLUENCE-01 (2/2) : programme de partenariats, fonctions.
--
-- Migration ADDITIVE : aucune fonction commerciale, tarifaire, Premium ou S2
-- existante n'est redéfinie. Le raccordement se fait par :
--  * begin_checkout_order_v3 : enveloppe begin_checkout_order_v2 (inchangée)
--    et n'ajoute que le choix du code. La remise demandée est inscrite dans
--    les paramètres de création AVANT leur gel, par un déclencheur
--    d'insertion qui revérifie le code dans le registre ;
--  * deux déclencheurs APRÈS mise à jour (commande, objet financier) qui
--    recalculent la commission. Toute erreur y est absorbée et inscrite dans
--    partner_sync_failures : une commission ne peut ni bloquer, ni ralentir,
--    ni annuler un paiement ou une attribution Premium. Ils n'attendent
--    pas un rapprochement en cours (pg_try_advisory_xact_lock, lock_timeout).
--
-- Commission = CIBLE recalculée, jamais un cumul d'événements :
--   net encaissé TTC = encaissé - remboursements réussis - contestations perdues
--   base hors TVA    = selon la taxe observée, sinon le régime confirmé
--   cible            = arrondi(net HT x taux figé sur la vente) ; 0 si écartée
-- et seule la DIFFÉRENCE avec le journal est inscrite. Un webhook rejoué, un
-- rapprochement ou une restauration ne peuvent donc pas créer de doublon.
--
-- Validation : automatique après le délai réglé (30 jours), sauf blocage ; elle
-- ne déclenche JAMAIS un versement. Un versement est un virement déjà fait
-- par la fondatrice, enregistré à la main.
--
-- Ordre des verrous : hommage, commande, encaissement (moteur existant), puis
-- verrou consultatif de la vente ; ou partenaire (NO KEY UPDATE), puis verrou
-- consultatif. Le programme ne verrouille jamais une commande.

begin;

-- ---------------------------------------------------------------------
-- 0. Aides internes
-- ---------------------------------------------------------------------
create function public.partner_audit_v1(p_actor uuid, p_action text, p_partner uuid, p_context jsonb)
returns void language sql security definer set search_path = ''
as $$
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'partner.' || p_action, 'partner', p_partner, coalesce(p_context, '{}'::jsonb));
$$;
revoke all on function public.partner_audit_v1(uuid, text, uuid, jsonb) from public, anon, authenticated, service_role;

create function public.partner_require_actor_v1(p_actor uuid)
returns void language plpgsql immutable set search_path = ''
as $$
begin
  if p_actor is null then
    raise exception 'partner operation requires an administrator' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.partner_require_actor_v1(uuid) from public, anon, authenticated, service_role;

create function public.partner_normalize_code_v1(p_code text)
returns text language sql immutable set search_path = ''
as $$
  select case when upper(btrim(p_code)) ~ '^[A-Z0-9][A-Z0-9-]{1,22}[A-Z0-9]$' then upper(btrim(p_code)) end
$$;
revoke all on function public.partner_normalize_code_v1(text) from public, anon, authenticated, service_role;

-- Conditions actives d'un code : partenaire actif, version active, code
-- autorisé dans le registre EXISTANT à cet instant. Toute autre situation : rien.
create function public.partner_active_terms_v1(p_environment text, p_code text)
returns public.partner_terms language sql stable security definer set search_path = ''
as $$
  select t.* from public.partner_terms t
    join public.partners p on p.id = t.partner_id and p.status = 'active'
    join public.commerce_authorized_promotions a
      on a.environment = t.environment and a.promotion_code_id = t.promotion_code_id
     and a.revoked_at is null and a.valid_from <= clock_timestamp()
     and (a.valid_until is null or a.valid_until > clock_timestamp())
   where t.environment = p_environment and t.state = 'active'
     and t.code_text = public.partner_normalize_code_v1(p_code)
$$;
revoke all on function public.partner_active_terms_v1(text, text) from public, anon, authenticated, service_role;

create function public.partner_discount_cents_v1(p_amount integer, p_basis_points integer)
returns integer language sql immutable set search_path = ''
as $$ select round(p_amount::numeric * p_basis_points / 10000)::integer $$;
revoke all on function public.partner_discount_cents_v1(integer, integer) from public, anon, authenticated, service_role;

create function public.partner_code_taken_v1(p_environment text, p_code text, p_partner_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.partner_terms t
                  where t.environment = p_environment and t.code_text = p_code and t.state <> 'abandoned'
                    and t.partner_id is distinct from p_partner_id)
      or exists (select 1 from public.partners p
                  where p.planned_code = p_code and p.status <> 'closed' and p.id is distinct from p_partner_id)
      or exists (select 1 from public.commerce_authorized_promotions a
                  where a.environment = p_environment and upper(a.code_text) = p_code
                    and a.revoked_at is null and (a.valid_until is null or a.valid_until > now())
                    and not exists (select 1 from public.partner_terms t
                                     where t.environment = a.environment and t.promotion_code_id = a.promotion_code_id
                                       and t.partner_id is not distinct from p_partner_id))
$$;
revoke all on function public.partner_code_taken_v1(text, text, uuid) from public, anon, authenticated, service_role;

-- Fermé par défaut : sans identifiant de reprise, ou sans attestation pour celui-ci, aucun nouveau versement.
create function public.partner_payouts_open_v1(p_environment text, p_recovery_ref text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.partner_payout_clearances c where c.environment = p_environment and c.recovery_ref = p_recovery_ref)
$$;
revoke all on function public.partner_payouts_open_v1(text, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 1. Réglages et régime de TVA
-- ---------------------------------------------------------------------
-- p_recovery_ref : identifiant de reprise courant, fourni par le serveur (garde Chef 11).
create function public.read_partner_settings_v1(p_environment text, p_recovery_ref text default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
begin
  s := public.commerce_require_environment_v1(p_environment);
  return (select jsonb_build_object(
      'default_discount_basis_points', x.default_discount_basis_points,
      'default_commission_basis_points', x.default_commission_basis_points,
      'validation_delay_days', x.validation_delay_days,
      'payout_threshold_cents', x.payout_threshold_cents,
      'referral_days', x.referral_days,
      'planned_vat_basis_points', x.planned_vat_basis_points,
      'max_discount_basis_points', s.discount_cap_basis_points - 5,
      'payouts_open', public.partner_payouts_open_v1(p_environment, p_recovery_ref),
      'vat_regimes', coalesce((select jsonb_agg(jsonb_build_object('rate_basis_points', v.rate_basis_points,
           'effective_from', v.effective_from, 'confirmed_on', v.confirmed_on, 'evidence', v.evidence) order by v.effective_from desc)
           from public.partner_vat_regimes v where v.environment = p_environment), '[]'::jsonb))
    from public.partner_settings x);
end;
$$;

create function public.set_partner_settings_v1(p_environment text, p_actor uuid, p_settings jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  perform public.commerce_check_payload_v1(p_settings, '{"default_discount_basis_points":"integer",
    "default_commission_basis_points":"integer","validation_delay_days":"integer?","payout_threshold_cents":"integer","referral_days":"integer"}');
  update public.partner_settings set
    default_discount_basis_points = (p_settings->>'default_discount_basis_points')::integer,
    default_commission_basis_points = (p_settings->>'default_commission_basis_points')::integer,
    validation_delay_days = (p_settings->>'validation_delay_days')::integer,
    payout_threshold_cents = (p_settings->>'payout_threshold_cents')::integer,
    referral_days = (p_settings->>'referral_days')::integer,
    updated_by = p_actor, updated_at = now();
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'partner.settings_changed', 'partner_settings', p_actor, p_settings);
  return '{"outcome":"saved"}';
end;
$$;

-- INF-A01. Enregistre une confirmation fiscale OBTENUE : taux, date, origine.
-- Tant qu'aucune n'est enregistrée, prepare_partner_terms_v1 refuse toute
-- activation. Passer un jour à la TVA est une nouvelle confirmation, sans
-- développement : elle vaut pour les seules ventes suivantes.
create function public.confirm_partner_vat_regime_v1(p_environment text, p_actor uuid, p_rate integer, p_confirmed_on date, p_evidence text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if p_rate is null or p_rate not between 0 and 3000 or length(btrim(coalesce(p_evidence, ''))) not between 3 and 300
     or p_confirmed_on is null or p_confirmed_on > (clock_timestamp() at time zone 'Europe/Paris')::date or p_confirmed_on < date '2026-01-01' then
    raise exception 'invalid vat confirmation' using errcode = '22023';
  end if;
  -- Toujours à partir de maintenant : une vente passée garde son régime.
  insert into public.partner_vat_regimes (environment, rate_basis_points, effective_from, evidence, confirmed_on, confirmed_by)
  values (p_environment, p_rate, clock_timestamp(), btrim(p_evidence), p_confirmed_on, p_actor) returning id into v_id;
  update public.partner_settings set planned_vat_basis_points = p_rate, updated_by = p_actor, updated_at = now();
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'partner.vat_regime_confirmed', 'partner_vat_regime', v_id,
          jsonb_build_object('rate_basis_points', p_rate, 'confirmed_on', p_confirmed_on, 'environment', p_environment));
  return '{"outcome":"confirmed"}';
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Fiche partenaire
-- ---------------------------------------------------------------------
create function public.save_partner_v1(p_environment text, p_actor uuid, p_partner_id uuid, p_partner jsonb)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  p public.partners%rowtype;
  v_code text;
  v_email text;
  v_new boolean := false;
  v_changed text[];
  v_france boolean;
  v_business text;
  v_identity_lost boolean;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  perform public.commerce_check_payload_v1(p_partner, '{"display_name":"string","contact_email":"string","legal_name":"string?",
    "established_in_france":"boolean","business_id":"string?","billing_address":"string?","profile_url":"string?","internal_note":"string?",
    "code":"string","discount_basis_points":"integer","commission_basis_points":"integer"}');
  v_code := public.partner_normalize_code_v1(p_partner->>'code');
  v_email := lower(btrim(p_partner->>'contact_email'));
  v_france := (p_partner->>'established_in_france')::boolean;
  v_business := nullif(btrim(p_partner->>'business_id'), '');
  if v_france then
    v_business := regexp_replace(v_business, '[[:space:]]', '', 'g');
  end if;
  if v_code is null then
    return '{"outcome":"refused","reason":"code_invalid"}';
  end if;
  if v_france and v_business !~ '^[0-9]{14}$' then
    return '{"outcome":"refused","reason":"siret_invalid"}';
  end if;
  -- Deux enregistrements simultanés du même code : l'un attend l'autre.
  perform pg_advisory_xact_lock(hashtextextended('partner-code:' || v_code, 0));
  if public.partner_code_taken_v1(p_environment, v_code, p_partner_id) then
    return '{"outcome":"refused","reason":"code_taken"}';
  end if;
  if exists (select 1 from public.partners x where x.contact_email = v_email and x.status <> 'closed'
              and x.id is distinct from p_partner_id) then
    return '{"outcome":"refused","reason":"email_taken"}';
  end if;
  if p_partner_id is null then
    insert into public.partners (display_name, contact_email, legal_name, established_in_france, business_id, billing_address, profile_url,
      internal_note, planned_code, planned_discount_basis_points, planned_commission_basis_points, created_by)
    values (btrim(p_partner->>'display_name'), v_email, nullif(btrim(p_partner->>'legal_name'), ''),
      v_france, v_business, nullif(btrim(p_partner->>'billing_address'), ''),
      nullif(btrim(p_partner->>'profile_url'), ''), nullif(btrim(p_partner->>'internal_note'), ''),
      v_code, (p_partner->>'discount_basis_points')::integer, (p_partner->>'commission_basis_points')::integer, p_actor)
    returning * into p;
    perform public.partner_audit_v1(p_actor, 'created', p.id, jsonb_build_object('code', v_code,
      'discount_basis_points', p.planned_discount_basis_points, 'commission_basis_points', p.planned_commission_basis_points));
    return jsonb_build_object('outcome', 'saved', 'partner_id', p.id);
  end if;
  select * into p from public.partners where id = p_partner_id for no key update;
  if not found then
    return '{"outcome":"refused","reason":"unknown_partner"}';
  end if;
  if p.status = 'closed' then
    return '{"outcome":"refused","reason":"closed"}';
  end if;
  -- L'audit retient QUELS champs changent, jamais une coordonnée.
  v_changed := array_remove(array[
    case when p.display_name is distinct from btrim(p_partner->>'display_name') then 'display_name' end,
    case when p.contact_email is distinct from v_email then 'contact_email' end,
    case when p.legal_name is distinct from nullif(btrim(p_partner->>'legal_name'), '') then 'legal_name' end,
    case when (p.established_in_france, p.business_id) is distinct from (v_france, v_business) then 'business_id' end,
    case when p.billing_address is distinct from nullif(btrim(p_partner->>'billing_address'), '') then 'billing_address' end,
    case when p.profile_url is distinct from nullif(btrim(p_partner->>'profile_url'), '') then 'profile_url' end,
    case when p.internal_note is distinct from nullif(btrim(p_partner->>'internal_note'), '') then 'internal_note' end,
    case when (p.planned_code, p.planned_discount_basis_points, p.planned_commission_basis_points) is distinct from
      (v_code, (p_partner->>'discount_basis_points')::integer, (p_partner->>'commission_basis_points')::integer) then 'planned_terms' end
  ], null);
  -- Une identité professionnelle modifiée ou incomplète n'est plus une identité vérifiée.
  v_identity_lost := p.business_verified_at is not null
    and (v_changed && array['legal_name', 'business_id'] or nullif(btrim(p_partner->>'billing_address'), '') is null);
  update public.partners set display_name = btrim(p_partner->>'display_name'), contact_email = v_email,
    legal_name = nullif(btrim(p_partner->>'legal_name'), ''), established_in_france = v_france, business_id = v_business,
    business_verified_at = case when v_identity_lost then null else business_verified_at end,
    business_verified_by = case when v_identity_lost then null else business_verified_by end,
    business_evidence = case when v_identity_lost then null else business_evidence end,
    billing_address = nullif(btrim(p_partner->>'billing_address'), ''), profile_url = nullif(btrim(p_partner->>'profile_url'), ''),
    internal_note = nullif(btrim(p_partner->>'internal_note'), ''), planned_code = v_code,
    planned_discount_basis_points = (p_partner->>'discount_basis_points')::integer,
    planned_commission_basis_points = (p_partner->>'commission_basis_points')::integer, updated_at = now()
   where id = p.id;
  -- Une invitation part toujours vers l'adresse actuelle : l'ancienne n'est plus valable.
  if 'contact_email' = any(v_changed) then
    update public.partner_invitations set revoked_at = now()
     where partner_id = p.id and accepted_at is null and revoked_at is null;
  end if;
  if cardinality(v_changed) > 0 then
    perform public.partner_audit_v1(p_actor, 'updated', p.id, jsonb_build_object('fields', to_jsonb(v_changed)));
  end if;
  return jsonb_build_object('outcome', 'saved', 'partner_id', p.id, 'verification_lost', v_identity_lost);
end;
$$;

-- INF-A04. La fondatrice atteste avoir vérifié elle-même le statut
-- professionnel (registre public, justificatif vu). Ni pièce, ni service tiers.
create function public.verify_partner_business_v1(p_actor uuid, p_partner_id uuid, p_evidence text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  p public.partners%rowtype;
begin
  perform public.partner_require_actor_v1(p_actor);
  if length(btrim(coalesce(p_evidence, ''))) not between 3 and 300 then
    raise exception 'invalid business verification' using errcode = '22023';
  end if;
  select * into p from public.partners where id = p_partner_id for no key update;
  if not found then
    return '{"outcome":"refused","reason":"unknown_partner"}';
  end if;
  if p.legal_name is null or p.business_id is null or p.billing_address is null then
    return '{"outcome":"refused","reason":"business_incomplete"}';
  end if;
  update public.partners set business_verified_at = clock_timestamp(), business_verified_by = p_actor,
         business_evidence = btrim(p_evidence), updated_at = now() where id = p.id;
  perform public.partner_audit_v1(p_actor, 'business_verified', p.id, jsonb_build_object('established_in_france', p.established_in_france));
  return '{"outcome":"verified"}';
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Conditions : préparation, activation, retrait
-- ---------------------------------------------------------------------
-- L'application crée coupon et code promotionnel chez Stripe ENTRE
-- prepare et activate, sans transaction ouverte. Tout est rejouable : le
-- coupon a un identifiant déterministe, la préparation est unique.
create function public.prepare_partner_terms_v1(p_environment text, p_actor uuid, p_partner_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.commerce_settings%rowtype;
  p public.partners%rowtype;
  t public.partner_terms%rowtype;
  a public.partner_terms%rowtype;
  v_id uuid := gen_random_uuid();
begin
  s := public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  select * into p from public.partners where id = p_partner_id for no key update;
  if not found then
    return '{"outcome":"refused","reason":"unknown_partner"}';
  end if;
  if p.status = 'closed' then
    return '{"outcome":"refused","reason":"closed"}';
  end if;
  if p.planned_discount_basis_points + 5 > s.discount_cap_basis_points then
    return '{"outcome":"refused","reason":"discount_above_cap"}';
  end if;
  if p.business_verified_at is null then
    return '{"outcome":"refused","reason":"business_unverified"}';
  end if;
  if not exists (select 1 from public.partner_vat_regimes v where v.environment = p_environment and v.effective_from <= clock_timestamp()) then
    return '{"outcome":"refused","reason":"vat_unconfirmed"}';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('partner-code:' || p.planned_code, 0));
  if public.partner_code_taken_v1(p_environment, p.planned_code, p.id) then
    return '{"outcome":"refused","reason":"code_taken"}';
  end if;
  select * into a from public.partner_terms where environment = p_environment and partner_id = p.id and state = 'active';
  if a.id is not null and p.status = 'active' and (a.code_text, a.discount_basis_points, a.commission_basis_points)
       = (p.planned_code, p.planned_discount_basis_points, p.planned_commission_basis_points)
     -- Un code révoqué en urgence dans le registre n'est plus « en vigueur » : une nouvelle version est préparée.
     and (public.partner_active_terms_v1(p_environment, a.code_text)).id is not distinct from a.id then
    return jsonb_build_object('outcome', 'unchanged', 'terms_id', a.id, 'promotion_code_id', a.promotion_code_id);
  end if;
  select * into t from public.partner_terms where environment = p_environment and partner_id = p.id and state = 'preparing';
  if t.id is not null and (t.code_text, t.discount_basis_points, t.commission_basis_points)
       is distinct from (p.planned_code, p.planned_discount_basis_points, p.planned_commission_basis_points) then
    -- Préparation périmée : abandonnée ; son éventuel code Stripe sera désactivé par le nettoyage.
    update public.partner_terms set state = 'abandoned' where id = t.id;
    t := null;
  end if;
  if t.id is null then
    insert into public.partner_terms (id, environment, partner_id, version, code_text, discount_basis_points,
      commission_basis_points, coupon_id, created_by)
    values (v_id, p_environment, p.id,
      (select coalesce(max(x.version), 0) + 1 from public.partner_terms x where x.environment = p_environment and x.partner_id = p.id),
      p.planned_code, p.planned_discount_basis_points, p.planned_commission_basis_points,
      'hhp-' || replace(v_id::text, '-', ''), p_actor)
    returning * into t;
  end if;
  return jsonb_build_object('outcome', 'prepared', 'terms_id', t.id, 'partner_id', p.id, 'version', t.version,
    'coupon_id', t.coupon_id, 'code', t.code_text, 'discount_basis_points', t.discount_basis_points,
    'commission_basis_points', t.commission_basis_points,
    -- Même texte : Stripe refuse deux codes actifs identiques, l'ancien est désactivé d'abord.
    'replaces', case when a.code_text = t.code_text then jsonb_build_object('terms_id', a.id, 'promotion_code_id', a.promotion_code_id) end);
end;
$$;

-- Fermeture d'une version : plus aucune NOUVELLE opération, mais une session
-- déjà ouverte avec cette remise (durée bornée par checkout_session_ttl) reste
-- honorée et attribuée. Le registre existant garde donc une fenêtre bornée.
create function public.partner_retire_terms_v1(p_terms_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  t public.partner_terms%rowtype;
begin
  update public.partner_terms set state = 'retired', retired_at = clock_timestamp()
   where id = p_terms_id and state = 'active' returning * into t;
  if t.id is null then
    return;
  end if;
  update public.commerce_authorized_promotions a
     set valid_until = least(coalesce(a.valid_until, 'infinity'::timestamptz),
                             clock_timestamp() + s.checkout_session_ttl + interval '10 minutes')
    from public.commerce_settings s
   where a.environment = t.environment and a.promotion_code_id = t.promotion_code_id;
end;
$$;
revoke all on function public.partner_retire_terms_v1(uuid) from public, anon, authenticated, service_role;

create function public.activate_partner_terms_v1(p_environment text, p_actor uuid, p_terms_id uuid, p_promotion_code_id text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  p public.partners%rowtype;
  t public.partner_terms%rowtype;
  v_partner uuid;
  v_previous uuid;
  v_registered jsonb;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if coalesce(p_promotion_code_id, '') !~ '^promo_[A-Za-z0-9]+$' then
    raise exception 'invalid promotion code' using errcode = '22023';
  end if;
  select partner_id into v_partner from public.partner_terms where id = p_terms_id and environment = p_environment;
  select * into p from public.partners where id = v_partner for no key update;
  select * into t from public.partner_terms where id = p_terms_id for update;
  if p.id is null then
    return '{"outcome":"refused","reason":"unknown_terms"}';
  end if;
  if t.state = 'active' and t.promotion_code_id = p_promotion_code_id then
    return jsonb_build_object('outcome', 'active', 'terms_id', t.id);
  end if;
  if t.state <> 'preparing' or p.status = 'closed' then
    return '{"outcome":"refused","reason":"superseded"}';
  end if;
  if p.business_verified_at is null then
    return '{"outcome":"refused","reason":"business_unverified"}';
  end if;
  select id into v_previous from public.partner_terms where environment = p_environment and partner_id = p.id and state = 'active';
  if v_previous is not null then
    perform public.partner_retire_terms_v1(v_previous);
  end if;
  v_registered := public.authorize_commerce_promotion_v1(p_environment, jsonb_build_object(
    'promotion_code_id', p_promotion_code_id, 'coupon_id', t.coupon_id, 'code_text', t.code_text,
    -- Cinq points de base de marge : un arrondi au centime ne suspend jamais un droit Premium.
    'max_discount_basis_points', t.discount_basis_points + 5,
    'valid_from', to_char((clock_timestamp() - interval '1 minute') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'valid_until', null), p_actor);
  if v_registered->>'outcome' <> 'authorized' then
    raise exception 'promotion code already registered' using errcode = '23505';
  end if;
  update public.partner_terms set state = 'active', promotion_code_id = p_promotion_code_id, activated_at = clock_timestamp() where id = t.id;
  update public.partners set status = 'active', updated_at = now(),
         status_changed_at = case when status = 'active' then status_changed_at else now() end where id = p.id;
  perform public.partner_audit_v1(p_actor, 'terms_activated', p.id, jsonb_build_object('terms_id', t.id, 'version', t.version,
    'code', t.code_text, 'discount_basis_points', t.discount_basis_points, 'commission_basis_points', t.commission_basis_points,
    'environment', p_environment));
  return jsonb_build_object('outcome', 'active', 'terms_id', t.id);
end;
$$;

create function public.stop_partner_v1(p_environment text, p_actor uuid, p_partner_id uuid, p_status text, p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  p public.partners%rowtype;
  v_terms uuid;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if p_status not in ('suspended', 'closed') or length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'invalid partner status' using errcode = '22023';
  end if;
  select * into p from public.partners where id = p_partner_id for no key update;
  if not found then
    return '{"outcome":"refused","reason":"unknown_partner"}';
  end if;
  if p.status = p_status then
    return '{"outcome":"unchanged"}';
  end if;
  if p.status = 'closed' or (p_status = 'suspended' and p.status <> 'active') then
    return '{"outcome":"refused","reason":"status"}';
  end if;
  for v_terms in select id from public.partner_terms where partner_id = p.id and state = 'active' loop
    perform public.partner_retire_terms_v1(v_terms);
  end loop;
  update public.partner_terms set state = 'abandoned' where partner_id = p.id and state = 'preparing';
  update public.partners set status = p_status, updated_at = now(), status_changed_at = now() where id = p.id;
  if p_status = 'closed' then
    update public.partner_invitations set revoked_at = now() where partner_id = p.id and accepted_at is null and revoked_at is null;
  end if;
  perform public.partner_audit_v1(p_actor, p_status, p.id, jsonb_build_object('from', p.status, 'reason', btrim(p_reason)));
  return jsonb_build_object('outcome', p_status);
end;
$$;

-- Codes Stripe à désactiver : versions retirées ou abandonnées sans preuve de désactivation.
create function public.list_partner_promotions_to_close_v1(p_environment text, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.commerce_require_environment_v1(p_environment);
  return coalesce((select jsonb_agg(jsonb_build_object('terms_id', x.id, 'partner_id', x.partner_id, 'coupon_id', x.coupon_id,
      'promotion_code_id', x.promotion_code_id, 'state', x.state))
    from (select * from public.partner_terms t where t.environment = p_environment and t.state in ('retired', 'abandoned')
            and t.promotion_deactivated_at is null order by t.created_at limit greatest(1, least(coalesce(p_limit, 50), 200))) x), '[]'::jsonb);
end;
$$;

create function public.confirm_partner_promotion_closed_v1(p_environment text, p_terms_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform public.commerce_require_environment_v1(p_environment);
  update public.partner_terms set promotion_deactivated_at = clock_timestamp()
   where id = p_terms_id and environment = p_environment and state in ('retired', 'abandoned') and promotion_deactivated_at is null;
  return jsonb_build_object('outcome', case when found then 'closed' else 'unchanged' end);
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Invitation et accès à l'espace partenaire
-- ---------------------------------------------------------------------
create function public.create_partner_invitation_v1(p_actor uuid, p_partner_id uuid, p_token_hash text, p_days integer)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  p public.partners%rowtype;
  v_expires timestamptz;
begin
  perform public.partner_require_actor_v1(p_actor);
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' or p_days not between 1 and 30 then
    raise exception 'invalid partner invitation' using errcode = '22023';
  end if;
  select * into p from public.partners where id = p_partner_id for no key update;
  if not found or p.status = 'closed' then
    return '{"outcome":"refused","reason":"closed"}';
  end if;
  if p.auth_user_id is not null then
    return '{"outcome":"refused","reason":"already_linked"}';
  end if;
  update public.partner_invitations set revoked_at = now() where partner_id = p.id and accepted_at is null and revoked_at is null;
  insert into public.partner_invitations (partner_id, token_hash, expires_at, created_by, created_at)
  values (p.id, p_token_hash, now() + make_interval(days => p_days), p_actor, now()) returning expires_at into v_expires;
  perform public.partner_audit_v1(p_actor, 'invitation_created', p.id, jsonb_build_object('expires_at', v_expires));
  return jsonb_build_object('outcome', 'created', 'expires_at', v_expires, 'email', p.contact_email, 'display_name', p.display_name);
end;
$$;

create function public.read_partner_invitation_v1(p_token_hash text)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce((select case
      when i.accepted_at is not null then jsonb_build_object('outcome', 'used')
      when i.revoked_at is not null or i.expires_at <= clock_timestamp() or p.status = 'closed' or p.auth_user_id is not null
        then jsonb_build_object('outcome', 'expired')
      else jsonb_build_object('outcome', 'open', 'display_name', p.display_name, 'email', p.contact_email, 'expires_at', i.expires_at) end
    from public.partner_invitations i join public.partners p on p.id = i.partner_id
   where i.token_hash = p_token_hash), '{"outcome":"unknown"}'::jsonb)
$$;

-- p_auth_user_id et p_email : identité PROUVÉE par le serveur (session ouverte
-- par un lien reçu à cette adresse), jamais une valeur du navigateur.
create function public.accept_partner_invitation_v1(p_token_hash text, p_auth_user_id uuid, p_email text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  i public.partner_invitations%rowtype;
  p public.partners%rowtype;
  v_partner uuid;
begin
  if p_auth_user_id is null or p_email is null then
    raise exception 'invalid partner identity' using errcode = '22023';
  end if;
  select partner_id into v_partner from public.partner_invitations where token_hash = p_token_hash;
  select * into p from public.partners where id = v_partner for update;
  select * into i from public.partner_invitations where token_hash = p_token_hash for update;
  if p.id is null then
    return '{"outcome":"unknown"}';
  end if;
  if i.accepted_at is not null then
    return jsonb_build_object('outcome', case when p.auth_user_id = p_auth_user_id then 'linked' else 'used' end);
  end if;
  if i.revoked_at is not null or i.expires_at <= clock_timestamp() or p.status = 'closed' or p.auth_user_id is not null then
    return '{"outcome":"expired"}';
  end if;
  if lower(btrim(p_email)) is distinct from p.contact_email then
    return '{"outcome":"wrong_account"}';
  end if;
  if exists (select 1 from public.partners x where x.auth_user_id = p_auth_user_id) then
    return '{"outcome":"account_in_use"}';
  end if;
  update public.partner_invitations set accepted_at = now() where id = i.id;
  update public.partners set auth_user_id = p_auth_user_id, access_linked_at = now(), updated_at = now() where id = p.id;
  return '{"outcome":"linked"}';
end;
$$;

create function public.revoke_partner_access_v1(p_actor uuid, p_partner_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_had boolean;
  v_open integer;
begin
  perform public.partner_require_actor_v1(p_actor);
  select auth_user_id is not null into v_had from public.partners where id = p_partner_id for update;
  if not found then
    return '{"outcome":"refused","reason":"unknown_partner"}';
  end if;
  update public.partners set auth_user_id = null, access_linked_at = null, updated_at = now() where id = p_partner_id and v_had;
  update public.partner_invitations set revoked_at = now() where partner_id = p_partner_id and accepted_at is null and revoked_at is null;
  get diagnostics v_open = row_count;
  if not v_had and v_open = 0 then
    return '{"outcome":"unchanged"}';
  end if;
  perform public.partner_audit_v1(p_actor, 'access_revoked', p_partner_id, jsonb_build_object('had_access', v_had));
  return '{"outcome":"revoked"}';
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Code et lien, côté famille
-- ---------------------------------------------------------------------
create function public.read_partner_code_v1(p_environment text, p_code text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  t public.partner_terms%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  t := public.partner_active_terms_v1(p_environment, p_code);
  if t.id is null then
    return '{"outcome":"unavailable"}';
  end if;
  return jsonb_build_object('outcome', 'valid', 'code', t.code_text, 'discount_basis_points', t.discount_basis_points,
    'referral_days', (select x.referral_days from public.partner_settings x),
    'display_name', (select p.display_name from public.partners p where p.id = t.partner_id));
end;
$$;

-- Règle de conflit : un code confirmé par la famille l'emporte sur un lien,
-- tant qu'il est utilisable ; un code plus récent remplace le précédent ; un
-- lien plus récent remplace un lien. Une seule ligne par hommage : une seule
-- attribution, aucune addition de remises.
-- INF-A06 : 90 jours (réglage) à partir du choix de la famille. p_until : dernier
-- jour du lien accepté ; le rattachement à un hommage ne prolonge pas ce délai.
create function public.keep_partner_code_v1(p_environment text, p_owner_id uuid, p_memorial_id uuid, p_code text, p_source text, p_until date default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  t public.partner_terms%rowtype;
  r public.partner_referrals%rowtype;
  v_expires timestamptz;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_source not in ('link', 'code') then
    raise exception 'invalid referral source' using errcode = '22023';
  end if;
  if p_owner_id is null or not exists (select 1 from public.memorials m where m.id = p_memorial_id and m.owner_id = p_owner_id
      and m.permanently_deleted_at is null and m.access_level = 'avis') then
    return '{"outcome":"refused"}';
  end if;
  t := public.partner_active_terms_v1(p_environment, p_code);
  if t.id is null then
    return '{"outcome":"unavailable"}';
  end if;
  select * into r from public.partner_referrals where memorial_id = p_memorial_id for update;
  if r.memorial_id is not null and p_source = 'link' and r.source = 'code' and r.expires_at > clock_timestamp()
     and (public.partner_active_terms_v1(p_environment, r.code_text)).id is not null then
    return jsonb_build_object('outcome', 'kept_confirmed_code', 'code', r.code_text);
  end if;
  select least(clock_timestamp() + make_interval(days => x.referral_days), ((p_until + 1)::timestamp at time zone 'Europe/Paris'))
    into v_expires from public.partner_settings x;
  if v_expires <= clock_timestamp() then
    return '{"outcome":"unavailable"}';
  end if;
  insert into public.partner_referrals (memorial_id, code_text, source, confirmed_at, expires_at)
  values (p_memorial_id, t.code_text, p_source, now(), v_expires)
  on conflict (memorial_id) do update set code_text = excluded.code_text, source = excluded.source,
    confirmed_at = excluded.confirmed_at, expires_at = excluded.expires_at;
  return jsonb_build_object('outcome', 'kept', 'code', t.code_text);
end;
$$;

create function public.forget_partner_code_v1(p_owner_id uuid, p_memorial_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.partner_referrals r using public.memorials m
   where r.memorial_id = p_memorial_id and m.id = r.memorial_id and m.owner_id = p_owner_id;
  return '{"outcome":"forgotten"}';
end;
$$;

-- Commande déjà engagée avec CE code : la session ouverte garde ses conditions
-- d'origine, même si le partenaire a été suspendu ou ses conditions changées
-- depuis (même règle que le tarif engagé, 10-C.2). Révocation d'urgence exceptée.
create function public.partner_engaged_terms_v1(p_environment text, p_memorial_id uuid, p_code text)
returns public.partner_terms language sql stable security definer set search_path = ''
as $$
  select t.* from public.commerce_orders o
    join public.partner_terms t on t.environment = o.environment and t.promotion_code_id = o.create_params#>>'{discounts,0,promotion_code}'
    join public.commerce_authorized_promotions a on a.environment = t.environment and a.promotion_code_id = t.promotion_code_id
   where o.environment = p_environment and o.memorial_id = p_memorial_id and o.payment_state = 'open'
     and o.requested_expires_at > clock_timestamp() and t.code_text = public.partner_normalize_code_v1(p_code)
     and a.revoked_at is null and coalesce(a.valid_until, 'infinity'::timestamptz) > clock_timestamp()
   limit 1
$$;
revoke all on function public.partner_engaged_terms_v1(text, uuid, text) from public, anon, authenticated, service_role;

create function public.read_partner_offer_v1(p_environment text, p_owner_id uuid, p_memorial_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  r public.partner_referrals%rowtype;
  t public.partner_terms%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  select x.* into r from public.partner_referrals x join public.memorials m on m.id = x.memorial_id
   where x.memorial_id = p_memorial_id and m.owner_id = p_owner_id and x.expires_at > clock_timestamp();
  if r.memorial_id is null then
    return '{"outcome":"none"}';
  end if;
  t := public.partner_engaged_terms_v1(p_environment, p_memorial_id, r.code_text);
  if t.id is null then
    t := public.partner_active_terms_v1(p_environment, r.code_text);
  end if;
  if t.id is null then
    return jsonb_build_object('outcome', 'expired', 'code', r.code_text);
  end if;
  return jsonb_build_object('outcome', 'offer', 'code', t.code_text, 'source', r.source, 'discount_basis_points', t.discount_basis_points,
    'display_name', (select p.display_name from public.partners p where p.id = t.partner_id));
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Départ vers le paiement avec un code
-- ---------------------------------------------------------------------
create function public.partner_checkout_discount_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_promotion text := nullif(current_setting('heritage.partner_promotion', true), '');
begin
  if v_promotion is null then
    return new;
  end if;
  -- Le réglage de transaction n'est jamais une autorité : le registre l'est.
  if not exists (select 1 from public.partner_terms t
       join public.commerce_authorized_promotions a on a.environment = t.environment and a.promotion_code_id = t.promotion_code_id
      where t.environment = new.environment and t.promotion_code_id = v_promotion and t.state = 'active' and a.revoked_at is null) then
    raise exception 'partner promotion is not active' using errcode = '23514';
  end if;
  -- Stripe : `discounts` et `allow_promotion_codes` s'excluent. Une remise, une seule.
  new.create_params := (new.create_params - 'allow_promotion_codes')
    || jsonb_build_object('discounts', jsonb_build_array(jsonb_build_object('promotion_code', v_promotion)));
  return new;
end;
$$;
revoke all on function public.partner_checkout_discount_v1() from public, anon, authenticated, service_role;
create trigger commerce_orders_partner_discount
before insert on public.commerce_orders
for each row execute function public.partner_checkout_discount_v1();

-- p_partner : {"code": text, "total_cents": integer}, ce que l'écran a
-- MONTRÉ ; ou null : aucun code montré. Même règle que le tarif présenté
-- (10-C.2) : un écart n'engage rien et rend l'offre actuelle à reconfirmer.
create function public.begin_checkout_order_v3(
  p_environment text, p_owner_id uuid, p_memorial_id uuid, p_presented jsonb, p_price jsonb,
  p_success_url text, p_cancel_url text, p_waiver_accepted_at timestamptz default null, p_waiver_text_version text default null,
  p_partner jsonb default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  t public.partner_terms%rowtype;
  v_owner uuid;
  v_open_id uuid;
  v_open_session text;
  v_open_promotion text;
  v_amount integer;
  v_result jsonb;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if jsonb_typeof(p_partner) = 'null' then
    p_partner := null;
  end if;
  if p_partner is not null and (jsonb_typeof(p_partner) <> 'object' or jsonb_typeof(p_partner->'code') <> 'string'
       or jsonb_typeof(p_partner->'total_cents') <> 'number' or (p_partner->>'total_cents') !~ '^[0-9]{1,9}$'
       or (select count(*) from jsonb_object_keys(p_partner)) <> 2) then
    raise exception 'invalid checkout request' using errcode = '22023';
  end if;
  -- Même premier verrou que begin_checkout_order_v1.
  select owner_id into v_owner from public.memorials where id = p_memorial_id for update;
  if v_owner is null or v_owner is distinct from p_owner_id then
    return '{"outcome":"refused","reason":"not_owner"}';
  end if;
  if p_partner is not null then
    t := public.partner_engaged_terms_v1(p_environment, p_memorial_id, p_partner->>'code');
    if t.id is null then
      t := public.partner_active_terms_v1(p_environment, p_partner->>'code');
    end if;
    if t.id is null then
      return '{"outcome":"refused","reason":"partner_code_unavailable"}';
    end if;
    v_amount := case when jsonb_typeof(p_presented->'amount_cents') = 'number' then (p_presented->>'amount_cents')::integer end;
    if v_amount is not null and v_amount - public.partner_discount_cents_v1(v_amount, t.discount_basis_points)
         is distinct from (p_partner->>'total_cents')::integer then
      return '{"outcome":"refused","reason":"partner_offer_changed"}';
    end if;
  end if;
  -- Une session déjà ouverte avec un AUTRE choix de code est d'abord expirée.
  select o.id, o.checkout_session_id, o.create_params#>>'{discounts,0,promotion_code}'
    into v_open_id, v_open_session, v_open_promotion
    from public.commerce_orders o
   where o.environment = p_environment and o.memorial_id = p_memorial_id and o.payment_state = 'open';
  if v_open_id is not null and v_open_promotion is distinct from t.promotion_code_id then
    return jsonb_build_object('outcome', 'expire_first', 'order_id', v_open_id, 'session_id', v_open_session);
  end if;
  perform set_config('heritage.partner_promotion', coalesce(t.promotion_code_id, ''), true);
  v_result := public.begin_checkout_order_v2(p_environment, p_owner_id, p_memorial_id, p_presented, p_price,
                                             p_success_url, p_cancel_url, p_waiver_accepted_at, p_waiver_text_version);
  perform set_config('heritage.partner_promotion', '', true);
  if v_result->>'outcome' = 'create' then
    v_result := v_result || (select jsonb_build_object('create_params', o.create_params)
                               from public.commerce_orders o where o.id = (v_result->>'order_id')::uuid);
    if v_result#>>'{create_params,discounts,0,promotion_code}' is distinct from t.promotion_code_id then
      raise exception 'partner discount was not applied' using errcode = '23514';
    end if;
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Calcul et journal des commissions
-- ---------------------------------------------------------------------
-- Base de commission hors TVA. En franchise (taux 0), elle est égale au montant encaissé.
create function public.partner_net_excl_tax_v1(p_sale public.partner_sales, p_gross integer)
returns integer language sql immutable set search_path = ''
as $$
  select case when p_sale.vat_source = 'observed'
    then round(p_gross::numeric * (p_sale.collected_cents - p_sale.observed_tax_cents) / nullif(p_sale.collected_cents, 0))::integer
    else round(p_gross::numeric * 10000 / (10000 + p_sale.vat_basis_points))::integer end
$$;
revoke all on function public.partner_net_excl_tax_v1(public.partner_sales, integer) from public, anon, authenticated, service_role;

-- Ce qui empêche de valider ou de payer une vente. NULL : rien.
--   dispute : contestation en cours.  refund : remboursement en cours.
--   anomaly : anomalie commerciale non résolue, ou commission non recalculée.
-- Remboursements et contestations sont lus dans leurs OBJETS ; leur incident
-- d'information n'est pas compté une seconde fois. Un encaissement excédentaire
-- intégralement remboursé n'est plus une anomalie.
create function public.partner_sale_hold_v1(p_sale public.partner_sales)
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when p_sale.disputed then 'dispute'
    when p_sale.refund_pending_cents > 0 then 'refund'
    when exists (select 1 from public.partner_sync_failures f where f.order_id = p_sale.order_id) then 'anomaly'
    when exists (select 1 from public.commerce_incidents i
                  left join public.commerce_payments x on x.id = i.payment_id and x.role = 'excess'
                  where i.order_id = p_sale.order_id and i.state in ('open', 'awaiting_po')
                    and i.incident_type not in ('refund_recorded', 'dispute_opened') and i.recommended_action <> 'none'
                    and coalesce(x.amount_refunded < x.amount_cents, true)
                    and i.created_at > coalesce(p_sale.anomaly_reviewed_at, '-infinity'::timestamptz)) then 'anomaly' end
$$;
revoke all on function public.partner_sale_hold_v1(public.partner_sales) from public, anon, authenticated, service_role;

create function public.partner_sync_order_v1(p_order_id uuid, p_cause text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  t public.partner_terms%rowtype;
  p public.partners%rowtype;
  s public.partner_sales%rowtype;
  v_collected integer;
  v_refunded integer;
  v_pending integer;
  v_lost integer;
  v_disputed boolean;
  v_sold timestamptz;
  v_regime public.partner_vat_regimes%rowtype;
  v_waived integer;
  v_received integer;
  v_observed boolean;
  v_net integer;
  v_net_ht integer;
  v_target integer;
  v_current integer;
begin
  select * into o from public.commerce_orders where id = p_order_id;
  if o.id is null or o.promotion_code_id is null then
    return 'not_partner';
  end if;
  select * into t from public.partner_terms where environment = o.environment and promotion_code_id = o.promotion_code_id;
  if t.id is null then
    return 'not_partner';
  end if;
  -- Éligible : encaissée ET Premium accordé. Session créée, échec, abandon,
  -- paiement suspendu, doublon refusé : aucune commission.
  if o.payment_state <> 'paid' or o.grant_state <> 'granted' then
    return 'not_eligible';
  end if;
  -- L'encaissement PRINCIPAL seulement : un paiement excédentaire ne rapporte rien.
  select x.amount_cents,
         coalesce((select sum(f.amount_cents) from public.commerce_financial_objects f
                    where f.payment_id = x.id and f.object_kind = 'refund' and f.status = 'succeeded'), 0),
         coalesce((select sum(f.amount_cents) from public.commerce_financial_objects f
                    where f.payment_id = x.id and f.object_kind = 'refund' and f.status in ('pending', 'requires_action')), 0),
         coalesce((select sum(f.amount_cents) from public.commerce_financial_objects f
                    where f.payment_id = x.id and f.object_kind = 'dispute' and f.status = 'lost'), 0),
         exists (select 1 from public.commerce_financial_objects f
                  where f.payment_id = x.id and f.object_kind = 'dispute'
                    and f.status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review',
                                     'appeal_needs_response', 'appeal_under_review'))
    into v_collected, v_refunded, v_pending, v_lost, v_disputed
    from public.commerce_payments x where x.order_id = o.id and x.role = 'primary';
  if v_collected is null then
    raise exception 'granted order without primary payment' using errcode = '55000';
  end if;

  select * into s from public.partner_sales where order_id = o.id;
  if s.id is null then
    v_sold := coalesce(o.provider_paid_at, o.paid_at);
    v_observed := coalesce(o.amount_tax, 0) > 0 and coalesce(o.amount_total, 0) > coalesce(o.amount_tax, 0);
    if not v_observed then
      -- À défaut de régime antérieur, le premier confirmé : aucun code n'est
      -- actif sans régime, un écart ne vient donc que de l'horloge (Stripe date
      -- à la seconde). Une commission due n'est jamais perdue pour cela.
      select v.* into v_regime from public.partner_vat_regimes v
       where v.environment = o.environment
       order by v.effective_from <= v_sold desc, case when v.effective_from <= v_sold then v.effective_from end desc, v.effective_from limit 1;
      if v_regime.id is null then
        raise exception 'no confirmed vat regime at the sale date' using errcode = '55000';
      end if;
    end if;
    select * into p from public.partners where id = t.partner_id;
    insert into public.partner_sales (environment, order_id, partner_id, terms_id, reference, sold_at,
      discount_basis_points, commission_basis_points, vat_source, vat_basis_points, vat_regime_id, list_cents, discount_cents,
      collected_cents, observed_tax_cents, validates_at, self_purchase)
    values (o.environment, o.id, t.partner_id, t.id,
      'HH-' || upper(substr(encode(sha256(convert_to('partner-sale:' || o.id::text, 'UTF8')), 'hex'), 1, 10)), v_sold,
      t.discount_basis_points, t.commission_basis_points, case when v_observed then 'observed' else 'declared' end,
      v_regime.rate_basis_points, v_regime.id,
      coalesce(o.amount_subtotal, o.unit_amount_cents), coalesce(o.amount_discount, 0), v_collected,
      case when v_observed then o.amount_tax else 0 end,
      (select v_sold + make_interval(days => x.validation_delay_days) from public.partner_settings x),
      exists (select 1 from public.owners w where w.id = o.owner_id
               and (w.auth_user_id = p.auth_user_id or lower(w.email) = p.contact_email)))
    returning * into s;
  end if;

  v_net := greatest(0, v_collected - v_refunded - v_lost);
  v_net_ht := public.partner_net_excl_tax_v1(s, v_net);
  v_target := case when s.rejected_at is not null then 0
    else round(v_net_ht::numeric * s.commission_basis_points / 10000)::integer end;

  update public.partner_sales set refunded_cents = v_refunded, refund_pending_cents = v_pending,
         dispute_lost_cents = v_lost, disputed = v_disputed, updated_at = clock_timestamp()
   where id = s.id and (refunded_cents, refund_pending_cents, dispute_lost_cents, disputed)
                       is distinct from (v_refunded, v_pending, v_lost, v_disputed);

  p_cause := coalesce(nullif(regexp_replace(left(coalesce(p_cause, ''), 128), '[^A-Za-z0-9_.:-]', '_', 'g'), ''), 'sync');
  select coalesce(sum(e.amount_cents) filter (where e.kind in ('commission', 'regularisation')), 0)::integer into v_current
    from public.partner_commission_entries e where e.sale_id = s.id;
  if v_target <> v_current then
    insert into public.partner_commission_entries (sale_id, partner_id, kind, amount_cents, net_gross_cents, net_excl_tax_cents, target_cents, cause)
    values (s.id, s.partner_id,
      case when exists (select 1 from public.partner_commission_entries e where e.sale_id = s.id) then 'regularisation' else 'commission' end,
      v_target - v_current, v_net, v_net_ht, v_target, p_cause);
  end if;
  -- Une renonciation ne couvre jamais plus que la dette : si la commission est
  -- rétablie ou le versement annulé, la part devenue sans objet est reprise.
  select coalesce(sum(e.amount_cents) filter (where e.kind = 'waiver'), 0)::integer,
         (coalesce(sum(e.amount_cents) filter (where i.entry_id is not null), 0)
           - coalesce(sum(e.amount_cents) filter (where e.kind = 'repayment'), 0))::integer
    into v_waived, v_received
    from public.partner_commission_entries e
    left join public.partner_payout_items i on i.entry_id = e.id and i.released_at is null
   where e.sale_id = s.id;
  if v_waived > greatest(0, v_received - v_target) then
    insert into public.partner_commission_entries (sale_id, partner_id, kind, amount_cents, net_gross_cents, net_excl_tax_cents, target_cents, cause)
    values (s.id, s.partner_id, 'waiver', greatest(0, v_received - v_target) - v_waived, v_net, v_net_ht, v_target, 'waiver_no_longer_needed');
  end if;
  return case when v_target = v_current then 'unchanged' else 'recorded' end;
end;
$$;
revoke all on function public.partner_sync_order_v1(uuid, text) from public, anon, authenticated, service_role;

-- Relit toutes les ventes d'un partenaire, chacune sous son verrou. Appelée sous le verrou du partenaire.
create function public.partner_resync_v1(p_environment text, p_partner_id uuid, p_cause text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid;
begin
  for v_order in select s.order_id from public.partner_sales s
                  where s.environment = p_environment and s.partner_id = p_partner_id order by s.order_id loop
    perform pg_advisory_xact_lock(hashtextextended('partner-sale:' || v_order::text, 0));
    perform public.partner_sync_order_v1(v_order, p_cause);
  end loop;
end;
$$;
revoke all on function public.partner_resync_v1(text, uuid, text) from public, anon, authenticated, service_role;

-- lock_timeout : même une ligne tenue par un rapprochement n'arrête un paiement plus d'un quart de seconde.
create function public.partner_after_commerce_change_v1()
returns trigger language plpgsql security definer set search_path = '' set lock_timeout = '250ms'
as $$
declare
  v_order uuid;
  v_code text;
begin
  -- Toute la suite est protégée : une erreur du programme n'atteint jamais le moteur commercial.
  begin
    v_order := (to_jsonb(new)->>case when tg_table_name = 'commerce_orders' then 'id' else 'order_id' end)::uuid;
    if v_order is null or not exists (select 1 from public.commerce_orders o
         join public.partner_terms t on t.environment = o.environment and t.promotion_code_id = o.promotion_code_id
        where o.id = v_order and o.payment_state = 'paid' and o.grant_state = 'granted') then
      return null;
    end if;
    -- Jamais d'attente : si un rapprochement tient la vente, elle est notée pour la reprise.
    if not pg_try_advisory_xact_lock(hashtextextended('partner-sale:' || v_order::text, 0)) then
      raise exception 'partner sale busy' using errcode = '55P03';
    end if;
    perform public.partner_sync_order_v1(v_order, 'commerce:' || tg_table_name);
  exception when others then
    v_code := sqlstate;
    begin
      insert into public.partner_sync_failures (order_id, error_code) values (v_order, v_code)
      on conflict (order_id) do update set error_code = excluded.error_code,
        attempts = public.partner_sync_failures.attempts + 1, last_at = clock_timestamp();
    exception when others then
      raise warning 'partner commission sync could not be recorded (%)', sqlstate;
    end;
  end;
  return null;
end;
$$;
revoke all on function public.partner_after_commerce_change_v1() from public, anon, authenticated, service_role;
create trigger commerce_orders_partner_sync
after update of grant_state, financial_state, amount_collected, amount_refunded, amount_refund_pending on public.commerce_orders
for each row when (new.grant_state = 'granted' and new.promotion_code_id is not null)
execute function public.partner_after_commerce_change_v1();
create trigger commerce_financial_objects_partner_sync
after insert or update on public.commerce_financial_objects
for each row when (new.order_id is not null)
execute function public.partner_after_commerce_change_v1();

-- Rapprochement idempotent, vente par vente ; chaque vente à jour et échue y est
-- aussitôt validée (INF-A02), donc une interruption ne perd rien : la reprise
-- suivante continue. p_scope :
--   all : relit TOUTES les commandes portant un code partenaire. Administration,
--         et reprise après une restauration.
--   due : seulement ce qui attend quelque chose (vente non inscrite, calcul à
--         reprendre, échéance atteinte). Tâche planifiée existante : aucun
--         travail, donc aucun coût notable, quand rien n'est dû.
create function public.reconcile_partner_sales_v1(p_environment text, p_after uuid default null, p_limit integer default 200, p_scope text default 'all')
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_order uuid;
  v_last uuid;
  v_examined integer := 0;
  v_recorded integer := 0;
  v_failed integer := 0;
  v_validated integer := 0;
  v_rows integer;
  v_code text;
  v_limit integer := greatest(1, least(coalesce(p_limit, 200), 500));
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_scope is null or p_scope not in ('all', 'due') then
    raise exception 'invalid reconciliation scope' using errcode = '22023';
  end if;
  for v_order in
    select o.id from public.commerce_orders o
      join public.partner_terms t on t.environment = o.environment and t.promotion_code_id = o.promotion_code_id
      left join public.partner_sales s on s.order_id = o.id
     where o.environment = p_environment and o.payment_state = 'paid' and o.grant_state = 'granted'
       and (p_after is null or o.id > p_after)
       and (p_scope = 'all' or s.id is null
            or exists (select 1 from public.partner_sync_failures f where f.order_id = o.id)
            or (s.validated_at is null and s.rejected_at is null and not s.self_purchase and s.validates_at <= clock_timestamp()
                and public.partner_sale_hold_v1(s) is null
                and (select coalesce(sum(e.amount_cents), 0) from public.partner_commission_entries e where e.sale_id = s.id) > 0))
     order by o.id limit v_limit
  loop
    v_examined := v_examined + 1;
    v_last := v_order;
    perform pg_advisory_xact_lock(hashtextextended('partner-sale:' || v_order::text, 0));
    begin
      if public.partner_sync_order_v1(v_order, 'reconcile') = 'recorded' then
        v_recorded := v_recorded + 1;
      end if;
      delete from public.partner_sync_failures where order_id = v_order;
      -- Ni versement, ni ordre de paiement : la commission devient « validée », rien d'autre.
      update public.partner_sales s set validated_at = clock_timestamp(), validation_kind = 'delay', updated_at = clock_timestamp()
       where s.order_id = v_order and s.validated_at is null and s.rejected_at is null and not s.self_purchase
         and s.validates_at <= clock_timestamp() and public.partner_sale_hold_v1(s) is null
         and (select coalesce(sum(e.amount_cents), 0) from public.partner_commission_entries e where e.sale_id = s.id) > 0;
      get diagnostics v_rows = row_count;
      v_validated := v_validated + v_rows;
    exception when others then
      v_code := sqlstate;
      v_failed := v_failed + 1;
      insert into public.partner_sync_failures (order_id, error_code) values (v_order, v_code)
      on conflict (order_id) do update set error_code = excluded.error_code,
        attempts = public.partner_sync_failures.attempts + 1, last_at = clock_timestamp();
    end;
  end loop;
  if v_examined < v_limit then
    delete from public.partner_referrals where expires_at <= clock_timestamp();
  end if;
  return jsonb_build_object('examined', v_examined, 'recorded', v_recorded, 'failed', v_failed, 'validated', v_validated,
    'next', case when v_examined = v_limit then v_last end);
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Soldes par vente (seule définition des états affichés et payables)
-- ---------------------------------------------------------------------
create function public.partner_sale_balances_v1(p_environment text, p_partner_id uuid)
returns table (sale_id uuid, partner_id uuid, commission_cents integer, settled_cents integer, due_cents integer,
               eligible_cents integer, adjustments integer, hold text, settled boolean, status text, payable boolean)
language sql stable security definer set search_path = ''
as $$
  select b.id, b.partner_id, b.net, b.settled, b.due, b.eligible, b.adjustments, b.hold, b.settled_entries > 0,
         case when b.settled_entries > 0 and b.due <> 0 then 'regularisation'
              when b.net = 0 then 'cancelled'
              when b.settled_entries > 0 then 'paid'
              when b.validated and b.hold is null then 'validated'
              else 'pending' end,
         b.due < 0 or (b.due > 0 and b.validated and b.hold is null)
    from (
      select s.id, s.partner_id, s.validated_at is not null as validated, public.partner_sale_hold_v1(s) as hold,
             -- Ce que rapporte la vente, hors extinction d'une dette.
             coalesce(sum(e.amount_cents) filter (where e.kind in ('commission', 'regularisation')), 0)::integer as net,
             coalesce(sum(e.amount_cents) filter (where i.entry_id is not null), 0)::integer as settled,
             coalesce(sum(e.amount_cents) filter (where i.entry_id is null), 0)::integer as due,
             count(i.entry_id) as settled_entries,
             (count(*) filter (where e.kind = 'regularisation'))::integer as adjustments,
             coalesce((array_agg(e.net_excl_tax_cents order by e.id desc) filter (where e.id is not null))[1], 0) as eligible
        from public.partner_sales s
        left join public.partner_commission_entries e on e.sale_id = s.id
        left join public.partner_payout_items i on i.entry_id = e.id and i.released_at is null
       where s.environment = p_environment and (p_partner_id is null or s.partner_id = p_partner_id)
       group by s.id
    ) b
$$;
revoke all on function public.partner_sale_balances_v1(text, uuid) from public, anon, authenticated, service_role;

create function public.partner_totals_v1(p_environment text, p_partner_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with b as (
    select x.*, s.list_cents, s.discount_cents, s.collected_cents, s.refunded_cents, s.dispute_lost_cents
      from public.partner_sale_balances_v1(p_environment, p_partner_id) x join public.partner_sales s on s.id = x.sale_id
  )
  select jsonb_build_object(
    'sales', count(*), 'cancelled_sales', count(*) filter (where status = 'cancelled'),
    'revenue_cents', coalesce(sum(greatest(0, collected_cents - refunded_cents - dispute_lost_cents)), 0),
    'discount_cents', coalesce(sum(discount_cents), 0),
    'pending_cents', coalesce(sum(due_cents) filter (where due_cents > 0 and not payable), 0),
    'validated_cents', coalesce(sum(due_cents) filter (where due_cents > 0 and payable), 0),
    'deduction_cents', coalesce(-sum(due_cents) filter (where due_cents < 0), 0),
    -- Peut être négatif : une régularisation après versement est reportée sur le prochain.
    'balance_cents', coalesce(sum(due_cents) filter (where payable), 0),
    'waived_cents', (select coalesce(sum(e.amount_cents), 0) from public.partner_commission_entries e join public.partner_sales s on s.id = e.sale_id
                      where s.environment = p_environment and e.kind = 'waiver' and (p_partner_id is null or e.partner_id = p_partner_id)),
    'repaid_cents', (select coalesce(sum(d.amount_cents), 0) from public.partner_debt_settlements d
                      where d.environment = p_environment and d.kind = 'repayment' and (p_partner_id is null or d.partner_id = p_partner_id)),
    'paid_cents', (select coalesce(sum(p.amount_cents), 0) from public.partner_payouts p
                    where p.environment = p_environment and p.cancelled_at is null and (p_partner_id is null or p.partner_id = p_partner_id)))
    from b
$$;
revoke all on function public.partner_totals_v1(text, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 9. Décisions sur les ventes
-- ---------------------------------------------------------------------
-- Intervention motivée : valider avant l'échéance, écarter, rétablir. Ni une
-- contestation ni un remboursement en cours ne peuvent être outrepassés ; une
-- anomalie commerciale peut l'être après examen, motif à l'appui.
create function public.decide_partner_sales_v1(
  p_environment text, p_actor uuid, p_partner_id uuid, p_sale_ids uuid[], p_decision text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  s public.partner_sales%rowtype;
  v_done integer := 0;
  v_net integer;
  v_hold text;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if p_decision not in ('validate', 'reject', 'restore') or coalesce(cardinality(p_sale_ids), 0) not between 1 and 500
     or length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'invalid partner sale decision' using errcode = '22023';
  end if;
  perform 1 from public.partners where id = p_partner_id for no key update;
  for s in select x.* from public.partner_sales x
            where x.environment = p_environment and x.partner_id = p_partner_id and x.id = any(p_sale_ids) order by x.order_id loop
    perform pg_advisory_xact_lock(hashtextextended('partner-sale:' || s.order_id::text, 0));
    perform public.partner_sync_order_v1(s.order_id, 'decision');
    delete from public.partner_sync_failures where order_id = s.order_id;
    select * into s from public.partner_sales where id = s.id;
    if p_decision = 'validate' then
      select coalesce(sum(e.amount_cents), 0) into v_net from public.partner_commission_entries e where e.sale_id = s.id;
      v_hold := public.partner_sale_hold_v1(s);
      continue when (s.validated_at is not null and v_hold is distinct from 'anomaly') or s.rejected_at is not null
                 or v_hold in ('dispute', 'refund') or v_net <= 0;
      update public.partner_sales set anomaly_reviewed_at = clock_timestamp(), updated_at = clock_timestamp(),
             validated_at = coalesce(validated_at, clock_timestamp()),
             validated_by = case when validated_at is null then p_actor else validated_by end,
             validation_kind = coalesce(validation_kind, 'manual'),
             validation_reason = case when validated_at is null then btrim(p_reason) else validation_reason end where id = s.id;
    elsif p_decision = 'reject' then
      continue when s.rejected_at is not null;
      update public.partner_sales set rejected_at = clock_timestamp(), rejected_by = p_actor, reject_reason = btrim(p_reason),
             updated_at = clock_timestamp() where id = s.id;
      perform public.partner_sync_order_v1(s.order_id, 'rejected');
    else
      continue when s.rejected_at is null;
      update public.partner_sales set rejected_at = null, rejected_by = null, reject_reason = null,
             updated_at = clock_timestamp() where id = s.id;
      perform public.partner_sync_order_v1(s.order_id, 'restored');
    end if;
    v_done := v_done + 1;
    perform public.partner_audit_v1(p_actor, 'sale_' || p_decision, p_partner_id,
      jsonb_build_object('sale_id', s.id, 'reference', s.reference, 'reason', btrim(p_reason)));
  end loop;
  return jsonb_build_object('outcome', 'decided', 'done', v_done, 'skipped', cardinality(p_sale_ids) - v_done);
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Versements
-- ---------------------------------------------------------------------
-- Atteste, pour l'identifiant de reprise courant, que les virements réels
-- (relevé bancaire, exports conservés) sont tous enregistrés ici. Préalable au
-- premier versement, et de nouveau après chaque restauration.
create function public.open_partner_payouts_v1(p_environment text, p_actor uuid, p_recovery_ref text, p_evidence text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if coalesce(p_recovery_ref, '') !~ '^[0-9a-f]{32}$' or length(btrim(coalesce(p_evidence, ''))) not between 3 and 300 then
    raise exception 'invalid payout clearance' using errcode = '22023';
  end if;
  if exists (select 1 from public.partner_sync_failures f join public.commerce_orders o on o.id = f.order_id where o.environment = p_environment) then
    return '{"outcome":"refused","reason":"sales_to_reconcile"}';
  end if;
  insert into public.partner_payout_clearances (environment, recovery_ref, evidence, cleared_by)
  values (p_environment, p_recovery_ref, btrim(p_evidence), p_actor) on conflict do nothing;
  if not found then
    return '{"outcome":"unchanged"}';
  end if;
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
  values (p_actor, 'partner.payouts_opened', 'partner_payouts', p_actor, jsonb_build_object('environment', p_environment, 'evidence', btrim(p_evidence)));
  return '{"outcome":"opened"}';
end;
$$;

-- Enregistre un virement DÉJÀ fait par la fondatrice. Le montant est celui
-- des écritures non réglées des ventes choisies ; il doit être exactement
-- celui qu'elle a viré. Toute régularisation en attente est déduite d'office.
--
-- INF-A03 : en dessous du seuil, le solde est reporté, sauf fin de partenariat.
--
-- p_recovered : virement ANCIEN, absent de cette base (restauration, oubli),
-- ressaisi depuis le relevé bancaire. Ni seuil, ni validation, ni suspension :
-- l'argent est déjà parti, il s'agit de ne pas le payer deux fois. S'il dépasse
-- ce que les ventes doivent aujourd'hui (remboursement survenu depuis), l'écart,
-- borné à la commission d'origine, devient une somme à déduire.
create function public.record_partner_payout_v1(
  p_environment text, p_actor uuid, p_request_id uuid, p_partner_id uuid, p_sale_ids uuid[],
  p_amount_cents integer, p_paid_on date, p_reference text, p_note text default null,
  p_recovery_ref text default null, p_recovered boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  p public.partner_payouts%rowtype;
  s public.partner_sales%rowtype;
  v_status text;
  v_threshold integer;
  v_sales uuid[];
  v_entries bigint[];
  v_entry bigint;
  v_sum integer;
  v_extra integer;
  v_part integer;
  v_base integer;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if p_request_id is null or p_recovered is null or p_amount_cents is null or p_amount_cents <= 0 or p_paid_on is null
     or p_paid_on > (clock_timestamp() at time zone 'Europe/Paris')::date or p_paid_on < date '2026-01-01'
     or length(btrim(coalesce(p_reference, ''))) not between 3 and 120 then
    raise exception 'invalid partner payout' using errcode = '22023';
  end if;
  select status into v_status from public.partners where id = p_partner_id for no key update;
  if not found then
    return '{"outcome":"refused","reason":"unknown_partner"}';
  end if;
  select * into p from public.partner_payouts where id = p_request_id;
  if p.id is not null then
    if (p.environment, p.partner_id, p.amount_cents, p.paid_on, lower(p.reference), p.recovered)
         = (p_environment, p_partner_id, p_amount_cents, p_paid_on, lower(btrim(p_reference)), p_recovered) and p.cancelled_at is null then
      return jsonb_build_object('outcome', 'recorded', 'payout_id', p.id, 'replayed', true);
    end if;
    return '{"outcome":"refused","reason":"request_already_used"}';
  end if;
  if not p_recovered and not public.partner_payouts_open_v1(p_environment, p_recovery_ref) then
    return '{"outcome":"refused","reason":"payouts_suspended"}';
  end if;
  if exists (select 1 from public.partner_payouts x where x.environment = p_environment and x.partner_id = p_partner_id
              and lower(x.reference) = lower(btrim(p_reference)) and x.cancelled_at is null) then
    return '{"outcome":"refused","reason":"reference_already_recorded"}';
  end if;
  -- Dernière relecture des faits financiers avant de régler.
  perform public.partner_resync_v1(p_environment, p_partner_id, 'payout_check');
  if p_recovered then
    select array_agg(x.id) into v_sales from public.partner_sales x
     where x.environment = p_environment and x.partner_id = p_partner_id and x.rejected_at is null and x.id = any(p_sale_ids);
  else
    select array_agg(b.sale_id) into v_sales from public.partner_sale_balances_v1(p_environment, p_partner_id) b
     where b.payable and (b.due_cents < 0 or b.sale_id = any(p_sale_ids));
  end if;
  if v_sales is null or exists (select 1 from unnest(coalesce(p_sale_ids, '{}')) x where not (x = any(v_sales))) then
    return '{"outcome":"refused","reason":"selection_changed"}';
  end if;
  select coalesce(array_agg(e.id), '{}'), coalesce(sum(e.amount_cents), 0) into v_entries, v_sum
    from public.partner_commission_entries e
   where e.sale_id = any(v_sales)
     and not exists (select 1 from public.partner_payout_items i where i.entry_id = e.id and i.released_at is null);
  v_extra := p_amount_cents - v_sum;
  if p_recovered and v_extra > 0 then
    -- Plafond vérifié AVANT toute écriture : la commission d'origine, encaissement entier, de chaque vente.
    select coalesce(sum(greatest(0, round(public.partner_net_excl_tax_v1(x, x.collected_cents)::numeric * x.commission_basis_points / 10000)::integer
             - b.commission_cents)), 0) into v_part
      from public.partner_sales x join public.partner_sale_balances_v1(p_environment, p_partner_id) b on b.sale_id = x.id
     where x.id = any(v_sales) and not b.settled;
    if v_extra > v_part then
      return jsonb_build_object('outcome', 'refused', 'reason', 'amount_changed', 'expected_cents', v_sum + v_part);
    end if;
    for s in select * from public.partner_sales x where x.id = any(v_sales) order by x.sold_at, x.id loop
      exit when v_extra = 0;
      select b.commission_cents into v_base from public.partner_sale_balances_v1(p_environment, p_partner_id) b where b.sale_id = s.id and not b.settled;
      continue when v_base is null;
      v_part := least(v_extra, greatest(0,
        round(public.partner_net_excl_tax_v1(s, s.collected_cents)::numeric * s.commission_basis_points / 10000)::integer - v_base));
      continue when v_part = 0;
      -- Deux écritures de somme nulle : la commission versée alors, et sa reprise, à déduire.
      insert into public.partner_commission_entries (sale_id, partner_id, kind, amount_cents, net_gross_cents, net_excl_tax_cents, target_cents, cause)
      values (s.id, s.partner_id, 'regularisation', v_part, s.collected_cents, public.partner_net_excl_tax_v1(s, s.collected_cents), v_base, 'recovered_payout')
      returning id into v_entry;
      insert into public.partner_commission_entries (sale_id, partner_id, kind, amount_cents, net_gross_cents, net_excl_tax_cents, target_cents, cause)
      select s.id, s.partner_id, 'regularisation', -v_part, v_net.gross, public.partner_net_excl_tax_v1(s, v_net.gross), v_base, 'recovered_payout_correction'
        from (select greatest(0, s.collected_cents - s.refunded_cents - s.dispute_lost_cents) as gross) v_net;
      v_entries := v_entries || v_entry;
      v_extra := v_extra - v_part;
    end loop;
    v_sum := p_amount_cents;
  end if;
  if v_sum is distinct from p_amount_cents then
    return jsonb_build_object('outcome', 'refused', 'reason', 'amount_changed', 'expected_cents', v_sum);
  end if;
  select payout_threshold_cents into v_threshold from public.partner_settings;
  if not p_recovered and v_status <> 'closed' and v_sum < v_threshold then
    return jsonb_build_object('outcome', 'refused', 'reason', 'below_threshold', 'expected_cents', v_threshold);
  end if;
  insert into public.partner_payouts (id, environment, partner_id, amount_cents, paid_on, reference, note, recovered, recorded_by)
  values (p_request_id, p_environment, p_partner_id, v_sum, p_paid_on, btrim(p_reference), nullif(btrim(p_note), ''), p_recovered, p_actor);
  insert into public.partner_payout_items (payout_id, entry_id) select p_request_id, unnest(v_entries);
  if p_recovered then
    update public.partner_sales set validated_at = clock_timestamp(), validated_by = p_actor, validation_kind = 'manual',
           validation_reason = 'Versement ressaisi : ' || btrim(p_reference), updated_at = clock_timestamp()
     where id = any(v_sales) and validated_at is null;
  end if;
  perform public.partner_audit_v1(p_actor, case when p_recovered then 'payout_recovered' else 'payout_recorded' end, p_partner_id,
    jsonb_build_object('payout_id', p_request_id, 'amount_cents', v_sum, 'paid_on', p_paid_on, 'sales', cardinality(v_sales)));
  return jsonb_build_object('outcome', 'recorded', 'payout_id', p_request_id, 'replayed', false);
end;
$$;

-- INF-A05. Éteint TOUT le solde négatif net d'un partenaire, avec motif :
-- renonciation de la fondatrice, ou somme rendue par le partenaire. La
-- vente, sa régularisation et le versement d'origine restent au journal.
create function public.settle_partner_debt_v1(
  p_environment text, p_actor uuid, p_partner_id uuid, p_kind text, p_amount_cents integer, p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  b record;
  v_id uuid;
  v_debt integer;
  v_left integer;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if p_kind is null or p_kind not in ('waiver', 'repayment') or p_amount_cents is null or p_amount_cents <= 0
     or length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'invalid debt settlement' using errcode = '22023';
  end if;
  perform 1 from public.partners where id = p_partner_id for no key update;
  if not found then
    return '{"outcome":"refused","reason":"unknown_partner"}';
  end if;
  perform public.partner_resync_v1(p_environment, p_partner_id, 'debt_check');
  select coalesce(-sum(x.due_cents), 0) into v_debt from public.partner_sale_balances_v1(p_environment, p_partner_id) x where x.payable;
  if v_debt <= 0 then
    return '{"outcome":"refused","reason":"no_debt"}';
  end if;
  if v_debt <> p_amount_cents then
    return jsonb_build_object('outcome', 'refused', 'reason', 'amount_changed', 'expected_cents', v_debt);
  end if;
  insert into public.partner_debt_settlements (environment, partner_id, kind, amount_cents, reason, recorded_by)
  values (p_environment, p_partner_id, p_kind, v_debt, btrim(p_reason), p_actor) returning id into v_id;
  v_left := v_debt;
  for b in select x.sale_id, -x.due_cents as debt, x.commission_cents, e.net_gross_cents, e.net_excl_tax_cents
             from public.partner_sale_balances_v1(p_environment, p_partner_id) x
             join public.partner_sales s on s.id = x.sale_id
             join lateral (select l.net_gross_cents, l.net_excl_tax_cents from public.partner_commission_entries l
                            where l.sale_id = s.id order by l.id desc limit 1) e on true
            where x.due_cents < 0 order by s.sold_at, s.id loop
    exit when v_left = 0;
    insert into public.partner_commission_entries (sale_id, partner_id, kind, amount_cents, settlement_id, net_gross_cents, net_excl_tax_cents, target_cents, cause)
    values (b.sale_id, p_partner_id, p_kind, least(v_left, b.debt), v_id, b.net_gross_cents, b.net_excl_tax_cents, b.commission_cents, 'debt_' || p_kind);
    v_left := v_left - least(v_left, b.debt);
  end loop;
  perform public.partner_audit_v1(p_actor, 'debt_' || p_kind, p_partner_id,
    jsonb_build_object('settlement_id', v_id, 'amount_cents', v_debt, 'reason', btrim(p_reason)));
  return jsonb_build_object('outcome', 'settled', 'amount_cents', v_debt);
end;
$$;

create function public.cancel_partner_payout_v1(p_environment text, p_actor uuid, p_payout_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  p public.partner_payouts%rowtype;
  v_partner uuid;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.partner_require_actor_v1(p_actor);
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then
    raise exception 'invalid cancellation reason' using errcode = '22023';
  end if;
  select partner_id into v_partner from public.partner_payouts where id = p_payout_id and environment = p_environment;
  if v_partner is null then
    return '{"outcome":"refused","reason":"unknown_payout"}';
  end if;
  perform 1 from public.partners where id = v_partner for no key update;
  select * into p from public.partner_payouts where id = p_payout_id for update;
  if p.cancelled_at is not null then
    return '{"outcome":"unchanged"}';
  end if;
  update public.partner_payouts set cancelled_at = clock_timestamp(), cancelled_by = p_actor, cancel_reason = btrim(p_reason) where id = p.id;
  update public.partner_payout_items set released_at = clock_timestamp() where payout_id = p.id and released_at is null;
  -- Une renonciation portant sur ce versement devient sans objet.
  perform public.partner_resync_v1(p_environment, v_partner, 'payout_cancelled');
  perform public.partner_audit_v1(p_actor, 'payout_cancelled', v_partner,
    jsonb_build_object('payout_id', p.id, 'amount_cents', p.amount_cents, 'reason', btrim(p_reason)));
  return '{"outcome":"cancelled"}';
end;
$$;

-- ---------------------------------------------------------------------
-- 11. Lecture : espace partenaire
-- ---------------------------------------------------------------------
-- p_auth_user_id : résolu par le serveur depuis la session. Aucun
-- identifiant de partenaire n'est accepté. Rien de la famille n'est lu ;
-- la date est au jour près et la référence ne désigne rien d'autre ici.
create function public.read_partner_space_v1(p_environment text, p_auth_user_id uuid, p_offset integer default 0, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  p public.partners%rowtype;
  t public.partner_terms%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_auth_user_id is null then
    return '{"outcome":"none"}';
  end if;
  select * into p from public.partners where auth_user_id = p_auth_user_id;
  if p.id is null then
    return '{"outcome":"none"}';
  end if;
  select * into t from public.partner_terms where environment = p_environment and partner_id = p.id and state = 'active';
  return jsonb_build_object('outcome', 'found',
    'partner', jsonb_build_object('display_name', p.display_name, 'status', p.status),
    'terms', case when t.id is not null and p.status = 'active' then jsonb_build_object('code', t.code_text, 'discount_basis_points', t.discount_basis_points,
               'commission_basis_points', t.commission_basis_points, 'since', (t.activated_at at time zone 'Europe/Paris')::date) end,
    'rules', (select jsonb_build_object('payout_threshold_cents', x.payout_threshold_cents, 'validation_delay_days', x.validation_delay_days,
       'vat_basis_points', (select v.rate_basis_points from public.partner_vat_regimes v where v.environment = p_environment order by v.effective_from desc limit 1))
       from public.partner_settings x),
    'totals', public.partner_totals_v1(p_environment, p.id) - 'revenue_cents' - 'discount_cents',
    'sales', coalesce((select jsonb_agg(x.j order by x.sold_at desc, x.reference) from (
        select s.sold_at, s.reference, jsonb_build_object('reference', s.reference, 'sold_on', (s.sold_at at time zone 'Europe/Paris')::date,
            'eligible_cents', b.eligible_cents, 'commission_basis_points', s.commission_basis_points,
            'commission_cents', b.commission_cents, 'status', b.status, 'hold', b.hold, 'due_cents', b.due_cents,
            -- Échéance de validation ; absente si HERITAGE doit examiner la vente.
            'validates_on', case when b.status = 'pending' and s.validated_at is null and not s.self_purchase then (s.validates_at at time zone 'Europe/Paris')::date end,
            'vat_free', s.vat_basis_points = 0,
            'regularisations', coalesce((select jsonb_agg(jsonb_build_object('on', (e.created_at at time zone 'Europe/Paris')::date,
               'amount_cents', e.amount_cents) order by e.id) from public.partner_commission_entries e
               where e.sale_id = s.id and e.kind = 'regularisation'), '[]'::jsonb)) as j
          from public.partner_sale_balances_v1(p_environment, p.id) b join public.partner_sales s on s.id = b.sale_id
         order by s.sold_at desc, s.reference
         limit greatest(1, least(coalesce(p_limit, 50), 100)) offset greatest(0, coalesce(p_offset, 0))) x), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('paid_on', y.paid_on, 'amount_cents', y.amount_cents, 'reference', y.reference,
          'cancelled', y.cancelled_at is not null) order by y.paid_on desc, y.recorded_at desc)
        from (select * from public.partner_payouts z where z.environment = p_environment and z.partner_id = p.id
               order by z.paid_on desc, z.recorded_at desc limit 100) y), '[]'::jsonb),
    -- Sans le motif, qui est interne.
    'settlements', coalesce((select jsonb_agg(jsonb_build_object('on', (d.recorded_at at time zone 'Europe/Paris')::date, 'kind', d.kind,
          'amount_cents', d.amount_cents) order by d.recorded_at desc)
        from public.partner_debt_settlements d where d.environment = p_environment and d.partner_id = p.id), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------
-- 12. Lecture : administration
-- ---------------------------------------------------------------------
create function public.read_partners_admin_v1(p_environment text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.commerce_require_environment_v1(p_environment);
  return jsonb_build_object(
    'totals', public.partner_totals_v1(p_environment, null)
      || jsonb_build_object('active_partners', (select count(*) from public.partners where status = 'active')),
    'to_reconcile', (select count(*) from public.partner_sync_failures f join public.commerce_orders o on o.id = f.order_id where o.environment = p_environment),
    'codes_to_close', jsonb_array_length(public.list_partner_promotions_to_close_v1(p_environment, 200)),
    'partners', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'display_name', p.display_name, 'status', p.status,
        'code', coalesce((select t.code_text from public.partner_terms t where t.environment = p_environment and t.partner_id = p.id and t.state = 'active'), p.planned_code),
        'has_access', p.auth_user_id is not null, 'business_verified', p.business_verified_at is not null,
        'last_paid_on', (select max(z.paid_on) from public.partner_payouts z where z.environment = p_environment and z.partner_id = p.id and z.cancelled_at is null),
        'totals', public.partner_totals_v1(p_environment, p.id)) order by (p.status = 'closed'), lower(p.display_name), p.id)
      from public.partners p), '[]'::jsonb));
end;
$$;

create function public.read_partner_admin_v1(p_environment text, p_partner_id uuid, p_offset integer default 0, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  p public.partners%rowtype;
begin
  perform public.commerce_require_environment_v1(p_environment);
  select * into p from public.partners where id = p_partner_id;
  if p.id is null then
    return '{"outcome":"not_found"}';
  end if;
  return jsonb_build_object('outcome', 'found',
    'partner', jsonb_build_object('id', p.id, 'display_name', p.display_name, 'contact_email', p.contact_email, 'legal_name', p.legal_name,
      'established_in_france', p.established_in_france, 'business_id', p.business_id, 'business_verified_at', p.business_verified_at,
      'business_evidence', p.business_evidence, 'billing_address', p.billing_address, 'profile_url', p.profile_url, 'internal_note', p.internal_note,
      'status', p.status, 'code', p.planned_code, 'discount_basis_points', p.planned_discount_basis_points,
      'commission_basis_points', p.planned_commission_basis_points, 'has_access', p.auth_user_id is not null,
      'access_linked_at', p.access_linked_at, 'created_at', p.created_at),
    'invitation', (select jsonb_build_object('expires_at', i.expires_at, 'expired', i.expires_at <= clock_timestamp())
       from public.partner_invitations i where i.partner_id = p.id and i.accepted_at is null and i.revoked_at is null),
    'terms', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'version', t.version, 'state', t.state, 'code', t.code_text,
        'discount_basis_points', t.discount_basis_points, 'commission_basis_points', t.commission_basis_points,
        'activated_at', t.activated_at, 'retired_at', t.retired_at,
        'to_close', t.state in ('retired', 'abandoned') and t.promotion_deactivated_at is null) order by t.version desc)
       from public.partner_terms t where t.environment = p_environment and t.partner_id = p.id), '[]'::jsonb),
    'totals', public.partner_totals_v1(p_environment, p.id),
    -- Toutes les ventes payables, hors pagination : ce que l'écran de versement propose.
    'payable', coalesce((select jsonb_agg(jsonb_build_object('sale_id', s.id, 'reference', s.reference,
        'sold_on', (s.sold_at at time zone 'Europe/Paris')::date, 'due_cents', b.due_cents) order by s.sold_at, s.id)
       from public.partner_sale_balances_v1(p_environment, p.id) b join public.partner_sales s on s.id = b.sale_id where b.payable), '[]'::jsonb),
    -- Ventes jamais réglées ici : ce que l'écran de ressaisie d'un ancien virement propose.
    'unsettled', coalesce((select jsonb_agg(jsonb_build_object('sale_id', s.id, 'reference', s.reference,
        'sold_on', (s.sold_at at time zone 'Europe/Paris')::date, 'due_cents', b.due_cents) order by s.sold_at, s.id)
       from public.partner_sale_balances_v1(p_environment, p.id) b join public.partner_sales s on s.id = b.sale_id
      where s.rejected_at is null and (not b.settled or b.due_cents <> 0)), '[]'::jsonb),
    'settlements', coalesce((select jsonb_agg(jsonb_build_object('recorded_at', d.recorded_at, 'kind', d.kind, 'amount_cents', d.amount_cents,
        'reason', d.reason) order by d.recorded_at desc)
       from public.partner_debt_settlements d where d.environment = p_environment and d.partner_id = p.id), '[]'::jsonb),
    'sales', coalesce((select jsonb_agg(x.j order by x.sold_at desc, x.id) from (
        select s.sold_at, s.id, jsonb_build_object('sale_id', s.id, 'order_id', s.order_id, 'reference', s.reference, 'sold_at', s.sold_at,
            'list_cents', s.list_cents, 'discount_cents', s.discount_cents, 'collected_cents', s.collected_cents,
            'refunded_cents', s.refunded_cents, 'dispute_lost_cents', s.dispute_lost_cents, 'eligible_cents', b.eligible_cents,
            'commission_basis_points', s.commission_basis_points, 'vat_source', s.vat_source, 'vat_basis_points', s.vat_basis_points,
            'commission_cents', b.commission_cents, 'due_cents', b.due_cents, 'status', b.status, 'hold', b.hold,
            'validates_at', s.validates_at, 'validated_at', s.validated_at, 'validation_kind', s.validation_kind, 'validation_reason', s.validation_reason, 'self_purchase', s.self_purchase, 'rejected', s.rejected_at is not null, 'reject_reason', s.reject_reason,
            'entries', coalesce((select jsonb_agg(jsonb_build_object('at', e.created_at, 'kind', e.kind, 'amount_cents', e.amount_cents,
               'payout', (select jsonb_build_object('reference', z.reference, 'paid_on', z.paid_on) from public.partner_payout_items i
                            join public.partner_payouts z on z.id = i.payout_id where i.entry_id = e.id and i.released_at is null)) order by e.id)
               from public.partner_commission_entries e where e.sale_id = s.id), '[]'::jsonb)) as j
          from public.partner_sale_balances_v1(p_environment, p.id) b join public.partner_sales s on s.id = b.sale_id
         order by s.sold_at desc, s.id
         limit greatest(1, least(coalesce(p_limit, 50), 100)) offset greatest(0, coalesce(p_offset, 0))) x), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('id', z.id, 'paid_on', z.paid_on, 'amount_cents', z.amount_cents,
        'reference', z.reference, 'note', z.note, 'recorded_at', z.recorded_at, 'cancelled_at', z.cancelled_at, 'cancel_reason', z.cancel_reason, 'recovered', z.recovered,
        'sales', (select count(distinct e.sale_id) from public.partner_payout_items i join public.partner_commission_entries e on e.id = i.entry_id
                   where i.payout_id = z.id)) order by z.paid_on desc, z.recorded_at desc)
       from public.partner_payouts z where z.environment = p_environment and z.partner_id = p.id), '[]'::jsonb));
end;
$$;

-- Export comptable : le journal ligne à ligne, et les versements. Aucune donnée familiale.
create function public.export_partner_accounting_v1(p_environment text, p_from date, p_to date, p_partner_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'invalid export period' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'entries', coalesce((select jsonb_agg(jsonb_build_object('on', (e.created_at at time zone 'Europe/Paris')::date, 'partner', p.display_name,
        'legal_name', p.legal_name, 'business_id', p.business_id, 'reference', s.reference, 'sold_on', (s.sold_at at time zone 'Europe/Paris')::date, 'kind', e.kind,
        'collected_cents', s.collected_cents, 'net_gross_cents', e.net_gross_cents, 'net_excl_tax_cents', e.net_excl_tax_cents,
        'vat_source', s.vat_source, 'vat_basis_points', s.vat_basis_points, 'commission_basis_points', s.commission_basis_points,
        'amount_cents', e.amount_cents, 'payout_reference', z.reference, 'paid_on', z.paid_on) order by e.id)
      from public.partner_commission_entries e join public.partner_sales s on s.id = e.sale_id join public.partners p on p.id = e.partner_id
      left join public.partner_payout_items i on i.entry_id = e.id and i.released_at is null
      left join public.partner_payouts z on z.id = i.payout_id
     where s.environment = p_environment and (p_partner_id is null or e.partner_id = p_partner_id)
       and (e.created_at at time zone 'Europe/Paris')::date between p_from and p_to), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('paid_on', z.paid_on, 'partner', p.display_name, 'legal_name', p.legal_name,
        'business_id', p.business_id, 'recovered', z.recovered, 'reference', z.reference, 'amount_cents', z.amount_cents, 'cancelled_on', (z.cancelled_at at time zone 'Europe/Paris')::date,
        'cancel_reason', z.cancel_reason) order by z.paid_on, z.recorded_at)
      from public.partner_payouts z join public.partners p on p.id = z.partner_id
     where z.environment = p_environment and (p_partner_id is null or z.partner_id = p_partner_id) and z.paid_on between p_from and p_to), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------
-- 13. Droits d'exécution : service_role seulement
-- ---------------------------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'read_partner_settings_v1', 'set_partner_settings_v1', 'confirm_partner_vat_regime_v1', 'save_partner_v1', 'verify_partner_business_v1',
    'prepare_partner_terms_v1', 'activate_partner_terms_v1', 'stop_partner_v1', 'list_partner_promotions_to_close_v1',
    'confirm_partner_promotion_closed_v1', 'create_partner_invitation_v1', 'read_partner_invitation_v1',
    'accept_partner_invitation_v1', 'revoke_partner_access_v1', 'read_partner_code_v1', 'keep_partner_code_v1',
    'forget_partner_code_v1', 'read_partner_offer_v1', 'begin_checkout_order_v3', 'reconcile_partner_sales_v1',
    'decide_partner_sales_v1', 'open_partner_payouts_v1', 'record_partner_payout_v1', 'settle_partner_debt_v1', 'cancel_partner_payout_v1', 'read_partner_space_v1',
    'read_partners_admin_v1', 'read_partner_admin_v1', 'export_partner_accounting_v1') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
commit;
