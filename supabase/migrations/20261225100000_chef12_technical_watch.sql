-- 12-C.4-B (Chef 12) — surveillance technique : état et incidents.
--
-- Suite de 20261225090000. La tâche planifiée « technical-watch » écrit ici
-- son dernier état ; les notifications sont lues dans les incidents, comme
-- toutes les autres, sans copie.
--
-- Pourquoi une migration est nécessaire : aucune table existante ne peut
-- conserver un incident entre deux contrôles, ni le présenter à la cloche.
-- Aucun moteur, droit ou journal des Chefs 10, 11, 14 et 15 n'est modifié.
-- Deux fonctions du Chef 12 (12-C.4-A) sont remplacées à signature égale.
begin;

create table public.technical_watch_state (
  singleton boolean primary key default true check (singleton),
  revision bigint not null check (revision > 0),
  state jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 200000)
);

create table public.technical_incidents (
  id uuid primary key,
  service text not null check (service in ('site', 'database', 'media', 'video', 'payment', 'backups', 'register')),
  explanation text not null check (char_length(explanation) between 1 and 600),
  -- Le texte d'origine d'une vigilance devenue incident.
  vigilance_explanation text check (char_length(vigilance_explanation) between 1 and 600),
  vigilance_at timestamptz,
  incident_at timestamptz,
  closed_at timestamptz,
  outcome text check (outcome in ('resolved', 'stopped')),
  check (vigilance_at is not null or incident_at is not null),
  check ((closed_at is null) = (outcome is null))
);

alter table public.technical_watch_state enable row level security;
alter table public.technical_incidents enable row level security;
revoke all on table public.technical_watch_state, public.technical_incidents
  from public, anon, authenticated, service_role;
comment on table public.technical_incidents is
  '12-C.4-B. Un incident technique : ses dates et un texte écrit par HERITAGE, sans donnée familiale ni message de fournisseur. Accès par fonctions seulement.';

alter table public.admin_notification_reads drop constraint admin_notification_reads_notification_id_check;
alter table public.admin_notification_reads add constraint admin_notification_reads_notification_id_check
  check (notification_id ~ '^(created|key|published|purchase|conversion|vigilance|incident|closed):[0-9a-f-]{36}$');

create function public.technical_watch_read_v1() returns jsonb
language sql stable security definer set search_path = ''
as $$ select s.state from public.technical_watch_state s $$;

-- Faux si un état aussi récent est déjà enregistré : de deux passages
-- simultanés, un seul est retenu. Une étape datée n'est jamais redatée.
create function public.technical_watch_write_v1(p_state jsonb) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_revision bigint := (p_state->>'revision')::bigint;
begin
  if v_revision is null or jsonb_typeof(p_state->'incidents') is distinct from 'array' then
    raise exception 'invalid watch state' using errcode = '22023';
  end if;
  insert into public.technical_watch_state as s (revision, state) values (v_revision, p_state)
  on conflict (singleton) do update set revision = excluded.revision, state = excluded.state
    where s.revision < excluded.revision;
  if not found then
    return false;
  end if;
  insert into public.technical_incidents as t (id, service, explanation, vigilance_explanation, vigilance_at, incident_at, closed_at, outcome)
  select i.id, i.service, i.explanation, case when i."incidentAt" is null then i.explanation end, i."vigilanceAt", i."incidentAt", i."closedAt", i.outcome
    from jsonb_to_recordset(p_state->'incidents') as i(id uuid, service text, explanation text,
      "vigilanceAt" timestamptz, "incidentAt" timestamptz, "closedAt" timestamptz, outcome text)
  on conflict (id) do update set explanation = excluded.explanation,
      vigilance_at = coalesce(t.vigilance_at, excluded.vigilance_at),
      incident_at = coalesce(t.incident_at, excluded.incident_at),
      closed_at = coalesce(t.closed_at, excluded.closed_at), outcome = coalesce(t.outcome, excluded.outcome)
    where (t.explanation, t.incident_at, t.closed_at) is distinct from (excluded.explanation, excluded.incident_at, excluded.closed_at);
  return true;
end;
$$;

revoke all on function public.technical_watch_read_v1(), public.technical_watch_write_v1(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.technical_watch_read_v1(), public.technical_watch_write_v1(jsonb) to service_role;

-- Identique à 20261225090000, plus la branche « incidents techniques ».
create or replace function public.admin_notification_facts_v1(
  p_from timestamptz, p_until timestamptz, p_before_id text, p_limit integer
) returns table (id text, kind text, detail text, memorial_id uuid, at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with started as (select s.started_at from public.admin_notification_settings s)
  select f.id, f.kind, f.detail, f.memorial_id, f.at from (
    -- Créations. Un droit « complet » à l'origine vient toujours d'une clé.
    (select x.* from (
      select case when e.access_level = 'avis' then 'created:' || m.id else 'key:' || e.id end as id,
        case when e.access_level = 'avis' then 'created' else 'key_activated' end as kind,
        case when e.access_level = 'avis' then 'free' else 'new_memorial' end as detail,
        m.id as memorial_id, m.created_at as at
      from public.memorials m join public.entitlements e on e.id = m.entitlement_id
      where m.created_at >= p_from and m.created_at <= p_until) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
    union all
    -- Premières publications, avec l'offre au moment de publier.
    (select x.* from (
      select 'published:' || m.id as id, 'published'::text as kind,
        case when e.access_level = 'complet' or m.access_level_changed_at <= m.first_published_at
          then 'premium' else 'free' end as detail,
        m.id as memorial_id, m.first_published_at as at
      from public.memorials m join public.entitlements e on e.id = m.entitlement_id
      where m.first_published_at >= p_from and m.first_published_at <= p_until) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
    union all
    -- Achats encaissés : jamais un test, jamais une commande sans paiement.
    (select x.* from (
      select 'purchase:' || o.id as id, 'purchase'::text as kind,
        case when o.grant_state = 'granted' then 'granted' else 'to_check' end as detail,
        o.memorial_id, o.paid_at as at
      from public.commerce_orders o
      where o.environment = 'live' and o.payment_state = 'paid'
        and o.paid_at >= p_from and o.paid_at <= p_until) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
    union all
    -- Passages au Premium : par clé, ou sans achat déjà notifié.
    (select x.* from (
      select case when ev.source = 'activation_key' then 'key:' || right(ev.external_reference, 36)
          else 'conversion:' || ev.id end as id,
        case when ev.source = 'activation_key' then 'key_activated' else 'conversion' end as kind,
        case when ev.source = 'activation_key' then 'converted'
          when ev.source = 'admin' then 'admin'
          when o.environment = 'test' then 'test_payment' else 'payment' end as detail,
        ev.memorial_id, ev.created_at as at
      from public.memorial_access_events ev
      left join public.commerce_orders o on ev.source = 'direct_payment'
        and o.memorial_id = ev.memorial_id and 'stripe:' || o.checkout_session_id = ev.external_reference
      where ev.event = 'access.upgraded' and ev.created_at >= p_from and ev.created_at <= p_until
        and (o.id is null or o.environment <> 'live' or o.payment_state <> 'paid'
             or o.paid_at < (select started_at from started))) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
    union all
    -- Clé utilisée mais retenue : aucun passage au Premium.
    (select x.* from (
      select 'key:' || c.entitlement_id as id, 'key_activated'::text as kind, 'held'::text as detail,
        c.memorial_id, c.consumed_at as at
      from heritage_hh1.consumptions c
      where c.outcome = 'held' and c.consumed_at >= p_from and c.consumed_at <= p_until) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
    union all
    -- 12-C.4-B : étapes des incidents techniques, une fois chacune.
    (select x.* from (
      select s.step || ':' || i.id as id, 'alert'::text as kind,
        case when s.step = 'closed' then i.outcome else s.step end as detail, null::uuid as memorial_id, s.at
      from public.technical_incidents i
      cross join lateral (values ('vigilance', i.vigilance_at), ('incident', i.incident_at), ('closed', i.closed_at)) s(step, at)
      where s.at >= p_from and s.at <= p_until) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
  ) f
  order by f.at desc, f.id collate "C" desc
  limit p_limit;
$$;

-- Identique à 20261225090000, plus le service et le texte des alertes.
create or replace function public.admin_notifications_read_v1(
  p_admin_auth_user_id uuid, p_limit integer, p_before_at timestamptz default null,
  p_before_id text default null, p_unread_only boolean default false
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_started timestamptz;
  v_floor timestamptz;
  v_items jsonb;
  v_unread integer;
  v_scan integer;
begin
  if p_admin_auth_user_id is null or p_limit is null or p_limit < 1 or p_limit > 50
     or p_unread_only is null or (p_before_at is null) <> (p_before_id is null) then
    raise exception 'invalid admin notification page' using errcode = '22023';
  end if;
  select s.started_at into strict v_started from public.admin_notification_settings s;

  select greatest(v_started, (select w.read_through from public.admin_notification_readers w
                               where w.admin_auth_user_id = p_admin_auth_user_id)) into v_floor;

  -- Les 200 faits les plus récents suffisent si le plafond y est atteint ;
  -- sinon, tout ce qui suit le dernier « Tout marquer ».
  foreach v_scan in array array[200, null] loop
    select count(*) into v_unread from (
      select 1 from public.admin_notification_facts_v1(v_floor, 'infinity', null, v_scan) f
       where not exists (select 1 from public.admin_notification_reads r
                          where r.admin_auth_user_id = p_admin_auth_user_id and r.notification_id = f.id)
       limit 100) n;
    exit when v_unread = 100;
  end loop;

  -- Une ligne de plus que la page dit s'il en reste.
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'detail', p.detail,
      'memorialId', p.memorial_id, 'at', p.at, 'read', p.read)
      || case when p.kind = 'alert' then jsonb_build_object('service', i.service, 'explanation',
        case when p.detail = 'vigilance' then coalesce(i.vigilance_explanation, i.explanation) else i.explanation end) else '{}' end order by p.at desc, p.id collate "C" desc), '[]')
    into v_items
    from (
      select f.*, r.notification_id is not null or f.at < v_floor as read
        from public.admin_notification_facts_v1(case when p_unread_only then v_floor else v_started end, coalesce(p_before_at, 'infinity'), p_before_id,
          case when p_unread_only then null else p_limit + 1 end) f
        left join public.admin_notification_reads r
          on r.admin_auth_user_id = p_admin_auth_user_id and r.notification_id = f.id
       where not p_unread_only or r.notification_id is null
       order by f.at desc, f.id collate "C" desc
       limit p_limit + 1) p
    left join public.technical_incidents i on p.kind = 'alert' and i.id = right(p.id, 36)::uuid;

  return jsonb_build_object('startedAt', v_started, 'readAt', clock_timestamp(), 'unread', v_unread,
    'items', case when jsonb_array_length(v_items) > p_limit then v_items - p_limit else v_items end,
    'hasMore', jsonb_array_length(v_items) > p_limit);
end;
$$;

-- Un déclencheur du dépôt (C3) referme toute fonction créée OU remplacée :
-- les droits de 20261225090000 sont donc redonnés explicitement.
revoke all on function public.admin_notification_facts_v1(timestamptz, timestamptz, text, integer),
  public.admin_notifications_read_v1(uuid, integer, timestamptz, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_notifications_read_v1(uuid, integer, timestamptz, text, boolean) to service_role;

notify pgrst, 'reload schema';
commit;
