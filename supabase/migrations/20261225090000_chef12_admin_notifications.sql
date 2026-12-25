-- 12-C.4-A (Chef 12) — notifications administratives.
--
-- Une notification n'est PAS copiée : elle est lue, à la demande, dans les
-- faits déjà enregistrés par les moteurs existants. Aucun déclencheur, aucune
-- écriture ajoutée aux parcours des familles, de Stripe (Chef 10) ou des clés
-- HH1 (Chef 14) ; aucune table ni permission existante n'est modifiée.
--
-- Pourquoi une migration est nécessaire :
--   * commerce_orders, memorial_access_events et heritage_hh1.consumptions
--     sont fermés à service_role : seule une fonction peut en donner un
--     extrait minimal (nature, hommage, date ; ni montant, ni famille, ni
--     référence Stripe, ni clé) ;
--   * aucune table existante ne peut conserver « lu / non lu » par
--     administrateur.
--
-- Un fait = un identifiant stable = au plus une notification :
--   created:<hommage>      création d'un hommage gratuit
--   key:<droit>            clé Premium utilisée (création, conversion, retenue)
--   published:<hommage>    première publication
--   purchase:<commande>    achat réel encaissé (Stripe « live », payé)
--   conversion:<événement> passage en Premium sans achat notifié ni clé
-- Un achat qui convertit un hommage ne produit donc que « purchase », une clé
-- que « key ». Rien d'antérieur à l'application de cette migration n'est
-- notifié (started_at).
begin;

create table public.admin_notification_settings (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null
);
insert into public.admin_notification_settings (started_at) values (clock_timestamp());

create table public.admin_notification_reads (
  -- auth.users.id résolu côté serveur ; pas de clé étrangère inter-schémas,
  -- comme admin_audit_events.
  admin_auth_user_id uuid not null,
  notification_id text not null check (notification_id ~ '^(created|key|published|purchase|conversion):[0-9a-f-]{36}$'),
  notification_at timestamptz not null,
  read_at timestamptz not null default clock_timestamp(),
  primary key (admin_auth_user_id, notification_id)
);

-- « Tout marquer comme lu » : ce qui est plus ancien que read_through est lu,
-- sans ligne individuelle. Borne le comptage et la table précédente.
create table public.admin_notification_readers (
  admin_auth_user_id uuid primary key,
  read_through timestamptz not null
);

alter table public.admin_notification_readers enable row level security;
alter table public.admin_notification_settings enable row level security;
alter table public.admin_notification_reads enable row level security;
revoke all on table public.admin_notification_settings, public.admin_notification_reads, public.admin_notification_readers
  from public, anon, authenticated, service_role;
comment on table public.admin_notification_reads is
  '12-C.4-A. Une ligne = une notification lue par un administrateur. Sans ligne, et au-delà de admin_notification_readers.read_through : « non lue ». Accès par les fonctions admin_notifications_*_v1 seulement.';

create index memorials_created_at_idx on public.memorials (created_at desc);
create index memorials_first_published_at_idx on public.memorials (first_published_at desc)
  where first_published_at is not null;
create index commerce_orders_live_paid_at_idx on public.commerce_orders (paid_at desc)
  where environment = 'live' and payment_state = 'paid';
create index memorial_access_events_upgraded_at_idx on public.memorial_access_events (created_at desc)
  where event = 'access.upgraded';

-- Les faits, du plus récent au plus ancien. p_limit borne CHAQUE source :
-- seules les lignes utiles à la page sont lues. Interne : aucun droit.
create function public.admin_notification_facts_v1(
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
  ) f
  order by f.at desc, f.id collate "C" desc
  limit p_limit;
$$;
revoke all on function public.admin_notification_facts_v1(timestamptz, timestamptz, text, integer)
  from public, anon, authenticated, service_role;

-- Une page et le nombre de non lues, en un seul appel. Le nombre est plafonné
-- à 100 (« 99+ »). Le curseur est le couple (date, identifiant) de la dernière
-- ligne reçue : une nouveauté ne décale jamais les pages.
create function public.admin_notifications_read_v1(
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
      'memorialId', p.memorial_id, 'at', p.at, 'read', p.read) order by p.at desc, p.id collate "C" desc), '[]')
    into v_items
    from (
      select f.*, r.notification_id is not null or f.at < v_floor as read
        from public.admin_notification_facts_v1(case when p_unread_only then v_floor else v_started end, coalesce(p_before_at, 'infinity'), p_before_id,
          case when p_unread_only then null else p_limit + 1 end) f
        left join public.admin_notification_reads r
          on r.admin_auth_user_id = p_admin_auth_user_id and r.notification_id = f.id
       where not p_unread_only or r.notification_id is null
       order by f.at desc, f.id collate "C" desc
       limit p_limit + 1) p;

  return jsonb_build_object('startedAt', v_started, 'readAt', clock_timestamp(), 'unread', v_unread,
    'items', case when jsonb_array_length(v_items) > p_limit then v_items - p_limit else v_items end,
    'hasMore', jsonb_array_length(v_items) > p_limit);
end;
$$;

-- Lue, pour cet administrateur seulement. Sans effet si elle l'est déjà ;
-- faux si aucune notification ne porte cet identifiant à cette date.
create function public.admin_notifications_mark_read_v1(
  p_admin_auth_user_id uuid, p_id text, p_at timestamptz
) returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  if p_admin_auth_user_id is null or p_id is null or p_at is null then
    raise exception 'invalid admin notification' using errcode = '22023';
  end if;
  if p_at < (select s.started_at from public.admin_notification_settings s)
     or not exists (select 1 from public.admin_notification_facts_v1(p_at, p_at, null, null) f where f.id = p_id) then
    return false;
  end if;
  insert into public.admin_notification_reads (admin_auth_user_id, notification_id, notification_at)
  values (p_admin_auth_user_id, p_id, p_at) on conflict do nothing;
  return true;
end;
$$;

-- Toutes, jusqu'à l'instant où la page a été lue : ce qui est arrivé depuis
-- reste non lu. Les 35 derniers jours sont marqués un à un, si bien qu'un fait
-- validé tardivement avec une date antérieure (transaction longue, décision HH1
-- projetée après coup) reste non lu ; au-delà, la borne suffit. Rend le nombre
-- de lignes écrites, sans portée fonctionnelle.
create function public.admin_notifications_mark_all_read_v1(
  p_admin_auth_user_id uuid, p_seen_at timestamptz
) returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_seen timestamptz := least(p_seen_at, clock_timestamp());
  v_floor timestamptz;
  v_count integer;
begin
  if p_admin_auth_user_id is null or p_seen_at is null then
    raise exception 'invalid admin notification read' using errcode = '22023';
  end if;
  insert into public.admin_notification_readers as w (admin_auth_user_id, read_through)
  select p_admin_auth_user_id, greatest(s.started_at, v_seen - interval '35 days')
    from public.admin_notification_settings s
  on conflict (admin_auth_user_id) do update set read_through = greatest(w.read_through, excluded.read_through)
  returning w.read_through into v_floor;

  insert into public.admin_notification_reads (admin_auth_user_id, notification_id, notification_at)
  select p_admin_auth_user_id, f.id, f.at
    from public.admin_notification_facts_v1(v_floor, v_seen, null, null) f
  on conflict do nothing;
  get diagnostics v_count = row_count;

  delete from public.admin_notification_reads r
   where r.admin_auth_user_id = p_admin_auth_user_id and r.notification_at < v_floor;
  return v_count;
end;
$$;

revoke all on function public.admin_notifications_read_v1(uuid, integer, timestamptz, text, boolean),
  public.admin_notifications_mark_read_v1(uuid, text, timestamptz),
  public.admin_notifications_mark_all_read_v1(uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_notifications_read_v1(uuid, integer, timestamptz, text, boolean),
  public.admin_notifications_mark_read_v1(uuid, text, timestamptz),
  public.admin_notifications_mark_all_read_v1(uuid, timestamptz)
  to service_role;

notify pgrst, 'reload schema';
commit;
