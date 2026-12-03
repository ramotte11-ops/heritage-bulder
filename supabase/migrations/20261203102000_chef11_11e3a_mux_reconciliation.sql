begin;

alter table public.memorial_deletion_queue
  add column mux_scan jsonb,
  add column mux_scan_revision bigint,
  add constraint memorial_deletion_mux_scan_shape
    check ((mux_scan is null and mux_scan_revision is null)
       or (mux_scan_revision is not null and jsonb_typeof(mux_scan) = 'object'
         and octet_length(mux_scan::text) <= 4096));

create function public.read_memorial_deletion_mux_scan_v1(p_memorial_id uuid, p_claim uuid, p_revision bigint)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('checkpoint', case when q.mux_scan_revision = p_revision then q.mux_scan end)
  from public.memorial_deletion_queue q
  join public.memorials m on m.id = q.memorial_id
  where q.memorial_id = p_memorial_id and q.claim_id = p_claim and q.inventory_revision = p_revision
    and q.claim_until > statement_timestamp() and q.completed_at is null and m.permanently_deleted_at is not null;
$$;

create function public.save_memorial_deletion_mux_scan_v1(
  p_memorial_id uuid, p_claim uuid, p_revision bigint, p_checkpoint jsonb
)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if p_checkpoint is not null and
    (jsonb_typeof(p_checkpoint) <> 'object' or octet_length(p_checkpoint::text) > 4096) then return false; end if;
  update public.memorial_deletion_queue q
  set mux_scan = p_checkpoint, mux_scan_revision = case when p_checkpoint is not null then p_revision end
  where q.memorial_id = p_memorial_id and q.claim_id = p_claim and q.inventory_revision = p_revision
    and q.claim_until > clock_timestamp() and q.completed_at is null;
  return found;
end;
$$;

create function public.verify_memorial_deletion_mux_identity_v1(
  p_memorial_id uuid, p_claim uuid, p_revision bigint, p_video_id uuid, p_upload_id text, p_asset_id text
)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (p_upload_id is not null or p_asset_id is not null)
    and exists (
      select from public.memorial_deletion_queue q
      join public.memorials m on m.id = q.memorial_id
      join public.memorial_videos v on v.memorial_id = m.id and v.owner_id = m.owner_id
      where q.memorial_id = p_memorial_id and q.claim_id = p_claim and q.inventory_revision = p_revision
        and q.claim_until > statement_timestamp() and q.completed_at is null
        and m.permanently_deleted_at is not null and v.id = p_video_id and v.deletion_verified_at is null
        and (p_upload_id is null or v.mux_upload_id is null or v.mux_upload_id = p_upload_id)
        and (p_asset_id is null or v.mux_asset_id is null or v.mux_asset_id = p_asset_id)
    ) and not exists (
      select from public.memorial_videos other
      where other.id <> p_video_id and (other.mux_upload_id = p_upload_id or other.mux_asset_id = p_asset_id)
    );
$$;

-- An operator can restart verification from page one without modifying
-- resource identities, overriding the tombstone or bypassing active leases.
create function public.request_memorial_deletion_mux_reconciliation_v1(p_memorial_id uuid, p_revision bigint)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.memorials m where m.id = p_memorial_id and m.permanently_deleted_at is not null for update;
  if not found then return false; end if;
  update public.memorial_deletion_queue q
  set mux_scan = null, mux_scan_revision = null, claim_id = null, claim_until = null,
      next_attempt_at = clock_timestamp()
  where q.memorial_id = p_memorial_id and q.inventory_revision = p_revision and q.completed_at is null
    and q.last_result in ('mux_inventory_incomplete', 'mux_unavailable', 'mux_pending')
    and (q.claim_until is null or q.claim_until <= clock_timestamp());
  return found;
end;
$$;

revoke all on function public.read_memorial_deletion_mux_scan_v1(uuid,uuid,bigint),
  public.save_memorial_deletion_mux_scan_v1(uuid,uuid,bigint,jsonb),
  public.verify_memorial_deletion_mux_identity_v1(uuid,uuid,bigint,uuid,text,text),
  public.request_memorial_deletion_mux_reconciliation_v1(uuid,bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.read_memorial_deletion_mux_scan_v1(uuid,uuid,bigint),
  public.save_memorial_deletion_mux_scan_v1(uuid,uuid,bigint,jsonb),
  public.verify_memorial_deletion_mux_identity_v1(uuid,uuid,bigint,uuid,text,text),
  public.request_memorial_deletion_mux_reconciliation_v1(uuid,bigint) to service_role;

commit;
