-- 11-E.3-B.5. Preserve the authoritative 11-C authorization and its terminal guards.
begin;

create table public.memorial_deletion_register (
  singleton boolean primary key default true check (singleton),
  epoch uuid,
  last_rank bigint not null default 0 check (last_rank between 0 and 9007199254740991),
  last_digest text not null default repeat('0',64) check (last_digest ~ '^[0-9a-f]{64}$'),
  frozen boolean not null default false
);
insert into public.memorial_deletion_register default values;

create table public.memorial_deletion_operations (
  id uuid primary key,
  memorial_id uuid not null unique references public.memorials(id) on delete restrict,
  kind text not null check (kind in ('draft','published')),
  video_refs jsonb not null default '[]' check (jsonb_typeof(video_refs)='array'),
  prepared_at timestamptz not null default clock_timestamp(),
  rank bigint unique check (rank between 1 and 9007199254740991),
  previous_digest text check (previous_digest ~ '^[0-9a-f]{64}$'),
  envelope text check (length(envelope) between 1 and 65536),
  finalized_at timestamptz,
  family_notice_claimed_at timestamptz,
  check ((rank is null) = (previous_digest is null)),
  check (envelope is null or rank is not null),
  check (finalized_at is null or envelope is not null),
  check (family_notice_claimed_at is null or finalized_at is not null)
);
create index memorial_deletion_operations_pending
  on public.memorial_deletion_operations(rank,prepared_at,id) where finalized_at is null;
alter table public.memorial_deletion_register enable row level security;
alter table public.memorial_deletion_operations enable row level security;
revoke all on public.memorial_deletion_register, public.memorial_deletion_operations
  from public, anon, authenticated, service_role;

alter function public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer)
  rename to owner_memorial_deletion_11c_internal;
revoke all on function public.owner_memorial_deletion_11c_internal(uuid,uuid,uuid,text,text,uuid,text,integer)
  from public, anon, authenticated, service_role;

create function public.owner_memorial_deletion_v1(
  p_memorial_id uuid, p_owner_id uuid, p_auth_user_id uuid, p_operation text,
  p_kind text, p_intent uuid default null, p_email text default null,
  p_attempt integer default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  result jsonb;
  existing public.memorial_deletion_operations%rowtype;
begin
  -- A previous deployment can still call the original signature, but not confirm.
  if p_operation is null or p_operation = 'confirm' then return '{"outcome":"refused"}'; end if;
  if p_operation <> 'prepare' then
    return public.owner_memorial_deletion_11c_internal(
      p_memorial_id,p_owner_id,p_auth_user_id,p_operation,p_kind,p_intent,p_email,p_attempt);
  end if;

  perform 1 from public.memorial_deletion_register where singleton and not frozen for share;
  if not found then return '{"outcome":"unavailable"}'; end if;
  -- Same ordering as 11-C, and serializes concurrent retries for this memorial.
  perform 1 from public.memorials m join public.owners o on o.id=m.owner_id
    where m.id=p_memorial_id and o.id=p_owner_id and o.auth_user_id=p_auth_user_id
    for update of m;
  if not found then return '{"outcome":"refused"}'; end if;

  select * into existing from public.memorial_deletion_operations where id=p_intent;
  if found then
    if existing.memorial_id is distinct from p_memorial_id or existing.kind is distinct from p_kind then
      return '{"outcome":"refused"}';
    end if;
    return jsonb_build_object('outcome',case when existing.finalized_at is null then 'pending' else 'closed' end);
  end if;

  result := public.owner_memorial_deletion_11c_internal(
    p_memorial_id,p_owner_id,p_auth_user_id,'confirm',p_kind,p_intent,p_email,p_attempt);
  if result->>'outcome' <> 'closed' then return result; end if;
  -- 11-C has hidden the memorial and reserved the identity. Its initial queue
  -- entry has never been visible outside this transaction. Arm it only after
  -- the external receipt has been confirmed.
  delete from public.memorial_deletion_queue where memorial_id=p_memorial_id;
  insert into public.memorial_deletion_operations(id,memorial_id,kind,video_refs)
    select p_intent,p_memorial_id,p_kind,coalesce(jsonb_agg(jsonb_build_object(
      'id',v.id,'upload',v.mux_upload_id,'asset',v.mux_asset_id) order by v.id),'[]')
    from public.memorial_videos v where v.memorial_id=p_memorial_id and v.deletion_verified_at is null;
  return '{"outcome":"pending"}';
end;
$$;

create function public.claim_memorial_deletion_receipt_v1(p_epoch uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  state public.memorial_deletion_register%rowtype;
  operation public.memorial_deletion_operations%rowtype;
  tombstone public.memorial_deletion_tombstones%rowtype;
begin
  select * into strict state from public.memorial_deletion_register where singleton for update;
  if p_epoch is null or state.epoch is distinct from p_epoch or state.frozen then return null; end if;
  select * into operation from public.memorial_deletion_operations
    where finalized_at is null order by rank nulls last,prepared_at,id limit 1 for update;
  if not found then return null; end if;
  if operation.rank is null then
    update public.memorial_deletion_operations set rank=state.last_rank+1, previous_digest=state.last_digest
      where id=operation.id returning * into operation;
  end if;
  select * into strict tombstone from public.memorial_deletion_tombstones where memorial_id=operation.memorial_id;
  return jsonb_build_object('id',operation.id,'memorialId',operation.memorial_id,'slug',tombstone.slug,
    'deletedAt',tombstone.deleted_at,'rank',operation.rank,'previousDigest',operation.previous_digest,
    'envelope',operation.envelope,'videoRefs',operation.video_refs);
end;
$$;

create function public.seal_memorial_deletion_receipt_v1(p_id uuid,p_envelope text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  sealed text;
begin
  if p_envelope is null or length(p_envelope) not between 1 and 65536 then return null; end if;
  update public.memorial_deletion_operations set envelope=coalesce(envelope,p_envelope)
    where id=p_id and rank is not null returning envelope into sealed;
  return sealed;
end;
$$;

create function public.finish_memorial_deletion_receipt_v1(p_epoch uuid,p_id uuid,p_digest text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  state public.memorial_deletion_register%rowtype;
  operation public.memorial_deletion_operations%rowtype;
  tombstone public.memorial_deletion_tombstones%rowtype;
  now_at timestamptz := clock_timestamp();
begin
  select * into strict state from public.memorial_deletion_register where singleton for update;
  if p_epoch is null or state.epoch is distinct from p_epoch or state.frozen then return false; end if;
  select * into operation from public.memorial_deletion_operations where id=p_id for update;
  if not found or operation.envelope is null
    or p_digest is distinct from encode(sha256(convert_to(operation.envelope,'UTF8')),'hex') then return false; end if;
  if operation.finalized_at is not null then return true; end if;
  if operation.rank is distinct from state.last_rank+1 or operation.previous_digest is distinct from state.last_digest then
    return false;
  end if;
  -- Acquire the memorial before touching its queue, like the Mux webhook.
  perform 1 from public.memorials where id=operation.memorial_id and permanently_deleted_at is not null for update;
  if not found then return false; end if;
  select * into strict tombstone from public.memorial_deletion_tombstones where memorial_id=operation.memorial_id;
  insert into public.memorial_deletion_queue(memorial_id,created_at,storage_check_after,next_attempt_at)
    values(operation.memorial_id,tombstone.deleted_at,now_at+interval '3 hours 15 minutes',now_at);
  update public.memorial_deletion_operations set finalized_at=now_at where id=p_id;
  update public.memorial_deletion_register set last_rank=operation.rank,last_digest=p_digest where singleton;
  return true;
end;
$$;

-- An operator calls this only after closing ingress; pending writes must be
-- resolved before a determinate cut can be exported from the live source.
create function public.freeze_memorial_deletion_register_v1(p_epoch uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  state public.memorial_deletion_register%rowtype;
begin
  select * into strict state from public.memorial_deletion_register where singleton for update;
  if p_epoch is null or state.epoch is distinct from p_epoch
    or exists(select from public.memorial_deletion_operations where finalized_at is null)
    then raise exception 'memorial deletion register freeze unavailable'; end if;
  update public.memorial_deletion_register set frozen=true where singleton;
  return jsonb_build_object('epoch',state.epoch,'rank',state.last_rank,'digest',state.last_digest);
end;
$$;

create function public.memorial_deletion_operational_counts_v1()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pending',(select count(*) from public.memorial_deletion_operations where finalized_at is null),
    'purging',(select count(*) from public.memorial_deletion_queue where completed_at is null),
    'purged',(select count(*) from public.memorial_deletion_queue where completed_at is not null),
    'anomalies',(select count(*) from public.memorial_deletion_queue where completed_at is null and
      last_result in ('storage_unavailable','storage_shared','mux_unavailable','mux_inventory_incomplete'))
  );
$$;

create function public.claim_memorial_deletion_family_notice_v1(p_owner uuid,p_auth uuid,p_id uuid default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  selected uuid;
begin
  select d.id into selected from public.memorial_deletion_operations d
    join public.memorials m on m.id=d.memorial_id join public.owners o on o.id=m.owner_id
    where o.id=p_owner and o.auth_user_id=p_auth and (p_id is null or d.id=p_id)
      and d.finalized_at is not null and d.family_notice_claimed_at is null
    order by d.finalized_at,d.id limit 1 for update of d skip locked;
  if not found then return false; end if;
  update public.memorial_deletion_operations set family_notice_claimed_at=clock_timestamp() where id=selected;
  return true;
end;
$$;

revoke all on function public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer),
  public.claim_memorial_deletion_receipt_v1(uuid), public.seal_memorial_deletion_receipt_v1(uuid,text),
  public.finish_memorial_deletion_receipt_v1(uuid,uuid,text), public.freeze_memorial_deletion_register_v1(uuid),
  public.memorial_deletion_operational_counts_v1(),
  public.claim_memorial_deletion_family_notice_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer),
  public.claim_memorial_deletion_receipt_v1(uuid), public.seal_memorial_deletion_receipt_v1(uuid,text),
  public.finish_memorial_deletion_receipt_v1(uuid,uuid,text), public.memorial_deletion_operational_counts_v1(),
  public.claim_memorial_deletion_family_notice_v1(uuid,uuid,uuid)
  to service_role;
commit;
