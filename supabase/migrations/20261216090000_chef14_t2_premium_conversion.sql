-- Chef 14, 14-T2 — Conversion Premium commune (Stripe Direct, carte cadeau
-- payante, cadeau gratuit HERITAGE, lots professionnels, clés historiques).
--
-- Additive. Aucune donnée existante n'est réécrite, aucune date historique
-- n'est recalculée. Un seul moteur de droits côté hommage :
-- `premium_conversion_core_v1`, appelé par `upgrade_memorial_access_v1`
-- (Stripe, administration : contrat inchangé), par la consommation directe
-- d'une clé historique `convert_memorial_with_activation_key_v1`, et par la
-- projection T1 d'une consommation de droit HH1 géré (`redeem`).
--
--   A. heritage_hh1 : état terminal 'redeemed', opération T1 'redeem'.
--   B. heritage_hh1.consumptions : journal en ajout seul, une clé -> un
--      hommage -> une tentative (-> une opération T1 pour un droit géré).
--   C. Moteur commun + F1 : un gratuit publié dont la visibilité publique
--      est échue reste PRIVÉ après conversion. Cet état est distinct du
--      retrait volontaire (A3.2, T0/T5-A) : `conversion_kept_private_at`.
--      Seule la remise en ligne explicite de la famille (11-B) le lève. Un
--      hommage déjà publié démarre ses dix années à la conversion, y compris
--      hors ligne pendant une édition.
--   D. Prévisualisation et consommation directe (clés historiques non
--      gérées uniquement : même durabilité que /activate).
--   E. Protocole T1 : réservation, confirmation indépendante, projection et
--      rejeu de la consommation d'un droit HH1 géré.
--   F. Le chemin historique d'activation retrouve l'hommage converti.
--
-- Ordre des verrous (identique à T1 et à redeem_entitlement) :
--   14101(portée) -> 14102(droit) -> entitlements (FOR UPDATE)
--   -> [operations] -> memorials (FOR UPDATE) -> 14103(empreinte, T1).
-- Stripe prend commerce_orders -> memorials et ne touche jamais une clé :
-- aucune inversion. Une consommation réservée bloque l'hommage : un
-- paiement Stripe qui arrive pendant ce temps est suspendu et tracé
-- (held, incident upgrade_refused), jamais accordé deux fois. Aucun appel
-- fournisseur n'a lieu dans ces fonctions.

begin;

-- ---------------------------------------------------------------------
-- A. Droit HH1 consommé, opération T1 de consommation
-- ---------------------------------------------------------------------
-- Le déclencheur T1 `guard_legacy_entitlement` exige que le statut de
-- l'entitlement reste égal à rights.state : la projection écrit les deux
-- dans la même transaction. Un droit consommé n'est plus « available » :
-- reserve/project T1 le refusent ensuite (révocation, prolongation,
-- remplacement, seconde consommation).
alter table heritage_hh1.rights drop constraint rights_state_check;
alter table heritage_hh1.rights
  add constraint rights_state_check check (state in ('available', 'revoked', 'redeemed'));

alter table heritage_hh1.operations drop constraint operations_kind_check;
alter table heritage_hh1.operations
  add constraint operations_kind_check check (kind in ('issue','replace','invalidate','revoke','extend','redeem'));
-- Une seule consommation en attente de décision par hommage.
create unique index hh1_pending_redeem_memorial
  on heritage_hh1.operations ((parameters->>'memorialId'))
  where state = 'reserved' and kind = 'redeem';

-- ---------------------------------------------------------------------
-- B. Journal de consommation
-- ---------------------------------------------------------------------
create table heritage_hh1.consumptions (
  entitlement_id uuid primary key references public.entitlements (id),
  memorial_id uuid not null references public.memorials (id),
  owner_id uuid not null references public.owners (id),
  attempt_id uuid not null unique,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  managed boolean not null,
  origin text not null check (origin in
    ('stripe_direct', 'paid_gift', 'heritage_gift', 'professional', 'administrative',
     'historical_etsy', 'historical_unknown')),
  key_expires_at timestamptz,
  consumed_at timestamptz not null,
  operation_id uuid unique references heritage_hh1.operations (id),
  -- Issue métier de la consommation : « converted » (l'hommage est passé
  -- Premium par cette clé) ou « held » (décision d'autorité acceptée mais
  -- hommage non convertible : clé retenue en incident, jamais réutilisable,
  -- sortie par une décision explicite et tracée hors de ce lot).
  outcome text not null default 'converted' check (outcome in ('converted', 'held')),
  held_reason text check (held_reason in ('memorial_closed', 'not_recoverable', 'already_premium', 'refused')),
  check (key_expires_at is null or consumed_at < key_expires_at),
  -- Un droit géré ne se consomme que par une décision T1 projetée.
  check ((operation_id is not null) = managed),
  check ((outcome = 'held') = (held_reason is not null)),
  -- Seule une décision d'autorité peut retenir une clé en incident.
  check (outcome = 'converted' or managed)
);
comment on table heritage_hh1.consumptions is
  'Chef 14, 14-T2. Une ligne par clé consommée pour un hommage existant. Ajout seul. consumed_at = conversion effective (memorials.access_level_changed_at) ; pour un droit géré, instant de la décision T1 (operation_id). outcome : converted, ou held (décision acceptée, hommage non convertible à cet instant : clé retenue en incident, jamais réutilisable).';

-- Un hommage n'est converti que par une seule clé ; une clé retenue en
-- incident (held) ne le convertit pas.
create unique index hh1_consumptions_converted_memorial
  on heritage_hh1.consumptions (memorial_id) where outcome = 'converted';

alter table heritage_hh1.consumptions enable row level security;
revoke all on table heritage_hh1.consumptions from public, anon, authenticated, service_role;

create function heritage_hh1.immutable_consumption()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'HH1 consumptions are append-only' using errcode = '23514';
end
$$;
create trigger hh1_consumptions_append_only
  before update or delete on heritage_hh1.consumptions
  for each row execute function heritage_hh1.immutable_consumption();
revoke all on function heritage_hh1.immutable_consumption() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- C. Moteur commun et continuité de l'hommage
-- ---------------------------------------------------------------------
-- F1 : privé à la conversion, sans retrait volontaire. Posé uniquement par
-- le déclencheur de continuité ; levé uniquement par la remise en ligne
-- explicite de la famille (set_memorial_withdrawal_v1).
alter table public.memorials add column conversion_kept_private_at timestamptz;
alter table public.memorials add constraint memorials_conversion_kept_private_coherent
  check (conversion_kept_private_at is null or (first_published_at is not null and access_level = 'complet'));
comment on column public.memorials.conversion_kept_private_at is
  'Chef 14, 14-T2 (F1). Instant de la conversion Premium d''un hommage publié dont la visibilité gratuite était échue : il reste privé. Ce n''est pas un retrait volontaire. Seule la remise en ligne explicite de la famille l''efface.';

create or replace function public.memorial_publicly_visible_v1(p_memorial_id uuid, p_now timestamptz)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select m.permanently_deleted_at is null and m.voluntarily_withdrawn_at is null
      and m.conversion_kept_private_at is null
      and public.memorial_publication_entitled_v1(m,p_now)
    from public.memorials m where m.id=p_memorial_id
  ),false);
$$;
revoke all on function public.memorial_publicly_visible_v1(uuid,timestamptz)
  from public, anon, authenticated, service_role;

-- 11-B réutilisé : la remise en ligne lève aussi l'état F1 ; un hommage
-- gardé privé est « privé » pour l'idempotence, sans retrait fabriqué.
create or replace function public.set_memorial_withdrawal_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_auth_user_id uuid,
  p_withdraw boolean,
  p_expected_revision bigint
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  v_now timestamptz;
begin
  if p_memorial_id is null or p_owner_id is null or p_auth_user_id is null
     or p_withdraw is null or p_expected_revision is null or p_expected_revision < 0 then
    return 'refused';
  end if;

  -- Same serialization point as 08-C, first publication and Premium upgrade.
  -- No owner, entitlement, draft, snapshot, or media write is required.
  select * into m from public.memorials
   where id = p_memorial_id and owner_id = p_owner_id
   for update;
  if not found or not exists (
    select 1 from public.owners o where o.id = m.owner_id and o.auth_user_id = p_auth_user_id
  ) or m.status <> 'published' or m.first_published_at is null then
    return 'refused';
  end if;

  v_now := clock_timestamp();
  if not p_withdraw and not public.memorial_publication_entitled_v1(m, v_now) then
    return 'expired';
  end if;

  if m.publication_visibility_revision <> p_expected_revision then
    if m.publication_visibility_revision - 1 = p_expected_revision
       and (m.voluntarily_withdrawn_at is not null or m.conversion_kept_private_at is not null) = p_withdraw then
      return 'confirmed';
    end if;
    return 'refused';
  end if;
  -- 14-T2 : un hommage gardé privé à la conversion est privé sans retrait
  -- volontaire ; seule la remise en ligne explicite de la famille le lève.
  if (m.voluntarily_withdrawn_at is not null or m.conversion_kept_private_at is not null) = p_withdraw then
    return 'confirmed';
  end if;

  if p_withdraw and not public.memorial_publication_entitled_v1(m, v_now) then
    return 'expired';
  end if;

  -- 08-C also locks the parent before updating the snapshot. Verify the
  -- existing public version and its required Hero without reading the draft.
  if not p_withdraw and (
    m.slug is null or m.slug !~ '^[0-9a-f]{12,64}$'
    or m.language is null or m.language not in ('fr', 'en', 'es')
    or m.skin_id not in ('intemporel', 'epure')
    or m.skin_variant is null or m.skin_variant not in ('light', 'dark')
    or not exists (
      select 1 from public.memorial_published_snapshots s
      join public.media photo
        on photo.memorial_id = s.memorial_id and photo.owner_id = m.owner_id
       and photo.id::text = s.content #>> '{hero,photo,mediaId}'
       and photo.media_type = 'photo' and photo.purpose = 'hero' and photo.status = 'ready'
      cross join lateral (select s.content #> '{hero,photo,crop}' as crop) hero
      where s.memorial_id = m.id and s.published_at >= m.first_published_at
        and s.skin_id in ('intemporel', 'epure')
        and jsonb_typeof(s.content) = 'object'
        and jsonb_typeof(s.content -> 'hero') = 'object'
        and s.content #>> '{guidedFlow,T08,status}' = 'completed'
        and jsonb_typeof(s.content #> '{hero,displayName}') = 'string'
        and nullif(btrim(s.content #>> '{hero,displayName}'), '') is not null
        and case
          when jsonb_typeof(hero.crop -> 'focalX') = 'number'
            and jsonb_typeof(hero.crop -> 'focalY') = 'number'
            and jsonb_typeof(hero.crop -> 'zoom') = 'number'
          then (hero.crop ->> 'focalX')::numeric between 0 and 1
            and (hero.crop ->> 'focalY')::numeric between 0 and 1
            and (hero.crop ->> 'zoom')::numeric > 0
          else false
        end
    )
  ) then
    return 'refused';
  end if;

  update public.memorials
     set voluntarily_withdrawn_at = case when p_withdraw then v_now else null end,
         conversion_kept_private_at = null,
         publication_visibility_revision = publication_visibility_revision + 1
   where id = m.id;
  return 'confirmed';
end;
$$;
revoke all on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint) from public, anon, authenticated, service_role;
grant execute on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint) to service_role;

-- Récupérable : mêmes bornes que la suppression définitive 11-C. Au-delà,
-- l'hommage n'est plus récupérable et aucune conversion ne le ressuscite.
create function public.memorial_conversion_recoverable_v1(m public.memorials, p_now timestamptz)
returns boolean language sql immutable set search_path = ''
as $$
  select (m).permanently_deleted_at is null
     and (m).status <> 'archived'
     and not ((m).free_private_until is not null and (m).access_level = 'avis'
              and p_now >= (m).free_private_until)
     and not ((m).first_published_at is null and (m).free_draft_recovery_until is not null
              and p_now >= (m).free_draft_recovery_until);
$$;
revoke all on function public.memorial_conversion_recoverable_v1(public.memorials, timestamptz)
  from public, anon, authenticated, service_role;

-- Seul point d'écriture avis -> complet. Verrou de l'hommage, puis
-- idempotence par (source, référence), puis décision. Une même référence
-- ne convertit qu'un hommage (index unique du journal d'accès). p_at : la
-- projection T1 date la conversion de la décision de l'autorité (rejeu :
-- mêmes dates) ; sinon l'heure de la base, prise sous le verrou.
create function public.premium_conversion_core_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_source text,
  p_external_reference text,
  p_at timestamptz default null
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  v_existing uuid;
  v_now timestamptz;
begin
  if p_memorial_id is null or p_owner_id is null
     or p_source is null or p_source not in ('direct_payment', 'admin', 'activation_key')
     or nullif(btrim(p_external_reference), '') is null then
    raise exception 'invalid memorial upgrade request' using errcode = '22023';
  end if;

  select * into m from public.memorials where id = p_memorial_id for update;
  if not found or m.owner_id is distinct from p_owner_id
     or m.status = 'archived' or m.permanently_deleted_at is not null then
    return 'refused';
  end if;

  select ev.memorial_id into v_existing
    from public.memorial_access_events ev
   where ev.source = p_source and ev.external_reference = p_external_reference;
  if found then
    return case when v_existing = p_memorial_id then 'already_complete' else 'refused' end;
  end if;

  if m.access_level = 'complet' then
    return 'already_complete';
  end if;

  -- Une consommation de clé attend la décision de l'autorité T1 pour cet
  -- hommage : aucun autre circuit ne le convertit entre-temps (Stripe :
  -- commande suspendue et tracée, jamais un double droit).
  if exists (select 1 from heritage_hh1.operations o
              where o.kind = 'redeem' and o.state = 'reserved'
                and o.parameters->>'memorialId' = p_memorial_id::text
                and 'key:' || o.right_id is distinct from p_external_reference) then
    raise exception 'premium conversion pending for this tribute' using errcode = 'HD409';
  end if;

  v_now := coalesce(p_at, clock_timestamp());
  if p_at is not null and p_at > clock_timestamp() then
    raise exception 'conversion instant ahead of the database clock' using errcode = '22023';
  end if;
  if not public.memorial_conversion_recoverable_v1(m, v_now) then
    return 'not_recoverable';
  end if;

  update public.memorials
     set access_level = 'complet',
         access_level_changed_at = v_now
   where id = p_memorial_id;

  begin
    insert into public.memorial_access_events
      (memorial_id, owner_id, event, from_level, to_level, source, external_reference, created_at)
    values
      (p_memorial_id, p_owner_id, 'access.upgraded', 'avis', 'complet', p_source, p_external_reference, v_now);
  exception when unique_violation then
    raise exception 'external reference already used' using errcode = 'HD409';
  end;
  return 'upgraded';
end;
$$;
revoke all on function public.premium_conversion_core_v1(uuid, uuid, text, text, timestamptz)
  from public, anon, authenticated, service_role;

-- Contrat publié inchangé (signature, sources, issues). Stripe
-- (commerce_decide_grant_v1) et l'administration passent désormais par le
-- moteur commun. Un hommage non récupérable est refusé ('refused') : côté
-- Stripe la commande est suspendue et tracée (upgrade_refused).
create or replace function public.upgrade_memorial_access_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_source text,
  p_external_reference text
)
returns table (outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outcome text;
begin
  if p_memorial_id is null or p_owner_id is null
     or p_source is null or p_source not in ('direct_payment', 'admin')
     or nullif(btrim(p_external_reference), '') is null then
    raise exception 'invalid memorial upgrade request' using errcode = '22023';
  end if;
  v_outcome := public.premium_conversion_core_v1(p_memorial_id, p_owner_id, p_source, p_external_reference);
  return query select case when v_outcome = 'not_recoverable' then 'refused' else v_outcome end;
end;
$$;
revoke all on function public.upgrade_memorial_access_v1(uuid, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.upgrade_memorial_access_v1(uuid, uuid, text, text) to service_role;

-- Continuité de l'hommage à la conversion, quel que soit le circuit.
-- S'exécute APRÈS memorials_set_complete_term (ordre alphabétique des
-- déclencheurs BEFORE) :
--   F1 — un gratuit publié qui n'était plus publiquement consultable au
--        moment de la conversion reste privé : conversion_kept_private_at,
--        qui n'est PAS un retrait volontaire. Un hommage déjà retiré le
--        reste ; un hommage encore visible le reste ; un brouillon reste un
--        brouillon. La révision de visibilité avance (11-B) pour qu'une
--        action familiale préparée avant la conversion soit relue.
--   A3 §7 — un hommage déjà publié mais hors ligne (édition) démarre ses
--        dix années à la conversion effective, comme un hommage en ligne.
create function public.memorials_conversion_continuity_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_at timestamptz := coalesce(new.access_level_changed_at, clock_timestamp());
begin
  if old.status = 'published' and old.first_published_at is not null
     and old.voluntarily_withdrawn_at is null
     and not public.memorial_publication_entitled_v1(old, v_at) then
    new.conversion_kept_private_at := v_at;
    new.publication_visibility_revision := old.publication_visibility_revision + 1;
  end if;

  if old.first_published_at is not null and old.complete_started_at is null
     and new.complete_started_at is null and new.complete_pending_publication then
    new.complete_pending_publication := false;
    new.complete_started_at := v_at;
    new.complete_until := ((v_at at time zone 'UTC') + interval '10 years') at time zone 'UTC';
    new.complete_recovery_until := ((new.complete_until at time zone 'UTC') + interval '3 months') at time zone 'UTC';
    new.complete_archive_until := ((new.complete_recovery_until at time zone 'UTC') + interval '12 months') at time zone 'UTC';
  end if;
  return new;
end;
$$;
revoke all on function public.memorials_conversion_continuity_v1() from public, anon, authenticated, service_role;
create trigger memorials_t2_conversion_continuity
  before update of access_level on public.memorials
  for each row
  when (old.access_level = 'avis' and new.access_level = 'complet')
  execute function public.memorials_conversion_continuity_v1();

-- ---------------------------------------------------------------------
-- D. Prévisualisation et consommation de clé
-- ---------------------------------------------------------------------
-- État réel de l'hommage, relu en base (écran de résultat).
create function public.premium_conversion_state_v1(p_memorial_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'accessLevel', m.access_level,
    'status', m.status,
    'everPublished', m.first_published_at is not null,
    'publiclyVisible', public.memorial_publicly_visible_v1(m.id, clock_timestamp()),
    'withdrawn', m.voluntarily_withdrawn_at is not null,
    'keptPrivate', m.conversion_kept_private_at is not null,
    'pendingPublication', m.complete_pending_publication,
    'convertedAt', m.access_level_changed_at,
    'completeStartedAt', m.complete_started_at,
    'completeUntil', m.complete_until)
  from public.memorials m where m.id = p_memorial_id;
$$;
revoke all on function public.premium_conversion_state_v1(uuid) from public, anon, authenticated, service_role;

-- Décision commune (prévisualisation et consommation). Lit sans verrou ;
-- la consommation l'appelle après avoir pris ses verrous.
create function public.premium_key_conversion_check_v1(
  p_owner_id uuid, p_memorial_id uuid, p_key_hash text, p_now timestamptz
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  e public.entitlements%rowtype;
  m public.memorials%rowtype;
  r heritage_hh1.rights%rowtype;
  c heritage_hh1.consumptions%rowtype;
begin
  select * into m from public.memorials where id = p_memorial_id and owner_id = p_owner_id;
  if not found then return '{"outcome":"refused"}'; end if;
  select * into e from public.entitlements where activation_key_hash = p_key_hash;
  if not found then return '{"outcome":"key_invalid"}'; end if;

  select * into c from heritage_hh1.consumptions where entitlement_id = e.id;
  if found then
    -- Clé retenue en incident (décision acceptée, hommage non converti) :
    -- jamais présentée comme une conversion, jamais réutilisable.
    if c.outcome = 'held' then
      return '{"outcome":"key_held"}';
    end if;
    if c.memorial_id = m.id and c.owner_id = p_owner_id then
      return jsonb_build_object('outcome', 'converted', 'entitlement', e.id);
    end if;
    return '{"outcome":"key_invalid"}';
  end if;

  select * into r from heritage_hh1.rights where id = e.id;
  if e.status <> 'available' or e.access_level is distinct from 'complet'
     or exists (select 1 from public.memorials x where x.entitlement_id = e.id)
     or (r.id is not null and r.state <> 'available') then
    return '{"outcome":"key_invalid"}';
  end if;
  if r.id is not null and r.expires_at is not null and p_now >= r.expires_at then
    return '{"outcome":"key_expired"}';
  end if;
  if exists (select 1 from heritage_hh1.operations o where o.right_id = e.id and o.state = 'reserved') then
    return '{"outcome":"key_pending"}';
  end if;

  if m.permanently_deleted_at is not null or m.status = 'archived' then
    return '{"outcome":"memorial_closed"}';
  end if;
  -- Premium actif : refus, la clé n'est pas consommée.
  if m.access_level = 'complet' then
    return '{"outcome":"already_premium"}';
  end if;
  if exists (select 1 from heritage_hh1.operations o
              where o.kind = 'redeem' and o.state = 'reserved'
                and o.parameters->>'memorialId' = m.id::text) then
    return '{"outcome":"conversion_pending"}';
  end if;
  if not public.memorial_conversion_recoverable_v1(m, p_now) then
    return '{"outcome":"not_recoverable"}';
  end if;
  if exists (select 1 from public.memorial_deletion_intents i
              where i.memorial_id = m.id and i.expires_at > p_now) then
    return '{"outcome":"deletion_pending"}';
  end if;
  if not public.owner_email_verified_v1(p_owner_id) then
    return '{"outcome":"email_unverified"}';
  end if;
  -- Un paiement Stripe engagé ou à décider : la clé n'est pas consommée,
  -- aucun double encaissement n'est provoqué. Une session simplement
  -- ouverte n'est pas un paiement ; le rapprochement l'expire ensuite
  -- (must_expire) et un paiement tardif devient un excédent tracé.
  if exists (select 1 from public.commerce_orders o
              where o.memorial_id = m.id
                and ((o.payment_state in ('paid', 'no_charge') and o.grant_state in ('pending', 'held'))
                     or o.payment_state in ('creating', 'unknown', 'processing'))) then
    return '{"outcome":"payment_in_progress"}';
  end if;
  return jsonb_build_object(
    'outcome', 'eligible',
    'entitlement', e.id,
    'managed', r.id is not null,
    'origin', coalesce(r.origin, case when e.source = 'etsy' then 'historical_etsy' else 'historical_unknown' end),
    'keyExpiresAt', r.expires_at);
end;
$$;
revoke all on function public.premium_key_conversion_check_v1(uuid, uuid, text, timestamptz)
  from public, anon, authenticated, service_role;

-- Prévisualisation : aucune écriture, aucun verrou.
create function public.preview_memorial_key_conversion_v1(
  p_owner_id uuid, p_auth_user_id uuid, p_memorial_id uuid, p_key_hash text
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v jsonb;
begin
  if p_owner_id is null or p_auth_user_id is null or p_memorial_id is null
     or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
     or not exists (select 1 from public.owners o where o.id = p_owner_id and o.auth_user_id = p_auth_user_id) then
    return '{"outcome":"refused"}';
  end if;
  v := public.premium_key_conversion_check_v1(p_owner_id, p_memorial_id, p_key_hash, clock_timestamp());
  if v->>'outcome' = 'refused' then return v; end if;
  -- Un droit HH1 géré ne se consomme que par le protocole T1 (autorité
  -- indépendante) : tant qu'il n'est pas raccordé au runtime, la famille
  -- l'apprend avant toute confirmation.
  if v->>'outcome' = 'eligible' and (v->>'managed')::boolean then
    v := jsonb_build_object('outcome', 'authority_required');
  end if;
  return (v - 'entitlement' - 'managed' - 'origin')
    || jsonb_build_object('state', public.premium_conversion_state_v1(p_memorial_id));
end;
$$;
revoke all on function public.preview_memorial_key_conversion_v1(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.preview_memorial_key_conversion_v1(uuid, uuid, uuid, text) to service_role;

-- Consommation directe (clé historique non gérée). Idempotente par tentative (réponse perdue) et par
-- (clé, hommage, famille) (réessai avec une nouvelle tentative). Toute
-- issue autre que 'converted' laisse la clé intacte.
create function public.convert_memorial_with_activation_key_v1(
  p_owner_id uuid, p_auth_user_id uuid, p_memorial_id uuid, p_key_hash text, p_attempt_id uuid
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  c heritage_hh1.consumptions%rowtype;
  v_entitlement uuid;
  v jsonb;
  v_outcome text;
  v_at timestamptz;
begin
  if p_owner_id is null or p_auth_user_id is null or p_memorial_id is null or p_attempt_id is null
     or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
     or not exists (select 1 from public.owners o where o.id = p_owner_id and o.auth_user_id = p_auth_user_id) then
    return '{"outcome":"refused"}';
  end if;

  select * into c from heritage_hh1.consumptions where attempt_id = p_attempt_id;
  if found then
    if c.owner_id = p_owner_id and c.memorial_id = p_memorial_id and c.key_hash = p_key_hash
       and c.outcome = 'converted' then
      return jsonb_build_object('outcome', 'converted', 'state', public.premium_conversion_state_v1(c.memorial_id));
    end if;
    return '{"outcome":"refused"}';
  end if;

  select e.id into v_entitlement from public.entitlements e where e.activation_key_hash = p_key_hash;
  if not found then return '{"outcome":"key_invalid"}'; end if;

  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(v_entitlement::text));
  perform 1 from public.entitlements e
    where e.id = v_entitlement and e.activation_key_hash = p_key_hash for update;
  if not found then return '{"outcome":"key_invalid"}'; end if;
  perform 1 from public.memorials m where m.id = p_memorial_id and m.owner_id = p_owner_id for update;
  if not found then return '{"outcome":"refused"}'; end if;

  -- Tentative concurrente portant le même identifiant : relue sous verrou.
  select * into c from heritage_hh1.consumptions where attempt_id = p_attempt_id;
  if found then
    if c.owner_id = p_owner_id and c.memorial_id = p_memorial_id and c.key_hash = p_key_hash
       and c.outcome = 'converted' then
      return jsonb_build_object('outcome', 'converted', 'state', public.premium_conversion_state_v1(c.memorial_id));
    end if;
    return '{"outcome":"refused"}';
  end if;

  v := public.premium_key_conversion_check_v1(p_owner_id, p_memorial_id, p_key_hash, clock_timestamp());
  if v->>'outcome' = 'converted' then
    return jsonb_build_object('outcome', 'converted', 'state', public.premium_conversion_state_v1(p_memorial_id));
  end if;
  if v->>'outcome' <> 'eligible' or (v->>'entitlement')::uuid <> v_entitlement then
    return jsonb_build_object('outcome', v->>'outcome');
  end if;
  -- Chemin direct : clés historiques non gérées seulement (durabilité
  -- identique à /activate). Un droit HH1 géré passe par la projection T1.
  if (v->>'managed')::boolean then
    return '{"outcome":"authority_required"}';
  end if;

  v_outcome := public.premium_conversion_core_v1(p_memorial_id, p_owner_id, 'activation_key', 'key:' || v_entitlement);
  if v_outcome <> 'upgraded' then
    -- Toutes les causes ont été vérifiées sous les mêmes verrous.
    raise exception 'premium key conversion diverged: %', v_outcome using errcode = 'HT409';
  end if;
  select m.access_level_changed_at into v_at from public.memorials m where m.id = p_memorial_id;

  update public.entitlements
     set status = 'redeemed', owner_id = p_owner_id, redeemed_at = v_at
   where id = v_entitlement and status = 'available';
  if not found then
    raise exception 'premium key conversion diverged: entitlement' using errcode = 'HT409';
  end if;

  insert into heritage_hh1.consumptions
    (entitlement_id, memorial_id, owner_id, attempt_id, key_hash, managed, origin, key_expires_at, consumed_at, outcome)
  values
    (v_entitlement, p_memorial_id, p_owner_id, p_attempt_id, p_key_hash, false,
     v->>'origin', (v->>'keyExpiresAt')::timestamptz, v_at, 'converted');

  return jsonb_build_object('outcome', 'converted', 'state', public.premium_conversion_state_v1(p_memorial_id));
end;
$$;
revoke all on function public.convert_memorial_with_activation_key_v1(uuid, uuid, uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.convert_memorial_with_activation_key_v1(uuid, uuid, uuid, text, uuid) to service_role;

-- ---------------------------------------------------------------------
-- E. Protocole T1 : consommation d'un droit HH1 géré (redeem)
-- ---------------------------------------------------------------------
-- Mêmes frontières que T1 (porte de test fermée en production, aucun
-- EXECUTE client) : réservation sous verrous avec toutes les conditions de
-- la conversion, confirmation par l'autorité indépendante hors base,
-- projection idempotente datée de la décision, rejeu identique.
create or replace function heritage_hh1.reserve(
  op_id uuid, op_scope uuid, target_id uuid, op_kind text, request jsonb, candidate_hash text,
  expected_revision integer default null, expected_hash text default null,
  expected_expiry timestamptz default null, expected_origin text default null, replay_months integer default null
) returns heritage_hh1.operations language plpgsql set search_path = '' as $$
declare
  old_operation heritage_hh1.operations%rowtype;
  entitlement public.entitlements%rowtype;
  managed heritage_hh1.rights%rowtype;
  expiry timestamptz;
  revision integer := 0;
  v_origin text := request->>'origin';
  baseline_origin text;
  v_check jsonb;
begin
  if (select enabled from heritage_hh1.gate where singleton) is distinct from true then
    raise exception 'HH1 writes closed' using errcode = '42501';
  end if;
  if op_id is null or op_scope is null or target_id is null or request is null
     or jsonb_typeof(request) <> 'object' or op_kind is null
     or op_kind not in ('issue','replace','invalidate','revoke','extend','redeem')
     or request->>'actorId' is null or request->>'authorizationId' is distinct from op_scope::text
     or request->>'operationId' is distinct from op_id::text or request->>'rightId' is distinct from target_id::text
     or request->>'kind' is distinct from op_kind
     or request - array['operationId','rightId','authorizationId','actorId','kind','origin',
       'provenanceRef','offerId','policyVersion','extendUntil','memorialId'] <> '{}'::jsonb
     -- 14-T2 : seule la consommation (redeem) désigne un hommage, et rien d'autre.
     or (op_kind = 'redeem') <> (request ? 'memorialId')
     or (op_kind = 'redeem' and (coalesce(request->>'memorialId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(request->>'origin', request->>'provenanceRef', request->>'offerId',
                   request->>'policyVersion', request->>'extendUntil') is not null)) then
    raise exception 'Invalid HH1 reservation' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(14101, pg_catalog.hashtext(op_scope::text));
  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(target_id::text));
  select * into old_operation from heritage_hh1.operations where scope = op_scope;
  if found then
    if old_operation.id <> op_id or old_operation.right_id <> target_id or old_operation.kind <> op_kind
       or old_operation.parameters <> request then
      raise exception 'HH1 operation parameters changed' using errcode = '23505';
    end if;
    return old_operation;
  end if;
  select * into entitlement from public.entitlements where id = target_id for update;
  if op_kind = 'issue' then
    -- Only the isolated, attestation-aware replay adapter supplies this
    -- value. A backup may predate a policy used by a confirmed issuance.
    if expected_revision = 0 and replay_months is not null then
      insert into heritage_hh1.policies (origin,version,months)
        values (v_origin,(request->>'policyVersion')::integer,replay_months)
        on conflict (origin,version) do nothing;
      if not exists (select from heritage_hh1.policies p where p.origin = v_origin
          and p.version::text = request->>'policyVersion' and p.months = replay_months) then
        raise exception 'HH1 replay policy mismatch' using errcode = 'HH409';
      end if;
    end if;
    if entitlement.id is not null or v_origin is null
       or v_origin not in ('stripe_direct','paid_gift','heritage_gift','professional','administrative')
       or request->>'offerId' is null or request->>'offerId' not in ('intemporel','musulman','juif','hindou')
       or (v_origin in ('stripe_direct','paid_gift','professional') and request->>'provenanceRef' is null)
       or (v_origin in ('paid_gift','heritage_gift','professional') and not exists (
         select from heritage_hh1.policies p where p.origin = v_origin
           and p.version::text = request->>'policyVersion'))
       or (v_origin in ('stripe_direct','administrative') and request->>'policyVersion' is not null) then
      raise exception 'Invalid HH1 issuance' using errcode = '22023';
    end if;
  else
    if not found or entitlement.status <> 'available' then
      raise exception 'HH1 right unavailable' using errcode = 'HH409';
    end if;
    select * into managed from heritage_hh1.rights where id = target_id;
    expiry := managed.expires_at;
    revision := coalesce(managed.revision, 0);
    baseline_origin := coalesce(managed.origin, case when entitlement.source = 'etsy'
      then 'historical_etsy' else 'historical_unknown' end);
    if op_kind in ('replace','invalidate','extend','redeem') and entitlement.activation_key_hash is null then
      raise exception 'HH1 has no current key' using errcode = 'HH409';
    end if;
    if op_kind = 'extend' and (expiry is null or request->>'extendUntil' is null
       or (request->>'extendUntil')::timestamptz <= expiry) then
      raise exception 'HH1 requires a known expiry and a later extension' using errcode = '22023';
    end if;
    -- 14-T2 : la consommation verrouille l'hommage (même ordre que la
    -- conversion directe : droit, entitlement, hommage) puis vérifie, sous
    -- ce verrou, toutes les conditions de la conversion. Un rejeu
    -- (expected_revision fourni) applique une décision déjà prise.
    if op_kind = 'redeem' then
      perform 1 from public.memorials m where m.id = (request->>'memorialId')::uuid for update;
      if expected_revision is null then
        v_check := public.premium_key_conversion_check_v1((request->>'actorId')::uuid,
          (request->>'memorialId')::uuid, entitlement.activation_key_hash, clock_timestamp());
        if v_check->>'outcome' is distinct from 'eligible' then
          raise exception 'HH1 redemption refused: %', coalesce(v_check->>'outcome', 'refused') using errcode = 'HH409';
        end if;
      end if;
    end if;
    if entitlement.activation_key_hash is not null then
      insert into heritage_hh1.fingerprints values (entitlement.activation_key_hash,target_id)
        on conflict (hash) do nothing;
    end if;
  end if;
  if expected_revision is not null and
     (revision <> expected_revision or entitlement.activation_key_hash is distinct from expected_hash
       or expiry is distinct from expected_expiry or baseline_origin is distinct from expected_origin) then
    raise exception 'HH1 replay prior state mismatch' using errcode = 'HH409';
  end if;
  if candidate_hash is not null then
    perform pg_catalog.pg_advisory_xact_lock(14103, pg_catalog.hashtext(candidate_hash));
  end if;
  if (op_kind in ('issue','replace')) <> (candidate_hash is not null)
     or candidate_hash is not null and exists (
       select from public.entitlements where activation_key_hash = candidate_hash) then
    raise exception 'Invalid or reused HH1 fingerprint' using errcode = '23505';
  end if;
  if candidate_hash is not null then
    insert into heritage_hh1.fingerprints values (candidate_hash,target_id);
  end if;
  insert into heritage_hh1.operations
    (id,scope,right_id,kind,parameters,prior_hash,prior_expiry,prior_revision,prior_origin,next_hash)
    values (op_id,op_scope,target_id,op_kind,request,entitlement.activation_key_hash,expiry,revision,baseline_origin,candidate_hash)
    returning * into old_operation;
  return old_operation;
end
$$;

create or replace function heritage_hh1.project(
  op_id uuid, generation integer, attestation_digest text, accepted boolean,
  decided timestamptz, expires timestamptz
) returns text language plpgsql set search_path = '' as $$
declare
  op heritage_hh1.operations%rowtype;
  entitlement public.entitlements%rowtype;
  prior heritage_hh1.rights%rowtype;
  policy heritage_hh1.policies%rowtype;
  effective_expiry timestamptz;
  effective_hash text;
  effective_state text := 'available';
  v_conversion text;
  v_memorial public.memorials%rowtype;
  v_event uuid;
  v_outcome text;
  v_held text;
begin
  if (select enabled from heritage_hh1.gate where singleton) is distinct from true then
    raise exception 'HH1 writes closed' using errcode = '42501';
  end if;
  if attestation_digest is null or attestation_digest !~ '^[0-9a-f]{64}$'
     or decided is null or generation is null or accepted is null then
    raise exception 'Invalid HH1 decision' using errcode = '22023';
  end if;
  select * into strict op from heritage_hh1.operations where id = op_id;
  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(op.right_id::text));
  select * into entitlement from public.entitlements where id = op.right_id for update;
  select * into strict op from heritage_hh1.operations where id = op_id for update;
  if op.state <> 'reserved' then
    if op.proof_digest = attestation_digest then return op.state; end if;
    raise exception 'HH1 decision divergence' using errcode = 'HH409';
  end if;
  if generation <> op.authority_generation then
    raise exception 'HH1 stale decision' using errcode = 'HH409';
  end if;
  if not accepted then
    update heritage_hh1.operations set state='cancelled',proof_digest=attestation_digest,decided_at=decided where id=op_id;
    return 'cancelled';
  end if;

  if op.kind = 'issue' then
    if entitlement.id is not null then raise exception 'HH1 target already exists' using errcode = 'HH409'; end if;
    select * into policy from heritage_hh1.policies
      where origin = op.parameters->>'origin' and version::text = op.parameters->>'policyVersion';
    if found then effective_expiry := ((decided at time zone 'UTC') + make_interval(months => policy.months)) at time zone 'UTC'; end if;
    effective_hash := op.next_hash;
  else
    select * into prior from heritage_hh1.rights where id = op.right_id;
    if entitlement.status is distinct from 'available'
       or entitlement.activation_key_hash is distinct from op.prior_hash
       or coalesce(prior.revision,0) <> op.prior_revision or prior.expires_at is distinct from op.prior_expiry
       or coalesce(prior.origin, case when entitlement.source='etsy' then 'historical_etsy' else 'historical_unknown' end)
         is distinct from op.prior_origin then
      raise exception 'HH1 projection prior state mismatch' using errcode = 'HH409';
    end if;
    effective_expiry := case when op.kind = 'extend' then (op.parameters->>'extendUntil')::timestamptz else op.prior_expiry end;
    if op.kind = 'extend' and effective_expiry <= decided then
      raise exception 'HH1 extension already expired' using errcode = 'HH409';
    end if;
    if op.kind = 'replace' and decided >= op.prior_expiry then
      raise exception 'HH1 replacement expired' using errcode = 'HH409';
    end if;
    -- 14-T2 : une clé se consomme strictement avant son échéance, à
    -- l'instant décidé par l'autorité, jamais dans le futur de la base.
    if op.kind = 'redeem' and decided >= op.prior_expiry then
      raise exception 'HH1 redemption expired' using errcode = 'HH409';
    end if;
    if op.kind = 'redeem' and decided > clock_timestamp() then
      raise exception 'HH1 decision ahead of the database clock' using errcode = 'HH409';
    end if;
    effective_hash := case when op.kind in ('extend','redeem') then op.prior_hash else op.next_hash end;
    if op.kind = 'revoke' then effective_state := 'revoked'; end if;
    if op.kind = 'redeem' then effective_state := 'redeemed'; end if;
  end if;
  if expires is distinct from effective_expiry then
    raise exception 'HH1 decision expiry mismatch' using errcode = 'HH409';
  end if;

  update heritage_hh1.operations set state='applied',proof_digest=attestation_digest,decided_at=decided where id=op_id;
  -- 14-T2 : une décision acceptée est TERMINALE pour la clé. Le droit est
  -- toujours consommé, la consommation toujours journalisée à l'instant
  -- décidé ; jamais projetée en annulation (la clé ne redevient jamais
  -- disponible après une acceptation de l'autorité). Son issue métier est
  -- déterminée À L'INSTANT DÉCIDÉ, à partir des seuls faits durables :
  --   * fermeture définitive (11-C, rejouée avant HH1 avec son instant
  --     d'origine) : fermée au plus tard à l'instant décidé -> retenue
  --     (held, memorial_closed) ; fermée après -> la conversion a précédé
  --     la fermeture (converted), sans aucune écriture sur l'hommage fermé
  --     (jamais de résurrection) ;
  --   * même référence déjà projetée sur cet hommage -> converted (rejeu) ;
  --   * déjà Premium par un autre circuit, non récupérable à l'instant
  --     décidé, autre famille -> retenue (held), jamais un double droit ;
  --   * sinon conversion par le moteur commun, datée de la décision.
  -- Le reste de l'état (retrait, édition, suppression demandée, paiement
  -- en attente) ne change pas l'issue. Une adresse non vérifiée suspend la
  -- projection sans fixer d'issue (voir ci-dessous). Un rejeu après
  -- restauration redonne donc le même résultat métier.
  if op.kind = 'redeem' then
    select * into v_memorial from public.memorials m
     where m.id = (op.parameters->>'memorialId')::uuid for update;
    select ev.memorial_id into v_event from public.memorial_access_events ev
     where ev.source = 'activation_key' and ev.external_reference = 'key:' || op.right_id;
    if v_event is not null then
      if v_event = v_memorial.id then v_outcome := 'converted'; else v_held := 'refused'; end if;
    elsif v_memorial.id is null then
      -- Hommage absent de la base restaurée : situation non résolue, le
      -- rejeu s'arrête (rien n'est projeté, la clé reste réservée).
      raise exception 'HH1 redemption target missing' using errcode = 'HH409';
    elsif v_memorial.permanently_deleted_at is not null and v_memorial.permanently_deleted_at > decided then
      v_outcome := 'converted';
    elsif v_memorial.permanently_deleted_at is not null or v_memorial.status = 'archived' then
      v_held := 'memorial_closed';
    elsif v_memorial.owner_id is distinct from (op.parameters->>'actorId')::uuid then
      v_held := 'refused';
    elsif v_memorial.access_level = 'complet' then
      v_held := 'already_premium';
    else
      begin
        v_conversion := public.premium_conversion_core_v1(v_memorial.id,
          (op.parameters->>'actorId')::uuid, 'activation_key', 'key:' || op.right_id, decided);
      exception
        when sqlstate 'HV403' then
          -- Adresse de la famille non vérifiée à cet instant (garde QG-004b,
          -- jamais contournée) : situation non résolue, PAS une issue. Rien
          -- n'est projeté, l'opération reste réservée (la clé n'est pas
          -- réutilisable) ; la projection reprend, avec la même issue et les
          -- mêmes dates, une fois l'adresse vérifiée.
          raise exception 'HH1 redemption awaiting owner email verification' using errcode = 'HV403';
        when sqlstate 'HD409' then
          v_conversion := 'refused';
      end;
      if v_conversion = 'upgraded' then v_outcome := 'converted';
      elsif v_conversion = 'not_recoverable' then v_held := 'not_recoverable';
      else v_held := 'refused';
      end if;
    end if;
    if v_held is not null then v_outcome := 'held'; end if;
  end if;
  if op.kind = 'issue' then
    insert into public.entitlements(id,source,offer_id,status,access_level,activation_key_hash,created_at)
      values(op.right_id,'direct',op.parameters->>'offerId','available','complet',effective_hash,decided);
    insert into heritage_hh1.rights values (op.right_id,op.parameters->>'origin',
      (op.parameters->>'provenanceRef')::uuid,policy.version,decided,effective_expiry,1,effective_hash,effective_state);
  else
    insert into heritage_hh1.rights values (op.right_id,op.prior_origin,
      prior.provenance_ref,prior.policy_version,coalesce(prior.issued_at,entitlement.created_at),
      effective_expiry,op.prior_revision+1,effective_hash,effective_state)
      on conflict (id) do update set expires_at=excluded.expires_at,revision=excluded.revision,
        current_hash=excluded.current_hash,state=excluded.state;
    -- 14-T2 : un droit consommé porte sa famille et l'instant décidé.
    update public.entitlements set status=effective_state,activation_key_hash=effective_hash,
        owner_id=case when op.kind = 'redeem' then (op.parameters->>'actorId')::uuid else owner_id end,
        redeemed_at=case when op.kind = 'redeem' then decided else redeemed_at end
      where id=op.right_id;
    if op.kind = 'redeem' then
      insert into heritage_hh1.consumptions
        (entitlement_id, memorial_id, owner_id, attempt_id, key_hash, managed, origin, key_expires_at, consumed_at,
         operation_id, outcome, held_reason)
      values
        (op.right_id, (op.parameters->>'memorialId')::uuid, (op.parameters->>'actorId')::uuid, op.scope,
         op.prior_hash, true, op.prior_origin, op.prior_expiry, decided, op.id, v_outcome, v_held);
    end if;
  end if;
  return 'applied';
end
$$;

revoke all on all functions in schema heritage_hh1 from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- F. Le chemin historique (/activate) retrouve l'hommage converti
-- ---------------------------------------------------------------------
-- redeem_entitlement (inchangé) lit l'hommage d'un droit « redeemed » par
-- cette fonction : la même famille qui ressaisit sa clé est conduite vers
-- l'hommage converti au lieu d'une anomalie HH500. Une autre famille reste
-- refusée (HH403) avant cette lecture.
create or replace function public.lock_entitlement_memorial_for_deletion_v1(p_entitlement_id uuid)
returns table (memorial_id uuid, permanently_deleted_at timestamptz)
language sql security definer set search_path = ''
as $$
  select m.id, m.permanently_deleted_at from public.memorials m
   where m.entitlement_id = p_entitlement_id
      or m.id = (select c.memorial_id from heritage_hh1.consumptions c where c.entitlement_id = p_entitlement_id)
   for share;
$$;
revoke all on function public.lock_entitlement_memorial_for_deletion_v1(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.lock_entitlement_memorial_for_deletion_v1(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
