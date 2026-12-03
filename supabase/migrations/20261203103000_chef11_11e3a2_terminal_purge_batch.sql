begin;

-- A pass can serve another due dossier without reclaiming a dossier it
-- already served. The original lease, inventory size and ordering remain.
create function public.claim_memorial_deletion_purge_pass_v1(p_seen uuid[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  q public.memorial_deletion_queue%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if p_seen is null or cardinality(p_seen) >= 12 or array_position(p_seen,null) is not null then return null; end if;
  if cardinality(p_seen) = 0 then
    delete from public.memorial_deletion_intents
      where id in (select i.id from public.memorial_deletion_intents i
        where i.expires_at<=v_now order by i.expires_at limit 100 for update skip locked);
    delete from public.memorial_deletion_otp_limits
      where owner_id in (select l.owner_id from public.memorial_deletion_otp_limits l
        where l.window_until<=v_now order by l.window_until limit 100 for update skip locked);
  end if;
  select * into q from public.memorial_deletion_queue d
    where d.completed_at is null and d.next_attempt_at <= v_now
      and (d.claim_until is null or d.claim_until <= v_now)
      and not (d.memorial_id = any(p_seen))
    order by d.next_attempt_at,d.created_at,d.memorial_id
    limit 1 for update skip locked;
  if not found then return null; end if;
  update public.memorial_deletion_queue
    set claim_id=gen_random_uuid(),claim_until=v_now+interval '10 minutes',attempts=attempts+1
    where memorial_id=q.memorial_id returning * into q;
  return jsonb_build_object(
    'memorial_id',q.memorial_id,'claim',q.claim_id,'revision',q.inventory_revision,
    'storage_due',q.storage_check_after<=v_now,
    'storage_shared',public.memorial_deletion_storage_is_shared_v1(q.memorial_id),
    'videos_more', 4 < (select count(*) from public.memorial_videos v
      where v.memorial_id=q.memorial_id and v.deletion_verified_at is null),
    'videos',coalesce((
      select jsonb_agg(jsonb_build_object('id',v.id,'upload_id',v.mux_upload_id,'asset_id',v.mux_asset_id)
        order by v.id)
      from (select * from public.memorial_videos
        where memorial_id=q.memorial_id and deletion_verified_at is null order by id limit 4) v
    ),'[]'::jsonb)
  );
end;
$$;

create or replace function public.claim_memorial_deletion_purge_v1()
returns jsonb language sql security definer set search_path = ''
as $$
  select public.claim_memorial_deletion_purge_pass_v1(array[]::uuid[]);
$$;

create function public.check_memorial_deletion_storage_claim_v1(p_memorial_id uuid,p_claim uuid,p_revision bigint)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.memorial_deletion_queue q join public.memorials m on m.id=q.memorial_id
    where q.memorial_id=p_memorial_id and q.claim_id=p_claim and q.inventory_revision=p_revision
      and q.completed_at is null and q.claim_until>statement_timestamp()
      and q.storage_check_after<=statement_timestamp() and m.permanently_deleted_at is not null
  ) and not public.memorial_deletion_storage_is_shared_v1(p_memorial_id);
$$;

revoke all on function public.claim_memorial_deletion_purge_pass_v1(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.claim_memorial_deletion_purge_pass_v1(uuid[]) to service_role;
revoke all on function public.check_memorial_deletion_storage_claim_v1(uuid,uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.check_memorial_deletion_storage_claim_v1(uuid,uuid,bigint) to service_role;

commit;
