-- Chef 07 — 07-MUSIQUE : « La chanson de sa vie ».
--
-- Migration ADDITIVE : six tables, leurs fonctions et des déclencheurs
-- nouveaux. Aucune fonction de publication, de republication, de droits
-- Premium, de paiement ou de suppression n'est réécrite.
--
-- Codes d'erreur nouveaux :
--   HD420  musique indisponible pour cet hommage (absente, retirée ou non déclarée)
--
-- Règles tenues ici, sous le verrou de l'hommage, quel que soit l'appelant :
--   * une musique appartient à UN hommage et à sa famille ; un brouillon ou une
--     copie publiée ne peut citer que la sienne, vérifiée et déclarée ;
--   * la copie publiée d'un hommage gratuit ne peut pas la porter (garde
--     `avis` existante : la clé `music` n'est pas dans avis_snapshot_keys) ;
--   * la lecture publique exige l'offre complète en vigueur, une copie publiée
--     qui la cite, et ni suspension ni retrait par HERITAGE ;
--   * la suspension porte sur l'HOMMAGE : ni la famille, ni une republication
--     ne la lève ; le retrait porte sur le FICHIER ;
--   * la déclaration de la famille ne se modifie jamais. Elle n'est pas une
--     licence acquise par HERITAGE.
begin;

create table public.memorial_music (
  id uuid primary key default gen_random_uuid(),
  memorial_id uuid not null references public.memorials(id),
  owner_id uuid not null references public.owners(id),
  status text not null default 'pending' check (status in ('pending', 'ready', 'retired', 'deleted')),
  storage_path text not null unique,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes integer not null check (size_bytes between 1 and 2900000),
  duration_ms integer not null check (duration_ms between 1000 and 180000),
  title text check (title is null or char_length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  ready_at timestamptz,
  retired_at timestamptz,
  withdrawn_at timestamptz,
  file_deleted_at timestamptz,
  cleanup_claim uuid,
  cleanup_claimed_until timestamptz,
  cleanup_attempts integer not null default 0,
  cleanup_next_at timestamptz,
  constraint memorial_music_path check (storage_path = memorial_id::text || '/' || id::text || '/song.mp3'),
  constraint memorial_music_states check (
    (status <> 'ready' or (ready_at is not null and withdrawn_at is null))
    and (status not in ('retired', 'deleted') or retired_at is not null)
    and ((status = 'deleted') = (file_deleted_at is not null))
  )
);
create index memorial_music_by_memorial on public.memorial_music (memorial_id, created_at desc);
create index memorial_music_by_owner on public.memorial_music (owner_id, created_at desc);
create index memorial_music_to_clean on public.memorial_music (created_at) where status in ('pending', 'ready', 'retired');
comment on table public.memorial_music is 'Chef 07 — la chanson de sa vie : un fichier MP3 vérifié par ligne, jamais lisible par un rôle client.';

create table public.memorial_music_declarations (
  id uuid primary key default gen_random_uuid(),
  music_id uuid not null unique references public.memorial_music(id),
  memorial_id uuid not null references public.memorials(id),
  owner_id uuid not null references public.owners(id),
  auth_user_id uuid not null,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  text_version text not null check (text_version ~ '^[a-z0-9][a-z0-9.-]{0,39}$'),
  language text not null check (language in ('fr', 'en', 'es')),
  declared_at timestamptz not null default now()
);
create index memorial_music_declarations_by_memorial on public.memorial_music_declarations (memorial_id, declared_at desc);
comment on table public.memorial_music_declarations is 'Chef 07 — preuve de la déclaration de la famille (qui, quel hommage, quel fichier, quand, quel texte). Jamais modifiée. Ce n''est pas une licence acquise par HERITAGE.';

create table public.memorial_music_moderation (
  memorial_id uuid primary key references public.memorials(id),
  suspended_at timestamptz not null default now(),
  suspended_by uuid not null
);
comment on table public.memorial_music_moderation is 'Chef 07 — musique suspendue par HERITAGE pour tout l''hommage. Seule l''administration retire la ligne.';

create table public.memorial_music_reports (
  id uuid primary key default gen_random_uuid(),
  memorial_id uuid not null references public.memorials(id),
  music_id uuid references public.memorial_music(id),
  reason text not null check (reason in ('rights', 'inappropriate', 'other')),
  message text check (message is null or char_length(message) between 1 and 1000),
  contact text check (contact is null or char_length(contact) between 3 and 254),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid,
  constraint memorial_music_reports_closed check ((closed_at is null) = (closed_by is null))
);
create index memorial_music_reports_by_memorial on public.memorial_music_reports (memorial_id, created_at desc);
create index memorial_music_reports_recent on public.memorial_music_reports (created_at desc);
comment on table public.memorial_music_reports is 'Chef 07 — signalements reçus de la page publique. Message et coordonnée effacés douze mois après la clôture.';

-- Les écoutes publiques : combien d'adresses de lecture ont été délivrées, par
-- hommage et par jour (UTC). Ni visiteur, ni adresse IP. Un navigateur peut en
-- redemander une à chaque boucle : c'est une mesure de charge, pas de visites.
-- La ligne sans hommage est le total du site, datée du premier du mois.
create table public.memorial_music_traffic (
  id uuid primary key default gen_random_uuid(),
  memorial_id uuid references public.memorials(id),
  day date not null,
  issued integer not null default 0 check (issued >= 0),
  watch_at timestamptz,
  stopped_at timestamptz,
  constraint memorial_music_traffic_day unique nulls not distinct (memorial_id, day)
);
create index memorial_music_traffic_crossed on public.memorial_music_traffic (watch_at desc) where watch_at is not null;
comment on table public.memorial_music_traffic is 'Chef 07 — adresses de lecture publiques délivrées, par hommage et par jour (UTC) ; sans hommage : total du mois. Aucune donnée de visiteur.';

-- Un seul réglage pour tout le site. Au-delà d'un plafond, la chanson se tait
-- et l'hommage reste en ligne. monthly_max = 0 coupe toute musique, aussitôt.
create table public.memorial_music_limits (
  only_row boolean primary key default true check (only_row),
  daily_watch integer not null default 500,
  daily_max integer not null default 5000,
  monthly_watch integer not null default 25000,
  monthly_max integer not null default 50000,
  constraint memorial_music_limits_order check (daily_watch >= 0 and daily_max >= 0 and monthly_watch >= 0 and monthly_max >= 0)
);
insert into public.memorial_music_limits default values;
comment on table public.memorial_music_limits is 'Chef 07 — seuils d''attention et plafonds d''écoutes : par hommage et par jour, puis pour le site et par mois.';

alter table public.memorial_music enable row level security;
alter table public.memorial_music_declarations enable row level security;
alter table public.memorial_music_moderation enable row level security;
alter table public.memorial_music_reports enable row level security;
alter table public.memorial_music_traffic enable row level security;
alter table public.memorial_music_limits enable row level security;
-- Aucune politique, aucun droit : les fonctions ci-dessous sont le seul accès.
revoke all on table public.memorial_music, public.memorial_music_declarations,
  public.memorial_music_moderation, public.memorial_music_reports,
  public.memorial_music_traffic, public.memorial_music_limits
  from public, anon, authenticated, service_role;

create function public.keep_memorial_music_declaration_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and exists (select from public.memorials m
      where m.id = old.memorial_id and m.permanently_deleted_at is not null) then
    return old;
  end if;
  raise exception 'music declaration is permanent' using errcode = '23514';
end;
$$;
create trigger memorial_music_declarations_permanent
before update or delete on public.memorial_music_declarations
for each row execute function public.keep_memorial_music_declaration_v1();

-- Un hommage effacé définitivement ne reçoit plus rien (garde 11-C existante).
create trigger memorial_music_guard_permanent_deletion
before insert on public.memorial_music
for each row execute function public.guard_deleted_memorial_content_v1();
create trigger memorial_music_reports_guard_permanent_deletion
before insert on public.memorial_music_reports
for each row execute function public.guard_deleted_memorial_content_v1();

-- ------------------------------------------------------------- Références

create function public.memorial_content_music_v1(p_content jsonb)
returns uuid language sql immutable set search_path = ''
as $$
  select case when p_content #>> '{music,trackId}' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    then (p_content #>> '{music,trackId}')::uuid end;
$$;

create function public.guard_memorial_music_reference_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := public.memorial_content_music_v1(new.content);
begin
  if not new.content ? 'music' then return new; end if;
  -- Une référence déjà enregistrée n'empêche jamais d'enregistrer autre chose.
  if tg_op = 'UPDATE' and new.content -> 'music' is not distinct from old.content -> 'music' then return new; end if;
  if v_id is null or new.content -> 'music' is distinct from jsonb_build_object('trackId', v_id::text) then
    raise exception 'memorial music unavailable' using errcode = 'HD420';
  end if;
  perform 1 from public.memorial_music t
    where t.id = v_id and t.memorial_id = new.memorial_id and t.status = 'ready'
      and exists (select from public.memorial_music_declarations d where d.music_id = t.id)
    for share;
  if not found then
    raise exception 'memorial music unavailable' using errcode = 'HD420';
  end if;
  return new;
end;
$$;
create trigger memorial_drafts_zz_guard_music
before insert or update of content on public.memorial_drafts
for each row execute function public.guard_memorial_music_reference_v1();
create trigger memorial_snapshots_zz_guard_music
before insert or update of content on public.memorial_published_snapshots
for each row execute function public.guard_memorial_music_reference_v1();

-- Une chanson remplacée ou retirée n'est gardée que tant que la copie publiée
-- (ou le brouillon) la cite encore ; ensuite son fichier part au nettoyage.
create function public.retire_detached_memorial_music_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_old uuid := public.memorial_content_music_v1(old.content);
begin
  update public.memorial_music t set status = 'retired', retired_at = clock_timestamp()
    where t.id = v_old and t.memorial_id = new.memorial_id and t.status = 'ready'
      and not exists (select from public.memorial_drafts d
        where d.memorial_id = t.memorial_id and public.memorial_content_music_v1(d.content) = t.id)
      and not exists (select from public.memorial_published_snapshots s
        where s.memorial_id = t.memorial_id and public.memorial_content_music_v1(s.content) = t.id);
  return new;
end;
$$;
create trigger memorial_drafts_retire_music
after update of content on public.memorial_drafts
for each row when (old.content -> 'music' is distinct from new.content -> 'music')
execute function public.retire_detached_memorial_music_v1();
create trigger memorial_snapshots_retire_music
after update of content on public.memorial_published_snapshots
for each row when (old.content -> 'music' is distinct from new.content -> 'music')
execute function public.retire_detached_memorial_music_v1();

-- ------------------------------------------------------------------ Import

-- Réserve l'emplacement d'un fichier DÉJÀ vérifié par le serveur. Le fichier
-- n'est utilisable qu'après complete_memorial_music_v1 (fichier rangé et
-- déclaration enregistrée) ; une réservation abandonnée est nettoyée.
create function public.begin_memorial_music_v1(
  p_memorial_id uuid, p_owner_id uuid, p_sha256 text, p_size_bytes integer, p_duration_ms integer, p_title text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := gen_random_uuid();
begin
  perform 1 from public.memorials m
    where m.id = p_memorial_id and m.owner_id = p_owner_id
      and m.permanently_deleted_at is null and m.status <> 'archived'
    for update;
  if not found then
    raise exception 'memorial music refused' using errcode = '42501';
  end if;
  -- Le même fichier, déjà retiré par HERITAGE, ne revient ni dans cet hommage
  -- ni dans un autre du même compte.
  if exists (select from public.memorial_music t
      where (t.memorial_id = p_memorial_id or t.owner_id = p_owner_id)
        and t.content_sha256 = p_sha256 and t.withdrawn_at is not null) then
    return jsonb_build_object('outcome', 'withdrawn');
  end if;
  -- Vingt imports par hommage et quarante par compte en vingt-quatre heures, même
  -- demandés au même instant depuis plusieurs hommages.
  perform pg_advisory_xact_lock(hashtextextended('heritage.music.owner:' || p_owner_id::text, 0));
  if (select count(*) from public.memorial_music t
        where t.memorial_id = p_memorial_id and t.created_at > now() - interval '24 hours') >= 20
     or (select count(*) from public.memorial_music t
        where t.owner_id = p_owner_id and t.created_at > now() - interval '24 hours') >= 40 then
    return jsonb_build_object('outcome', 'too_many');
  end if;
  insert into public.memorial_music (id, memorial_id, owner_id, storage_path, content_sha256, size_bytes, duration_ms, title)
    values (v_id, p_memorial_id, p_owner_id, p_memorial_id::text || '/' || v_id::text || '/song.mp3',
      p_sha256, p_size_bytes, p_duration_ms, p_title);
  return jsonb_build_object('outcome', 'reserved', 'id', v_id,
    'storagePath', p_memorial_id::text || '/' || v_id::text || '/song.mp3');
end;
$$;

create function public.complete_memorial_music_v1(
  p_music_id uuid, p_memorial_id uuid, p_owner_id uuid, p_auth_user_id uuid, p_text_version text, p_language text
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_music public.memorial_music%rowtype;
begin
  perform 1 from public.memorials m
    where m.id = p_memorial_id and m.owner_id = p_owner_id
      and m.permanently_deleted_at is null and m.status <> 'archived'
    for update;
  if not found or p_auth_user_id is null then
    raise exception 'memorial music refused' using errcode = '42501';
  end if;
  select * into v_music from public.memorial_music t
    where t.id = p_music_id and t.memorial_id = p_memorial_id and t.owner_id = p_owner_id for update;
  if not found or v_music.status <> 'pending' or v_music.cleanup_claim is not null
     or v_music.created_at < now() - interval '30 minutes' then
    return false;
  end if;
  update public.memorial_music set status = 'ready', ready_at = clock_timestamp() where id = p_music_id;
  insert into public.memorial_music_declarations
      (music_id, memorial_id, owner_id, auth_user_id, content_sha256, text_version, language)
    values (p_music_id, p_memorial_id, p_owner_id, p_auth_user_id, v_music.content_sha256, p_text_version, p_language);
  return true;
end;
$$;

-- ----------------------------------------------------------------- Lectures

create function public.read_memorial_music_v1(p_memorial_id uuid, p_owner_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'suspended', exists (select from public.memorial_music_moderation x where x.memorial_id = m.id),
    'publishedId', (select public.memorial_content_music_v1(s.content) from public.memorial_published_snapshots s where s.memorial_id = m.id),
    'draft', (select jsonb_build_object('id', t.id, 'title', t.title, 'durationMs', t.duration_ms,
        'storagePath', t.storage_path, 'available', t.status = 'ready', 'withdrawn', t.withdrawn_at is not null)
      from public.memorial_music t
      where t.memorial_id = m.id and t.id = public.memorial_content_music_v1(d.content)))
  from public.memorials m
  left join public.memorial_drafts d on d.memorial_id = m.id
  where m.id = p_memorial_id and m.owner_id = p_owner_id and m.permanently_deleted_at is null;
$$;

-- Le plafond du jour de cet hommage, puis celui du mois pour tout le site.
create function public.memorial_music_within_limits_v1(p_memorial_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce((select t.issued from public.memorial_music_traffic t
      where t.memorial_id = p_memorial_id and t.day = (now() at time zone 'utc')::date), 0) < l.daily_max
    and coalesce((select t.issued from public.memorial_music_traffic t
      where t.memorial_id is null and t.day = date_trunc('month', now() at time zone 'utc')::date), 0) < l.monthly_max
  from public.memorial_music_limits l;
$$;

create function public.read_public_memorial_music_v1(p_slug text)
returns table (music_id uuid, storage_path text, duration_ms integer)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.storage_path, t.duration_ms
    from public.memorials m
    join public.memorial_published_snapshots s on s.memorial_id = m.id
    join public.memorial_music t on t.memorial_id = m.id and t.id = public.memorial_content_music_v1(s.content)
   where p_slug is not null and m.slug = p_slug
     and m.status = 'published' and m.access_level = 'complet'
     and public.memorial_publicly_visible_v1(m.id, now())
     and t.status = 'ready' and t.withdrawn_at is null
     and not exists (select from public.memorial_music_moderation x where x.memorial_id = m.id)
     and public.memorial_music_within_limits_v1(m.id);
$$;

-- La même décision, juste avant de délivrer une adresse de lecture, et l'écoute comptée.
create function public.issue_public_memorial_music_v1(p_slug text)
returns table (music_id uuid, storage_path text, duration_ms integer)
language plpgsql security definer set search_path = ''
as $$
declare
  v_memorial uuid;
  v_today timestamp := now() at time zone 'utc';
begin
  select r.music_id, r.storage_path, r.duration_ms into music_id, storage_path, duration_ms
    from public.read_public_memorial_music_v1(p_slug) r;
  if not found then return; end if;
  select m.id into v_memorial from public.memorials m where m.slug = p_slug;
  insert into public.memorial_music_traffic as t (memorial_id, day, issued) values (v_memorial, v_today::date, 1)
    on conflict (memorial_id, day) do update set issued = t.issued + 1,
      watch_at = coalesce(t.watch_at, (select now() from public.memorial_music_limits l where t.issued + 1 >= l.daily_watch)),
      stopped_at = coalesce(t.stopped_at, (select now() from public.memorial_music_limits l where t.issued + 1 >= l.daily_max));
  insert into public.memorial_music_traffic as t (memorial_id, day, issued) values (null, date_trunc('month', v_today)::date, 1)
    on conflict (memorial_id, day) do update set issued = t.issued + 1,
      watch_at = coalesce(t.watch_at, (select now() from public.memorial_music_limits l where t.issued + 1 >= l.monthly_watch)),
      stopped_at = coalesce(t.stopped_at, (select now() from public.memorial_music_limits l where t.issued + 1 >= l.monthly_max));
  return next;
end;
$$;

-- ------------------------------------------------------------ Signalements

create function public.report_memorial_music_v1(p_slug text, p_reason text, p_message text, p_contact text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_memorial uuid;
  v_music uuid;
begin
  select m.id, public.memorial_content_music_v1(s.content) into v_memorial, v_music
    from public.memorials m join public.memorial_published_snapshots s on s.memorial_id = m.id
   where p_slug is not null and m.slug = p_slug and m.status = 'published'
     and public.memorial_publicly_visible_v1(m.id, now());
  if v_memorial is null or v_music is null
     or not exists (select from public.memorial_music t where t.id = v_music and t.memorial_id = v_memorial) then
    return 'unavailable';
  end if;
  -- Plafonds : un hommage, puis l'ensemble du site. Un seul verrou les sérialise.
  perform pg_advisory_xact_lock(hashtextextended('heritage.music.reports', 0));
  if (select count(*) from public.memorial_music_reports r
        where r.memorial_id = v_memorial and r.created_at > now() - interval '24 hours') >= 5
     or (select count(*) from public.memorial_music_reports r where r.created_at > now() - interval '24 hours') >= 200 then
    return 'limited';
  end if;
  insert into public.memorial_music_reports (memorial_id, music_id, reason, message, contact)
    values (v_memorial, v_music, p_reason, p_message, p_contact);
  return 'recorded';
end;
$$;

-- ---------------------------------------------------------- Administration

-- Tout ce qu'il faut pour traiter un signalement, hommage par hommage :
-- signalements ouverts d'abord, puis musiques suspendues, puis écoutes
-- inhabituelles du jour, puis les récentes.
create function public.admin_music_read_v1(p_search text, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset < 0 then
    raise exception 'invalid music page' using errcode = '22023';
  end if;
  return (
    with rows as (
      select m.id, m.slug, m.owner_id, m.access_level, m.status, d.content as draft, s.content as published,
        public.memorial_publicly_visible_v1(m.id, now()) as visible, x.suspended_at,
        (select count(*) from public.memorial_music_reports r where r.memorial_id = m.id and r.closed_at is null) as open_reports,
        (select t.issued from public.memorial_music_traffic t
          where t.memorial_id = m.id and t.day = (now() at time zone 'utc')::date) as today,
        greatest((select max(t.created_at) from public.memorial_music t where t.memorial_id = m.id),
          (select max(r.created_at) from public.memorial_music_reports r where r.memorial_id = m.id)) as last_at
      from public.memorials m
      left join public.memorial_drafts d on d.memorial_id = m.id
      left join public.memorial_published_snapshots s on s.memorial_id = m.id
      left join public.memorial_music_moderation x on x.memorial_id = m.id
      where m.permanently_deleted_at is null
        and (exists (select from public.memorial_music t where t.memorial_id = m.id) or x.memorial_id is not null)
        and (p_search is null or m.slug = p_search or m.id::text = p_search)
    ), page as (
      select * from rows
      order by open_reports > 0 desc, suspended_at is not null desc,
        coalesce(today, 0) >= (select l.daily_watch from public.memorial_music_limits l) desc, last_at desc nulls last, id
      limit p_limit offset p_offset
    )
    select jsonb_build_object('total', (select count(*) from rows),
      'listens', (select jsonb_build_object('month', coalesce((select t.issued from public.memorial_music_traffic t
            where t.memorial_id is null and t.day = date_trunc('month', now() at time zone 'utc')::date), 0),
          'monthlyWatch', l.monthly_watch, 'monthlyMax', l.monthly_max, 'dailyWatch', l.daily_watch, 'dailyMax', l.daily_max)
        from public.memorial_music_limits l),
      'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'memorialId', p.id, 'slug', p.slug, 'ownerId', p.owner_id, 'accessLevel', p.access_level,
        'name', coalesce(p.published #>> '{hero,displayName}', p.draft #>> '{hero,displayName}'),
        'visible', p.visible, 'suspendedAt', p.suspended_at, 'openReports', p.open_reports,
        'listensToday', coalesce(p.today, 0),
        'listensThisMonth', (select coalesce(sum(t.issued), 0) from public.memorial_music_traffic t
          where t.memorial_id = p.id and t.day >= date_trunc('month', now() at time zone 'utc')::date),
        'publishedMusicId', public.memorial_content_music_v1(p.published),
        'draftMusicId', public.memorial_content_music_v1(p.draft),
        'tracks', (select coalesce(jsonb_agg(t.x order by t.at desc), '[]') from (
          select mu.created_at as at, jsonb_build_object('id', mu.id, 'title', mu.title, 'status', mu.status,
            'durationMs', mu.duration_ms, 'sizeBytes', mu.size_bytes, 'sha256', mu.content_sha256,
            'createdAt', mu.created_at, 'withdrawnAt', mu.withdrawn_at, 'fileDeletedAt', mu.file_deleted_at,
            'declaration', (select jsonb_build_object('authUserId', de.auth_user_id, 'declaredAt', de.declared_at,
                'textVersion', de.text_version, 'language', de.language)
              from public.memorial_music_declarations de where de.music_id = mu.id)) as x
          from public.memorial_music mu where mu.memorial_id = p.id and mu.status <> 'pending'
          order by mu.created_at desc limit 20) t),
        'reports', (select coalesce(jsonb_agg(r.x order by r.at desc), '[]') from (
          select rr.created_at as at, jsonb_build_object('id', rr.id, 'musicId', rr.music_id, 'reason', rr.reason,
            'message', rr.message, 'contact', rr.contact, 'createdAt', rr.created_at, 'closedAt', rr.closed_at) as x
          from public.memorial_music_reports rr where rr.memorial_id = p.id
          order by rr.closed_at is not null, rr.created_at desc limit 20) r),
        'interventions', (select coalesce(jsonb_agg(a.x order by a.at desc), '[]') from (
          select e.created_at as at, jsonb_build_object('action', e.action, 'at', e.created_at,
            'adminAuthUserId', e.admin_auth_user_id, 'musicId', e.context ->> 'musicId', 'note', e.context ->> 'note') as x
          from public.admin_audit_events e
          where e.target_type = 'memorial_music' and e.target_id = p.id
          order by e.created_at desc limit 20) a)
      ) order by p.open_reports > 0 desc, p.suspended_at is not null desc,
        coalesce(p.today, 0) >= (select l.daily_watch from public.memorial_music_limits l) desc, p.last_at desc nulls last, p.id) from page p), '[]')));
end;
$$;

-- Une intervention et sa trace, ensemble ou pas du tout. L'hommage reste en
-- ligne dans tous les cas : seule sa musique est concernée.
create function public.admin_music_moderate_v1(
  p_memorial_id uuid, p_admin_auth_user_id uuid, p_action text, p_music_id uuid, p_note text
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz;
begin
  if p_admin_auth_user_id is null or p_action is null or p_action not in ('suspend', 'resume', 'withdraw', 'close_reports')
     or (p_action = 'withdraw') <> (p_music_id is not null)
     or char_length(coalesce(p_note, '')) > 500 then
    raise exception 'invalid music intervention' using errcode = '22023';
  end if;
  perform 1 from public.memorials m where m.id = p_memorial_id and m.permanently_deleted_at is null for update;
  if not found then return 'not_found'; end if;
  v_now := clock_timestamp();

  if p_action = 'suspend' then
    insert into public.memorial_music_moderation (memorial_id, suspended_at, suspended_by)
      values (p_memorial_id, v_now, p_admin_auth_user_id) on conflict (memorial_id) do nothing;
  elsif p_action = 'resume' then
    delete from public.memorial_music_moderation where memorial_id = p_memorial_id;
  elsif p_action = 'withdraw' then
    update public.memorial_music set withdrawn_at = v_now, status = case when status = 'deleted' then status else 'retired' end,
        retired_at = coalesce(retired_at, v_now), cleanup_next_at = null
      where id = p_music_id and memorial_id = p_memorial_id and withdrawn_at is null and status <> 'pending';
  else
    update public.memorial_music_reports set closed_at = v_now, closed_by = p_admin_auth_user_id
      where memorial_id = p_memorial_id and closed_at is null;
  end if;
  if not found then return 'unchanged'; end if;

  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
    values (p_admin_auth_user_id, 'music.' || case p_action when 'suspend' then 'suspended' when 'resume' then 'resumed'
        when 'withdraw' then 'withdrawn' else 'reports_closed' end, 'memorial_music', p_memorial_id,
      jsonb_strip_nulls(jsonb_build_object('musicId', p_music_id, 'note', nullif(btrim(p_note), ''))));
  return 'done';
end;
$$;

-- --------------------------------------------------------------- Nettoyage

-- Fichiers à effacer : import abandonné (1 h), chanson remplacée ou retirée,
-- chanson prête que la famille n'a jamais gardée (24 h). Réservés dix minutes,
-- un exécutant à la fois. Un hommage en cours d'effacement définitif est laissé
-- à la purge existante (11-E), qui vide tout son dossier.
create function public.claim_memorial_music_cleanup_v1(p_memorial_id uuid, p_limit integer)
returns table (music_id uuid, memorial_id uuid, storage_path text, claim uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
begin
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'invalid music cleanup' using errcode = '22023';
  end if;
  update public.memorial_music_reports r set message = null, contact = null
    where r.closed_at < v_now - interval '12 months' and (r.message is not null or r.contact is not null);
  delete from public.memorial_music_traffic t where t.memorial_id is not null and t.day < v_now::date - 90;
  return query
    with due as (
      select t.id from public.memorial_music t
      join public.memorials m on m.id = t.memorial_id and m.permanently_deleted_at is null
      where (p_memorial_id is null or t.memorial_id = p_memorial_id)
        and (t.cleanup_claimed_until is null or t.cleanup_claimed_until < v_now)
        and (t.cleanup_next_at is null or t.cleanup_next_at <= v_now)
        and (t.status = 'retired'
          or (t.status = 'pending' and t.created_at < v_now - interval '1 hour')
          or (t.status = 'ready' and t.ready_at < v_now - interval '24 hours'
            and not exists (select from public.memorial_drafts d
              where d.memorial_id = t.memorial_id and public.memorial_content_music_v1(d.content) = t.id)
            and not exists (select from public.memorial_published_snapshots s
              where s.memorial_id = t.memorial_id and public.memorial_content_music_v1(s.content) = t.id)))
      order by t.created_at
      limit p_limit
      for update of t skip locked
    )
    update public.memorial_music t set status = 'retired', retired_at = coalesce(t.retired_at, v_now),
        cleanup_claim = gen_random_uuid(), cleanup_claimed_until = v_now + interval '10 minutes',
        cleanup_attempts = t.cleanup_attempts + 1
      from due where t.id = due.id
      returning t.id, t.memorial_id, t.storage_path, t.cleanup_claim;
end;
$$;

create function public.finish_memorial_music_cleanup_v1(p_music_id uuid, p_claim uuid, p_removed boolean)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  update public.memorial_music t set
      status = case when p_removed then 'deleted' else t.status end,
      file_deleted_at = case when p_removed then clock_timestamp() end,
      cleanup_claim = null, cleanup_claimed_until = null,
      cleanup_next_at = case when p_removed then null
        else clock_timestamp() + make_interval(mins => least(1440, 10 * t.cleanup_attempts)) end
    where t.id = p_music_id and p_claim is not null and t.cleanup_claim = p_claim and t.status = 'retired';
  return found;
end;
$$;

-- L'effacement définitif (11-E) vide déjà le dossier de l'hommage dans le
-- stockage. Quand il est prouvé terminé, les lignes musicales partent aussi.
create function public.purge_memorial_music_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.memorial_music_reports where memorial_id = new.memorial_id;
  delete from public.memorial_music_declarations where memorial_id = new.memorial_id;
  delete from public.memorial_music where memorial_id = new.memorial_id;
  delete from public.memorial_music_moderation where memorial_id = new.memorial_id;
  delete from public.memorial_music_traffic where memorial_id = new.memorial_id;
  return new;
end;
$$;
create trigger memorial_deletion_queue_purge_music
after update of completed_at on public.memorial_deletion_queue
for each row when (old.completed_at is null and new.completed_at is not null)
execute function public.purge_memorial_music_v1();

-- ------------------------------------------------------------------ Droits

revoke all on function
  public.keep_memorial_music_declaration_v1(), public.memorial_content_music_v1(jsonb),
  public.guard_memorial_music_reference_v1(), public.retire_detached_memorial_music_v1(), public.purge_memorial_music_v1(),
  public.memorial_music_within_limits_v1(uuid),
  public.begin_memorial_music_v1(uuid, uuid, text, integer, integer, text),
  public.complete_memorial_music_v1(uuid, uuid, uuid, uuid, text, text),
  public.read_memorial_music_v1(uuid, uuid), public.read_public_memorial_music_v1(text),
  public.issue_public_memorial_music_v1(text),
  public.report_memorial_music_v1(text, text, text, text),
  public.admin_music_read_v1(text, integer, integer),
  public.admin_music_moderate_v1(uuid, uuid, text, uuid, text),
  public.claim_memorial_music_cleanup_v1(uuid, integer),
  public.finish_memorial_music_cleanup_v1(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function
  public.begin_memorial_music_v1(uuid, uuid, text, integer, integer, text),
  public.complete_memorial_music_v1(uuid, uuid, uuid, uuid, text, text),
  public.read_memorial_music_v1(uuid, uuid), public.read_public_memorial_music_v1(text),
  public.issue_public_memorial_music_v1(text),
  public.report_memorial_music_v1(text, text, text, text),
  public.admin_music_read_v1(text, integer, integer),
  public.admin_music_moderate_v1(uuid, uuid, text, uuid, text),
  public.claim_memorial_music_cleanup_v1(uuid, integer),
  public.finish_memorial_music_cleanup_v1(uuid, uuid, boolean)
  to service_role;

-- --------------------------------------------------------------- Stockage

-- Le bucket privé existant accepte aussi le MP3. Sa taille maximale (15 Mio)
-- ne change pas ; la limite musicale (2,9 Mo) est tenue par le serveur et la table.
do $$
begin
  if to_regclass('storage.buckets') is not null and exists (select from information_schema.columns
      where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set allowed_mime_types = array_append(allowed_mime_types, 'audio/mpeg')
      where id = 'memorial-media' and allowed_mime_types is not null and not ('audio/mpeg' = any (allowed_mime_types))$q$;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
