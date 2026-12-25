-- 12-C.4-B — recette locale, données fictives. Exécutée par
-- technical-watch-contract.sh sur une copie de la base S2-B.
\set ON_ERROR_STOP on
create schema c4b_bench;
create function c4b_bench.state(rev bigint, incidents jsonb) returns jsonb language sql as $$
  select jsonb_build_object('revision', rev, 'checkedAt', now(), 'history', '{}'::jsonb, 'outbox', '[]'::jsonb, 'mail', 'off', 'incidents', incidents)
$$;
create function c4b_bench.incident(i uuid, service text, vigilance timestamptz, incident timestamptz, closed timestamptz, outcome text, txt text default 'Le service ne répond pas.')
returns jsonb language sql as $$
  select jsonb_build_object('id', i, 'service', service, 'explanation', txt, 'vigilanceAt', vigilance, 'incidentAt', incident, 'closedAt', closed, 'outcome', outcome)
$$;
create function c4b_bench.alerts(a uuid) returns text language sql as $$
  select coalesce(string_agg((i->>'service') || ':' || (i->>'detail'), ',' order by i->>'at', i->>'id'), '-')
    from jsonb_array_elements(public.admin_notifications_read_v1(a, 50)->'items') i where i->>'kind' = 'alert'
$$;

do $$
declare
  t text; f record;
begin
  foreach t in array array['technical_watch_state', 'technical_incidents'] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t;
    assert not exists (select 1 from unnest(array['anon','authenticated','service_role']) r,
      unnest(array['select','insert','update','delete','truncate','references','trigger']) p
      where has_table_privilege(r, 'public.' || t, p)), t;
  end loop;
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
    and (proname like 'technical\_watch%' or proname like 'admin\_notification%')) = 6;
  for f in select p.oid, p.proname, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace
    and (p.proname like 'technical\_watch%' or p.proname like 'admin\_notification%') loop
    assert f.prosecdef and f.proconfig = array['search_path=""'], f.proname;
    assert not has_function_privilege('anon', f.oid, 'execute')
       and not has_function_privilege('authenticated', f.oid, 'execute'), f.proname;
    assert has_function_privilege('service_role', f.oid, 'execute') = (f.proname <> 'admin_notification_facts_v1'), f.proname;
  end loop;
  raise notice 'PASS droits : tables fermées, fonctions pour service_role seulement, fonctions 12-C.4-A inchangées';
end $$;

do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); i uuid := gen_random_uuid(); j uuid := gen_random_uuid();
  t timestamptz := clock_timestamp(); w jsonb; n jsonb; m uuid;
begin
  update public.admin_notification_settings set started_at = t - interval '1 day';
  perform public.admin_notifications_mark_all_read_v1(a, now());
  perform public.admin_notifications_mark_all_read_v1(b, now());
  assert public.technical_watch_read_v1() is null;
  assert c4b_bench.alerts(a) = '-';

  -- Vigilance, aggravation, résolution : une notification par étape.
  assert public.technical_watch_write_v1(c4b_bench.state(1, jsonb_build_array(c4b_bench.incident(i, 'video', t - interval '60 min', null, null, null, 'Le service est lent.'))));
  assert c4b_bench.alerts(a) = 'video:vigilance';
  w := c4b_bench.state(2, jsonb_build_array(c4b_bench.incident(i, 'video', t - interval '60 min', t - interval '30 min', null, null)));
  assert public.technical_watch_write_v1(w);
  assert public.technical_watch_read_v1() = w;
  assert c4b_bench.alerts(a) = 'video:vigilance,video:incident';
  assert (public.admin_notifications_read_v1(a, 50)->>'unread')::integer = 2;

  -- Incident persistant : 300 passages, aucune notification de plus.
  for r in 3..302 loop
    assert public.technical_watch_write_v1(jsonb_set(w, '{revision}', to_jsonb(r)));
  end loop;
  assert c4b_bench.alerts(a) = 'video:vigilance,video:incident';

  -- Un passage en retard ou simultané n'écrit rien ; une étape n'est pas redatée.
  assert not public.technical_watch_write_v1(c4b_bench.state(302, '[]'));
  assert not public.technical_watch_write_v1(c4b_bench.state(5, jsonb_build_array(c4b_bench.incident(j, 'site', null, t, null, null))));
  assert public.technical_watch_write_v1(c4b_bench.state(303, jsonb_build_array(c4b_bench.incident(i, 'video', t - interval '5 min', t, null, null))));
  assert (select vigilance_at = t - interval '60 min' and incident_at = t - interval '30 min' from public.technical_incidents where id = i);

  -- Lecture propre à chaque administrateur, étape par étape.
  select x into n from jsonb_array_elements(public.admin_notifications_read_v1(a, 50)->'items') x where x->>'id' = 'incident:' || i;
  assert n->>'service' = 'video' and n->>'explanation' = 'Le service ne répond pas.' and n->>'memorialId' is null;
  assert (select x->>'explanation' from jsonb_array_elements(public.admin_notifications_read_v1(a, 50)->'items') x
    where x->>'id' = 'vigilance:' || i) = 'Le service est lent.';
  assert public.admin_notifications_mark_read_v1(a, 'incident:' || i, (n->>'at')::timestamptz);
  assert (public.admin_notifications_read_v1(a, 50)->>'unread')::integer = 1;
  assert (public.admin_notifications_read_v1(b, 50)->>'unread')::integer = 2;
  perform public.admin_notifications_mark_all_read_v1(a, now());

  -- Résolution, et incident survenu puis résolu pendant une panne de la base.
  assert public.technical_watch_write_v1(c4b_bench.state(304, jsonb_build_array(
    c4b_bench.incident(i, 'video', t - interval '60 min', t - interval '30 min', t - interval '10 min', 'resolved'),
    c4b_bench.incident(j, 'database', null, t - interval '20 min', t - interval '5 min', 'stopped'))));
  assert c4b_bench.alerts(a) = 'video:vigilance,video:incident,database:incident,video:resolved,database:stopped', c4b_bench.alerts(a);
  assert (public.admin_notifications_read_v1(a, 50)->>'unread')::integer = 3;

  -- L'historique survit à l'état, qui ne garde que les plus récents.
  assert public.technical_watch_write_v1(c4b_bench.state(305, '[]'));
  assert (select count(*) from public.technical_incidents) = 2;

  -- Pages d'une ligne : alertes et activité mêlées, sans saut ni doublon.
  m := s2_bench.free(s2_bench.owner_id());
  declare
    p jsonb; at_ timestamptz; id_ text; seen text[] := '{}';
  begin
    loop
      p := public.admin_notifications_read_v1(a, 1, at_, id_);
      exit when jsonb_array_length(p->'items') = 0;
      id_ := p->'items'->0->>'id'; at_ := (p->'items'->0->>'at')::timestamptz;
      assert not id_ = any (seen), id_; seen := seen || id_;
      exit when not (p->>'hasMore')::boolean;
    end loop;
    assert array_length(seen, 1) = (select count(*) from public.admin_notification_facts_v1(t - interval '1 day', 'infinity', null, null));
    assert 'created:' || m = any (seen);
  end;
  raise notice 'PASS étapes uniques, incident persistant, passage périmé refusé, lectures isolées, pagination mêlée';
end $$;

do $$
declare
  bad jsonb; before_ jsonb := public.technical_watch_read_v1(); n integer := (select count(*) from public.technical_incidents);
begin
  foreach bad in array array['{}', '{"revision":900}', '{"revision":900,"incidents":{}}',
    c4b_bench.state(900, jsonb_build_array(c4b_bench.incident(gen_random_uuid(), 'autre', now(), null, null, null))),
    c4b_bench.state(900, jsonb_build_array(c4b_bench.incident(gen_random_uuid(), 'site', null, null, null, null))),
    c4b_bench.state(900, jsonb_build_array(c4b_bench.incident(gen_random_uuid(), 'site', now(), null, now(), null))),
    c4b_bench.state(900, jsonb_build_array(c4b_bench.incident(gen_random_uuid(), 'site', now(), null, null, null, repeat('x', 601))))]::jsonb[] loop
    begin
      perform public.technical_watch_write_v1(bad);
      assert false, 'accepté : ' || bad;
    exception when invalid_parameter_value or check_violation then null;
    end;
  end loop;
  assert public.technical_watch_read_v1() = before_ and (select count(*) from public.technical_incidents) = n;
  raise notice 'PASS état invalide refusé en entier';
end $$;
