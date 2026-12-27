-- Chef 13-B — 13-B.10 : gestes symboliques culturels.
--
-- Migration ADDITIVE, un seul moteur :
--   1. symbolic_offerings.kind accepte quatre valeurs de plus (douaa, pierre,
--      diya, graine). Aucune ligne n'est lue, modifiée ni convertie : les
--      gestes déjà déposés gardent leur nature.
--   2. symbolic_gesture_offered_v1 : le catalogue des gestes par univers, le
--      même que config/symbolic-gestures.ts (comparés par un test).
--   3. record_symbolic_offering_v1 : même signature, mêmes droits, mêmes
--      protections ; il lit en plus l'univers de l'instantané PUBLIÉ et refuse
--      un geste que cet univers ne propose pas.
--
-- Aucun droit, plafond, durée, offre ou compteur n'est touché.

alter table public.symbolic_offerings drop constraint symbolic_offerings_kind_check;
alter table public.symbolic_offerings add constraint symbolic_offerings_kind_check
  check (kind in ('bougie', 'lys', 'coeur', 'douaa', 'pierre', 'diya', 'graine'));

create function public.symbolic_gesture_offered_v1(p_universe text, p_kind text)
returns boolean language sql immutable set search_path = ''
as $$
  select p_kind in ('lys', 'coeur')
      or p_kind = case coalesce(p_universe, 'universel')
           when 'universel' then 'bougie'
           when 'chretien' then 'bougie'
           when 'musulman' then 'douaa'
           when 'juif' then 'pierre'
           when 'indien' then 'diya'
           when 'africain' then 'graine'
         end
      is true;
$$;
revoke all on function public.symbolic_gesture_offered_v1(text, text) from public, anon, authenticated, service_role;

-- Source : 20261214090000_chef13_l1_epure_collection_foundation.sql § 4.3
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
  v_universe text;
  v_max_per_hour integer;
  v_max_per_day integer;
  v_limits public.symbolic_offering_rate_limits%rowtype;
begin
  if nullif(btrim(p_slug), '') is null
     or p_kind is null
     or p_kind not in ('bougie', 'lys', 'coeur', 'douaa', 'pierre', 'diya', 'graine')
     or p_idempotency_key is null then
    raise exception 'invalid symbolic offering request' using errcode = '22023';
  end if;

  select m.id, m.status, m.skin_id into v_memorial_id, v_status, v_skin
    from public.memorials as m
   where m.slug = p_slug
   for share;
  v_now := clock_timestamp();

  -- Published, Intemporel or Epure (13-L1: the two collections of the
  -- Intemporel offer, which share the rubrique), and
  -- visible in the LIVE published snapshot — what a visitor actually
  -- sees, never the draft. A malformed hiddenSections counts as "nothing
  -- hidden", exactly like lib/memorial/section-visibility.ts.
  if v_memorial_id is null or v_status is distinct from 'published' or v_skin is null or v_skin not in ('intemporel', 'epure')
     or not public.memorial_publicly_visible_v1(v_memorial_id, v_now) then
    return query select 'refused'::text;
    return;
  end if;

  -- 13-B.10 : l'univers PUBLIÉ, lu avec le contenu publié ; jamais celui du
  -- brouillon, jamais une valeur du navigateur.
  select s.content -> 'presentation' -> 'hiddenSections', s.artistic_universe into v_hidden, v_universe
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

  -- 13-B.10 : le geste doit être proposé par l'univers publié. Contrôle placé
  -- après l'idempotence (un geste déjà enregistré reste acquis si l'univers
  -- change avant que sa réponse n'arrive) et avant tout compteur.
  if not public.symbolic_gesture_offered_v1(v_universe, p_kind) then
    return query select 'refused'::text;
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

revoke all on function public.record_symbolic_offering_v1(text, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_symbolic_offering_v1(text, text, uuid) to service_role;
