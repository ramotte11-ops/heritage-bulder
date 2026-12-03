begin;

-- Protect legacy references without changing the publication or upload contracts.
-- An ambiguous reference is sufficient to retain the whole terminal prefix.
create function public.memorial_deletion_storage_is_shared_v1(p_memorial_id uuid)
returns boolean language sql stable set search_path = ''
as $$
  with owned_media as materialized (
    select md.id::text as media_id
    from public.media md where md.memorial_id = p_memorial_id
  ),
  foreign_content as (
    select d.content from public.memorial_drafts d where d.memorial_id <> p_memorial_id
    union all
    select s.content from public.memorial_published_snapshots s where s.memorial_id <> p_memorial_id
  )
  select exists (
    select 1 from public.media md
    where (md.memorial_id <> p_memorial_id and starts_with(lower(md.storage_path), p_memorial_id::text || '/'))
       or (md.memorial_id = p_memorial_id and not starts_with(md.storage_path, p_memorial_id::text || '/'))
  ) or exists (
    select 1 from public.messages ms join public.media md on md.id = ms.media_id
    where md.memorial_id = p_memorial_id and ms.memorial_id <> p_memorial_id
  ) or exists (
    -- Read only string values, including old JSON shapes and raw storage paths.
    -- Do not decode or use this content to select paths for deletion.
    select 1
    from foreign_content foreign_row
    cross join lateral jsonb_path_query(
      foreign_row.content, 'strict $.** ? (@.type() == "string")'
    ) AS scalar(value)
    where strpos(lower(scalar.value #>> '{}'), p_memorial_id::text || '/') > 0
       or exists (
         select 1 from owned_media md where md.media_id = lower(scalar.value #>> '{}')
       )
  );
$$;

revoke all on function public.memorial_deletion_storage_is_shared_v1(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.claim_memorial_deletion_purge_v1()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  q public.memorial_deletion_queue%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  delete from public.memorial_deletion_intents
    where id in (select i.id from public.memorial_deletion_intents i
      where i.expires_at<=v_now order by i.expires_at limit 100 for update skip locked);
  delete from public.memorial_deletion_otp_limits
    where owner_id in (select l.owner_id from public.memorial_deletion_otp_limits l
      where l.window_until<=v_now order by l.window_until limit 100 for update skip locked);
  select * into q from public.memorial_deletion_queue d
    where d.completed_at is null and d.next_attempt_at<=v_now
      and (d.claim_until is null or d.claim_until<=v_now)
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

create or replace function public.finish_memorial_deletion_purge_v1(
  p_memorial_id uuid,p_claim uuid,p_revision bigint,p_result text
)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  q public.memorial_deletion_queue%rowtype;
  v_now timestamptz;
begin
  if p_result is null or p_result not in ('storage_pending','storage_unavailable','storage_shared','mux_pending','mux_unavailable','mux_inventory_incomplete','mux_batch','finished') then
    return false;
  end if;
  -- Match the webhook order, memorial first then queue. Late provider
  -- events increment the revision so an older observation cannot finish it.
  perform 1 from public.memorials m where m.id=p_memorial_id and m.permanently_deleted_at is not null for update;
  if not found then return false; end if;
  select * into q from public.memorial_deletion_queue where memorial_id=p_memorial_id for update;
  v_now := clock_timestamp();
  if not found or p_claim is null or q.claim_id is distinct from p_claim
     or q.claim_until<=v_now then return false; end if;
  if q.inventory_revision is distinct from p_revision then
    update public.memorial_deletion_queue
      set claim_id=null,claim_until=null,next_attempt_at=v_now where memorial_id=p_memorial_id;
    return false;
  end if;
  if p_result in ('finished','mux_batch') and q.storage_check_after>v_now then return false; end if;

  -- Recheck before dropping the evidence. A contradictory inventory leaves
  -- the tombstone and all remaining rows intact for reconciliation.
  if p_result in ('finished','mux_batch') and public.memorial_deletion_storage_is_shared_v1(p_memorial_id) then
    update public.memorial_deletion_queue
      set claim_id = null, claim_until = null, last_result = 'storage_shared',
          next_attempt_at = v_now + make_interval(mins => least(360, 5 * least(attempts, 72)))
      where memorial_id = p_memorial_id;
    return false;
  end if;

  if p_result in ('finished','mux_batch') then
    update public.memorial_videos set deletion_verified_at=v_now
      where id in (select v.id from public.memorial_videos v
        where v.memorial_id=p_memorial_id and v.deletion_verified_at is null order by v.id limit 4);
    if p_result='finished' and exists (select from public.memorial_videos v
      where v.memorial_id=p_memorial_id and v.deletion_verified_at is null) then
      p_result := 'mux_batch';
    end if;
  end if;

  if p_result='finished' then
    delete from public.messages where memorial_id=p_memorial_id;
    delete from public.symbolic_offerings where memorial_id=p_memorial_id;
    delete from public.symbolic_offering_rate_limits where memorial_id=p_memorial_id;
    delete from public.symbolic_offering_eligibility where memorial_id=p_memorial_id;
    delete from public.contribution_rate_limits where memorial_id=p_memorial_id;
    delete from public.contribution_limits_override where memorial_id=p_memorial_id;
    delete from public.memorial_contribution_categories where memorial_id=p_memorial_id;
    delete from public.memorial_published_snapshots where memorial_id=p_memorial_id;
    delete from public.memorial_drafts where memorial_id=p_memorial_id;
    delete from public.hero_media_retirement_leases where memorial_id=p_memorial_id;
    delete from public.gallery_media_retirement_leases where memorial_id=p_memorial_id;
    delete from public.pending_media_cleanup_claims where memorial_id=p_memorial_id;
    delete from public.media where memorial_id=p_memorial_id;
    update public.guest_draft_transfers set media_map='{}'::jsonb where memorial_id=p_memorial_id;
    -- Retain only the provider correlation fields required for late
    -- delivery. They cannot be used for playback or reattachment.
    update public.memorial_videos set status='deleted',draft_video_id='v-deleted',
      mux_playback_id=null,declared_duration_ms=null,verified_duration_ms=null,
      failure_reason=null,ready_at=null,deleted_at=v_now
      where memorial_id=p_memorial_id;
  end if;
  update public.memorial_deletion_queue set claim_id=null,claim_until=null,last_result=p_result,
    next_attempt_at=case when p_result='storage_pending' then greatest(storage_check_after,v_now+interval '5 minutes')
      when p_result='mux_batch' then v_now
      else v_now+make_interval(mins=>least(360,5*least(attempts,72))) end,
    completed_at=case when p_result='finished' then v_now end
    where memorial_id=p_memorial_id;
  return true;
end;
$$;

commit;
