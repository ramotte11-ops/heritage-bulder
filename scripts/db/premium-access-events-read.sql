-- S2-R1 — qualification de list_premium_access_events_v1 (base jetable, après
-- toutes les migrations et le banc Codex). Données synthétiques seulement.
\set ON_ERROR_STOP on
do $$
declare
  f oid := to_regprocedure('public.list_premium_access_events_v1(timestamptz,timestamptz,uuid,integer)');
  o uuid := s2_bench.owner_id();
  t timestamptz := '2025-06-01 10:00:00.000001+00';
  i int; m uuid; direct_count int; paged uuid[] := '{}'; big uuid[]; c_at timestamptz; c_id uuid; r record;
begin
  -- Permissions : service_role seul ; aucune table ouverte ; helper financier toujours privé.
  assert f is not null;
  assert (select prosecdef and proconfig = array['search_path=""'] and provolatile = 's' from pg_proc where oid = f);
  assert has_function_privilege('service_role', f, 'execute');
  assert not has_function_privilege('anon', f, 'execute') and not has_function_privilege('authenticated', f, 'execute');
  assert not has_function_privilege('public', f, 'execute');
  assert not has_table_privilege('service_role', 'public.memorial_access_events', 'select');
  assert not has_function_privilege('service_role', 'public.commerce_open_incident_v2(text,text,text,uuid,uuid,text,uuid)', 'execute');
  -- Colonnes strictement nécessaires.
  assert (select array_agg(a order by n) from unnest((select proargnames from pg_proc where oid = f)) with ordinality x(a, n)
          where n > 4) = array['id','source','external_reference','memorial_id','owner_id','created_at'];
  -- Arguments invalides refusés.
  begin perform public.list_premium_access_events_v1(null, null, null, 0); raise exception 'limit 0 accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.list_premium_access_events_v1(null, null, null, 501); raise exception 'limit 501 accepted';
  exception when sqlstate '22023' then null; end;
  begin perform public.list_premium_access_events_v1(null, t, null, 10); raise exception 'half cursor accepted';
  exception when sqlstate '22023' then null; end;

  -- 7 attributions au MÊME instant (ex aequo), 1 autre source, 1 autre événement.
  for i in 1..7 loop
    o := s2_bench.owner_id();
    m := s2_bench.free(o);
    insert into public.memorial_access_events(memorial_id, owner_id, event, from_level, to_level, source, external_reference, created_at)
      values (m, o, 'access.upgraded', 'avis', 'complet', case when i % 2 = 0 then 'admin' else 'direct_payment' end, 's2r1:' || i, t);
  end loop;
  o := s2_bench.owner_id();
  m := s2_bench.free(o);
  insert into public.memorial_access_events(memorial_id, owner_id, event, from_level, to_level, source, external_reference, created_at)
    values (m, o, 'access.upgraded', 'avis', 'complet', 'activation_key', 's2r1:key', t);

  -- Exhaustivité : toutes les attributions direct_payment/admin, rien d'autre.
  select count(*) into direct_count from public.memorial_access_events
    where event = 'access.upgraded' and source in ('direct_payment', 'admin');
  select array_agg(x.id order by x.created_at, x.id) into big from public.list_premium_access_events_v1(null, null, null, 500) x;
  assert cardinality(big) = direct_count, 'exhaustive';
  assert not exists (select 1 from public.list_premium_access_events_v1(null, null, null, 500) x where x.external_reference = 's2r1:key');

  -- Stabilité : pages de 1 avec curseur strict = même suite, même avec les ex aequo.
  loop
    select x.created_at, x.id into c_at, c_id from public.list_premium_access_events_v1(null, c_at, c_id, 1) x;
    exit when not found;
    paged := paged || c_id;
  end loop;
  assert paged = big, 'stable pagination';
  -- Ordre total renvoyé par la fonction elle-même (pas retrié ici), avec et sans index.
  assert (select array_agg(x.id order by n) from public.list_premium_access_events_v1(null, null, null, 500) with ordinality x(id, s, e, mm, oo, at, n))
    = (select array_agg(x.id order by x.created_at, x.id) from public.list_premium_access_events_v1(null, null, null, 500) x), 'natural order';
  -- Microsecondes conservées ; filtre since inclusif.
  assert (select count(*) = 7 and bool_and(x.created_at = t) from public.list_premium_access_events_v1(t, null, null, 500) x
          where x.external_reference like 's2r1:%');
  assert (select count(*) = 0 from public.list_premium_access_events_v1(t + interval '1 microsecond', null, null, 500) x
          where x.external_reference like 's2r1:%');
  raise notice 'PASS S2-R1 permissions, colonnes, validation, exhaustivité, pagination stable ex aequo, microsecondes';
end $$;

-- Ordre total sans l'index (nouvelle session : aucun plan de la fonction en cache).
-- Les ex aequo, insérés dans un ordre sans rapport avec leur id, doivent sortir par id.
\connect
set enable_indexscan = off;
set enable_bitmapscan = off;
do $$
declare expected uuid[]; paged uuid[] := '{}'; c_at timestamptz; c_id uuid;
begin
  select array_agg(ev.id order by ev.created_at, ev.id) into expected from public.memorial_access_events ev
    where ev.event = 'access.upgraded' and ev.source in ('direct_payment', 'admin');
  assert (select array_agg(x.id order by n) from public.list_premium_access_events_v1(null, null, null, 500)
          with ordinality x(id, s, e, mm, oo, at, n)) = expected, 'natural order without index';
  loop
    select x.created_at, x.id into c_at, c_id from public.list_premium_access_events_v1(null, c_at, c_id, 1) x;
    exit when not found;
    paged := paged || c_id;
  end loop;
  assert paged = expected, 'stable pagination without index';
  raise notice 'PASS S2-R1 ordre total et pagination stable sans index';
end $$;
