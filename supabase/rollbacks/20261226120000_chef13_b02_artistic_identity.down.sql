-- HERITAGE HOMMAGE — 13-B.02 : RETOUR ARRIÈRE CONDITIONNEL.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement,
-- uniquement sur décision explicite du QG. ORDRE : d'abord le retour du code,
-- ensuite ce fichier.
--
-- REFUSÉ, SANS RIEN CHANGER, dès qu'un univers a été enregistré : aucun choix
-- familial n'est supprimé. Même discipline que le retour arrière 13-L1 :
-- READ COMMITTED, verrous avant la garde, attente bornée à 5 s.
begin;

do $isolation$
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception '13-B.02 rollback requires READ COMMITTED' using errcode = '25000';
  end if;
end;
$isolation$;
set local lock_timeout = '5s';
lock table public.memorials, public.memorial_published_snapshots in access exclusive mode;
do $guard$
begin
  if exists (select 1 from public.memorials where artistic_universe is not null)
     or exists (select 1 from public.memorial_published_snapshots where artistic_universe is not null) then
    raise exception '13-B.02 rollback refused: an artistic universe is stored' using errcode = '55000';
  end if;
end;
$guard$;

drop function public.commit_memorial_publication_v5(uuid, uuid, bigint, text, text, text, text, text, jsonb, jsonb, text);
drop function public.begin_guest_draft_transfer_v3(uuid, text, bigint, text, text, text, text);
drop function public.commit_memorial_artistic_identity_v1(uuid, uuid, text, timestamptz, text, text, text, text, text, text);
drop trigger memorials_forget_artistic_universe on public.memorials;
drop function public.forget_artistic_universe_v1();
drop trigger memorial_snapshots_seed_universe on public.memorial_published_snapshots;
drop function public.seed_published_artistic_universe_v1();

-- Définitions 13-L1, à l'identique.
drop function public.read_public_memorial_v1(text);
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
         ), '[]'::jsonb)
    from public.memorials as m
    join public.memorial_published_snapshots as s on s.memorial_id = m.id
   where p_slug is not null
     and m.slug = p_slug
     and m.status = 'published'
     and public.memorial_publicly_visible_v1(m.id, now());
$$;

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
         skin_id = v_memorial.skin_id
   where memorial_id = p_memorial_id;
end;
$$;

revoke all on function public.read_memorial_republication_v1(uuid, uuid),
  public.commit_memorial_republication_v1(uuid, uuid, jsonb, jsonb, jsonb),
  public.read_public_memorial_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.read_memorial_republication_v1(uuid, uuid),
  public.commit_memorial_republication_v1(uuid, uuid, jsonb, jsonb, jsonb),
  public.read_public_memorial_v1(text) to service_role;

alter table public.memorial_published_snapshots drop column artistic_universe;
alter table public.memorials drop column artistic_universe;

commit;
