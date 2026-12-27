-- 13-B.10 (Chef 13-B) — PRÉFLIGHT, avant la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreinte : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'record_symbolic_offering_v1 (13-L1)' as controle, '36059c0aa857e8f863fa01a15bcad596' as attendu, v as constate, case when v = '36059c0aa857e8f863fa01a15bcad596' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'symbolic_gesture_offered_v1 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.symbolic_gesture_offered_v1(text,text)')), 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'natures de gestes acceptées' as controle, 'bougie,coeur,lys' as attendu, v as constate, case when v = 'bougie,coeur,lys' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(m[1], ',' order by m[1]) from (select regexp_matches(pg_get_constraintdef(oid), '''([a-z]+)''', 'g') as m from pg_constraint where conrelid = 'public.symbolic_offerings'::regclass and conname = 'symbolic_offerings_kind_check') k)::text as v) t
union all
select 'schéma' as bloc, 'univers publié disponible (13-B.02)' as controle, '1' as attendu, v as constate, case when v = '1' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'memorial_published_snapshots' and column_name = 'artistic_universe')::text as v) t
union all
select 'droits' as bloc, 'enregistrement : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.record_symbolic_offering_v1(text,text,uuid)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'gestes par nature, conservés : à comparer avant/après' as controle, 'informatif' as attendu, (select coalesce(string_agg(kind || '=' || n, ' ' order by kind), 'aucun') from (select kind, count(*) as n from public.symbolic_offerings group by kind) g)::text as constate, 'OK' as verdict;
