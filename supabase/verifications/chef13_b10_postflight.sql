-- 13-B.10 (Chef 13-B) — POSTFLIGHT, juste après la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreinte : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'record_symbolic_offering_v1' as controle, 'e1c23dd6a172425c350317e68efa0f53' as attendu, v as constate, case when v = 'e1c23dd6a172425c350317e68efa0f53' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'symbolic_gesture_offered_v1' as controle, 'b6363f87ea54e5fd1b1bacf688af750f' as attendu, v as constate, case when v = 'b6363f87ea54e5fd1b1bacf688af750f' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.symbolic_gesture_offered_v1(text,text)')), 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'natures de gestes acceptées' as controle, 'bougie,coeur,diya,douaa,graine,lys,pierre' as attendu, v as constate, case when v = 'bougie,coeur,diya,douaa,graine,lys,pierre' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(m[1], ',' order by m[1]) from (select regexp_matches(pg_get_constraintdef(oid), '''([a-z]+)''', 'g') as m from pg_constraint where conrelid = 'public.symbolic_offerings'::regclass and conname = 'symbolic_offerings_kind_check') k)::text as v) t
union all
select 'droits' as bloc, 'enregistrement : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.record_symbolic_offering_v1(text,text,uuid)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'droits' as bloc, 'catalogue exécutable par aucun rôle' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.symbolic_gesture_offered_v1(text,text)', 'EXECUTE'))::text as v) t
union all
select 'inventaire' as bloc, 'gestes par nature, conservés : à comparer avant/après' as controle, 'informatif' as attendu, (select coalesce(string_agg(kind || '=' || n, ' ' order by kind), 'aucun') from (select kind, count(*) as n from public.symbolic_offerings group by kind) g)::text as constate, 'OK' as verdict;
