-- 11-D: retain the public copy until 08-C commits, and track detached media
-- without performing provider I/O in a database transaction.
begin;

alter table public.memorial_published_snapshots
  add column skin_variant text check (skin_variant in ('light', 'dark'));

-- Backfill only the new projection column. The guard still applies to
-- every normal snapshot write after this schema transaction commits.
alter table public.memorial_published_snapshots disable trigger memorial_published_snapshots_guard_expired_complete;
alter table public.memorial_published_snapshots disable trigger memorial_published_snapshots_require_verified_email;
update public.memorial_published_snapshots s set skin_variant = m.skin_variant
  from public.memorials m
  where m.id = s.memorial_id and m.permanently_deleted_at is null;
alter table public.memorial_published_snapshots enable trigger memorial_published_snapshots_require_verified_email;
alter table public.memorial_published_snapshots enable trigger memorial_published_snapshots_guard_expired_complete;

create function public.seed_published_skin_variant_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  select m.skin_variant into new.skin_variant from public.memorials m where id = new.memorial_id;
  return new;
end;
$$;
create trigger memorial_snapshots_seed_skin_variant
before insert on public.memorial_published_snapshots
for each row execute function public.seed_published_skin_variant_v1();
revoke all on function public.seed_published_skin_variant_v1() from public, anon, authenticated, service_role;

-- 11-C tightened the recovery and deletion conditions. Keep the historical
-- pre-publication boundary for direct writes to the configuration columns.
alter policy memorials_update_own on public.memorials
  using (owner_id = public.current_owner_id() and permanently_deleted_at is null
    and first_published_at is null and status in ('draft','ready')
    and (complete_recovery_until is null or now() < complete_recovery_until))
  with check (owner_id = public.current_owner_id() and permanently_deleted_at is null
    and first_published_at is null and status in ('draft','ready')
    and (complete_recovery_until is null or now() < complete_recovery_until));

create function public.memorial_announced_ceremony_v1(p_memorial_id uuid, p_owner_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.memorials m join public.memorial_published_snapshots s on s.memorial_id=m.id
    where m.id=p_memorial_id and m.owner_id=p_owner_id and m.permanently_deleted_at is null
       and s.content #>> '{guidedFlow,A04,answer}' = 'yes'
       and jsonb_typeof(s.content -> 'ceremony') = 'object'
  );
$$;
revoke all on function public.memorial_announced_ceremony_v1(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.memorial_announced_ceremony_v1(uuid,uuid) to service_role;

create function public.check_post_publication_content_v1(
  p_memorial_id uuid, p_owner_id uuid, p_previous jsonb, p_content jsonb, p_published jsonb
)
returns void language plpgsql set search_path = ''
as $$
declare
  practical text[] := array['date','time','venueName','address','access','note'];
  ceremony_allowed boolean := public.memorial_announced_ceremony_v1(p_memorial_id,p_owner_id);
  photo jsonb := p_content #> '{hero,photo}';
  phrase jsonb := p_content #> '{hero,shortPhrase}';
  field text;
  detail jsonb;
begin
  if jsonb_typeof(p_content -> 'hero') is distinct from jsonb_typeof(p_previous -> 'hero')
     or ((p_content -> 'hero') - array['shortPhrase','photo']) is distinct from
        ((p_previous -> 'hero') - array['shortPhrase','photo'])
     or exists (
       select from unnest(array['T04','A00','A04','A14']) k
       where p_content -> 'guidedFlow' -> k is distinct from p_previous -> 'guidedFlow' -> k
     )
     or ((p_published -> 'deathNotice' is null or p_published -> 'deathNotice'='null'::jsonb)
         and p_content -> 'deathNotice' is distinct from p_previous -> 'deathNotice')
     or (not ceremony_allowed and p_content -> 'ceremony' is distinct from p_previous -> 'ceremony')
     or (ceremony_allowed and p_content -> 'ceremony' is distinct from p_previous -> 'ceremony'
         and (jsonb_typeof(p_content -> 'ceremony') is distinct from 'object'
           or ((p_content -> 'ceremony') - practical) is distinct from ((p_previous -> 'ceremony') - practical))) then
    raise exception 'memorial edit changed a protected field' using errcode='23514';
  end if;

  if ceremony_allowed then
    foreach field in array practical loop
      detail := p_content -> 'ceremony' -> field;
      if detail is distinct from (p_previous -> 'ceremony' -> field)
         and detail is not null and jsonb_typeof(detail) <> 'null' then
        if jsonb_typeof(detail) <> 'string'
           or (field='date' and detail #>> '{}' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
           or (field='time' and detail #>> '{}' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
          raise exception 'invalid ceremony detail' using errcode='23514';
        end if;
        if field='date' then
          begin
            perform (detail #>> '{}')::date;
          exception when datetime_field_overflow or invalid_datetime_format then
            raise exception 'invalid ceremony date' using errcode='23514';
          end;
        end if;
      end if;
    end loop;
  end if;

  if phrase is distinct from p_previous #> '{hero,shortPhrase}'
     and phrase is not null and jsonb_typeof(phrase) <> 'null'
     and (jsonb_typeof(phrase) <> 'string' or char_length(phrase #>> '{}') > 40) then
    raise exception 'invalid family phrase' using errcode='23514';
  end if;
  if photo is distinct from p_previous #> '{hero,photo}' and photo is not null and photo <> 'null'::jsonb then
    if jsonb_typeof(photo) <> 'object' or photo - array['mediaId','crop'] <> '{}'::jsonb
       or not exists (select from public.media md
           where md.id::text = photo ->> 'mediaId' and md.memorial_id=p_memorial_id
             and md.owner_id=p_owner_id and md.purpose='hero' and md.media_type='photo' and md.status='ready') then
      raise exception 'main photo unavailable' using errcode='HD422';
    end if;
    if photo -> 'crop' is not null and photo -> 'crop' <> 'null'::jsonb then
      if jsonb_typeof(photo #> '{crop,focalX}') is distinct from 'number'
         or jsonb_typeof(photo #> '{crop,focalY}') is distinct from 'number'
         or jsonb_typeof(photo #> '{crop,zoom}') is distinct from 'number' then
        raise exception 'invalid photo crop' using errcode='23514';
      end if;
      if (photo #>> '{crop,focalX}')::numeric not between 0 and 1
         or (photo #>> '{crop,focalY}')::numeric not between 0 and 1
         or (photo #>> '{crop,zoom}')::numeric <= 0 then
        raise exception 'invalid photo crop' using errcode='23514';
      end if;
    end if;
  end if;
end;
$$;
revoke all on function public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)
  from public, anon, authenticated, service_role;

-- Queue candidates without changing their readiness. A later draft may
-- still reference one until the sweep atomically claims it.
create table public.post_publication_photo_cleanup (
  media_id uuid primary key references public.media(id) on delete cascade,
  eligible_after timestamptz not null
);
create index post_publication_photo_cleanup_due
  on public.post_publication_photo_cleanup(eligible_after,media_id);
alter table public.post_publication_photo_cleanup enable row level security;
revoke all on table public.post_publication_photo_cleanup from public, anon, authenticated, service_role;

create function public.memorial_photo_ids_v1(p_content jsonb)
returns setof text language sql immutable set search_path = ''
as $$
  select p_content #>> '{hero,photo,mediaId}'
  union
  select item ->> 'mediaId'
    from jsonb_array_elements(case when jsonb_typeof(p_content #> '{gallery,items}')='array'
      then p_content #> '{gallery,items}' else '[]'::jsonb end) item;
$$;
revoke all on function public.memorial_photo_ids_v1(jsonb) from public, anon, authenticated, service_role;

create function public.queue_post_publication_photos_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select from public.memorials m where m.id=new.memorial_id
      and m.first_published_at is not null and m.permanently_deleted_at is null) then return new; end if;
  if tg_table_name = 'media' then
    insert into public.post_publication_photo_cleanup(media_id,eligible_after)
      values(new.id,new.created_at+interval '3 hours 15 minutes') on conflict do nothing;
  else
    insert into public.post_publication_photo_cleanup(media_id,eligible_after)
      select md.id,greatest(md.created_at+interval '3 hours 15 minutes',
          clock_timestamp()+interval '5 minutes')
        from public.media md join public.memorial_photo_ids_v1(old.content) previous(id) on previous.id=md.id::text
       where md.memorial_id=new.memorial_id and md.purpose in ('hero','gallery')
         and not exists (select from public.memorial_photo_ids_v1(new.content) kept(id) where kept.id=md.id::text)
      on conflict (media_id) do update set eligible_after=greatest(
        post_publication_photo_cleanup.eligible_after,excluded.eligible_after);
  end if;
  return new;
end;
$$;
create trigger media_queue_post_publication_photo after insert on public.media
for each row when (new.purpose in ('hero','gallery') and new.status='pending')
execute function public.queue_post_publication_photos_v1();
create trigger memorial_drafts_queue_detached_photos after update of content on public.memorial_drafts
for each row when (old.content is distinct from new.content)
execute function public.queue_post_publication_photos_v1();
create trigger memorial_snapshots_queue_detached_photos after update of content on public.memorial_published_snapshots
for each row when (old.content is distinct from new.content)
execute function public.queue_post_publication_photos_v1();
revoke all on function public.queue_post_publication_photos_v1() from public, anon, authenticated, service_role;

-- Serialize a new photo reference with a concurrent cleanup claim. Only
-- real photo IDs require locks. Existing legacy references are preserved.
create function public.guard_new_memorial_photo_references_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  previous jsonb := case when tg_op='UPDATE' then old.content else '{}'::jsonb end;
begin
  perform 1 from public.media md
    join (select * from public.memorial_photo_ids_v1(new.content)
          except select * from public.memorial_photo_ids_v1(previous)) refs(id) on refs.id=md.id::text
    order by md.id for share of md nowait;
  if exists (
      select from public.media md
      join (select * from public.memorial_photo_ids_v1(new.content)
            except select * from public.memorial_photo_ids_v1(previous)) refs(id) on refs.id=md.id::text
      where md.memorial_id<>new.memorial_id
         or exists (select from public.pending_media_cleanup_claims c
           where c.media_id=md.id and c.completed_at is null)
  ) then raise exception 'photo reference unavailable' using errcode='40001'; end if;
  return new;
end;
$$;
create trigger memorial_drafts_guard_new_photo_references before insert or update of content on public.memorial_drafts
for each row execute function public.guard_new_memorial_photo_references_v1();
create trigger memorial_snapshots_guard_new_photo_references before insert or update of content on public.memorial_published_snapshots
for each row execute function public.guard_new_memorial_photo_references_v1();
revoke all on function public.guard_new_memorial_photo_references_v1() from public, anon, authenticated, service_role;

create function public.post_publication_photo_is_unused_v1(p_media_id uuid, p_memorial_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  select not exists (select from public.memorial_drafts d where d.memorial_id=p_memorial_id
      and public.memorial_content_references_media_v1(d.content,p_media_id))
    and not exists (select from public.memorial_published_snapshots s where s.memorial_id=p_memorial_id
      and public.memorial_content_references_media_v1(s.content,p_media_id))
    and not exists (select from public.messages ms where ms.media_id=p_media_id)
    and not exists (
      select from public.memorial_drafts d where d.memorial_id<>p_memorial_id and (
        d.content #>> '{hero,photo,mediaId}'=p_media_id::text
        or d.content #> '{gallery,items}' @> jsonb_build_array(jsonb_build_object('mediaId',p_media_id)))
      union all
      select from public.memorial_published_snapshots s where s.memorial_id<>p_memorial_id and (
        s.content #>> '{hero,photo,mediaId}'=p_media_id::text
        or s.content #> '{gallery,items}' @> jsonb_build_array(jsonb_build_object('mediaId',p_media_id))));
$$;
revoke all on function public.post_publication_photo_is_unused_v1(uuid,uuid) from public, anon, authenticated, service_role;

create function public.list_post_publication_photos_v1(p_limit integer)
returns setof public.media language sql stable security definer set search_path = ''
as $$
  select md.* from public.post_publication_photo_cleanup q join public.media md on md.id=q.media_id
    join public.memorials m on m.id=md.memorial_id
   where q.eligible_after<=now() and m.permanently_deleted_at is null
     and m.status in ('published','editing') and md.status in ('ready','pending')
     and starts_with(md.storage_path,md.memorial_id::text||'/'||md.id::text||'/')
     and not exists (select from public.media other where other.id<>md.id
       and starts_with(other.storage_path,md.memorial_id::text||'/'||md.id::text||'/'))
     and public.post_publication_photo_is_unused_v1(md.id,md.memorial_id)
   order by q.eligible_after,md.id limit least(100,greatest(1,coalesce(p_limit,25)));
$$;
revoke all on function public.list_post_publication_photos_v1(integer) from public, anon, authenticated, service_role;
grant execute on function public.list_post_publication_photos_v1(integer) to service_role;

create function public.memorial_content_references_video_v1(p_content jsonb, p_slot text)
returns boolean language sql immutable set search_path = ''
as $$
  select exists (select from jsonb_array_elements(
    case when jsonb_typeof(p_content #> '{video,items}')='array'
      then p_content #> '{video,items}' else '[]'::jsonb end) item
    where item ->> 'id'=p_slot);
$$;
revoke all on function public.memorial_content_references_video_v1(jsonb,text) from public, anon, authenticated, service_role;

create function public.queue_detached_draft_videos_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select from public.memorials m where m.id=new.memorial_id
      and m.first_published_at is not null and m.permanently_deleted_at is null) then
    update public.memorial_videos v set deletion_requested_at=coalesce(v.deletion_requested_at,clock_timestamp())
      where v.memorial_id=new.memorial_id and v.status not in ('deletion_requested','deleted')
        and public.memorial_content_references_video_v1(old.content,v.draft_video_id)
        and not public.memorial_content_references_video_v1(new.content,v.draft_video_id);
  end if;
  return new;
end;
$$;
create trigger memorial_drafts_queue_detached_videos after update of content on public.memorial_drafts
for each row when ((old.content -> 'video') is distinct from (new.content -> 'video'))
execute function public.queue_detached_draft_videos_v1();
revoke all on function public.queue_detached_draft_videos_v1() from public, anon, authenticated, service_role;

-- Acquire the memorial before deciding which version may be released, as
-- republication, draft saves and webhooks all serialize on that same row.
create or replace function public.release_superseded_memorial_videos_v1(p_memorial_id uuid, p_limit integer default 50)
returns table (video_id uuid, upload_id text, asset_id text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  memorial uuid;
  remaining integer := least(greatest(coalesce(p_limit,50),1),200);
  released integer;
begin
  for memorial in
    select m.id from public.memorials m
      where m.permanently_deleted_at is null and m.status<>'archived'
        and (p_memorial_id is null or m.id=p_memorial_id)
        and exists (select from public.memorial_videos v where v.memorial_id=m.id
          and (v.status='superseded' or (v.deletion_requested_at is not null
            and v.status not in ('deletion_requested','deleted'))))
      order by m.id for update skip locked
  loop
    return query
      with candidates as (
        select v.id from public.memorial_videos v where v.memorial_id=memorial
          and (
            (v.status='superseded' and (
              not public.memorial_video_version_published_v1(v.memorial_id,v.draft_video_id,v.ready_at)
              or exists (select from public.memorial_videos n where n.memorial_id=v.memorial_id
                and n.draft_video_id=v.draft_video_id and n.status in ('ready','superseded')
                and n.ready_at>v.ready_at
                and public.memorial_video_version_published_v1(n.memorial_id,n.draft_video_id,n.ready_at))))
            or (v.deletion_requested_at is not null and v.status not in ('deletion_requested','deleted')
              and not public.memorial_video_version_published_v1(v.memorial_id,v.draft_video_id,v.ready_at)
              and exists (select from public.memorial_drafts d where d.memorial_id=v.memorial_id
                and not public.memorial_content_references_video_v1(d.content,v.draft_video_id)))
          )
        order by v.updated_at,v.id limit remaining for update
      )
      update public.memorial_videos v set status='deletion_requested',
        deletion_requested_at=coalesce(v.deletion_requested_at,clock_timestamp()),updated_at=clock_timestamp()
      from candidates c where v.id=c.id
      returning v.id,v.mux_upload_id,v.mux_asset_id;
    get diagnostics released = row_count;
    remaining := remaining-released;
    exit when remaining=0;
  end loop;
end;
$$;

-- Existing privileged entry points retain their signatures and grants.
create or replace function public.commit_memorial_draft_edit_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_expected_revision bigint,
  p_expected_status text,
  p_expected_first_published_at timestamptz,
  p_content jsonb,
  p_operation text,
  p_mutation_targets text[]
)
returns table (updated_at timestamptz, revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_updated_at timestamptz;
  v_revision bigint;
  v_previous jsonb;
  v_published jsonb;
begin
  if p_expected_revision < 0
     or p_content is null
     or jsonb_typeof(p_content) <> 'object'
     or p_operation not in ('content.saved', 'visibility.changed')
     or coalesce(cardinality(p_mutation_targets), 0) = 0 then
    raise exception 'invalid memorial edit request' using errcode = '22023';
  end if;

  -- Lock order is always memorial -> draft. A publication UPDATE on the same
  -- memorial serializes with this lock, so a save authorized from pre-publish
  -- facts cannot commit after publication unnoticed.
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
  if v_memorial.first_published_at is not null then
    select d.content into v_previous from public.memorial_drafts d
      where d.memorial_id=p_memorial_id and d.revision=p_expected_revision for update;
    if not found then raise exception 'memorial draft changed' using errcode='40001'; end if;
    select content into v_published from public.memorial_published_snapshots where memorial_id=p_memorial_id;
    perform public.check_post_publication_content_v1(p_memorial_id,p_owner_id,v_previous,p_content,v_published);
  end if;

  update public.memorial_drafts d
  set content = p_content,
      revision = d.revision + 1
  where d.memorial_id = p_memorial_id
    and d.revision = p_expected_revision
  returning d.updated_at, d.revision into v_updated_at, v_revision;

  if not found then
    raise exception 'memorial draft changed' using errcode = '40001';
  end if;

  if v_memorial.first_published_at is not null then
    insert into public.memorial_edit_audit_events
      (memorial_id, actor_owner_id, operation, mutation_targets, memorial_status, draft_revision)
    values
      (p_memorial_id, p_owner_id, p_operation, p_mutation_targets, v_memorial.status, v_revision);
  end if;

  return query select v_updated_at, v_revision;
end;
$$;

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

create or replace function public.reserve_memorial_media_upload_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_media_id uuid,
  p_storage_path text,
  p_purpose text,
  p_declared_mime_type text
)
returns setof public.media
language plpgsql
security definer
set search_path = ''
as $$
declare v_memorial public.memorials%rowtype;
begin
  if p_purpose not in ('hero', 'gallery')
     or p_declared_mime_type not in ('image/jpeg', 'image/png', 'image/webp')
     or p_storage_path not like p_memorial_id::text || '/' || p_media_id::text || '/original.%' then
    raise exception 'invalid media reservation' using errcode = '22023';
  end if;
  select * into v_memorial from public.memorials where id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id then
    raise exception 'media reservation refused' using errcode = '42501';
  end if;
  if v_memorial.status = 'archived'
     or (v_memorial.first_published_at is null and v_memorial.status not in ('draft', 'ready'))
     or (v_memorial.first_published_at is not null and v_memorial.status not in ('published', 'editing')) then
    raise exception 'media reservation lifecycle refused' using errcode = '42501';
  end if;
  return query
    insert into public.media
      (id, memorial_id, owner_id, storage_path, media_type, purpose, status, mime_type)
    values
      (p_media_id, p_memorial_id, p_owner_id, p_storage_path, 'photo', p_purpose, 'pending', p_declared_mime_type)
    returning *;
end;
$$;

create or replace function public.finalize_memorial_media_upload_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_media_id uuid,
  p_expected_purpose text,
  p_mime_type text,
  p_size_bytes bigint,
  p_width integer,
  p_height integer
)
returns setof public.media
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_media public.media%rowtype;
begin
  if p_expected_purpose not in ('hero', 'gallery') or p_size_bytes <= 0 then
    raise exception 'invalid media finalization' using errcode = '22023';
  end if;
  select * into v_memorial from public.memorials where id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id then
    raise exception 'media finalization refused' using errcode = '42501';
  end if;
  if v_memorial.status = 'archived'
     or (v_memorial.first_published_at is null and v_memorial.status not in ('draft', 'ready'))
     or (v_memorial.first_published_at is not null and v_memorial.status not in ('published', 'editing'))
     or (p_expected_purpose = 'hero' and v_memorial.first_published_at is not null
       and not exists (select from public.post_publication_photo_cleanup where media_id=p_media_id)) then
    raise exception 'media finalization lifecycle refused' using errcode = '42501';
  end if;
  select * into v_media from public.media
   where id = p_media_id and memorial_id = p_memorial_id for update;
  if not found or v_media.owner_id is distinct from p_owner_id
     or v_media.purpose is distinct from p_expected_purpose then
    raise exception 'media finalization refused' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.pending_media_cleanup_claims
     where media_id = p_media_id and completed_at is null
  ) then
    raise exception 'pending media cleanup already reserved' using errcode = '40001';
  end if;
  if v_media.status = 'ready' then return query select v_media.*; return; end if;
  if v_media.status <> 'pending' then return; end if;
  return query update public.media
     set status = 'ready', mime_type = p_mime_type, size_bytes = p_size_bytes,
         width = p_width, height = p_height
   where id = p_media_id and memorial_id = p_memorial_id and status = 'pending'
   returning *;
end;
$$;

create or replace function public.reserve_pending_media_cleanup_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_media_id uuid,
  p_created_before timestamptz default null
)
returns table (claim_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_media public.media%rowtype;
  v_claim public.pending_media_cleanup_claims%rowtype;
  v_managed boolean;
begin
  -- Keep the established order: memorial, then media, then claim.
  select * into v_memorial
    from public.memorials where id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id then
    raise exception 'pending media cleanup refused' using errcode = '42501';
  end if;

  select * into v_media
    from public.media
   where id = p_media_id and memorial_id = p_memorial_id
   for update;
  if not found or v_media.owner_id is distinct from p_owner_id
     or v_media.status not in ('pending','ready')
     or (p_created_before is not null and v_media.created_at >= p_created_before) then
    raise exception 'pending media cleanup conflict' using errcode = '40001';
  end if;
  select exists (select from public.post_publication_photo_cleanup q where q.media_id=v_media.id)
    into v_managed;
  if v_memorial.status = 'archived'
     or (v_memorial.first_published_at is null and v_memorial.status not in ('draft', 'ready'))
     or (v_memorial.first_published_at is not null and v_memorial.status not in ('published', 'editing'))
     or (v_media.purpose = 'hero' and v_memorial.first_published_at is not null and not v_managed) then
    raise exception 'pending media cleanup lifecycle refused' using errcode = '42501';
  end if;

  if v_media.status='ready' and (not v_managed or not exists (
     select from public.post_publication_photo_cleanup q where q.media_id=v_media.id
        and q.eligible_after<=clock_timestamp()
  )) then raise exception 'pending media cleanup conflict' using errcode='40001'; end if;
  if v_managed and (not public.post_publication_photo_is_unused_v1(v_media.id,v_media.memorial_id)
     or not starts_with(v_media.storage_path,v_media.memorial_id::text||'/'||v_media.id::text||'/')
     or exists (select from public.media other where other.id<>v_media.id and
       starts_with(other.storage_path,v_media.memorial_id::text||'/'||v_media.id::text||'/'))) then
    raise exception 'photo still referenced or shared' using errcode='40001';
  end if;

  select * into v_claim
    from public.pending_media_cleanup_claims
   where media_id = p_media_id and completed_at is null
   for update;
  if found then
    if v_claim.memorial_id is distinct from p_memorial_id
       or v_claim.owner_id is distinct from p_owner_id then
      raise exception 'pending media cleanup refused' using errcode = '42501';
    end if;
    return query select v_claim.id;
    return;
  end if;

  insert into public.pending_media_cleanup_claims (memorial_id, media_id, owner_id)
  values (p_memorial_id, p_media_id, p_owner_id)
  returning * into v_claim;
  if v_media.status='ready' then
    update public.media set status='pending' where id=v_media.id;
  end if;
  return query select v_claim.id;
end;
$$;

create or replace function public.reserve_gallery_media_retirement_v1(
  p_memorial_id uuid, p_owner_id uuid, p_media_id uuid, p_expected_revision bigint
)
returns table (lease_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_media public.media%rowtype;
  v_content jsonb;
  v_revision bigint;
  v_snapshot jsonb;
  v_lease public.gallery_media_retirement_leases%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  select * into v_memorial from public.memorials where id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id or v_memorial.status = 'archived'
     or (v_memorial.first_published_at is null and v_memorial.status not in ('draft','ready'))
     or (v_memorial.first_published_at is not null and v_memorial.status not in ('published','editing')) then
    raise exception 'gallery retirement refused' using errcode = '42501';
  end if;
  select content, revision into v_content, v_revision from public.memorial_drafts
   where memorial_id = p_memorial_id for update;
  if not found or v_revision is distinct from p_expected_revision then
    raise exception 'memorial draft changed' using errcode = '40001';
  end if;
  if public.memorial_content_references_media_v1(v_content, p_media_id) then
    raise exception 'gallery media still referenced by draft' using errcode = '23514';
  end if;
  select content into v_snapshot from public.memorial_published_snapshots
   where memorial_id = p_memorial_id for share;
  if found and public.memorial_content_references_media_v1(v_snapshot, p_media_id) then
    raise exception 'gallery media retained for published snapshot' using errcode = '23514';
  end if;
  select * into v_media from public.media
   where id = p_media_id and memorial_id = p_memorial_id for update;
  if not found or v_media.owner_id is distinct from p_owner_id
     or v_media.purpose <> 'gallery' or v_media.status <> 'ready' then
    raise exception 'gallery retirement refused' using errcode = '42501';
  end if;
  if v_memorial.first_published_at is not null and (
     not public.post_publication_photo_is_unused_v1(p_media_id,p_memorial_id)
     or exists (select from public.post_publication_photo_cleanup q
       where q.media_id=v_media.id and q.eligible_after>v_now)
     or exists (select from public.media other where other.id<>v_media.id
       and starts_with(other.storage_path,v_media.memorial_id::text||'/'||v_media.id::text||'/'))
  ) then
    raise exception 'gallery media retained for published snapshot' using errcode='23514';
  end if;
  select * into v_lease from public.gallery_media_retirement_leases
   where memorial_id = p_memorial_id and media_id = p_media_id
     and completed_at is null and cancelled_at is null
   order by reserved_at desc limit 1 for update;
  if found then
    if v_lease.expires_at <= v_now then
      raise exception 'gallery retirement reconciliation required' using errcode = '40001';
    end if;
    return query select v_lease.id, v_lease.expires_at; return;
  end if;
  insert into public.gallery_media_retirement_leases
    (memorial_id, media_id, owner_id, draft_revision, reserved_at, expires_at)
  values (p_memorial_id, p_media_id, p_owner_id, v_revision, v_now, v_now + interval '5 minutes')
  returning * into v_lease;
  return query select v_lease.id, v_lease.expires_at;
end;
$$;

create or replace function public.request_memorial_video_removal_v1(
  p_owner_id uuid,
  p_memorial_id uuid,
  p_draft_video_id text
)
returns table (outcome text, video_id uuid, upload_id text, asset_id text, previous_status text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_guard text;
begin
  v_guard := public.memorial_video_guard_v1(p_owner_id, p_memorial_id);
  if v_guard in ('refused','refused_archived') or p_draft_video_id is null then
    return query select 'refused'::text, null::uuid, null::text, null::text, null::text;
    return;
  end if;
  -- The browser saves the draft separately. A failed or abandoned draft
  -- write leaves even the private version usable. The worker will require
  -- the absence of both private and public references before retirement.
  if exists (select from public.memorials m where id=p_memorial_id and first_published_at is not null) then
    update public.memorial_videos v set deletion_requested_at=coalesce(v.deletion_requested_at,clock_timestamp())
      where v.memorial_id=p_memorial_id and v.owner_id=p_owner_id and v.draft_video_id=p_draft_video_id
        and v.status in ('reserved','uploading','processing','ready','superseded','rejected','errored','cancelled');
    return;
  end if;
  return query
    with targets as (
      select v.id, v.status as old_status
        from public.memorial_videos v
       where v.memorial_id = p_memorial_id
         and v.draft_video_id = p_draft_video_id
         and v.status in ('reserved', 'uploading', 'processing', 'ready', 'superseded', 'rejected', 'errored', 'cancelled')
         and (v.mux_upload_id is not null or v.mux_asset_id is not null or v.status in ('reserved', 'uploading', 'processing', 'ready', 'superseded'))
       for update
    ), updated as (
      update public.memorial_videos v
         set status = case when (v.mux_asset_id is null and v.mux_upload_id is null) or v.deleted_at is not null
                           then 'deleted' else 'deletion_requested' end,
             deletion_requested_at = now(),
             deleted_at = case when (v.mux_asset_id is null and v.mux_upload_id is null) or v.deleted_at is not null
                               then coalesce(v.deleted_at, now()) else v.deleted_at end,
             updated_at = now()
        from targets t
       where v.id = t.id
      returning v.id, v.mux_upload_id, v.mux_asset_id, t.old_status, v.status
    )
    select 'requested'::text, u.id, u.mux_upload_id, u.mux_asset_id, u.old_status from updated u;
end;
$$;

create or replace function public.apply_memorial_video_event_v1(
  p_event_id text,
  p_event_type text,
  p_video_id uuid,
  p_upload_id text,
  p_asset_id text,
  p_playback_id text,
  p_duration_ms integer
)
returns table (outcome text, video_id uuid, asset_to_delete text, superseded_asset text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_row public.memorial_videos;
  v_found boolean := false;
  v_outcome text;
  v_slots integer;
  v_total bigint;
  v_old public.memorial_videos;
  v_to_delete text;
  v_superseded text;
begin
  if p_event_id is null or char_length(p_event_id) not between 1 and 200
     or p_event_type not in ('upload_asset_created', 'upload_cancelled', 'upload_errored', 'upload_expired',
                             'asset_ready', 'asset_errored', 'asset_deleted') then
    return query select 'invalid'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if exists (select 1 from public.memorial_video_events e where e.event_id = p_event_id) then
    return query select 'duplicate'::text, null::uuid, null::text, null::text;
    return;
  end if;

  -- Retrouver la vidéo, puis verrouiller son hommage (ordre : memorials, puis vidéo).
  if p_video_id is not null then
    select * into v_row from public.memorial_videos v where v.id = p_video_id;
    v_found := found;
  end if;
  if not v_found and p_upload_id is not null then
    select * into v_row from public.memorial_videos v where v.mux_upload_id = p_upload_id;
    v_found := found;
  end if;
  if not v_found and p_asset_id is not null then
    select * into v_row from public.memorial_videos v where v.mux_asset_id = p_asset_id;
    v_found := found;
  end if;
  if not v_found then
    insert into public.memorial_video_events (event_id, event_type, video_id, outcome)
    values (p_event_id, p_event_type, null, 'unknown')
    on conflict (event_id) do nothing;
    return query select 'unknown'::text, null::uuid, null::text, null::text;
    return;
  end if;

  perform 1 from public.memorials m where m.id = v_row.memorial_id for update;
  select * into v_row from public.memorial_videos v where v.id = v_row.id for update;

  -- Un même événement livré deux fois en parallèle : le second attend le
  -- verrou, puis voit le journal.
  if exists (select 1 from public.memorial_video_events e where e.event_id = p_event_id) then
    return query select 'duplicate'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if exists (select 1 from public.memorials m where m.id=v_row.memorial_id and m.permanently_deleted_at is not null) then
    if p_event_type in ('upload_asset_created','asset_ready','asset_errored')
       and p_asset_id is not null
       and (v_row.mux_asset_id is null or v_row.mux_asset_id=p_asset_id)
       and (p_upload_id is null or v_row.mux_upload_id is null or v_row.mux_upload_id=p_upload_id)
       and not exists (select 1 from public.memorial_videos other
          where other.id<>v_row.id and (other.mux_asset_id=p_asset_id or other.mux_upload_id=p_upload_id)) then
      update public.memorial_videos set mux_asset_id=p_asset_id,mux_upload_id=coalesce(mux_upload_id,p_upload_id),
        deletion_verified_at=null
        where id=v_row.id;
      update public.memorial_deletion_queue set inventory_revision=inventory_revision+1,
        completed_at=null,next_attempt_at=clock_timestamp() where memorial_id=v_row.memorial_id;
    end if;
    insert into public.memorial_video_events(event_id,event_type,video_id,outcome)
      values(p_event_id,p_event_type,v_row.id,'ignored') on conflict(event_id) do nothing;
    return query select 'ignored'::text,v_row.id,null::text,null::text;
    return;
  end if;

  -- Un asset ne peut pas changer de vidéo.
  if p_asset_id is not null and v_row.mux_asset_id is not null and v_row.mux_asset_id <> p_asset_id then
    v_outcome := 'ignored';

  elsif p_event_type = 'asset_deleted' then
    -- Une vidéo refusée ou en échec garde son état (la famille voit
    -- pourquoi) ; seul le fait que l'asset n'existe plus est noté.
    update public.memorial_videos v
       set status = case when v.status in ('rejected', 'errored', 'cancelled') then v.status else 'deleted' end,
           deleted_at = coalesce(v.deleted_at, now()), updated_at = now()
     where v.id = v_row.id and v.status <> 'deleted';
    v_outcome := 'applied';

  elsif v_row.status = 'superseded' then
    -- VID-09 : ancienne version gardée pour la page publique ; aucun
    -- événement ne la fait revivre ni ne la remplace (seule la libération
    -- après republication, ou un retrait, la fait sortir).
    v_outcome := 'ignored';

  elsif v_row.status in ('cancelled', 'rejected', 'errored', 'deletion_requested', 'deleted') then
    -- Vidéo qui n'est plus voulue : un asset qui arrive doit être supprimé.
    if p_event_type in ('upload_asset_created', 'asset_ready') and p_asset_id is not null
       and (v_row.status <> 'deleted' or (v_row.mux_asset_id is null
         and v_row.mux_upload_id is not null and (p_upload_id=v_row.mux_upload_id or p_video_id=v_row.id)))
       and not exists (select from public.memorial_videos other
         where other.id<>v_row.id and other.mux_asset_id=p_asset_id) then
      update public.memorial_videos v
         set mux_asset_id = coalesce(v.mux_asset_id, p_asset_id),
             status = case when v.status='deleted' then 'deletion_requested' else v.status end,
             deleted_at = case when v.status='deleted' then null else v.deleted_at end,
             updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'delete_asset';
      v_to_delete := p_asset_id;
    else
      v_outcome := 'ignored';
    end if;

  elsif p_event_type = 'upload_asset_created' then
    if v_row.status in ('reserved', 'uploading') then
      update public.memorial_videos v
         set status = 'processing', mux_asset_id = coalesce(p_asset_id, v.mux_asset_id), updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'applied';
    else
      update public.memorial_videos v
         set mux_asset_id = coalesce(v.mux_asset_id, p_asset_id), updated_at = now()
       where v.id = v_row.id and v.mux_asset_id is null;
      v_outcome := 'ignored';
    end if;

  elsif p_event_type in ('upload_cancelled', 'upload_expired') then
    if v_row.status in ('reserved', 'uploading') then
      update public.memorial_videos v
         set status = 'cancelled',
             failure_reason = case when p_event_type = 'upload_expired' then 'upload_expired' else 'upload_cancelled' end,
             updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'applied';
    else
      v_outcome := 'ignored';
    end if;

  elsif p_event_type in ('upload_errored', 'asset_errored') then
    if v_row.status in ('reserved', 'uploading', 'processing') then
      update public.memorial_videos v
         set status = 'errored',
             failure_reason = case when p_event_type = 'upload_errored' then 'upload_failed' else 'asset_errored' end,
             mux_asset_id = coalesce(v.mux_asset_id, p_asset_id),
             updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'applied';
      v_to_delete := coalesce(v_row.mux_asset_id, p_asset_id);
    else
      v_outcome := 'ignored';
    end if;

  elsif p_event_type = 'asset_ready' then
    if v_row.status = 'ready' then
      v_outcome := 'ignored';
    elsif p_asset_id is null or p_playback_id is null or p_duration_ms is null or p_duration_ms <= 0 then
      update public.memorial_videos v
         set status = 'rejected', failure_reason = 'duration_unavailable',
             mux_asset_id = coalesce(v.mux_asset_id, p_asset_id), updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'rejected';
      v_to_delete := p_asset_id;
    else
      -- Acceptation finale : la version EFFECTIVE de chaque autre créneau
      -- compte, avec sa durée mesurée : la version prête, ou, à défaut,
      -- l'ancienne version encore publique (VID-09). Jamais un 4e souvenir.
      select count(distinct v.draft_video_id), coalesce(sum(v.verified_duration_ms), 0)
        into v_slots, v_total
        from public.memorial_videos v
       where v.memorial_id = v_row.memorial_id
         and (v.status = 'ready'
              or (v.status = 'superseded' and not exists (
                    select 1 from public.memorial_videos r
                     where r.memorial_id = v.memorial_id and r.draft_video_id = v.draft_video_id and r.status = 'ready')))
         and v.draft_video_id <> v_row.draft_video_id;
      if v_slots + 1 > 3 or v_total + p_duration_ms > 600000 then
        update public.memorial_videos v
           set status = 'rejected',
               failure_reason = case when v_slots + 1 > 3 then 'too_many_videos' else 'over_total_duration' end,
               mux_asset_id = p_asset_id, verified_duration_ms = p_duration_ms, updated_at = now()
         where v.id = v_row.id;
        v_outcome := 'rejected';
        v_to_delete := p_asset_id;
      else
        -- Remplacement (VID-09) : si l'ancienne version prête est celle de
        -- la copie PUBLIÉE, elle est gardée (`superseded`) et reste servie
        -- aux visiteurs jusqu'à la republication ; sinon elle est retirée au
        -- moment où la nouvelle est acceptée, dans la même transaction.
        select * into v_old from public.memorial_videos v
         where v.memorial_id = v_row.memorial_id and v.draft_video_id = v_row.draft_video_id
           and v.status = 'ready' and v.id <> v_row.id
         for update;
        if found then
          if public.memorial_video_version_published_v1(v_old.memorial_id, v_old.draft_video_id, v_old.ready_at) then
            update public.memorial_videos v
               set status = 'superseded', updated_at = now()
             where v.id = v_old.id;
          else
            update public.memorial_videos v
               set status = 'deletion_requested', deletion_requested_at = now(), updated_at = now()
             where v.id = v_old.id;
            v_superseded := v_old.mux_asset_id;
          end if;
        end if;
        update public.memorial_videos v
           set status = 'ready', mux_asset_id = p_asset_id, mux_playback_id = p_playback_id,
               verified_duration_ms = p_duration_ms, failure_reason = null, updated_at = now()
         where v.id = v_row.id;
        v_outcome := 'accepted';
      end if;
    end if;
  else
    v_outcome := 'ignored';
  end if;

  insert into public.memorial_video_events (event_id, event_type, video_id, outcome)
  values (p_event_id, p_event_type, v_row.id, v_outcome);

  return query select v_outcome, v_row.id, v_to_delete, v_superseded;
end;
$$;

revoke all on function public.read_memorial_republication_v1(uuid,uuid),
  public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb),
  public.read_public_memorial_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.read_memorial_republication_v1(uuid,uuid),
  public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb),
  public.read_public_memorial_v1(text) to service_role;

create or replace function public.cancel_memorial_video_upload_v1(
  p_owner_id uuid, p_memorial_id uuid, p_video_id uuid
)
returns table (outcome text, upload_id text)
language plpgsql security definer set search_path = ''
as $$
declare
  guard text := public.memorial_video_guard_v1(p_owner_id,p_memorial_id);
  video public.memorial_videos;
begin
  -- The guard takes the same memorial lock as 11-C. A changed offer still
  -- allows cancellation of a pending upload belonging to the current owner.
  if guard in ('refused','refused_archived') then
    return query select 'refused'::text,null::text;
    return;
  end if;
  select v.* into video from public.memorial_videos v
    where v.id=p_video_id and v.memorial_id=p_memorial_id for update;
  if not found then
    return query select 'refused'::text,null::text;
    return;
  end if;
  if video.status not in ('reserved','uploading') then
    return query select 'ignored'::text,video.mux_upload_id;
    return;
  end if;
  update public.memorial_videos v set status='cancelled',failure_reason='upload_cancelled',updated_at=now()
    where v.id=video.id;
  return query select 'cancelled'::text,video.mux_upload_id;
end;
$$;

revoke all on function
  public.commit_memorial_draft_edit_v1(uuid,uuid,bigint,text,timestamptz,jsonb,text,text[]),
  public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[]),
  public.reserve_memorial_media_upload_v1(uuid,uuid,uuid,text,text,text),
  public.finalize_memorial_media_upload_v1(uuid,uuid,uuid,text,text,bigint,integer,integer),
  public.reserve_pending_media_cleanup_v1(uuid,uuid,uuid,timestamptz),
  public.reserve_gallery_media_retirement_v1(uuid,uuid,uuid,bigint),
  public.request_memorial_video_removal_v1(uuid,uuid,text),
  public.release_superseded_memorial_videos_v1(uuid,integer),
  public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer),
  public.cancel_memorial_video_upload_v1(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.commit_memorial_draft_edit_v1(uuid,uuid,bigint,text,timestamptz,jsonb,text,text[]),
  public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[]),
  public.reserve_memorial_media_upload_v1(uuid,uuid,uuid,text,text,text),
  public.finalize_memorial_media_upload_v1(uuid,uuid,uuid,text,text,bigint,integer,integer),
  public.reserve_pending_media_cleanup_v1(uuid,uuid,uuid,timestamptz),
  public.reserve_gallery_media_retirement_v1(uuid,uuid,uuid,bigint),
  public.request_memorial_video_removal_v1(uuid,uuid,text),
  public.release_superseded_memorial_videos_v1(uuid,integer),
  public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer),
  public.cancel_memorial_video_upload_v1(uuid,uuid,uuid)
  to service_role;

commit;
