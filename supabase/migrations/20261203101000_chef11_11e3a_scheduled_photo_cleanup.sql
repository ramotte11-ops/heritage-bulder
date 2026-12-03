begin;

-- This predicate is private to the scheduled worker. It accepts both legacy
-- JSON references and exact references in the current document format.
create function public.scheduled_media_cleanup_has_reference_v1(p_memorial_id uuid, p_media_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  with documents as (
    select content from public.memorial_drafts
    union all
    select content from public.memorial_published_snapshots
  )
  select exists (select from public.messages ms where ms.media_id = p_media_id)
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

create function public.reserve_scheduled_media_cleanup_v1(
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
    and (not p_before_first_publication or (md.status = 'pending' and md.purpose in ('hero', 'gallery')))
  for update;
  if not found or public.scheduled_media_cleanup_has_reference_v1(p_memorial_id, p_media_id) then return; end if;
  return query select r.claim_id
  from public.reserve_pending_media_cleanup_v1(p_memorial_id, p_owner_id, p_media_id, p_created_before) r;
end;
$$;

create function public.scheduled_media_cleanup_prefix_is_safe_v1(p_memorial_id uuid, p_media_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.pending_media_cleanup_claims c
    join public.media md on md.id = c.media_id and md.memorial_id = c.memorial_id and md.owner_id = c.owner_id
    join public.memorials m on m.id = c.memorial_id and m.owner_id = c.owner_id
    where c.memorial_id = p_memorial_id and c.media_id = p_media_id and c.completed_at is null
      and m.permanently_deleted_at is null and md.status = 'pending'
      and starts_with(md.storage_path, p_memorial_id::text || '/' || p_media_id::text || '/')
  ) and not public.scheduled_media_cleanup_has_reference_v1(p_memorial_id, p_media_id);
$$;

create function public.finish_scheduled_media_cleanup_v1(p_memorial_id uuid, p_owner_id uuid, p_claim_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  c public.pending_media_cleanup_claims%rowtype;
begin
  perform 1 from public.memorials m
  where m.id = p_memorial_id and m.owner_id = p_owner_id and m.permanently_deleted_at is null
  for update;
  if not found then raise exception 'scheduled cleanup scope changed' using errcode = '40001'; end if;
  select * into c from public.pending_media_cleanup_claims
   where id = p_claim_id and memorial_id = p_memorial_id and owner_id = p_owner_id;
  if not found then raise exception 'scheduled cleanup claim changed' using errcode = '40001'; end if;
  if c.completed_at is not null then return; end if;
  perform 1 from public.media md where md.id = c.media_id and md.memorial_id = p_memorial_id for update;
  if not found or not public.scheduled_media_cleanup_prefix_is_safe_v1(p_memorial_id, c.media_id) then
    raise exception 'scheduled cleanup scope changed' using errcode = '40001';
  end if;
  perform public.finish_pending_media_cleanup_v1(p_memorial_id, p_owner_id, p_claim_id);
end;
$$;

revoke all on function public.scheduled_media_cleanup_has_reference_v1(uuid,uuid),
  public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean),
  public.scheduled_media_cleanup_prefix_is_safe_v1(uuid,uuid), public.finish_scheduled_media_cleanup_v1(uuid,uuid,uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean),
  public.scheduled_media_cleanup_prefix_is_safe_v1(uuid,uuid), public.finish_scheduled_media_cleanup_v1(uuid,uuid,uuid)
  to service_role;

commit;
