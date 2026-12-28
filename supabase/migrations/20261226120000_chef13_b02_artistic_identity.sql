-- HERITAGE HOMMAGE — 13-B.02 : persistance de l'identité artistique.
--
-- STATUT : NON APPLIQUÉE. Qualifiée sur PostgreSQL jetable uniquement.
-- Application distante réservée à une mission QG distincte. ORDRE : cette
-- migration d'abord, le code ensuite (le code antérieur continue de marcher
-- sur la base migrée).
--
-- Une identité artistique = une collection × un univers.
--   collection : memorials.skin_id ('intemporel' | 'epure'), INCHANGÉ ;
--   univers    : memorials.artistic_universe, NOUVEAU et facultatif.
--                NULL = Hero universel, l'état de TOUS les hommages existants.
--
-- Pourquoi une colonne et non de nouvelles valeurs de skin_id : skin_id est lu
-- par les offrandes, la remise en ligne, la conversion Premium et le journal
-- Premium. L'univers n'y entre pas : il n'accorde et ne retire aucun droit.
-- Les identifiants historiques 'musulman', 'juif', 'hindou' de skin_id sont
-- conservés et n'ont aucun lien avec cette colonne.
--
-- Aucune ligne n'est écrite : ni reprise de données, ni conversion.
-- Quelles identités sont proposées aux familles est décidé par le serveur
-- (config/artistic-catalogue.ts) ; aucune identité culturelle n'est ouverte.
--
-- Fonctions redéfinies (source : 20261214090000_chef13_l1) : seules les lignes
-- portant artistic_universe / artisticUniverse diffèrent. Toutes les autres
-- fonctions, dont la publication v2 à v4, sont intactes.
-- C3 retire tout EXECUTE à chaque CREATE FUNCTION : droits réaffirmés.
begin;

-- 1. L'univers privé (atelier) et l'univers publié (instantané).
alter table public.memorials
  add column artistic_universe text
  constraint memorials_artistic_universe_check check (
    artistic_universe is null
    or (artistic_universe in ('musulman', 'juif', 'chretien', 'indien', 'africain')
        and skin_id in ('intemporel', 'epure'))
  );
alter table public.memorial_published_snapshots
  add column artistic_universe text
  constraint memorial_published_snapshots_artistic_universe_check check (
    artistic_universe is null
    or (artistic_universe in ('musulman', 'juif', 'chretien', 'indien', 'africain')
        and skin_id is not null and skin_id in ('intemporel', 'epure'))
  );
comment on column public.memorials.artistic_universe is
  '13-B.02 : univers artistique choisi dans l''atelier. NULL = universel. N''accorde aucun droit ; sans lien avec les offres.';
comment on column public.memorial_published_snapshots.artistic_universe is
  '13-B.02 : univers réellement publié. Ne change que par une republication volontaire.';

-- 2. Première publication : l'instantané enregistre l'univers (même modèle que
-- memorial_snapshots_seed_skin).
create function public.seed_published_artistic_universe_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  select m.artistic_universe into new.artistic_universe from public.memorials m where m.id = new.memorial_id;
  return new;
end;
$$;
create trigger memorial_snapshots_seed_universe
before insert on public.memorial_published_snapshots
for each row execute function public.seed_published_artistic_universe_v1();
revoke all on function public.seed_published_artistic_universe_v1() from public, anon, authenticated, service_role;

-- 3. Suppression définitive : l'univers peut révéler une conviction religieuse.
-- Il ne survit pas dans la ligne archivée.
create function public.forget_artistic_universe_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.artistic_universe := null;
  return new;
end;
$$;
create trigger memorials_forget_artistic_universe
before update of permanently_deleted_at on public.memorials
for each row when (new.permanently_deleted_at is not null)
execute function public.forget_artistic_universe_v1();
revoke all on function public.forget_artistic_universe_v1() from public, anon, authenticated, service_role;

-- 4. L'unique écriture d'une identité : collection, univers et ambiance
-- ensemble ou pas du tout, avec comparaison des valeurs attendues sous verrou.
-- Mêmes contrôles que la cible 'skin' de commit_memorial_configuration_edit_v1.
-- Ne touche ni contenu, ni photographie, ni cadrage, ni copie publiée.
create function public.commit_memorial_artistic_identity_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_expected_status text,
  p_expected_first_published_at timestamptz,
  p_expected_skin text,
  p_expected_artistic_universe text,
  p_expected_skin_variant text,
  p_skin text,
  p_artistic_universe text,
  p_skin_variant text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
begin
  if p_skin is null or p_skin_variant is null or p_skin_variant not in ('light', 'dark') then
    raise exception 'invalid artistic identity request' using errcode = '22023';
  end if;

  select m.* into v_memorial from public.memorials m where m.id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id then
    raise exception 'memorial edit refused' using errcode = '42501';
  end if;
  if v_memorial.status is distinct from p_expected_status
     or v_memorial.first_published_at is distinct from p_expected_first_published_at
     or v_memorial.permanently_deleted_at is not null
     or v_memorial.status = 'archived' then
    raise exception 'memorial lifecycle changed' using errcode = '40001';
  end if;

  if p_skin not in ('intemporel', 'epure')
     or v_memorial.skin_id not in ('intemporel', 'epure')
     or (p_artistic_universe is not null
         and p_artistic_universe not in ('musulman', 'juif', 'chretien', 'indien', 'africain'))
     or not exists (
       select 1 from public.entitlements e
        where e.id = v_memorial.entitlement_id and e.offer_id = 'intemporel'
     ) then
    raise exception 'artistic identity not allowed' using errcode = '23514';
  end if;
  if v_memorial.skin_id is distinct from p_expected_skin
     or v_memorial.artistic_universe is distinct from p_expected_artistic_universe
     or v_memorial.skin_variant is distinct from p_expected_skin_variant then
    raise exception 'memorial configuration changed' using errcode = '40001';
  end if;
  if row(v_memorial.skin_id, v_memorial.artistic_universe, v_memorial.skin_variant)
     is not distinct from row(p_skin, p_artistic_universe, p_skin_variant) then
    return;
  end if;

  update public.memorials
     set skin_id = p_skin, artistic_universe = p_artistic_universe, skin_variant = p_skin_variant
   where id = p_memorial_id;

  if v_memorial.first_published_at is not null then
    insert into public.memorial_edit_audit_events
      (memorial_id, actor_owner_id, operation, mutation_targets, memorial_status, draft_revision)
    values
      (p_memorial_id, p_owner_id, 'configuration.artistic_identity',
       array['configuration.artisticIdentity'], v_memorial.status, null);
  end if;
end;
$$;

-- 5. Brouillon invité : v2 inchangée, puis l'univers, dans la même transaction.
-- Une reprise (« resumed ») n'écrase jamais un choix fait depuis dans l'atelier.
create function public.begin_guest_draft_transfer_v3(
  p_owner_id uuid,
  p_transfer_key text,
  p_source_revision bigint,
  p_skin_variant text,
  p_language text,
  p_skin_id text,
  p_artistic_universe text
)
returns table (
  outcome text,
  memorial_id uuid,
  transfer_status text,
  media_map jsonb,
  draft_revision bigint,
  anchor_outcome text,
  free_publish_until timestamptz,
  free_draft_until timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_begun record;
begin
  if p_artistic_universe is not null
     and p_artistic_universe not in ('musulman', 'juif', 'chretien', 'indien', 'africain') then
    raise exception 'invalid guest draft transfer request' using errcode = '22023';
  end if;
  select * into v_begun from public.begin_guest_draft_transfer_v2(
    p_owner_id, p_transfer_key, p_source_revision, p_skin_variant, p_language, p_skin_id);
  if v_begun.outcome = 'created' and p_artistic_universe is not null then
    update public.memorials m set artistic_universe = p_artistic_universe where m.id = v_begun.memorial_id;
  end if;
  return query select v_begun.outcome, v_begun.memorial_id, v_begun.transfer_status, v_begun.media_map,
                      v_begun.draft_revision, v_begun.anchor_outcome, v_begun.free_publish_until,
                      v_begun.free_draft_until;
end;
$$;

-- 6. Première publication : v4 inchangée, précédée d'un contrôle sous verrou.
-- L'univers publié est exactement celui de l'aperçu confirmé.
create function public.commit_memorial_publication_v5(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_expected_revision bigint,
  p_expected_language text,
  p_expected_skin text,
  p_expected_skin_variant text,
  p_expected_slug text,
  p_expected_access_level text,
  p_expected_content jsonb,
  p_published_content jsonb,
  p_expected_artistic_universe text
)
returns table (published_at timestamptz, first_published_at timestamptz, revision bigint, outcome text, slug text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_universe text;
begin
  select m.artistic_universe into v_universe
    from public.memorials m
   where m.id = p_memorial_id and m.owner_id = p_owner_id
   for update;
  -- Mémorial absent ou d'un autre propriétaire : v4 refuse elle-même.
  if found and v_universe is distinct from p_expected_artistic_universe then
    raise exception 'memorial lifecycle changed' using errcode = '40001';
  end if;
  return query
    select v4.published_at, v4.first_published_at, v4.revision, v4.outcome, v4.slug
      from public.commit_memorial_publication_v4(
        p_memorial_id, p_owner_id, p_expected_revision, p_expected_language, p_expected_skin,
        p_expected_skin_variant, p_expected_slug, p_expected_access_level, p_expected_content,
        p_published_content) v4;
end;
$$;

-- 7. Lecture publique : une colonne de plus, en dernier (le type de retour
-- change, d'où DROP puis CREATE dans la même transaction).
drop function public.read_public_memorial_v1(text);
create function public.read_public_memorial_v1(p_slug text)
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
  media jsonb,
  artistic_universe text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id,
         m.slug,
         s.skin_id,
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
         ), '[]'::jsonb),
         s.artistic_universe
    from public.memorials as m
    join public.memorial_published_snapshots as s on s.memorial_id = m.id
   where p_slug is not null
     and m.slug = p_slug
     and m.status = 'published'
     and public.memorial_publicly_visible_v1(m.id, now());
$$;

-- 8. Republication : l'univers privé et l'univers publié entrent dans la base
-- comparée sous verrou ; la copie publiée ne change qu'ici.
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
    'publishedSkin', s.skin_id, 'publishedSkinVariant', s.skin_variant,
    'artisticUniverse', m.artistic_universe, 'publishedArtisticUniverse', s.artistic_universe,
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
     and v_basis -> 'skin' is not distinct from v_basis -> 'publishedSkin'
     and v_basis -> 'artisticUniverse' is not distinct from v_basis -> 'publishedArtisticUniverse'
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
     set content = p_content, published_at = v_now, skin_variant = v_memorial.skin_variant,
         skin_id = v_memorial.skin_id, artistic_universe = v_memorial.artistic_universe
   where memorial_id = p_memorial_id;
end;
$$;

revoke all on function
  public.commit_memorial_artistic_identity_v1(uuid, uuid, text, timestamptz, text, text, text, text, text, text),
  public.begin_guest_draft_transfer_v3(uuid, text, bigint, text, text, text, text),
  public.commit_memorial_publication_v5(uuid, uuid, bigint, text, text, text, text, text, jsonb, jsonb, text),
  public.read_public_memorial_v1(text),
  public.read_memorial_republication_v1(uuid, uuid),
  public.commit_memorial_republication_v1(uuid, uuid, jsonb, jsonb, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function
  public.commit_memorial_artistic_identity_v1(uuid, uuid, text, timestamptz, text, text, text, text, text, text),
  public.begin_guest_draft_transfer_v3(uuid, text, bigint, text, text, text, text),
  public.commit_memorial_publication_v5(uuid, uuid, bigint, text, text, text, text, text, jsonb, jsonb, text),
  public.read_public_memorial_v1(text),
  public.read_memorial_republication_v1(uuid, uuid),
  public.commit_memorial_republication_v1(uuid, uuid, jsonb, jsonb, jsonb)
  to service_role;

commit;
