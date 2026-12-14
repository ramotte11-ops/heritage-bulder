-- =====================================================================
-- HERITAGE HOMMAGE — 13-L2 (Chef 13) — POSTFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter APRÈS supabase/migrations/20261215090000_chef13_l2_hero_crops_by_skin.sql.
-- Ne modifie RIEN. Comptes agrégés seulement, aucune donnée familiale lue en
-- clair. UN SEUL tableau ; verdicts OK ou ECHEC. Tout ECHEC = arrêt et
-- rapport au QG, aucune réparation directe en base.
-- =====================================================================

select 'A. définition' as bloc, 'corps 13-L2 installé, égal au fichier relu (md5 de prosrc)' as controle, '84ad6b6d3843f796997c5f01e6609447' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure),'absente'))::text as constate,
       case when (select md5(prosrc) from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure) = '84ad6b6d3843f796997c5f01e6609447' then 'OK' else 'ECHEC' end as verdict
union all

select 'A. définition' as bloc, 'signature inchangée, une seule surcharge' as controle, '1' as attendu,
       ((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='check_post_publication_content_v1'))::text as constate,
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='check_post_publication_content_v1') = 1 then 'OK' else 'ECHEC' end as verdict
union all

select 'A. définition' as bloc, 'appelants inchangés : brouillon, republication' as controle, '2' as attendu,
       ((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('commit_memorial_draft_edit_v1','commit_memorial_republication_v1') and p.prosrc like '%check_post_publication_content_v1%'))::text as constate,
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('commit_memorial_draft_edit_v1','commit_memorial_republication_v1') and p.prosrc like '%check_post_publication_content_v1%') = 2 then 'OK' else 'ECHEC' end as verdict
union all

select 'B. droits' as bloc, 'aucun EXECUTE pour PUBLIC, anon, authenticated, service_role' as controle, 'f|f|f|0' as attendu,
       (has_function_privilege('anon','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute')::text || '|' || has_function_privilege('authenticated','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute')::text || '|' || has_function_privilege('service_role','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute')::text || '|' || (select count(*) from aclexplode((select proacl from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure)) where grantee=0))::text as constate,
       case when not has_function_privilege('anon','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute') and not has_function_privilege('authenticated','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute') and not has_function_privilege('service_role','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute') and not exists (select 1 from aclexplode((select proacl from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure)) where grantee=0) then 'OK' else 'ECHEC' end as verdict
union all

select 'B. droits' as bloc, 'SECURITY INVOKER et search_path vide, comme 11-D' as controle, 'f|{search_path=""}' as attendu,
       ((select prosecdef::text || '|' || coalesce(proconfig::text,'NULL') from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure))::text as constate,
       case when (select not prosecdef and proconfig = array['search_path=""'] from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure) then 'OK' else 'ECHEC' end as verdict;
