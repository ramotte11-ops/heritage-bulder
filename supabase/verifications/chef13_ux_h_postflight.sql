-- UX-H (Chef 13-A) — POSTFLIGHT, après la migration de confirmation atomique (LECTURE SEULE). Un seul tableau,
-- verdicts OK ou ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreintes : md5(pg_proc.prosrc) des fichiers relus.

select 'définitions' as bloc, 'commit_memorial_artistic_confirmation_v1' as controle, '746fda1527d1f4854ab4500522739b26' as attendu, v as constate, case when v = '746fda1527d1f4854ab4500522739b26' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_artistic_confirmation_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text,bigint,jsonb,text[])')), 'absente'))::text as v) t
union all
select 'droits' as bloc, 'confirmation atomique : service_role seul (anon, authenticated, service_role)' as controle, 'false|false|true' as attendu, v as constate, case when v = 'false|false|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_function_privilege('anon', p, 'execute') || '|' || has_function_privilege('authenticated', p, 'execute') || '|' || has_function_privilege('service_role', p, 'execute') from (select to_regprocedure('public.commit_memorial_artistic_confirmation_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text,bigint,jsonb,text[])') p) f)::text as v) t
union all
select 'droits' as bloc, 'SECURITY DEFINER, search_path vide' as controle, 'true|true' as attendu, v as constate, case when v = 'true|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select prosecdef || '|' || (proconfig = array['search_path=""']) from pg_proc where oid = to_regprocedure('public.commit_memorial_artistic_confirmation_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text,bigint,jsonb,text[])'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_artistic_identity_v1 (13-B.02)' as controle, '6b4ecf9ee97798c372b52bc560d942c2' as attendu, v as constate, case when v = '6b4ecf9ee97798c372b52bc560d942c2' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_artistic_identity_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_draft_edit_v1' as controle, 'b82e1a188cd2ad87040d0a8cab766cbc' as attendu, v as constate, case when v = 'b82e1a188cd2ad87040d0a8cab766cbc' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_draft_edit_v1(uuid,uuid,bigint,text,timestamptz,jsonb,text,text[])')), 'absente'))::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'mémoriaux par (skin_id, univers, statut) : à comparer avant/après' as controle, 'informatif' as attendu, coalesce((select string_agg(k || '=' || n, ', ' order by k) from (select skin_id || '/' || coalesce(artistic_universe, '-') || '/' || status k, count(*) n from public.memorials group by 1) t), 'aucun') as constate, 'OK' as verdict;
