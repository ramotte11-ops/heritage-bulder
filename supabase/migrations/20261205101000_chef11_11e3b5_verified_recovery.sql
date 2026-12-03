-- 11-E.3-B.5. Operator-only recovery behind the independent traffic lock.
begin;

create table public.memorial_deletion_recovery_replays (
  incident uuid primary key,
  epoch uuid not null,
  last_rank bigint not null check (last_rank >= 0),
  last_digest text not null check (last_digest ~ '^[0-9a-f]{64}$'),
  replayed_at timestamptz not null default clock_timestamp()
);
alter table public.memorial_deletion_recovery_replays enable row level security;
revoke all on public.memorial_deletion_recovery_replays from public,anon,authenticated,service_role;

create function public.initialize_memorial_deletion_register_v1(p_epoch uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if p_epoch is null then raise exception 'missing register epoch'; end if;
  perform 1 from public.memorial_deletion_register where singleton and epoch is null for update;
  if not found or exists(select from public.memorial_deletion_tombstones)
    or exists(select from public.memorials where permanently_deleted_at is not null) then
    raise exception 'register already initialized or legacy closures need reconciliation';
  end if;
  update public.memorial_deletion_register set epoch=p_epoch where singleton;
end;
$$;

create function public.restore_memorial_deletion_register_v1(
  p_incident uuid,p_epoch uuid,p_rank bigint,p_digest text,p_receipts jsonb
) returns void language plpgsql set search_path = '' as $$
declare
  state public.memorial_deletion_register%rowtype;
  existing public.memorial_deletion_recovery_replays%rowtype;
  operation public.memorial_deletion_operations%rowtype;
  item jsonb;
  memorial uuid;
  op_id uuid;
  closed_at timestamptz;
  receipt_slug text;
  position bigint := 0;
  previous text := repeat('0',64);
begin
  select * into strict state from public.memorial_deletion_register where singleton for update;
  if p_incident is null or p_epoch is null or p_rank is null or p_rank < state.last_rank or p_digest is null
    or state.epoch is distinct from p_epoch or not state.frozen
    or jsonb_typeof(p_receipts) is distinct from 'array' or jsonb_array_length(p_receipts) <> p_rank then
    raise exception 'invalid or unfrozen restoration target';
  end if;
  select * into existing from public.memorial_deletion_recovery_replays where incident=p_incident;
  if found then
    if existing.epoch is distinct from p_epoch or existing.last_rank is distinct from p_rank
      or existing.last_digest is distinct from p_digest then raise exception 'conflicting restoration proof'; end if;
    return;
  end if;

  for item in select value from jsonb_array_elements(p_receipts) loop
    position := position+1;
    memorial := (item->>'memorialId')::uuid;
    op_id := (item->>'id')::uuid;
    closed_at := (item->>'deletedAt')::timestamptz;
    receipt_slug := item->>'slug';
    if memorial is null or op_id is null or closed_at is null or item->>'envelope' is null
      or (item->>'rank')::bigint is distinct from position or item->>'previousDigest' is distinct from previous then
      raise exception 'invalid restoration receipt';
    end if;
    previous := encode(sha256(convert_to(item->>'envelope','UTF8')),'hex');
    if position=state.last_rank and previous is distinct from state.last_digest then
      raise exception 'restoration prefix conflict';
    end if;
    select * into operation from public.memorial_deletion_operations where id=op_id or memorial_id=memorial;
    if found and (operation.id is distinct from op_id or operation.memorial_id is distinct from memorial
      or (operation.rank is not null and operation.rank is distinct from position)
      or (operation.envelope is not null and operation.envelope is distinct from item->>'envelope')) then
      raise exception 'restoration operation conflict';
    end if;

    -- Keep previous finalized queues stable under repeated replay.
    if position>state.last_rank then
      perform public.replay_memorial_deletion_tombstone_v1(memorial,receipt_slug,closed_at);
      update public.memorial_deletion_operations set rank=position,previous_digest=item->>'previousDigest',
        envelope=item->>'envelope',finalized_at=coalesce(finalized_at,clock_timestamp()) where id=op_id;
    elsif not exists(select from public.memorial_deletion_tombstones t
      where t.memorial_id=memorial and t.slug is not distinct from receipt_slug and t.deleted_at=closed_at) then
      raise exception 'restoration prefix missing terminal identity';
    end if;
  end loop;

  if previous is distinct from p_digest or exists(
    select from public.memorial_deletion_operations where finalized_at is null
  ) then raise exception 'incomplete restoration proof'; end if;
  -- Every tombstone on the restored target must belong to this verified epoch.
  if exists(
    select memorial_id from public.memorial_deletion_tombstones
    except
    select (value->>'memorialId')::uuid from jsonb_array_elements(p_receipts)
  ) then raise exception 'restoration contains closures outside the verified register'; end if;
  -- The snapshot cannot tell whether a notice was already shown after its
  -- capture time. Restoring it must not emit a second family confirmation.
  update public.memorial_deletion_operations set family_notice_claimed_at=clock_timestamp()
    where finalized_at is not null and family_notice_claimed_at is null;
  update public.memorial_deletion_register set last_rank=p_rank,last_digest=p_digest where singleton;
  insert into public.memorial_deletion_recovery_replays(incident,epoch,last_rank,last_digest)
    values(p_incident,p_epoch,p_rank,p_digest);
end;
$$;

create function public.release_memorial_deletion_register_v1(
  p_incident uuid,p_epoch uuid,p_rank bigint,p_digest text
) returns boolean language plpgsql set search_path = '' as $$
begin
  update public.memorial_deletion_register r set frozen=false
  where r.singleton and r.epoch=p_epoch and r.last_rank=p_rank and r.last_digest=p_digest
    and exists(select from public.memorial_deletion_recovery_replays p where p.incident=p_incident
      and p.epoch=p_epoch and p.last_rank=p_rank and p.last_digest=p_digest);
  return found;
end;
$$;
revoke all on function public.initialize_memorial_deletion_register_v1(uuid),
  public.restore_memorial_deletion_register_v1(uuid,uuid,bigint,text,jsonb),
  public.release_memorial_deletion_register_v1(uuid,uuid,bigint,text)
  from public,anon,authenticated,service_role;
commit;
