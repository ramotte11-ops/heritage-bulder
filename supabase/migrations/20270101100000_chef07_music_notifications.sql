-- Chef 07 — 07-MUSIQUE : une musique signalée, ou écoutée de façon inhabituelle,
-- apparaît dans les notifications administratives existantes (12-C.4). La
-- fonction de lecture des faits est reprise À L'IDENTIQUE de
-- 20261225100000_chef12_technical_watch.sql, avec deux branches de plus. La marque « lue » accepte aussi leur identifiant.
begin;

alter table public.admin_notification_reads drop constraint admin_notification_reads_notification_id_check;
alter table public.admin_notification_reads add constraint admin_notification_reads_notification_id_check
  check (notification_id ~ '^(created|key|published|purchase|conversion|vigilance|incident|closed|music|listens|ceiling):[0-9a-f-]{36}$');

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
    union all
    -- 07-MUSIQUE : une musique signalée depuis la page publique, une fois par signalement.
    (select x.* from (
      select 'music:' || r.id as id, 'music_report'::text as kind, 'received'::text as detail, r.memorial_id, r.created_at as at
      from public.memorial_music_reports r
      where r.created_at >= p_from and r.created_at <= p_until) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
    union all
    -- 07-MUSIQUE : écoutes inhabituelles d'un hommage (par jour) ou du site (par mois).
    (select x.* from (
      select s.step || ':' || t.id as id, 'music_traffic'::text as kind,
        case when t.memorial_id is null then 'site_' else 'memorial_' end || s.step as detail, t.memorial_id, s.at
      from public.memorial_music_traffic t
      cross join lateral (values ('listens', t.watch_at), ('ceiling', t.stopped_at)) s(step, at)
      where t.watch_at is not null and s.at >= p_from and s.at <= p_until) x
     where x.at < p_until or p_before_id is null or x.id collate "C" < p_before_id
     order by x.at desc, x.id collate "C" desc limit p_limit)
  ) f
  order by f.at desc, f.id collate "C" desc
  limit p_limit;
$$;
revoke all on function public.admin_notification_facts_v1(timestamptz, timestamptz, text, integer)
  from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
