-- 11-B: one reversible owner choice, independent of all commercial dates.
begin;

alter table public.memorials
  add column voluntarily_withdrawn_at timestamptz,
  add column publication_visibility_revision bigint not null default 0,
  add constraint memorials_visibility_revision_nonnegative check (publication_visibility_revision >= 0),
  add constraint memorials_withdrawal_after_publication
    check (voluntarily_withdrawn_at is null or first_published_at is not null);

comment on column public.memorials.voluntarily_withdrawn_at is
  'Owner publication choice. Commercial conversion and expiry leave it intact.';
comment on column public.memorials.publication_visibility_revision is
  'Monotonic version for the owner choice, including cycles back to public.';

-- Exact term predicate from 06-F1, extracted so restore can evaluate it
-- while the public predicate still denies all requests for this memorial.
create function public.memorial_publication_entitled_v1(m public.memorials, p_now timestamptz)
returns boolean language sql immutable set search_path = ''
as $$
  select coalesce(
    (m).status = 'published'
    and (((m).access_level = 'complet'
          and not (m).complete_pending_publication
          and ((m).complete_until is null or p_now < (m).complete_until))
         or ((m).access_level = 'avis'
             and (m).free_public_until is not null
             and p_now < (m).free_public_until)), false);
$$;

revoke all on function public.memorial_publication_entitled_v1(public.memorials, timestamptz)
  from public, anon, authenticated, service_role;

create or replace function public.memorial_publicly_visible_v1(p_memorial_id uuid, p_now timestamptz)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select m.voluntarily_withdrawn_at is null
           and public.memorial_publication_entitled_v1(m, p_now)
    from public.memorials m where m.id = p_memorial_id
  ), false);
$$;

revoke all on function public.memorial_publicly_visible_v1(uuid, timestamptz)
  from public, anon, authenticated, service_role;

comment on function public.memorial_publicly_visible_v1(uuid, timestamptz) is
  'Commercial publication eligibility and the owner publication choice must both allow public access.';

create function public.set_memorial_withdrawal_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_auth_user_id uuid,
  p_withdraw boolean,
  p_expected_revision bigint
)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  v_now timestamptz;
begin
  if p_memorial_id is null or p_owner_id is null or p_auth_user_id is null
     or p_withdraw is null or p_expected_revision is null or p_expected_revision < 0 then
    return 'refused';
  end if;

  -- Same serialization point as 08-C, first publication and Premium upgrade.
  -- No owner, entitlement, draft, snapshot, or media write is required.
  select * into m from public.memorials
   where id = p_memorial_id and owner_id = p_owner_id
   for update;
  if not found or not exists (
    select 1 from public.owners o where o.id = m.owner_id and o.auth_user_id = p_auth_user_id
  ) or m.status <> 'published' or m.first_published_at is null then
    return 'refused';
  end if;

  v_now := clock_timestamp();
  if not p_withdraw and not public.memorial_publication_entitled_v1(m, v_now) then
    return 'expired';
  end if;

  if m.publication_visibility_revision <> p_expected_revision then
    if m.publication_visibility_revision - 1 = p_expected_revision
       and (m.voluntarily_withdrawn_at is not null) = p_withdraw then
      return 'confirmed';
    end if;
    return 'refused';
  end if;
  if (m.voluntarily_withdrawn_at is not null) = p_withdraw then
    return 'confirmed';
  end if;

  if p_withdraw and not public.memorial_publication_entitled_v1(m, v_now) then
    return 'expired';
  end if;

  -- 08-C also locks the parent before updating the snapshot. Verify the
  -- existing public version and its required Hero without reading the draft.
  if not p_withdraw and (
    m.slug is null or m.slug !~ '^[0-9a-f]{12,64}$'
    or m.language is null or m.language not in ('fr', 'en', 'es')
    or m.skin_id <> 'intemporel'
    or m.skin_variant is null or m.skin_variant not in ('light', 'dark')
    or not exists (
      select 1 from public.memorial_published_snapshots s
      join public.media photo
        on photo.memorial_id = s.memorial_id and photo.owner_id = m.owner_id
       and photo.id::text = s.content #>> '{hero,photo,mediaId}'
       and photo.media_type = 'photo' and photo.purpose = 'hero' and photo.status = 'ready'
      cross join lateral (select s.content #> '{hero,photo,crop}' as crop) hero
      where s.memorial_id = m.id and s.published_at >= m.first_published_at
        and jsonb_typeof(s.content) = 'object'
        and jsonb_typeof(s.content -> 'hero') = 'object'
        and s.content #>> '{guidedFlow,T08,status}' = 'completed'
        and jsonb_typeof(s.content #> '{hero,displayName}') = 'string'
        and nullif(btrim(s.content #>> '{hero,displayName}'), '') is not null
        and case
          when jsonb_typeof(hero.crop -> 'focalX') = 'number'
            and jsonb_typeof(hero.crop -> 'focalY') = 'number'
            and jsonb_typeof(hero.crop -> 'zoom') = 'number'
          then (hero.crop ->> 'focalX')::numeric between 0 and 1
            and (hero.crop ->> 'focalY')::numeric between 0 and 1
            and (hero.crop ->> 'zoom')::numeric > 0
          else false
        end
    )
  ) then
    return 'refused';
  end if;

  update public.memorials
     set voluntarily_withdrawn_at = case when p_withdraw then v_now else null end,
         publication_visibility_revision = publication_visibility_revision + 1
   where id = m.id;
  return 'confirmed';
end;
$$;

revoke all on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint)
  from public, anon, authenticated, service_role;
grant execute on function public.set_memorial_withdrawal_v1(uuid, uuid, uuid, boolean, bigint) to service_role;

-- A15's three write RPCs already call this private predicate before taking
-- their contribution advisory lock. Hold a shared parent lock from that
-- check until commit; a writer queued behind a withdrawal sees fresh state.
create or replace function public.public_memorial_message_allowed_v2(p_memorial_id uuid, p_message_type text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
begin
  perform 1 from public.memorials m where m.id = p_memorial_id for share;
  if not found then return false; end if;
  v_now := clock_timestamp();

  return coalesce((
    select case p_message_type
             when 'memory_message' then
               public.memorial_publicly_visible_v1(m.id, v_now)
               and m.access_level = 'complet'
               and 'memoryMessage' = any (m.enabled_sections)
             when 'condolence' then
               public.contributions_rubric_public_v1(m.id, v_now)
               and (public.contribution_categories_in_effect_v1(m.id) ->> 'condolences')::boolean
             when 'testimonial' then
               public.contributions_rubric_public_v1(m.id, v_now)
               and (public.contribution_categories_in_effect_v1(m.id) ->> 'stories')::boolean
             when 'photo' then
               public.contributions_rubric_public_v1(m.id, v_now)
               and (public.contribution_categories_in_effect_v1(m.id) ->> 'photos')::boolean
             else false
           end
      from public.memorials m
     where m.id = p_memorial_id
  ), false);
end;
$$;

revoke all on function public.public_memorial_message_allowed_v2(uuid, text)
  from public, anon, authenticated, service_role;
comment on function public.public_memorial_message_allowed_v2(uuid, text) is
  'Private A15 write gate. Locks the memorial in shared mode before checking public visibility and category.';

-- A photo finalization refused due to withdrawal leaves staging intact.
create or replace function public.finalize_contribution_photo_v1(
  p_slug text,
  p_media_id uuid,
  p_author_name text,
  p_caption text,
  p_idempotency_key uuid,
  p_mime_type text,
  p_size_bytes bigint,
  p_width integer,
  p_height integer
)
returns table (outcome text, contribution_id uuid, contribution_status text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_memorial_id uuid;
  v_media public.media%rowtype;
  v_existing public.messages%rowtype;
  v_caption text := case when p_caption is null or btrim(p_caption) = '' then null else p_caption end;
  v_max_bytes bigint;
  v_id uuid;
begin
  if nullif(btrim(p_slug), '') is null
     or p_media_id is null
     or p_idempotency_key is null
     or p_mime_type is null
     or p_mime_type not in ('image/jpeg', 'image/png', 'image/webp')
     or p_size_bytes is null or p_size_bytes <= 0
     or p_width is null or p_width <= 0
     or p_height is null or p_height <= 0 then
    raise exception 'invalid contribution photo finalization' using errcode = '22023';
  end if;

  select m.id into v_memorial_id from public.memorials m where m.slug = p_slug;
  if v_memorial_id is null
     or not public.public_memorial_message_allowed_v2(v_memorial_id, 'photo') then
    -- The shared tribute lock still belongs to this transaction. Return
    -- an internal reason so the server can keep a staged upload even if
    -- the owner restores the tribute before this response is processed.
    return query select case when exists (
      select 1 from public.memorials m
       where m.id = v_memorial_id and m.voluntarily_withdrawn_at is not null
    ) then 'withdrawn' else 'refused' end, null::uuid, null::text;
    return;
  end if;

  if not public.contribution_text_valid_v1(p_author_name, 600)
     or (v_caption is not null and not public.contribution_text_valid_v1(v_caption, 1500)) then
    raise exception 'invalid contribution photo finalization' using errcode = '22023';
  end if;
  select s.max_photo_bytes into v_max_bytes from public.contribution_settings s where s.id;
  if p_size_bytes > v_max_bytes then
    raise exception 'invalid contribution photo finalization' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('heritage-contributions:' || v_memorial_id::text, 0));

  select * into v_existing from public.messages
   where memorial_id = v_memorial_id
     and (idempotency_key = p_idempotency_key or media_id = p_media_id)
   limit 1;
  if found then
    return query select 'duplicate'::text, v_existing.id, v_existing.status;
    return;
  end if;

  select * into v_media from public.media
   where id = p_media_id and memorial_id = v_memorial_id
   for update;
  if not found or v_media.purpose <> 'contribution' or v_media.status <> 'pending'
     or exists (select 1 from public.pending_media_cleanup_claims c
                 where c.media_id = p_media_id and c.completed_at is null) then
    return query select 'refused'::text, null::uuid, null::text;
    return;
  end if;

  update public.media
     set status = 'ready', mime_type = p_mime_type, size_bytes = p_size_bytes,
         width = p_width, height = p_height
   where id = p_media_id;

  insert into public.messages
    (memorial_id, message_type, author_name, content, caption, media_id, status, visible, idempotency_key, created_at)
  values
    (v_memorial_id, 'photo', p_author_name, null, v_caption, p_media_id, 'pending', false, p_idempotency_key, v_now)
  returning id into v_id;

  return query select 'pending'::text, v_id, 'pending'::text;
end;
$$;

revoke all on function public.finalize_contribution_photo_v1(text, uuid, text, text, uuid, text, bigint, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.finalize_contribution_photo_v1(text, uuid, text, text, uuid, text, bigint, integer, integer)
  to service_role;

-- Same lock order for offerings: memorial, then rate-limit or gesture row.
create or replace function public.record_symbolic_offering_v1(
  p_slug text,
  p_kind text,
  p_idempotency_key uuid
)
returns table (outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_memorial_id uuid;
  v_status text;
  v_skin text;
  v_hidden jsonb;
  v_max_per_hour integer;
  v_max_per_day integer;
  v_limits public.symbolic_offering_rate_limits%rowtype;
begin
  if nullif(btrim(p_slug), '') is null
     or p_kind is null
     or p_kind not in ('bougie', 'lys', 'coeur')
     or p_idempotency_key is null then
    raise exception 'invalid symbolic offering request' using errcode = '22023';
  end if;

  select m.id, m.status, m.skin_id into v_memorial_id, v_status, v_skin
    from public.memorials as m
   where m.slug = p_slug
   for share;
  v_now := clock_timestamp();

  -- Published, Intemporel (the only skin the rubrique exists for), and
  -- visible in the LIVE published snapshot — what a visitor actually
  -- sees, never the draft. A malformed hiddenSections counts as "nothing
  -- hidden", exactly like lib/memorial/section-visibility.ts.
  if v_memorial_id is null or v_status is distinct from 'published' or v_skin is distinct from 'intemporel'
     or not public.memorial_publicly_visible_v1(v_memorial_id, v_now) then
    return query select 'refused'::text;
    return;
  end if;

  select s.content -> 'presentation' -> 'hiddenSections' into v_hidden
    from public.memorial_published_snapshots as s
   where s.memorial_id = v_memorial_id;

  if not found
     or (jsonb_typeof(v_hidden) = 'array' and v_hidden ? 'symbolicOfferings') then
    return query select 'refused'::text;
    return;
  end if;

  if not exists (
    select 1
      from public.symbolic_offering_eligibility as e
     where e.memorial_id = v_memorial_id
       and e.opens_at <= v_now
       and (e.closes_at is null or v_now < e.closes_at)
  ) then
    return query select 'refused'::text;
    return;
  end if;

  select st.max_per_hour, st.max_per_day into v_max_per_hour, v_max_per_day
    from public.symbolic_offering_settings as st
   where st.id;

  if v_max_per_hour is null or v_max_per_day is null then
    return query select 'refused'::text;
    return;
  end if;

  -- Per-memorial serialization point: from here to commit, one deposit at
  -- a time for this memorial.
  insert into public.symbolic_offering_rate_limits (memorial_id, hour_window_started_at, day_window_started_at)
  values (v_memorial_id, v_now, v_now)
  on conflict (memorial_id) do nothing;

  select * into v_limits
    from public.symbolic_offering_rate_limits as r
   where r.memorial_id = v_memorial_id
   for update;

  if exists (
    select 1
      from public.symbolic_offerings as o
     where o.memorial_id = v_memorial_id
       and o.idempotency_key = p_idempotency_key
  ) then
    return query select 'duplicate'::text;
    return;
  end if;

  if v_limits.hour_window_started_at <= v_now - interval '1 hour' then
    v_limits.hour_window_started_at := v_now;
    v_limits.hour_count := 0;
  end if;
  if v_limits.day_window_started_at <= v_now - interval '1 day' then
    v_limits.day_window_started_at := v_now;
    v_limits.day_count := 0;
  end if;

  if v_limits.hour_count >= v_max_per_hour or v_limits.day_count >= v_max_per_day then
    -- Keep any window reset just computed; never count the refusal.
    update public.symbolic_offering_rate_limits
       set hour_window_started_at = v_limits.hour_window_started_at,
           hour_count = v_limits.hour_count,
           day_window_started_at = v_limits.day_window_started_at,
           day_count = v_limits.day_count,
           updated_at = v_now
     where memorial_id = v_memorial_id;
    return query select 'rate_limited'::text;
    return;
  end if;

  update public.symbolic_offering_rate_limits
     set hour_window_started_at = v_limits.hour_window_started_at,
         hour_count = v_limits.hour_count + 1,
         day_window_started_at = v_limits.day_window_started_at,
         day_count = v_limits.day_count + 1,
         updated_at = v_now
   where memorial_id = v_memorial_id;

  insert into public.symbolic_offerings (memorial_id, kind, idempotency_key, created_at)
  values (v_memorial_id, p_kind, p_idempotency_key, v_now);

  return query select 'recorded'::text;
end;
$$;

create or replace function public.sign_symbolic_offering_v1(
  p_slug text,
  p_idempotency_key uuid,
  p_signature text
)
returns table (outcome text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_memorial_id uuid;
  v_existing text;
begin
  if nullif(btrim(p_slug), '') is null
     or p_idempotency_key is null
     or p_signature is null
     or char_length(p_signature) not between 1 and 40
     or p_signature <> btrim(p_signature)
     or p_signature ~ '[[:cntrl:]]'
     or p_signature ~ '[\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]' then
    raise exception 'invalid symbolic offering signature request' using errcode = '22023';
  end if;

  select m.id into v_memorial_id
    from public.memorials as m
   where m.slug = p_slug
   for share;
  v_now := clock_timestamp();

  if v_memorial_id is null or not public.memorial_publicly_visible_v1(v_memorial_id, v_now) then
    return query select 'refused'::text;
    return;
  end if;

  -- Une seule instruction : la ligne est verrouillée par l'UPDATE ; deux
  -- envois concurrents ne peuvent pas signer deux fois le même geste.
  update public.symbolic_offerings as o
     set signature = p_signature,
         signed_at = v_now
   where o.memorial_id = v_memorial_id
     and o.idempotency_key = p_idempotency_key
     and o.signature is null
     and o.created_at > v_now - interval '30 minutes';

  if found then
    return query select 'signed'::text;
    return;
  end if;

  select o.signature into v_existing
    from public.symbolic_offerings as o
   where o.memorial_id = v_memorial_id
     and o.idempotency_key = p_idempotency_key;

  if v_existing is not null and v_existing = p_signature then
    return query select 'already_signed'::text;
    return;
  end if;

  return query select 'refused'::text;
end;
$$;

revoke all on function public.record_symbolic_offering_v1(text, text, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.sign_symbolic_offering_v1(text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.record_symbolic_offering_v1(text, text, uuid) to service_role;
grant execute on function public.sign_symbolic_offering_v1(text, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
