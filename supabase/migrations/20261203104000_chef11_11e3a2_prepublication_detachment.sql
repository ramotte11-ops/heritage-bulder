begin;

-- A durable removal from a saved draft is positive evidence of detachment.
-- Merely finding a ready upload outside the saved draft is insufficient.
create or replace function public.queue_post_publication_photos_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select from public.memorials m where m.id=new.memorial_id
      and m.permanently_deleted_at is null
      and (m.first_published_at is not null or tg_table_name = 'memorial_drafts')) then return new; end if;
  if tg_table_name = 'media' then
    insert into public.post_publication_photo_cleanup(media_id,eligible_after)
      values(new.id,new.created_at+interval '3 hours 15 minutes') on conflict do nothing;
  else
    insert into public.post_publication_photo_cleanup(media_id,eligible_after)
      select md.id,greatest(md.created_at+interval '3 hours 15 minutes',
          case when tg_table_name = 'memorial_drafts' and exists (
            select from public.memorials m where m.id = new.memorial_id and m.first_published_at is null
          ) then md.updated_at + interval '3 hours 15 minutes' end,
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

-- The planner and the existing before-remove and finish guards reuse
-- this predicate. A bound replacement is held while a draft can resume it.
create or replace function public.scheduled_media_cleanup_has_reference_v1(p_memorial_id uuid, p_media_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  with documents as (
    select content from public.memorial_drafts
    union all
    select content from public.memorial_published_snapshots
  )
  select exists (select from public.messages ms where ms.media_id = p_media_id)
    or exists (
      select from public.gallery_replacement_intents i
      cross join public.memorial_access_settings cfg
      where i.memorial_id = p_memorial_id and (
        i.reserved_media_id = p_media_id
        or (i.replaced_media_id = p_media_id and (
          i.created_at > statement_timestamp() - cfg.gallery_replacement_intent_window
          or (i.reserved_media_id is not null and not exists (
            select from public.memorial_drafts d
            cross join lateral public.memorial_photo_ids_v1(d.content) ids(id)
            where d.memorial_id = p_memorial_id and ids.id = i.reserved_media_id::text
          ))
        ))
      )
    )
    or exists (
      select from public.media md
      where md.id <> p_media_id
        and starts_with(lower(md.storage_path), p_memorial_id::text || '/' || p_media_id::text || '/')
    ) or exists (
      select from documents ds
      cross join lateral jsonb_path_query(
        ds.content, 'strict $.** ? (@.type() == "string")'
      ) as scalar(value)
      where lower(scalar.value #>> '{}') = p_media_id::text
         or strpos(lower(scalar.value #>> '{}'), p_memorial_id::text || '/' || p_media_id::text || '/') > 0
    ) or exists (
      select from public.memorial_drafts d where d.memorial_id = p_memorial_id
        and public.memorial_content_references_media_v1(d.content, p_media_id)
      union all
      select from public.memorial_published_snapshots s where s.memorial_id = p_memorial_id
        and public.memorial_content_references_media_v1(s.content, p_media_id)
    );
$$;

create or replace function public.reserve_scheduled_media_cleanup_v1(
  p_memorial_id uuid, p_owner_id uuid, p_media_id uuid, p_created_before timestamptz,
  p_before_first_publication boolean
)
returns table (claim_id uuid) language plpgsql security definer set search_path = ''
as $$
begin
  -- Match the existing lock order. Reuse its lifecycle and claim rules.
  perform 1 from public.memorials m
  where m.id = p_memorial_id and m.owner_id = p_owner_id and m.permanently_deleted_at is null
    and (not p_before_first_publication or m.first_published_at is null)
  for update;
  if not found or p_created_before is null or p_before_first_publication is null then return; end if;
  perform 1 from public.media md
  where md.id = p_media_id and md.memorial_id = p_memorial_id and md.owner_id = p_owner_id
    and starts_with(md.storage_path, p_memorial_id::text || '/' || p_media_id::text || '/')
    and md.created_at < least(p_created_before, clock_timestamp() - interval '3 hours 15 minutes')
    and (not p_before_first_publication or (md.purpose in ('hero', 'gallery') and (
      md.status = 'pending' or (md.status = 'ready' and exists (
        select from public.post_publication_photo_cleanup q
        where q.media_id = md.id and q.eligible_after <= statement_timestamp()
      ))
    )))
  for update;
  if not found or public.scheduled_media_cleanup_has_reference_v1(p_memorial_id, p_media_id) then return; end if;
  return query select r.claim_id
  from public.reserve_pending_media_cleanup_v1(p_memorial_id, p_owner_id, p_media_id,
    least(p_created_before, clock_timestamp() - interval '3 hours 15 minutes')) r;
end;
$$;

create function public.list_prepublication_detached_photos_v1(p_limit integer)
returns setof public.media language sql stable security definer set search_path = ''
as $$
  select md.* from public.post_publication_photo_cleanup q join public.media md on md.id=q.media_id
  join public.memorials m on m.id=md.memorial_id and m.owner_id=md.owner_id
  where q.eligible_after<=statement_timestamp() and md.created_at<statement_timestamp()-interval '3 hours 15 minutes'
    and m.permanently_deleted_at is null and m.first_published_at is null and m.status in ('draft','ready')
    and md.status in ('ready','pending') and md.purpose in ('hero','gallery')
    and starts_with(md.storage_path,md.memorial_id::text||'/'||md.id::text||'/')
    and not public.scheduled_media_cleanup_has_reference_v1(md.memorial_id,md.id)
  order by q.eligible_after,md.id limit greatest(0,least(p_limit,500));
$$;

revoke all on function public.list_prepublication_detached_photos_v1(integer) from public,anon,authenticated,service_role;
grant execute on function public.list_prepublication_detached_photos_v1(integer) to service_role;

commit;
