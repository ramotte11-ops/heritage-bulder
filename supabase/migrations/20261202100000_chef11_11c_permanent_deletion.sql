-- 11-C. The memorial row is the permanent tombstone for commercial history
-- and the reserved public slug. A separate queue owns the physical cleanup.
begin;

alter table public.memorials
  add column permanently_deleted_at timestamptz,
  add constraint memorials_permanent_deletion_archived
    check (permanently_deleted_at is null or status = 'archived');
alter table public.memorial_videos add column deletion_verified_at timestamptz;

comment on column public.memorials.permanently_deleted_at is
  'Irreversible owner deletion. Archived releases the active draft slot; this timestamp distinguishes deletion from commercial archival.';

create table public.memorial_deletion_queue (
  memorial_id uuid primary key references public.memorials(id) on delete restrict,
  created_at timestamptz not null,
  storage_check_after timestamptz not null,
  next_attempt_at timestamptz not null,
  claim_id uuid,
  claim_until timestamptz,
  attempts integer not null default 0,
  inventory_revision bigint not null default 0,
  completed_at timestamptz,
  last_result text check (last_result in ('storage_pending','storage_unavailable','storage_shared','mux_pending','mux_unavailable','mux_inventory_incomplete','mux_batch','finished')),
  constraint deletion_claim_complete check ((claim_id is null) = (claim_until is null))
);
create index memorial_deletion_queue_due on public.memorial_deletion_queue(next_attempt_at)
  where completed_at is null;

-- A small separate ledger can be exported independently of snapshots and
-- replayed on an older database, even if it predates the memorial itself.
create table public.memorial_deletion_tombstones (
  memorial_id uuid primary key,
  slug text unique,
  deleted_at timestamptz not null
);
alter table public.memorial_deletion_tombstones enable row level security;
revoke all on public.memorial_deletion_tombstones from public, anon, authenticated, service_role;

create table public.memorial_deletion_intents (
  id uuid primary key default gen_random_uuid(),
  memorial_id uuid not null references public.memorials(id) on delete restrict,
  owner_id uuid not null unique references public.owners(id) on delete restrict,
  auth_user_id uuid not null,
  kind text not null check (kind in ('draft','published')),
  state_at_open jsonb not null,
  expires_at timestamptz not null,
  sent_at timestamptz,
  proof_at timestamptz,
  attempt integer not null default 0
);
create index memorial_deletion_intents_expiry on public.memorial_deletion_intents(expires_at);

create table public.memorial_deletion_otp_limits (
  owner_id uuid primary key references public.owners(id) on delete cascade,
  window_until timestamptz not null,
  sent_at timestamptz,
  sent integer not null default 0,
  tried integer not null default 0
);

alter table public.memorial_deletion_queue enable row level security;
alter table public.memorial_deletion_intents enable row level security;
alter table public.memorial_deletion_otp_limits enable row level security;
revoke all on public.memorial_deletion_queue, public.memorial_deletion_intents,
  public.memorial_deletion_otp_limits from public, anon, authenticated, service_role;

-- RLS already protects inherited reads of drafts, videos and offerings that
-- join memorials. Keep the existing Premium recovery boundary.
alter policy memorials_select_own on public.memorials
  using (owner_id = public.current_owner_id() and permanently_deleted_at is null
    and (complete_recovery_until is null or now() < complete_recovery_until));
alter policy memorials_update_own on public.memorials
  using (owner_id = public.current_owner_id() and permanently_deleted_at is null
    and (complete_recovery_until is null or now() < complete_recovery_until))
  with check (owner_id = public.current_owner_id() and permanently_deleted_at is null
    and (complete_recovery_until is null or now() < complete_recovery_until));

create function public.guard_deleted_memorial_v1()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.permanently_deleted_at is not null then
    raise exception 'memorial permanently closed' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger memorials_guard_permanent_deletion
before update or delete on public.memorials
for each row when (old.permanently_deleted_at is not null)
execute function public.guard_deleted_memorial_v1();

create function public.guard_retired_memorial_slug_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.memorial_deletion_tombstones t where t.slug=new.slug)
     or exists (select 1 from public.memorial_deletion_tombstones t where t.memorial_id=new.id) then
    raise exception 'memorial identity permanently closed' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger memorials_guard_retired_slug
before insert or update of slug on public.memorials
for each row execute function public.guard_retired_memorial_slug_v1();
revoke all on function public.guard_retired_memorial_slug_v1() from public, anon, authenticated, service_role;

-- Administrative recovery on a restored, isolated database only. The caller
-- must first reconcile the ledger against a source newer than the backup.
create function public.replay_memorial_deletion_tombstone_v1(p_memorial_id uuid,p_slug text,p_deleted_at timestamptz)
returns void language plpgsql set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  t public.memorial_deletion_tombstones%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if p_memorial_id is null or p_deleted_at is null or p_deleted_at>v_now then
    raise exception 'invalid deletion tombstone' using errcode='22023';
  end if;
  select * into m from public.memorials where id=p_memorial_id for update;
  insert into public.memorial_deletion_tombstones (memorial_id,slug,deleted_at)
    values(p_memorial_id,p_slug,p_deleted_at) on conflict (memorial_id) do nothing;
  select * into t from public.memorial_deletion_tombstones where memorial_id=p_memorial_id;
  if t.slug is distinct from p_slug or t.deleted_at is distinct from p_deleted_at
     or exists (select from public.memorials other where other.slug=p_slug and other.id<>p_memorial_id) then
    raise exception 'conflicting deletion tombstone' using errcode='23514';
  end if;
  if m.id is null then return; end if;
  if m.permanently_deleted_at is null then
    update public.memorials set permanently_deleted_at=p_deleted_at,status='archived' where id=m.id;
  elsif m.permanently_deleted_at<>p_deleted_at then
    raise exception 'conflicting deletion timestamp' using errcode='23514';
  end if;
  update public.memorial_videos set deletion_verified_at=null where memorial_id=m.id;
  insert into public.memorial_deletion_queue (memorial_id,created_at,storage_check_after,next_attempt_at)
    values(m.id,p_deleted_at,v_now+interval '3 hours 15 minutes',v_now)
    on conflict (memorial_id) do update set inventory_revision=memorial_deletion_queue.inventory_revision+1,
      completed_at=null,claim_id=null,claim_until=null,
      storage_check_after=excluded.storage_check_after,next_attempt_at=excluded.next_attempt_at;
  delete from public.memorial_deletion_intents where memorial_id=p_memorial_id;
end;
$$;
revoke all on function public.replay_memorial_deletion_tombstone_v1(uuid,text,timestamptz)
  from public, anon, authenticated, service_role;

-- A direct owner draft write can acquire its child row first. NOWAIT refuses
-- contention in that path instead of reversing the published lock order.
create function public.guard_deleted_memorial_content_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.memorials m
    where m.id = new.memorial_id and m.permanently_deleted_at is null for share nowait;
  if not found then
    raise exception 'memorial permanently closed' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger memorial_drafts_guard_permanent_deletion
before insert or update on public.memorial_drafts
for each row execute function public.guard_deleted_memorial_content_v1();
create trigger memorial_snapshots_guard_permanent_deletion
before insert or update on public.memorial_published_snapshots
for each row execute function public.guard_deleted_memorial_content_v1();
create trigger memorial_media_guard_permanent_deletion
before insert or update on public.media
for each row execute function public.guard_deleted_memorial_content_v1();
create trigger memorial_messages_guard_permanent_deletion
before insert or update on public.messages
for each row execute function public.guard_deleted_memorial_content_v1();
-- Offering writes have no table grant. Their two 11-B entry points
-- already lock the memorial and use the shared public visibility check.

revoke all on function public.guard_deleted_memorial_v1(),
  public.guard_deleted_memorial_content_v1() from public, anon, authenticated, service_role;

create function public.owner_memorial_deletion_v1(
  p_memorial_id uuid, p_owner_id uuid, p_auth_user_id uuid, p_operation text,
  p_kind text, p_intent uuid default null, p_email text default null,
  p_attempt integer default null
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  intention public.memorial_deletion_intents%rowtype;
  limits public.memorial_deletion_otp_limits%rowtype;
  v_now timestamptz;
  v_state jsonb;
  v_address text;
  v_draft_revision bigint;
  v_refused constant jsonb := '{"outcome":"refused"}';
begin
  if p_kind is null or p_kind not in ('draft','published')
     or p_operation is null or p_operation not in ('open','send','check','prove','confirm','cancel') then
    return v_refused;
  end if;

  -- Same serialization point as draft writes, 08-C, 11-B, conversion and
  -- public deposits. Never lock owners or entitlements from this function.
  select * into m from public.memorials
    where id=p_memorial_id and owner_id=p_owner_id for update;
  if not found then return v_refused; end if;
  select email into v_address from public.owners
    where id=p_owner_id and auth_user_id=p_auth_user_id;
  if not found then return v_refused; end if;
  v_now := clock_timestamp();

  if m.permanently_deleted_at is not null
     or (m.first_published_at is null) is distinct from (p_kind='draft')
     or (p_kind='draft' and m.status not in ('draft','ready'))
     or (m.complete_recovery_until is not null and v_now >= m.complete_recovery_until)
     or (m.free_private_until is not null and m.access_level='avis' and v_now >= m.free_private_until)
     or (p_kind='draft' and m.free_draft_recovery_until is not null and v_now >= m.free_draft_recovery_until)
     or (p_kind='published' and (
       lower(v_address) is distinct from lower(p_email)
       or not public.owner_email_verified_v1(p_owner_id)
     )) then
    return v_refused;
  end if;

  select d.revision into v_draft_revision from public.memorial_drafts d where d.memorial_id=m.id;
  if not found and p_kind='draft' then return v_refused; end if;
  v_state := jsonb_build_array(m.status,m.first_published_at,m.access_level,
     m.publication_visibility_revision,m.updated_at,v_draft_revision,
     case when p_kind='published' then encode(sha256(convert_to(lower(v_address),'UTF8')),'hex') end);

  if p_operation='open' then
    insert into public.memorial_deletion_intents
      (memorial_id,owner_id,auth_user_id,kind,state_at_open,expires_at)
    values (m.id,p_owner_id,p_auth_user_id,p_kind,v_state,v_now+interval '10 minutes')
    on conflict (owner_id) do update set
      id=excluded.id, memorial_id=excluded.memorial_id, auth_user_id=excluded.auth_user_id,
      kind=excluded.kind, state_at_open=excluded.state_at_open, expires_at=excluded.expires_at,
      sent_at=null, proof_at=null, attempt=0
    returning * into intention;
    return jsonb_build_object('outcome','opened','intent',intention.id);
  end if;

  select * into intention from public.memorial_deletion_intents
    where id=p_intent and memorial_id=m.id and owner_id=p_owner_id
      and auth_user_id=p_auth_user_id and kind=p_kind for update;
  if not found then return v_refused; end if;
  if p_operation='cancel' then
    delete from public.memorial_deletion_intents where id=intention.id;
    return '{"outcome":"cancelled"}';
  end if;
  if v_now >= intention.expires_at or intention.state_at_open is distinct from v_state then
    return v_refused;
  end if;

  if p_operation='confirm' then
    if p_kind='published' and
       (intention.proof_at is null or intention.proof_at <= v_now-interval '5 minutes') then
      return v_refused;
    end if;
    insert into public.memorial_deletion_queue
      (memorial_id,created_at,storage_check_after,next_attempt_at)
    values (m.id,v_now,v_now+interval '3 hours 15 minutes',v_now);
    insert into public.memorial_deletion_tombstones(memorial_id,slug,deleted_at) values(m.id,m.slug,v_now);
    update public.memorials set permanently_deleted_at=v_now,status='archived' where id=m.id;
    delete from public.memorial_deletion_intents where id=intention.id;
    return '{"outcome":"closed"}';
  end if;
  if p_kind<>'published' then return v_refused; end if;

  if p_operation='prove' then
    if intention.sent_at is null or intention.sent_at<=v_now-interval '5 minutes' or p_attempt is distinct from intention.attempt
       or intention.attempt=0 or intention.proof_at is not null then
      return v_refused;
    end if;
    update public.memorial_deletion_intents set proof_at=v_now where id=intention.id;
    return '{"outcome":"verified"}';
  end if;

  insert into public.memorial_deletion_otp_limits(owner_id,window_until)
    values (p_owner_id,v_now+interval '15 minutes')
    on conflict (owner_id) do nothing;
  select * into limits from public.memorial_deletion_otp_limits where owner_id=p_owner_id for update;
  if limits.window_until <= v_now then
    update public.memorial_deletion_otp_limits set window_until=v_now+interval '15 minutes',
      sent_at=null,sent=0,tried=0 where owner_id=p_owner_id returning * into limits;
  end if;
  if p_operation='send' then
    if limits.sent >= 3 or limits.sent_at > v_now-interval '60 seconds' then
      return '{"outcome":"limited"}';
    end if;
    update public.memorial_deletion_otp_limits set sent=sent+1,sent_at=v_now where owner_id=p_owner_id;
    update public.memorial_deletion_intents set sent_at=v_now, proof_at=null, attempt=attempt+1 where id=intention.id;
    return '{"outcome":"send"}';
  end if;

  if limits.tried>=5 then return '{"outcome":"limited"}'; end if;
  if intention.sent_at is null or intention.sent_at <= v_now-interval '5 minutes' then return v_refused; end if;
  update public.memorial_deletion_otp_limits set tried=tried+1 where owner_id=p_owner_id;
  update public.memorial_deletion_intents set attempt=attempt+1 where id=intention.id returning * into intention;
  return jsonb_build_object('outcome','check','attempt',intention.attempt);
end;
$$;
revoke all on function public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer)
  to service_role;

create or replace function public.memorial_publicly_visible_v1(p_memorial_id uuid, p_now timestamptz)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select m.permanently_deleted_at is null and m.voluntarily_withdrawn_at is null
      and public.memorial_publication_entitled_v1(m,p_now)
    from public.memorials m where m.id=p_memorial_id
  ),false);
$$;
revoke all on function public.memorial_publicly_visible_v1(uuid,timestamptz)
  from public, anon, authenticated, service_role;

-- Each claim has a finite lease. Provider I/O happens after the RPC commits.
-- The scope check covers foreign paths and messages that reference media
-- belonging to the deleted memorial, including legacy imports.
create function public.claim_memorial_deletion_purge_v1()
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
    'storage_shared',exists (
      select 1 from public.media md
      where (md.memorial_id<>q.memorial_id and starts_with(md.storage_path,q.memorial_id::text||'/'))
         or (md.memorial_id=q.memorial_id and not starts_with(md.storage_path,q.memorial_id::text||'/'))
    ) or exists (
      select 1 from public.messages ms join public.media md on md.id=ms.media_id
      where md.memorial_id=q.memorial_id and ms.memorial_id<>q.memorial_id
    ),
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

create function public.finish_memorial_deletion_purge_v1(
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
revoke all on function public.claim_memorial_deletion_purge_v1(),
  public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text) from public, anon, authenticated, service_role;
grant execute on function public.claim_memorial_deletion_purge_v1(),
  public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text) to service_role;

-- Preserve the existing RPC contracts and add the terminal-state gates.
-- redeem_entitlement is an invoker whose service role can read/insert,
-- but cannot lock memorials directly. Expose only this entitlement lookup.
create function public.lock_entitlement_memorial_for_deletion_v1(p_entitlement_id uuid)
returns table (memorial_id uuid, permanently_deleted_at timestamptz)
language sql security definer set search_path = ''
as $$
  select m.id,m.permanently_deleted_at from public.memorials m
  where m.entitlement_id=p_entitlement_id for share;
$$;
revoke all on function public.lock_entitlement_memorial_for_deletion_v1(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.lock_entitlement_memorial_for_deletion_v1(uuid) to service_role;

create or replace function public.redeem_entitlement(
  p_entitlement_id uuid,
  p_owner_id       uuid,
  p_memorial_type  text,
  p_skin_id        text,
  p_skin_variant   text
)
returns table (memorial_id uuid, outcome text)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_status   text;
  v_owner_id uuid;
  v_memorial uuid;
  v_deleted_at timestamptz;
begin
  select e.status, e.owner_id
    into v_status, v_owner_id
    from entitlements e
   where e.id = p_entitlement_id
     for update;

  if not found then
    raise exception 'entitlement_not_found' using errcode = 'HH404';
  end if;

  if v_status = 'redeemed' then
    if v_owner_id is distinct from p_owner_id then
      raise exception 'entitlement_owned_by_another_owner' using errcode = 'HH403';
    end if;

    select m.memorial_id,m.permanently_deleted_at into v_memorial,v_deleted_at
      from public.lock_entitlement_memorial_for_deletion_v1(p_entitlement_id) m;
    if v_deleted_at is not null then
      raise exception 'memorial permanently closed' using errcode = 'HH409';
    end if;

    if v_memorial is null then
      raise exception 'entitlement_redeemed_without_memorial' using errcode = 'HH500';
    end if;

    return query select v_memorial, 'already_redeemed'::text;
    return;
  end if;

  if v_status <> 'available' then
    raise exception 'entitlement_not_available:%', v_status using errcode = 'HH409';
  end if;
  select m.permanently_deleted_at into v_deleted_at
    from public.lock_entitlement_memorial_for_deletion_v1(p_entitlement_id) m;
  if v_deleted_at is not null then
    raise exception 'memorial permanently closed' using errcode = 'HH409';
  end if;

  update entitlements
     set status      = 'redeemed',
         owner_id    = p_owner_id,
         redeemed_at = now()
   where id = p_entitlement_id;

  -- Mission 029B: skin_variant is now supplied on every INSERT, exactly
  -- like memorial_type/skin_id above it — never left to a DEFAULT.
  -- editorial_context, language and slug stay absent: still genuinely
  -- deferred family choices, unaffected by this mission (section 14).
  insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant)
  values (p_owner_id, p_entitlement_id, p_memorial_type, p_skin_id, p_skin_variant)
  returning id into v_memorial;

  return query select v_memorial, 'redeemed'::text;
end;
$$;
revoke all on function public.redeem_entitlement(uuid,uuid,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.redeem_entitlement(uuid,uuid,text,text,text) to service_role;

create or replace function public.begin_guest_draft_transfer_v1(
  p_owner_id uuid,
  p_transfer_key text,
  p_source_revision bigint,
  p_skin_variant text,
  p_language text
)
returns table (
  outcome text,
  memorial_id uuid,
  transfer_status text,
  media_map jsonb,
  draft_revision bigint,
  anchor_outcome text,
  free_publish_until timestamptz,
  free_draft_until timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.guest_draft_transfers%rowtype;
  v_created record;
  v_anchor record;
  v_memorial uuid;
  v_revision bigint;
  v_existing uuid;
begin
  if p_owner_id is null
     or p_transfer_key is null
     or p_transfer_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or p_source_revision is null or p_source_revision < 0
     or p_skin_variant is null or p_skin_variant not in ('light', 'dark')
     or (p_language is not null and p_language not in ('fr', 'en', 'es')) then
    raise exception 'invalid guest draft transfer request' using errcode = '22023';
  end if;

  -- Sérialise les transferts d'un même propriétaire (double onglet).
  perform 1 from public.owners o where o.id = p_owner_id for update;
  if not found then
    return query select 'refused'::text, null::uuid, null::text, null::jsonb, null::bigint,
                        null::text, null::timestamptz, null::timestamptz;
    return;
  end if;

  select * into v_transfer
    from public.guest_draft_transfers t
   where t.owner_id = p_owner_id and t.transfer_key = p_transfer_key;
  if found then
    perform 1 from public.memorials m where m.id=v_transfer.memorial_id
      and m.permanently_deleted_at is null for share nowait;
    if not found then
      return query select 'refused'::text,null::uuid,null::text,null::jsonb,null::bigint,null::text,null::timestamptz,null::timestamptz;
      return;
    end if;
    return query
      select 'resumed'::text, v_transfer.memorial_id, v_transfer.status, v_transfer.media_map,
             d.revision, 'already_anchored'::text, m.free_publish_until, m.free_draft_until
        from public.memorials m
        join public.memorial_drafts d on d.memorial_id = m.id
       where m.id = v_transfer.memorial_id;
    return;
  end if;

  select * into v_created from public.create_free_memorial_v1(p_owner_id, 'intemporel', p_skin_variant);
  if v_created.outcome = 'free_draft_limit' then
    select m.id into v_existing
      from public.memorials m
     where m.owner_id = p_owner_id
       and m.access_level = 'avis'
       and m.first_published_at is null
       and m.status <> 'archived'
       and (m.free_draft_until is null or clock_timestamp() < m.free_draft_until)
     order by m.created_at desc
     limit 1;
    return query select 'active_draft_exists'::text, v_existing, null::text, null::jsonb, null::bigint,
                        null::text, null::timestamptz, null::timestamptz;
    return;
  end if;
  if v_created.outcome is distinct from 'created' then
    return query select 'refused'::text, null::uuid, null::text, null::jsonb, null::bigint,
                        null::text, null::timestamptz, null::timestamptz;
    return;
  end if;
  v_memorial := v_created.memorial_id;

  -- Premier enregistrement durable : ancrage (Lot 1). Sans droit gratuit,
  -- le brouillon est ancré quand même : le Builder n'est jamais bloqué.
  select * into v_anchor from public.anchor_free_memorial_v1(v_memorial, p_owner_id);

  -- La langue choisie par la famille dans le Builder invité (T01). Le
  -- mémorial vient d'être créé dans cette transaction : rien à écraser.
  if p_language is not null then
    update public.memorials set language = p_language
     where id = v_memorial and language is null;
  end if;

  select d.revision into v_revision from public.memorial_drafts d where d.memorial_id = v_memorial;
  insert into public.guest_draft_transfers
    (owner_id, transfer_key, memorial_id, source_revision, base_draft_revision)
  values
    (p_owner_id, p_transfer_key, v_memorial, p_source_revision, v_revision);

  return query select 'created'::text, v_memorial, 'started'::text, '{}'::jsonb, v_revision,
                      v_anchor.outcome, v_anchor.free_publish_until, v_anchor.free_draft_until;
end;
$$;
revoke all on function public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text) from public, anon, authenticated, service_role;
grant execute on function public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text) to service_role;

create or replace function public.record_guest_draft_transfer_media_v1(
  p_owner_id uuid,
  p_transfer_key text,
  p_local_id text,
  p_media_id uuid,
  p_purpose text
)
returns table (outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.guest_draft_transfers%rowtype;
  v_media public.media%rowtype;
  v_current text;
begin
  if p_owner_id is null or p_transfer_key is null or p_media_id is null
     or p_local_id is null or p_local_id !~ '^[A-Za-z0-9_-]{1,64}$'
     or p_purpose is null or p_purpose not in ('hero', 'gallery') then
    raise exception 'invalid guest draft transfer media' using errcode = '22023';
  end if;
  select * into v_transfer
    from public.guest_draft_transfers t
   where t.owner_id = p_owner_id and t.transfer_key = p_transfer_key
   for update;
  if not found or v_transfer.status <> 'started' then
    return query select 'refused'::text;
    return;
  end if;
  perform 1 from public.memorials m where m.id=v_transfer.memorial_id
    and m.permanently_deleted_at is null for share nowait;
  if not found then
    return query select 'refused'::text;
    return;
  end if;
  select * into v_media from public.media md where md.id = p_media_id;
  if not found
     or v_media.memorial_id is distinct from v_transfer.memorial_id
     or v_media.owner_id is distinct from p_owner_id
     or v_media.status <> 'ready'
     or v_media.purpose is distinct from p_purpose then
    return query select 'refused'::text;
    return;
  end if;
  v_current := v_transfer.media_map ->> p_local_id;
  if v_current is not null then
    if v_current = p_media_id::text then
      return query select 'already_recorded'::text;
    else
      return query select 'conflict'::text;
    end if;
    return;
  end if;
  if exists (select 1 from jsonb_each_text(v_transfer.media_map) e where e.value = p_media_id::text) then
    return query select 'conflict'::text;
    return;
  end if;
  update public.guest_draft_transfers
     set media_map = media_map || jsonb_build_object(p_local_id, p_media_id::text)
   where id = v_transfer.id;
  return query select 'recorded'::text;
end;
$$;
revoke all on function public.record_guest_draft_transfer_media_v1(uuid,text,text,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.record_guest_draft_transfer_media_v1(uuid,text,text,uuid,text) to service_role;

create or replace function public.find_guest_draft_transfer_v1(
  p_owner_id uuid,
  p_transfer_key text
)
returns table (memorial_id uuid, transfer_status text, media_map jsonb, base_draft_revision bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select t.memorial_id, t.status, t.media_map, t.base_draft_revision
    from public.guest_draft_transfers t
   where t.owner_id = p_owner_id and t.transfer_key = p_transfer_key
     and exists (select 1 from public.memorials m where m.id=t.memorial_id and m.permanently_deleted_at is null);
$$;
revoke all on function public.find_guest_draft_transfer_v1(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.find_guest_draft_transfer_v1(uuid,text) to service_role;

create or replace function public.complete_guest_draft_transfer_v1(
  p_owner_id uuid,
  p_transfer_key text
)
returns table (outcome text, memorial_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_transfer public.guest_draft_transfers%rowtype;
begin
  if p_owner_id is null or p_transfer_key is null then
    raise exception 'invalid guest draft transfer request' using errcode = '22023';
  end if;
  select * into v_transfer
    from public.guest_draft_transfers t
   where t.owner_id = p_owner_id and t.transfer_key = p_transfer_key
   for update;
  if not found then
    return query select 'refused'::text, null::uuid;
    return;
  end if;
  perform 1 from public.memorials m where m.id=v_transfer.memorial_id
    and m.permanently_deleted_at is null for share nowait;
  if not found then
    return query select 'refused'::text,null::uuid;
    return;
  end if;
  if v_transfer.status = 'completed' then
    return query select 'already_completed'::text, v_transfer.memorial_id;
    return;
  end if;
  update public.guest_draft_transfers
     set status = 'completed', completed_at = clock_timestamp()
   where id = v_transfer.id;
  return query select 'completed'::text, v_transfer.memorial_id;
end;
$$;
revoke all on function public.complete_guest_draft_transfer_v1(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.complete_guest_draft_transfer_v1(uuid,text) to service_role;

create or replace function public.preview_free_draft_save_v1(p_owner_id uuid, p_transfer_key text)
returns table (
  outcome text,
  active_free_drafts integer,
  max_free_drafts integer,
  memorial_id uuid,
  free_publish_until timestamptz,
  free_draft_until timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.memorial_access_settings%rowtype;
  v_now timestamptz := clock_timestamp();
  v_active integer;
  v_memorial public.memorials%rowtype;
  v_status text;
  v_anchor timestamptz;
  v_prep timestamptz;
  v_latest uuid;
begin
  if p_owner_id is null then
    raise exception 'invalid free draft preview request' using errcode = '22023';
  end if;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  perform 1 from public.owners o where o.id = p_owner_id;
  if not found then
    return query select 'refused'::text, 0, v_settings.free_active_drafts_per_owner,
                        null::uuid, null::timestamptz, null::timestamptz;
    return;
  end if;
  select count(*)::integer into v_active
    from public.memorials m
   where m.owner_id = p_owner_id
     and m.access_level = 'avis'
     and m.first_published_at is null
     and m.status <> 'archived'
     and (m.free_draft_until is null or v_now < m.free_draft_until);

  if p_transfer_key is not null then
    select m.* into v_memorial
      from public.guest_draft_transfers t
      join public.memorials m on m.id = t.memorial_id
     where t.owner_id = p_owner_id and t.transfer_key = p_transfer_key;
    if found then
      if v_memorial.permanently_deleted_at is not null then
        return query select 'refused'::text,v_active,v_settings.free_active_drafts_per_owner,
          null::uuid,null::timestamptz,null::timestamptz;
        return;
      end if;
      return query select 'resume'::text, v_active, v_settings.free_active_drafts_per_owner, v_memorial.id,
                          case when v_memorial.first_published_at is null
                                    and v_memorial.free_publish_until > v_now
                               then v_memorial.free_publish_until end,
                          v_memorial.free_draft_until;
      return;
    end if;
  end if;

  if v_active >= v_settings.free_active_drafts_per_owner then
    select m.id into v_latest
      from public.memorials m
     where m.owner_id = p_owner_id
       and m.access_level = 'avis'
       and m.first_published_at is null
       and m.status <> 'archived'
       and (m.free_draft_until is null or v_now < m.free_draft_until)
     order by m.created_at desc
     limit 1;
    return query select 'limit_reached'::text, v_active, v_settings.free_active_drafts_per_owner,
                        v_latest, null::timestamptz, null::timestamptz;
    return;
  end if;

  -- Mêmes branches que le premier ancrage d'anchor_free_memorial_v1.
  select s.outcome, s.anchor_at into v_status, v_anchor
    from public.free_window_status_v1(p_owner_id, v_now) s;
  if v_status = 'unavailable' then
    select max(m.free_draft_until) into v_prep
      from public.memorials m
     where m.owner_id = p_owner_id
       and m.access_level = 'avis'
       and m.first_published_at is null
       and m.free_draft_until > v_now;
    return query select 'create'::text, v_active, v_settings.free_active_drafts_per_owner, null::uuid,
                        null::timestamptz, coalesce(v_prep, v_now + v_settings.free_draft_retention);
    return;
  end if;
  return query select 'create'::text, v_active, v_settings.free_active_drafts_per_owner, null::uuid,
                      v_anchor + public.free_window_length_v1(p_owner_id, v_anchor),
                      v_anchor + v_settings.free_draft_retention;
end;
$$;
revoke all on function public.preview_free_draft_save_v1(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.preview_free_draft_save_v1(uuid,text) to service_role;

create or replace function public.attach_memorial_video_upload_v1(
  p_video_id uuid,
  p_upload_id text,
  p_expires_at timestamptz
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.memorial_videos;
begin
  if p_video_id is null or p_upload_id is null or p_expires_at is null then
    return 'invalid';
  end if;
  select * into v_row from public.memorial_videos v where v.id = p_video_id;
  if not found then return 'not_found'; end if;
  perform 1 from public.memorials m where m.id = v_row.memorial_id for update;
  select * into v_row from public.memorial_videos v where v.id = p_video_id for update;
  if exists (select 1 from public.memorials m where m.id=v_row.memorial_id and m.permanently_deleted_at is not null) then
    -- The upload was created in flight. Persist it for cleanup without
    -- returning the signed upload URL to the browser.
    update public.memorial_videos set mux_upload_id=coalesce(mux_upload_id,p_upload_id),
      upload_expires_at=p_expires_at,deletion_verified_at=null where id=p_video_id;
    update public.memorial_deletion_queue set inventory_revision=inventory_revision+1,
      completed_at=null,next_attempt_at=clock_timestamp() where memorial_id=v_row.memorial_id;
    return 'not_reserved';
  end if;
  if v_row.status <> 'reserved' then
    return 'not_reserved';
  end if;
  update public.memorial_videos v
     set status = 'uploading', mux_upload_id = p_upload_id, upload_expires_at = p_expires_at, updated_at = now()
   where v.id = p_video_id;
  return 'attached';
end;
$$;
revoke all on function public.attach_memorial_video_upload_v1(uuid,text,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.attach_memorial_video_upload_v1(uuid,text,timestamptz) to service_role;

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
       and v_row.status <> 'deleted' then
      update public.memorial_videos v
         set mux_asset_id = coalesce(v.mux_asset_id, p_asset_id), updated_at = now()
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
revoke all on function public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer) to service_role;

create or replace function public.claim_memorial_videos_for_reconcile_v1(
  p_holder uuid,
  p_stale_before timestamptz,
  p_limit integer,
  p_claim_seconds integer default 600
)
returns table (video_id uuid, memorial_id uuid, status text, upload_id text, asset_id text, upload_expires_at timestamptz, attempts integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_holder is null or p_stale_before is null then
    return;
  end if;
  return query
    with candidates as (
      select v.id
        from public.memorial_videos v
       where (v.status in ('reserved', 'uploading', 'processing', 'deletion_requested')
              or (v.status in ('rejected', 'errored', 'cancelled') and v.mux_asset_id is not null and v.deleted_at is null))
         and not exists (select 1 from public.memorials m where m.id=v.memorial_id and m.permanently_deleted_at is not null)
         and v.updated_at < p_stale_before
         and (v.reconcile_claimed_until is null or v.reconcile_claimed_until < now())
         and (v.reconcile_next_at is null or v.reconcile_next_at <= now())
       order by v.updated_at, v.id
       limit least(greatest(coalesce(p_limit, 25), 1), 100)
       for update skip locked
    )
    update public.memorial_videos v
       set reconcile_claimed_by = p_holder,
           reconcile_claimed_until = now() + make_interval(secs => least(greatest(coalesce(p_claim_seconds, 600), 30), 3600))
      from candidates c
     where v.id = c.id
    returning v.id, v.memorial_id, v.status, v.mux_upload_id, v.mux_asset_id, v.upload_expires_at, v.reconcile_attempts;
end;
$$;
revoke all on function public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer) to service_role;

notify pgrst, 'reload schema';
commit;
