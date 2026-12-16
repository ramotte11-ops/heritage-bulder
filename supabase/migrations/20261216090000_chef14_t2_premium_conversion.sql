-- Chef 14, 14-T2 — Conversion Premium commune (Stripe Direct, carte cadeau
-- payante, cadeau gratuit HERITAGE, lots professionnels, clés historiques).
--
-- Additive. Aucune donnée existante n'est réécrite, aucune date historique
-- n'est recalculée. Un seul moteur de droits côté hommage :
-- `premium_conversion_core_v1`, appelé par `upgrade_memorial_access_v1`
-- (Stripe, administration : contrat inchangé) et par la consommation de clé
-- `convert_memorial_with_activation_key_v1` (nouveau).
--
--   A. heritage_hh1.rights : état terminal 'redeemed' (clé consommée).
--   B. heritage_hh1.consumptions : journal en ajout seul, une clé -> un
--      hommage -> une tentative.
--   C. Moteur commun + correction F1 : un gratuit publié dont la
--      visibilité publique est échue reste PRIVÉ après conversion (la
--      famille seule décide de le remettre en ligne). Un hommage déjà publié
--      démarre ses dix années à la conversion, y compris s'il est hors ligne
--      pendant une édition.
--   D. Lecture de prévisualisation et consommation de clé.
--   E. Le chemin historique d'activation retrouve l'hommage converti.
--
-- Ordre des verrous (identique à T1 et à redeem_entitlement) :
--   verrou consultatif 14102(droit) -> entitlements (FOR UPDATE)
--   -> memorials (FOR UPDATE) -> 14103(empreinte, déclencheur T1).
-- Stripe prend commerce_orders -> memorials et ne touche jamais une clé :
-- aucune inversion. Aucun appel fournisseur n'a lieu dans ces fonctions.

begin;

-- ---------------------------------------------------------------------
-- A. État terminal d'un droit HH1 consommé
-- ---------------------------------------------------------------------
-- Le déclencheur T1 `guard_legacy_entitlement` exige que le statut de
-- l'entitlement reste égal à rights.state : la consommation écrit les deux
-- dans la même transaction. Un droit consommé n'est plus « available » :
-- reserve/project T1 le refusent ensuite (révocation, prolongation,
-- remplacement).
alter table heritage_hh1.rights drop constraint rights_state_check;
alter table heritage_hh1.rights
  add constraint rights_state_check check (state in ('available', 'revoked', 'redeemed'));

-- ---------------------------------------------------------------------
-- B. Journal de consommation
-- ---------------------------------------------------------------------
create table heritage_hh1.consumptions (
  entitlement_id uuid primary key references public.entitlements (id),
  memorial_id uuid not null unique references public.memorials (id),
  owner_id uuid not null references public.owners (id),
  attempt_id uuid not null unique,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  managed boolean not null,
  origin text not null check (origin in
    ('stripe_direct', 'paid_gift', 'heritage_gift', 'professional', 'administrative',
     'historical_etsy', 'historical_unknown')),
  key_expires_at timestamptz,
  consumed_at timestamptz not null,
  check (key_expires_at is null or consumed_at < key_expires_at)
);
comment on table heritage_hh1.consumptions is
  'Chef 14, 14-T2. Une ligne par clé consommée pour convertir un hommage existant. Ajout seul. Les dates sont celles de la conversion effective (memorials.access_level_changed_at).';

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
-- C. Moteur commun
-- ---------------------------------------------------------------------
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
-- ne convertit qu'un hommage (index unique du journal d'accès).
create function public.premium_conversion_core_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_source text,
  p_external_reference text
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

  -- Date de conversion effective : prise sous le verrou de l'hommage.
  v_now := clock_timestamp();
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
revoke all on function public.premium_conversion_core_v1(uuid, uuid, text, text)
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
--        moment de la conversion reste privé : la conversion pose le choix
--        de retrait (voluntarily_withdrawn_at) que seule la famille lève
--        (set_memorial_withdrawal_v1). Un hommage déjà retiré le reste ; un
--        hommage encore visible le reste ; un brouillon reste un brouillon.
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
    new.voluntarily_withdrawn_at := v_at;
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

comment on column public.memorials.voluntarily_withdrawn_at is
  'Owner publication choice. Expiry leaves it intact. 14-T2: a conversion of a published tribute that was no longer publicly visible sets it (same instant as access_level_changed_at), so only the family can put it back online.';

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
  return (v - 'entitlement' - 'managed' - 'origin')
    || jsonb_build_object('state', public.premium_conversion_state_v1(p_memorial_id));
end;
$$;
revoke all on function public.preview_memorial_key_conversion_v1(uuid, uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.preview_memorial_key_conversion_v1(uuid, uuid, uuid, text) to service_role;

-- Consommation. Idempotente par tentative (réponse perdue) et par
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
    if c.owner_id = p_owner_id and c.memorial_id = p_memorial_id and c.key_hash = p_key_hash then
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
    if c.owner_id = p_owner_id and c.memorial_id = p_memorial_id and c.key_hash = p_key_hash then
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

  v_outcome := public.premium_conversion_core_v1(p_memorial_id, p_owner_id, 'activation_key', 'key:' || v_entitlement);
  if v_outcome <> 'upgraded' then
    -- Toutes les causes ont été vérifiées sous les mêmes verrous.
    raise exception 'premium key conversion diverged: %', v_outcome using errcode = 'HT409';
  end if;
  select m.access_level_changed_at into v_at from public.memorials m where m.id = p_memorial_id;

  if (v->>'managed')::boolean then
    update heritage_hh1.rights set state = 'redeemed' where id = v_entitlement and state = 'available';
    if not found then
      raise exception 'premium key conversion diverged: right' using errcode = 'HT409';
    end if;
  end if;
  update public.entitlements
     set status = 'redeemed', owner_id = p_owner_id, redeemed_at = v_at
   where id = v_entitlement and status = 'available';
  if not found then
    raise exception 'premium key conversion diverged: entitlement' using errcode = 'HT409';
  end if;

  insert into heritage_hh1.consumptions
    (entitlement_id, memorial_id, owner_id, attempt_id, key_hash, managed, origin, key_expires_at, consumed_at)
  values
    (v_entitlement, p_memorial_id, p_owner_id, p_attempt_id, p_key_hash, (v->>'managed')::boolean,
     v->>'origin', (v->>'keyExpiresAt')::timestamptz, v_at);

  return jsonb_build_object('outcome', 'converted', 'state', public.premium_conversion_state_v1(p_memorial_id));
end;
$$;
revoke all on function public.convert_memorial_with_activation_key_v1(uuid, uuid, uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.convert_memorial_with_activation_key_v1(uuid, uuid, uuid, text, uuid) to service_role;

-- ---------------------------------------------------------------------
-- E. Le chemin historique (/activate) retrouve l'hommage converti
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
