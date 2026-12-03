-- Keep an ordinary-cleanup admission until the exact provider request is settled.
begin;

alter table public.memorial_ordinary_cleanup_executions
  add column operation text check (operation in ('storage-remove','mux-cancel-upload','mux-delete-asset')),
  add column resources text[] check (cardinality(resources) between 1 and 100),
  add column uncertain_at timestamptz,
  add check ((operation is null)=(resources is null));

create function public.begin_ordinary_memorial_cleanup_v2(
  p_memorial_id uuid,p_video_id uuid,p_operation text,p_resources text[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  memorial uuid;
  execution uuid;
begin
  if p_resources is null or cardinality(p_resources) not between 1 and 100 or
    exists(select from unnest(p_resources) as resource where resource is null or length(resource) not between 1 and 255) then
    return null;
  end if;
  if p_operation='storage-remove' and p_memorial_id is not null and p_video_id is null then
    memorial := p_memorial_id;
    if exists(select from unnest(p_resources) as resource where split_part(resource,'/',1)<>memorial::text) then
      return null;
    end if;
  elsif p_operation in ('mux-cancel-upload','mux-delete-asset') and p_memorial_id is null and
    p_video_id is not null and cardinality(p_resources)=1 then
    select v.memorial_id into memorial from public.memorial_videos v where v.id=p_video_id;
  else
    return null;
  end if;

  perform 1 from public.memorials where id=memorial for update;
  if not found or exists(select from public.memorial_ordinary_cleanup_executions where memorial_id=memorial) then
    return null;
  end if;
  execution := public.begin_ordinary_memorial_cleanup_v1(p_memorial_id,p_video_id);
  if execution is null then return null; end if;
  update public.memorial_ordinary_cleanup_executions set operation=p_operation,resources=p_resources where id=execution;
  return execution;
end;
$$;

create function public.mark_ordinary_memorial_cleanup_uncertain_v1(p_execution uuid)
returns void language sql security definer set search_path = '' as $$
  update public.memorial_ordinary_cleanup_executions set uncertain_at=coalesce(uncertain_at,clock_timestamp())
    where id=p_execution and operation is not null;
$$;

create function public.finish_ordinary_memorial_cleanup_v2(p_execution uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.memorial_ordinary_cleanup_executions where id=p_execution and operation is not null and uncertain_at is null;
  return found;
end;
$$;

-- Only the isolated operator can attest settlement of an unresolved request.
-- The CLI checks the Ed25519 attestation and its binding to the provider evidence and scope.
create function public.resolve_ordinary_memorial_cleanup_v1(
  p_execution uuid,p_operation text,p_resources text[],p_result text,p_evidence_sha256 text
) returns boolean language plpgsql set search_path = '' as $$
begin
  if p_result is null or p_result not in ('terminal','refused') or
      p_evidence_sha256 is null or p_evidence_sha256 !~ '^[0-9a-f]{64}$' then return false; end if;
  delete from public.memorial_ordinary_cleanup_executions
    where id=p_execution and operation=p_operation and resources=p_resources;
  return found;
end;
$$;

alter function public.read_memorial_deletion_register_status_v1(uuid,text)
  rename to read_memorial_deletion_register_status_b6_internal;

create function public.read_memorial_deletion_register_status_v1(p_epoch uuid,p_configuration text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.read_memorial_deletion_register_status_b6_internal(p_epoch,p_configuration) ||
    jsonb_build_object('ordinaryCleanupUncertain',
      (select count(*) from public.memorial_ordinary_cleanup_executions where uncertain_at is not null or operation is null));
$$;

revoke all on function public.begin_ordinary_memorial_cleanup_v1(uuid,uuid),public.finish_ordinary_memorial_cleanup_v1(uuid),
  public.begin_ordinary_memorial_cleanup_v2(uuid,uuid,text,text[]),public.mark_ordinary_memorial_cleanup_uncertain_v1(uuid),
  public.finish_ordinary_memorial_cleanup_v2(uuid),public.resolve_ordinary_memorial_cleanup_v1(uuid,text,text[],text,text),
  public.read_memorial_deletion_register_status_b6_internal(uuid,text),public.read_memorial_deletion_register_status_v1(uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.begin_ordinary_memorial_cleanup_v2(uuid,uuid,text,text[]),
  public.mark_ordinary_memorial_cleanup_uncertain_v1(uuid),public.finish_ordinary_memorial_cleanup_v2(uuid),
  public.read_memorial_deletion_register_status_v1(uuid,text) to service_role;
commit;
