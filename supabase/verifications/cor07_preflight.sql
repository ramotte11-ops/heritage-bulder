-- COR-07 — PRÉFLIGHT, avant la migration 20270102100000 (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.

select 'définitions' as bloc, 'take_auth_request_v1 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regprocedure('public.take_auth_request_v1(text,text,text)')::text, 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'table auth_request_limits absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regclass('public.auth_request_limits')::text, 'absente'))::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t;
