-- COR-07 — POSTFLIGHT, juste après la migration 20270102100000 (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreinte : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'take_auth_request_v1' as controle, 'd39b56d4a692d3eec49e53f3814fd724' as attendu, v as constate, case when v = 'd39b56d4a692d3eec49e53f3814fd724' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.take_auth_request_v1(text,text,text)')), 'absente'))::text as v) t
union all
select 'droits' as bloc, 'exécutable par le serveur seul' as controle, 'service_role' as attendu, v as constate, case when v = 'service_role' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r, ',') from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.take_auth_request_v1(text,text,text)', 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'table lisible par aucun rôle' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r where has_table_privilege(r, 'public.auth_request_limits', 'SELECT,INSERT,UPDATE,DELETE'))::text as v) t
union all
select 'sécurité' as bloc, 'RLS active' as controle, 'true' as attendu, v as constate, case when v = 'true' then 'OK' else 'ECHEC' end as verdict
  from (select (select relrowsecurity from pg_class where oid = 'public.auth_request_limits'::regclass)::text as v) t;
