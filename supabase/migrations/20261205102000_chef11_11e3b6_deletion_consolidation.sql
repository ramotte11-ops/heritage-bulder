-- B.6: qualify the write target, preserve family status and observe register failures.
begin;

alter table public.memorial_deletion_register add column configuration_digest text
  check (configuration_digest ~ '^[0-9a-f]{64}$');
alter table public.memorial_deletion_operations
  add column receipt_attempted_at timestamptz,
  add column receipt_failed_at timestamptz,
  add column receipt_failure text check (receipt_failure in ('unavailable','conflict'));

create table public.memorial_ordinary_cleanup_executions (
  id uuid primary key default gen_random_uuid(),
  memorial_id uuid not null references public.memorials(id) on delete restrict,
  started_at timestamptz not null default clock_timestamp()
);
create index on public.memorial_ordinary_cleanup_executions(memorial_id);
alter table public.memorial_ordinary_cleanup_executions enable row level security;
revoke all on public.memorial_ordinary_cleanup_executions from public,anon,authenticated,service_role;

-- Operator only. Run after qualifying the store, key and credentials outside
-- PostgreSQL. Credential changes during a pending operation must be recovered
-- under the same epoch with the operator; never reset or resequence the queue.
create function public.qualify_memorial_deletion_register_v1(p_epoch uuid,p_configuration text)
returns boolean language plpgsql set search_path = '' as $$
begin
  if p_configuration is null or p_configuration !~ '^[0-9a-f]{64}$' then return false; end if;
  perform 1 from public.memorial_deletion_register where singleton and epoch=p_epoch for update;
  if not found or exists(select from public.memorial_deletion_operations where finalized_at is null) then return false; end if;
  update public.memorial_deletion_register set configuration_digest=p_configuration
    where singleton and epoch=p_epoch;
  return found;
end;
$$;

alter function public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer)
  rename to owner_memorial_deletion_b5_internal;
revoke all on function public.owner_memorial_deletion_b5_internal(uuid,uuid,uuid,text,text,uuid,text,integer)
  from public,anon,authenticated,service_role;

create function public.owner_memorial_deletion_v1(
  p_memorial_id uuid,p_owner_id uuid,p_auth_user_id uuid,p_operation text,p_kind text,
  p_intent uuid default null,p_email text default null,p_attempt integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_operation='prepare' then return '{"outcome":"unavailable"}'; end if;
  return public.owner_memorial_deletion_b5_internal(
    p_memorial_id,p_owner_id,p_auth_user_id,p_operation,p_kind,p_intent,p_email,p_attempt);
end;
$$;

create function public.prepare_memorial_deletion_v2(
  p_memorial_id uuid,p_owner_id uuid,p_auth_user_id uuid,p_kind text,p_intent uuid,p_email text,
  p_epoch uuid,p_configuration text
) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.memorial_deletion_register where singleton and not frozen
    and epoch=p_epoch and configuration_digest=p_configuration for share;
  if not found then return '{"outcome":"unavailable"}'; end if;
  perform 1 from public.memorials m join public.owners o on o.id=m.owner_id
    where m.id=p_memorial_id and o.id=p_owner_id and o.auth_user_id=p_auth_user_id for update of m;
  if not found then return '{"outcome":"refused"}'; end if;
  if exists(select from public.memorial_ordinary_cleanup_executions where memorial_id=p_memorial_id) then
    return '{"outcome":"unavailable"}';
  end if;
  return public.owner_memorial_deletion_b5_internal(
    p_memorial_id,p_owner_id,p_auth_user_id,'prepare',p_kind,p_intent,p_email,null);
end;
$$;

create function public.read_memorial_deletion_results_v1(p_owner uuid,p_auth uuid,p_id uuid default null)
returns table (operation_id uuid, prepared_at timestamptz, finalized_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.id,d.prepared_at,d.finalized_at from public.memorial_deletion_operations d
    join public.memorials m on m.id=d.memorial_id join public.owners o on o.id=m.owner_id
    where o.id=p_owner and o.auth_user_id=p_auth and (p_id is null or d.id=p_id)
    order by d.prepared_at desc,d.id limit 20;
$$;

alter function public.restore_memorial_deletion_register_v1(uuid,uuid,bigint,text,jsonb)
  rename to restore_memorial_deletion_register_b5_internal;

create function public.restore_memorial_deletion_register_v1(
  p_incident uuid,p_epoch uuid,p_rank bigint,p_digest text,p_receipts jsonb
) returns void language plpgsql set search_path = '' as $$
declare
  already_replayed boolean;
begin
  perform 1 from public.memorial_deletion_register where singleton for update;
  select exists(select from public.memorial_deletion_recovery_replays where incident=p_incident) into already_replayed;
  perform public.restore_memorial_deletion_register_b5_internal(p_incident,p_epoch,p_rank,p_digest,p_receipts);
  if already_replayed then return; end if;
  -- The snapshot proves the owner only for memorials present in the target.
  insert into public.memorial_deletion_operations (
    id,memorial_id,kind,prepared_at,rank,previous_digest,envelope,finalized_at,family_notice_claimed_at
  ) select (item->>'id')::uuid,m.id,case when m.first_published_at is null then 'draft' else 'published' end,
    (item->>'deletedAt')::timestamptz,(item->>'rank')::bigint,item->>'previousDigest',item->>'envelope',
    clock_timestamp(),clock_timestamp()
  from jsonb_array_elements(p_receipts) entries(item)
  join public.memorials m on m.id=(item->>'memorialId')::uuid
  on conflict (id) do nothing;
end;
$$;

create function public.claim_memorial_deletion_receipt_v2(p_epoch uuid,p_configuration text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  claimed jsonb;
begin
  perform 1 from public.memorial_deletion_register where singleton and epoch=p_epoch
    and configuration_digest=p_configuration for update;
  if not found then raise exception 'Unqualified deletion register'; end if;
  if exists(select from public.memorial_deletion_operations where finalized_at is null and receipt_failure='conflict') then
    raise exception 'Deletion register conflict requires operator resolution';
  end if;
  claimed := public.claim_memorial_deletion_receipt_v1(p_epoch);
  if claimed is not null then
    update public.memorial_deletion_operations set receipt_attempted_at=clock_timestamp()
      where id=(claimed->>'id')::uuid and finalized_at is null;
  end if;
  return claimed;
end;
$$;

create function public.finish_memorial_deletion_receipt_v2(p_epoch uuid,p_configuration text,p_id uuid,p_digest text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.memorial_deletion_register where singleton and epoch=p_epoch
    and configuration_digest=p_configuration for update;
  if not found then return false; end if;
  if exists(select from public.memorial_deletion_operations where id=p_id and receipt_failure='conflict') then return false; end if;
  if not public.finish_memorial_deletion_receipt_v1(p_epoch,p_id,p_digest) then return false; end if;
  update public.memorial_deletion_operations set receipt_failed_at=null,receipt_failure=null where id=p_id;
  return true;
end;
$$;

-- Only after the operator has independently authenticated the sealed receipt
-- and observed the exact bytes at this rank with a strong provider read.
create function public.resolve_memorial_deletion_receipt_conflict_v1(p_epoch uuid,p_configuration text,p_id uuid,p_digest text)
returns boolean language plpgsql set search_path = '' as $$
begin
  perform 1 from public.memorial_deletion_register where singleton and epoch=p_epoch
    and configuration_digest=p_configuration for update;
  if not found then return false; end if;
  update public.memorial_deletion_operations
    set receipt_failure=null,receipt_failed_at=null
    where id=p_id and finalized_at is null and receipt_failure='conflict'
      and p_digest=encode(sha256(convert_to(envelope,'UTF8')),'hex');
  return found;
end;
$$;

create function public.record_memorial_deletion_receipt_failure_v1(p_epoch uuid,p_configuration text,p_id uuid,p_failure text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_failure is null or p_failure not in ('unavailable','conflict') then return; end if;
  perform 1 from public.memorial_deletion_register where singleton and epoch=p_epoch
    and configuration_digest=p_configuration for share;
  if not found then return; end if;
  update public.memorial_deletion_operations set receipt_failed_at=clock_timestamp(),
    receipt_failure=case when receipt_failure='conflict' then receipt_failure else p_failure end
    where id=p_id and finalized_at is null;
end;
$$;

create function public.read_memorial_deletion_register_status_v1(p_epoch uuid,p_configuration text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.memorial_deletion_operational_counts_v1() ||
    jsonb_build_object('qualified',coalesce(r.epoch=p_epoch and r.configuration_digest=p_configuration,false),
      'frozen',r.frozen,'rank',r.last_rank,'digest',r.last_digest,
      'oldestPendingAt',p.oldest,'lastAttemptAt',p.latest_attempt,'lastFailureAt',p.latest_failure,
      'registerFailures',p.failures,'registerConflicts',p.conflicts,'headSealed',p.head_sealed,
      'ordinaryCleanupRunning',(select count(*) from public.memorial_ordinary_cleanup_executions),
      'oldestOrdinaryCleanupAt',(select min(started_at) from public.memorial_ordinary_cleanup_executions))
  from public.memorial_deletion_register r
  cross join lateral (
    select min(d.prepared_at) as oldest,max(d.receipt_attempted_at) as latest_attempt,
      max(d.receipt_failed_at) as latest_failure,count(*) filter (where d.receipt_failure is not null) as failures,
      count(*) filter (where d.receipt_failure='conflict') as conflicts,
      coalesce(bool_or(d.rank=r.last_rank+1 and d.envelope is not null),false) as head_sealed
    from public.memorial_deletion_operations d where d.finalized_at is null
  ) p where r.singleton;
$$;

-- The same memorial lock orders admission against closure preparation. The
-- durable marker spans the provider request outside the SQL transaction.
create function public.begin_ordinary_memorial_cleanup_v1(p_memorial_id uuid,p_video_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  memorial uuid;
  execution uuid;
begin
  if (p_memorial_id is null)=(p_video_id is null) then return null; end if;
  if p_video_id is not null then
    select v.memorial_id into memorial from public.memorial_videos v where v.id=p_video_id;
  else
    memorial := p_memorial_id;
  end if;
  perform 1 from public.memorials where id=memorial for update;
  if not found or exists(
    select from public.memorial_deletion_operations where memorial_id=memorial and finalized_at is null
  ) then return null; end if;
  insert into public.memorial_ordinary_cleanup_executions(memorial_id) values(memorial) returning id into execution;
  return execution;
end;
$$;

create function public.finish_ordinary_memorial_cleanup_v1(p_execution uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.memorial_ordinary_cleanup_executions where id=p_execution;
$$;

revoke all on function public.claim_memorial_deletion_receipt_v1(uuid),public.finish_memorial_deletion_receipt_v1(uuid,uuid,text),
  public.qualify_memorial_deletion_register_v1(uuid,text),
  public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer),
  public.prepare_memorial_deletion_v2(uuid,uuid,uuid,text,uuid,text,uuid,text),
  public.read_memorial_deletion_results_v1(uuid,uuid,uuid),
  public.claim_memorial_deletion_receipt_v2(uuid,text),public.finish_memorial_deletion_receipt_v2(uuid,text,uuid,text),
  public.record_memorial_deletion_receipt_failure_v1(uuid,text,uuid,text),
  public.resolve_memorial_deletion_receipt_conflict_v1(uuid,text,uuid,text),
  public.read_memorial_deletion_register_status_v1(uuid,text),
  public.begin_ordinary_memorial_cleanup_v1(uuid,uuid),public.finish_ordinary_memorial_cleanup_v1(uuid),
  public.restore_memorial_deletion_register_v1(uuid,uuid,bigint,text,jsonb),
  public.restore_memorial_deletion_register_b5_internal(uuid,uuid,bigint,text,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer),
  public.prepare_memorial_deletion_v2(uuid,uuid,uuid,text,uuid,text,uuid,text),
  public.read_memorial_deletion_results_v1(uuid,uuid,uuid),
  public.claim_memorial_deletion_receipt_v2(uuid,text),public.finish_memorial_deletion_receipt_v2(uuid,text,uuid,text),
  public.record_memorial_deletion_receipt_failure_v1(uuid,text,uuid,text),
  public.read_memorial_deletion_register_status_v1(uuid,text),
  public.begin_ordinary_memorial_cleanup_v1(uuid,uuid),public.finish_ordinary_memorial_cleanup_v1(uuid) to service_role;
commit;
