-- HERITAGE HOMMAGE — 13-L1 (Chef 13) : RETOUR ARRIÈRE CONDITIONNEL.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement ;
-- uniquement sur décision explicite du QG, coordonnée avec le Chef 15
-- (validation Chef 11 L0 § 10). Rétablit exactement l'état du SHA de départ
-- 0de6312c (définitions sources rejouées telles quelles, droits rétablis
-- après C3), puis la migration L1 peut être réappliquée.
--
-- ORDRE : d'abord le retour arrière Netlify vers un build qui n'appelle pas
-- begin_guest_draft_transfer_v2 (code antérieur à L1), ensuite ce fichier.
--
-- REFUSÉ, SANS RIEN CHANGER, dès qu'une donnée Épure ou un changement de
-- collection existe (avenant V1.2 art. 7, Chef 11 § 10) : aucun choix
-- artistique supprimé, aucune conversion silencieuse vers Intemporel, aucun
-- instantané supprimé. Dans ce cas, fermer Épure aux nouveaux choix
-- (COLLECTIONS.epure.openToFamilies = false, état par défaut) et corriger
-- de façon ciblée par une NOUVELLE migration préservant les données.
--
-- La colonne memorial_published_snapshots.skin_id n'est retirée que si
-- chaque valeur est égale à memorials.skin_id (aucune information perdue).
--
-- 13-L1-R1 (réserve Chef 11 13-L1-S5-01) — STABILITÉ DE LA GARDE :
--   1. Le script exige READ COMMITTED : chaque instruction voit alors les
--      données committées au moment où elle s'exécute ; aucun instantané
--      antérieur aux verrous ne peut être réutilisé par la garde.
--   2. Les trois tables examinées par la garde sont verrouillées en
--      ACCESS EXCLUSIVE, en UNE instruction, avant la garde et jusqu'au
--      commit. Ordre fixe : memorials, memorial_published_snapshots,
--      memorial_edit_audit_events — l'ordre des contrats existants (verrou
--      du mémorial, puis instantané, puis audit). Toutes les opérations DDL
--      qui suivent portent sur ces tables ou sur des fonctions : aucun
--      verrou n'est renforcé plus tard dans la transaction.
--   3. lock_timeout = 5 s : si une transaction en cours (familiale ou
--      autre) tient l'une des tables, le script ATTEND au plus 5 s qu'elle
--      se termine normalement, puis s'arrête (SQLSTATE 55P03) et la
--      transaction est annulée en entier — aucune modification partielle,
--      aucune transaction tierce interrompue. Relancer plus tard.
--   Impact : pendant l'exécution (et l'attente bornée), lectures et
--   écritures de ces tables patientent — maintenance isolée (Chef 15).
--   Les quatre conditions de refus et le SQLSTATE 55000 sont inchangés.
begin;

do $isolation$
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception '13-L1 rollback requires READ COMMITTED (found %)', current_setting('transaction_isolation')
      using errcode = '25000';
  end if;
end;
$isolation$;

set local lock_timeout = '5s';

lock table public.memorials, public.memorial_published_snapshots, public.memorial_edit_audit_events
  in access exclusive mode;

-- Garde : exécutée APRÈS l'acquisition des trois verrous ; plus aucune
-- écriture concurrente ne peut s'intercaler avant le commit.
do $guard$
begin
  if exists (select 1 from public.memorials where skin_id = 'epure')
     or exists (select 1 from public.memorial_published_snapshots where skin_id = 'epure')
     or exists (select 1 from public.memorial_edit_audit_events where operation = 'configuration.skin')
     or exists (
       select 1 from public.memorial_published_snapshots s join public.memorials m on m.id = s.memorial_id
        where m.permanently_deleted_at is null and s.skin_id is distinct from m.skin_id
     ) then
    raise exception '13-L1 rollback refused: Epure data or a collection change exists; keep the schema, close Epure to new choices, correct with a new migration'
      using errcode = '55000';
  end if;
  raise notice '13-L1 rollback: locks held, guard passed';
end;
$guard$;

-- create_free_memorial_v1 : définition du SHA de départ, rejouée telle quelle.
create or replace function public.create_free_memorial_v1(
  p_owner_id uuid,
  p_skin_id text,
  p_skin_variant text
)
returns table (outcome text, memorial_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.memorial_access_settings%rowtype;
  v_active integer;
  v_entitlement uuid;
  v_memorial uuid;
  v_now timestamptz := clock_timestamp();
begin
  if p_owner_id is null
     or p_skin_id is distinct from 'intemporel'
     or p_skin_variant is null
     or p_skin_variant not in ('light', 'dark') then
    raise exception 'invalid free memorial request' using errcode = '22023';
  end if;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  perform 1 from public.owners o where o.id = p_owner_id for update;
  if not found then
    return query select 'refused'::text, null::uuid;
    return;
  end if;
  select count(*) into v_active
    from public.memorials m
   where m.owner_id = p_owner_id
     and m.access_level = 'avis'
     and m.first_published_at is null
     and m.status <> 'archived'
     and (m.free_draft_until is null or v_now < m.free_draft_until);
  if v_active >= v_settings.free_active_drafts_per_owner then
    return query select 'free_draft_limit'::text, null::uuid;
    return;
  end if;
  insert into public.entitlements (source, offer_id, access_level)
  values ('direct', 'intemporel', 'avis')
  returning id into v_entitlement;
  select r.memorial_id into v_memorial
    from public.redeem_entitlement(v_entitlement, p_owner_id, 'person', p_skin_id, p_skin_variant) r;
  insert into public.memorial_access_events (memorial_id, owner_id, event, to_level, created_at)
  values (v_memorial, p_owner_id, 'free.created', 'avis', v_now);
  return query select 'created'::text, v_memorial;
end;
$$;

revoke all on function public.create_free_memorial_v1(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.create_free_memorial_v1(uuid, text, text) to service_role;

-- record_symbolic_offering_v1 : définition du SHA de départ, rejouée telle quelle.
create or replace function public.record_symbolic_offering_v1(
  p_slug text,
  p_kind text,
  p_idempotency_key uuid
)
returns table (outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_memorial_id uuid;
  v_status text;
  v_skin text;
  v_hidden jsonb;
  v_max_per_hour integer;
  v_max_per_day integer;
  v_limits public.symbolic_offering_rate_limits%rowtype;
begin
  if nullif(btrim(p_slug), '') is null
     or p_kind is null
     or p_kind not in ('bougie', 'lys', 'coeur')
     or p_idempotency_key is null then
    raise exception 'invalid symbolic offering request' using errcode = '22023';
  end if;

  select m.id, m.status, m.skin_id into v_memorial_id, v_status, v_skin
    from public.memorials as m
   where m.slug = p_slug
   for share;
  v_now := clock_timestamp();

  -- Published, Intemporel (the only skin the rubrique exists for), and
  -- visible in the LIVE published snapshot — what a visitor actually
  -- sees, never the draft. A malformed hiddenSections counts as "nothing
  -- hidden", exactly like lib/memorial/section-visibility.ts.
  if v_memorial_id is null or v_status is distinct from 'published' or v_skin is distinct from 'intemporel'
     or not public.memorial_publicly_visible_v1(v_memorial_id, v_now) then
    return query select 'refused'::text;
    return;
  end if;

  select s.content -> 'presentation' -> 'hiddenSections' into v_hidden
    from public.memorial_published_snapshots as s
   where s.memorial_id = v_memorial_id;

  if not found
     or (jsonb_typeof(v_hidden) = 'array' and v_hidden ? 'symbolicOfferings') then
    return query select 'refused'::text;
    return;
  end if;

  if not exists (
    select 1
      from public.symbolic_offering_eligibility as e
     where e.memorial_id = v_memorial_id
       and e.opens_at <= v_now
       and (e.closes_at is null or v_now < e.closes_at)
  ) then
    return query select 'refused'::text;
    return;
  end if;

  select st.max_per_hour, st.max_per_day into v_max_per_hour, v_max_per_day
    from public.symbolic_offering_settings as st
   where st.id;

  if v_max_per_hour is null or v_max_per_day is null then
    return query select 'refused'::text;
    return;
  end if;

  -- Per-memorial serialization point: from here to commit, one deposit at
  -- a time for this memorial.
  insert into public.symbolic_offering_rate_limits (memorial_id, hour_window_started_at, day_window_started_at)
  values (v_memorial_id, v_now, v_now)
  on conflict (memorial_id) do nothing;

  select * into v_limits
    from public.symbolic_offering_rate_limits as r
   where r.memorial_id = v_memorial_id
   for update;

  if exists (
    select 1
      from public.symbolic_offerings as o
     where o.memorial_id = v_memorial_id
       and o.idempotency_key = p_idempotency_key
  ) then
    return query select 'duplicate'::text;
    return;
  end if;

  if v_limits.hour_window_started_at <= v_now - interval '1 hour' then
    v_limits.hour_window_started_at := v_now;
    v_limits.hour_count := 0;
  end if;
  if v_limits.day_window_started_at <= v_now - interval '1 day' then
    v_limits.day_window_started_at := v_now;
    v_limits.day_count := 0;
  end if;

  if v_limits.hour_count >= v_max_per_hour or v_limits.day_count >= v_max_per_day then
    -- Keep any window reset just computed; never count the refusal.
    update public.symbolic_offering_rate_limits
       set hour_window_started_at = v_limits.hour_window_started_at,
           hour_count = v_limits.hour_count,
           day_window_started_at = v_limits.day_window_started_at,
           day_count = v_limits.day_count,
           updated_at = v_now
     where memorial_id = v_memorial_id;
    return query select 'rate_limited'::text;
    return;
  end if;

  update public.symbolic_offering_rate_limits
     set hour_window_started_at = v_limits.hour_window_started_at,
         hour_count = v_limits.hour_count + 1,
         day_window_started_at = v_limits.day_window_started_at,
         day_count = v_limits.day_count + 1,
         updated_at = v_now
   where memorial_id = v_memorial_id;

  insert into public.symbolic_offerings (memorial_id, kind, idempotency_key, created_at)
  values (v_memorial_id, p_kind, p_idempotency_key, v_now);

  return query select 'recorded'::text;
end;
$$;

revoke all on function public.record_symbolic_offering_v1(text, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_symbolic_offering_v1(text, text, uuid) to service_role;

-- set_memorial_withdrawal_v1 : définition du SHA de départ, rejouée telle quelle.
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
       and (m.voluntarily_withdrawn_at is not null) = p_withdraw then
      return 'confirmed';
    end if;
    return 'refused';
  end if;
  if (m.voluntarily_withdrawn_at is not null) = p_withdraw then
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
    or m.skin_id <> 'intemporel'
    or m.skin_variant is null or m.skin_variant not in ('light', 'dark')
    or not exists (
      select 1 from public.memorial_published_snapshots s
      join public.media photo
        on photo.memorial_id = s.memorial_id and photo.owner_id = m.owner_id
       and photo.id::text = s.content #>> '{hero,photo,mediaId}'
       and photo.media_type = 'photo' and photo.purpose = 'hero' and photo.status = 'ready'
      cross join lateral (select s.content #> '{hero,photo,crop}' as crop) hero
      where s.memorial_id = m.id and s.published_at >= m.first_published_at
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
         publication_visibility_revision = publication_visibility_revision + 1
   where id = m.id;
  return 'confirmed';
end;
$$;

revoke all on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint) from public, anon, authenticated, service_role;
grant execute on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint) to service_role;

-- commit_memorial_configuration_edit_v1 : définition du SHA de départ, rejouée telle quelle.
create or replace function public.commit_memorial_configuration_edit_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_expected_status text,
  p_expected_first_published_at timestamptz,
  p_target text,
  p_expected_value text,
  p_value text,
  p_mutation_targets text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_operation text;
begin
  if p_value is null or coalesce(cardinality(p_mutation_targets), 0) = 0 then
    raise exception 'invalid memorial configuration edit request' using errcode = '22023';
  end if;

  select m.* into v_memorial
  from public.memorials m
  where m.id = p_memorial_id
  for update;

  if not found or v_memorial.owner_id is distinct from p_owner_id then
    raise exception 'memorial edit refused' using errcode = '42501';
  end if;

  if v_memorial.status is distinct from p_expected_status
     or v_memorial.first_published_at is distinct from p_expected_first_published_at then
    raise exception 'memorial lifecycle changed' using errcode = '40001';
  end if;

  if v_memorial.permanently_deleted_at is not null or v_memorial.status='archived' then
    raise exception 'memorial lifecycle changed' using errcode='40001';
  end if;
  if p_target = 'language' then
    if v_memorial.first_published_at is not null then
      raise exception 'published memorial language is locked' using errcode='23514';
    end if;
    if v_memorial.language is distinct from p_expected_value then
      raise exception 'memorial configuration changed' using errcode = '40001';
    end if;
    update public.memorials set language = p_value where id = p_memorial_id;
    v_operation := 'configuration.language';
  elsif p_target = 'skinVariant' then
    if v_memorial.skin_variant is distinct from p_expected_value then
      raise exception 'memorial configuration changed' using errcode = '40001';
    end if;
    update public.memorials set skin_variant = p_value where id = p_memorial_id;
    v_operation := 'configuration.skin_variant';
  else
    raise exception 'unknown memorial configuration target' using errcode = '22023';
  end if;

  if v_memorial.first_published_at is not null then
    insert into public.memorial_edit_audit_events
      (memorial_id, actor_owner_id, operation, mutation_targets, memorial_status, draft_revision)
    values
      (p_memorial_id, p_owner_id, v_operation, p_mutation_targets, v_memorial.status, null);
  end if;
end;
$$;

revoke all on function public.commit_memorial_configuration_edit_v1(uuid, uuid, text, timestamptz, text, text, text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.commit_memorial_configuration_edit_v1(uuid, uuid, text, timestamptz, text, text, text, text[]) to service_role;

-- read_public_memorial_v1 : définition du SHA de départ, rejouée telle quelle.
create or replace function public.read_public_memorial_v1(p_slug text)
returns table (
  memorial_id uuid,
  slug text,
  skin text,
  skin_variant text,
  language text,
  access_level text,
  first_published_at timestamptz,
  published_at timestamptz,
  content jsonb,
  media jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id,
         m.slug,
         m.skin_id,
         s.skin_variant,
         m.language,
         m.access_level,
         m.first_published_at,
         s.published_at,
         s.content,
         coalesce((
           select jsonb_agg(
                    jsonb_build_object(
                      'media_id', md.id,
                      'purpose', md.purpose,
                      'storage_path', md.storage_path,
                      'width', md.width,
                      'height', md.height
                    )
                    order by md.purpose desc, md.id
                  )
             from public.media as md
            where md.memorial_id = m.id
              and md.status = 'ready'
              and (
                    (md.purpose = 'hero'
                     and s.content #>> '{hero,photo,mediaId}' = md.id::text)
                 or (md.purpose = 'gallery'
                     and jsonb_typeof(s.content #> '{gallery,items}') = 'array'
                     and exists (
                           select 1
                             from jsonb_array_elements(s.content #> '{gallery,items}') as item
                            where jsonb_typeof(item) = 'object'
                              and item ->> 'mediaId' = md.id::text
                         ))
                  )
         ), '[]'::jsonb)
    from public.memorials as m
    join public.memorial_published_snapshots as s on s.memorial_id = m.id
   where p_slug is not null
     and m.slug = p_slug
     and m.status = 'published'
     and public.memorial_publicly_visible_v1(m.id, now());
$$;

revoke all on function public.read_public_memorial_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.read_public_memorial_v1(text) to service_role;

-- read_memorial_republication_v1 : définition du SHA de départ, rejouée telle quelle.
create or replace function public.read_memorial_republication_v1(p_memorial_id uuid, p_owner_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'open', public.memorial_publicly_visible_v1(m.id, clock_timestamp()),
    'accessLevel', m.access_level, 'language', m.language,
    'skin', m.skin_id, 'skinVariant', m.skin_variant, 'slug', m.slug,
    'publishedSkinVariant', s.skin_variant,
    'firstPublishedAt', m.first_published_at, 'publishedAt', s.published_at,
    'revision', d.revision, 'draft', d.content, 'published', s.content,
    'photos', coalesce((
      select jsonb_object_agg(md.id::text, md.purpose)
        from public.media md
       where md.memorial_id = m.id and md.owner_id = m.owner_id
         and md.media_type = 'photo' and md.status = 'ready'
         and md.purpose in ('hero', 'gallery')
         and nullif(md.storage_path, '') is not null
    ), '{}'::jsonb),
    'latestVideos', case when m.access_level = 'complet' then coalesce((
      select jsonb_object_agg(v.draft_video_id,
        jsonb_build_object('version', v.id, 'status', v.status,
          'durationMs', v.verified_duration_ms,
          'playable', v.ready_at is not null and nullif(v.mux_playback_id, '') is not null
            and v.verified_duration_ms > 0))
        from (
          select distinct on (mv.draft_video_id) mv.*
            from public.memorial_videos mv
           where mv.memorial_id = m.id and mv.owner_id = m.owner_id
             and exists (
               select 1 from jsonb_array_elements(
                 case when jsonb_typeof(d.content #> '{video,items}') = 'array'
                      then d.content #> '{video,items}' else '[]'::jsonb end
               ) item where item ->> 'id' = mv.draft_video_id
             )
           order by mv.draft_video_id, (mv.status in ('reserved','uploading','processing')) desc, mv.created_at desc, mv.id desc
        ) v
    ), '{}'::jsonb) else '{}'::jsonb end,
    'publicVideos', case when m.access_level = 'complet' then coalesce((
      select jsonb_object_agg(v.draft_video_id,
        jsonb_build_object('version', v.id, 'durationMs', v.verified_duration_ms))
        from (
          select distinct on (mv.draft_video_id) mv.*
            from public.memorial_videos mv
           where mv.memorial_id = m.id and mv.owner_id = m.owner_id
             and mv.status in ('ready', 'superseded') and mv.ready_at <= s.published_at
             and nullif(mv.mux_playback_id, '') is not null and mv.verified_duration_ms > 0
             and exists (
               select 1 from jsonb_array_elements(
                 case when jsonb_typeof(s.content #> '{video,items}') = 'array'
                      then s.content #> '{video,items}' else '[]'::jsonb end
               ) item where item ->> 'id' = mv.draft_video_id
             )
           order by mv.draft_video_id, mv.ready_at desc
        ) v
    ), '{}'::jsonb) else '{}'::jsonb end
  )
  from public.memorials m
  join public.memorial_drafts d on d.memorial_id = m.id
  join public.memorial_published_snapshots s on s.memorial_id = m.id
  where m.id = p_memorial_id and m.owner_id = p_owner_id and m.status = 'published'
    and m.first_published_at is not null and nullif(btrim(m.slug), '') is not null;
$$;

revoke all on function public.read_memorial_republication_v1(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_memorial_republication_v1(uuid, uuid) to service_role;

-- commit_memorial_republication_v1 : définition du SHA de départ, rejouée telle quelle.
create or replace function public.commit_memorial_republication_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_basis jsonb,
  p_content jsonb,
  p_video_versions jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_basis jsonb;
  v_draft jsonb;
  v_published jsonb;
  v_gallery jsonb;
  v_videos jsonb;
  v_versions jsonb;
  v_now timestamptz;
begin
  -- Same lock order as draft edits and Mux transitions. Photo and video
  -- cleanup may lock media directly, so protect existing rows as well.
  select * into v_memorial from public.memorials where id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id then
    raise exception 'memorial republication refused' using errcode = '42501';
  end if;
  perform 1 from public.memorial_drafts where memorial_id = p_memorial_id for update;
  perform 1 from public.memorial_published_snapshots where memorial_id = p_memorial_id for update;
  perform 1 from public.media where memorial_id = p_memorial_id and purpose in ('hero', 'gallery')
    order by id for share;
  perform 1 from public.memorial_videos where memorial_id = p_memorial_id order by id for share;

  v_basis := public.read_memorial_republication_v1(p_memorial_id, p_owner_id);
  if v_basis is null or (v_basis ->> 'open') is distinct from 'true' then
    raise exception 'memorial republication window closed' using errcode = '23514';
  end if;
  -- The application compares the confirmed digest then passes the entire
  -- trusted basis. Rechecking it here binds the digest to the same draft
  -- revision, existing snapshot, configuration and precise Mux versions.
  if v_basis is distinct from p_basis then
    raise exception 'memorial republication changed' using errcode = '40001';
  end if;
  -- The existing BEFORE UPDATE trigger also enforces this on the write.
  if not public.owner_email_verified_v1(p_owner_id) then
    raise exception 'owner email address not verified' using errcode = 'HV403';
  end if;

  v_draft := v_basis -> 'draft';
  v_published := v_basis -> 'published';
  if jsonb_typeof(p_content) is distinct from 'object'
     or jsonb_typeof(p_video_versions) is distinct from 'object'
     or p_content -> 'contributions' is distinct from v_published -> 'contributions'
     or exists (
       select 1 from unnest(array['T04','T05','T06','T07','T08','A00','A04','A05','A06','A07','A08','A14','A15']) step
       where p_content -> 'guidedFlow' -> step is distinct from v_published -> 'guidedFlow' -> step
     ) then
    raise exception 'memorial republication changed a protected field' using errcode = '23514';
  end if;
  perform public.check_post_publication_content_v1(p_memorial_id,p_owner_id,v_published,p_content,v_published);
  if exists (
    select from unnest(array['shortPhrase','photo']) key
      where p_content -> 'hero' -> key is distinct from v_draft -> 'hero' -> key
  ) or (public.memorial_announced_ceremony_v1(p_memorial_id,p_owner_id) and exists (
    select from unnest(array['date','time','venueName','address','access','note']) key
      where p_content -> 'ceremony' -> key is distinct from v_draft -> 'ceremony' -> key
  )) then
    raise exception 'memorial republication changed' using errcode='40001';
  end if;
  if (v_basis -> 'photos' ->> (p_content #>> '{hero,photo,mediaId}')) is distinct from 'hero' then
    raise exception 'main photo unavailable' using errcode = 'HD422';
  end if;

  v_gallery := coalesce(p_content #> '{gallery,items}', '[]'::jsonb);
  if jsonb_typeof(v_gallery) is distinct from 'array' then
    raise exception 'invalid memorial gallery' using errcode = '23514';
  end if;
  if (v_memorial.access_level = 'avis' and jsonb_array_length(v_gallery) > 6)
     or exists (
       select 1 from jsonb_array_elements(v_gallery) photo
       where (v_basis -> 'photos' ->> (photo ->> 'mediaId')) is distinct from 'gallery'
          or not exists (
            select 1 from jsonb_array_elements(
              case when jsonb_typeof(v_draft #> '{gallery,items}') = 'array'
                   then v_draft #> '{gallery,items}' else '[]'::jsonb end
            ) item where item = photo
          )
     ) then
    raise exception 'gallery photo unavailable' using errcode = '23514';
  end if;

  v_videos := coalesce(p_content #> '{video,items}', '[]'::jsonb);
  if jsonb_typeof(v_videos) is distinct from 'array'
     or (v_memorial.access_level <> 'complet' and p_content ? 'video') then
    raise exception 'invalid memorial videos' using errcode = '23514';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_videos) item
    where (v_basis -> 'latestVideos' -> (item ->> 'id') ->> 'status') is distinct from 'ready'
       or (v_basis -> 'latestVideos' -> (item ->> 'id') ->> 'playable') is distinct from 'true'
  ) then
    raise exception 'memorial video not ready' using errcode = '40001';
  end if;
  select coalesce(jsonb_object_agg(item ->> 'id',
      v_basis -> 'latestVideos' -> (item ->> 'id') -> 'version'), '{}'::jsonb)
    into v_versions from jsonb_array_elements(v_videos) item;
  if v_versions is distinct from p_video_versions then
    raise exception 'memorial video version changed' using errcode = '40001';
  end if;
  if p_content = v_published
     and v_basis -> 'skinVariant' is not distinct from v_basis -> 'publishedSkinVariant'
     and not exists (
    select 1 from jsonb_each(v_versions) item
    where item.value is distinct from v_basis -> 'publicVideos' -> item.key -> 'version'
  ) then
    raise exception 'memorial already current' using errcode = '40001';
  end if;

  -- Only the published copy changes. No INSERT triggers, lifecycle
  -- transition or updates to the commercial dates or contribution rows.
  v_now := clock_timestamp();
  if not public.memorial_publicly_visible_v1(p_memorial_id, v_now) then
    raise exception 'memorial republication window closed' using errcode = '23514';
  end if;
  update public.memorial_published_snapshots
     set content = p_content, published_at = v_now, skin_variant = v_memorial.skin_variant
   where memorial_id = p_memorial_id;
end;
$$;

revoke all on function public.commit_memorial_republication_v1(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.commit_memorial_republication_v1(uuid, uuid, jsonb, jsonb, jsonb) to service_role;

drop function public.begin_guest_draft_transfer_v2(uuid, text, bigint, text, text, text);
drop trigger memorial_snapshots_seed_skin on public.memorial_published_snapshots;
drop function public.seed_published_skin_v1();
alter table public.memorial_published_snapshots drop column skin_id;

alter table public.memorials drop constraint memorials_skin_id_check;
alter table public.memorials add constraint memorials_skin_id_check
  check (skin_id in ('intemporel', 'musulman', 'juif', 'hindou'));

commit;
