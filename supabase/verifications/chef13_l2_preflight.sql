-- =====================================================================
-- HERITAGE HOMMAGE — 13-L2 (Chef 13) — PRÉFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter AVANT supabase/migrations/20261215090000_chef13_l2_hero_crops_by_skin.sql.
-- Ne modifie RIEN. Comptes agrégés seulement, aucune donnée familiale lue en
-- clair. UN SEUL tableau ; verdicts OK ou ECHEC. Tout ECHEC = arrêt et
-- rapport au QG, aucune réparation directe en base.
-- =====================================================================

select 'A. état de départ' as bloc, 'fonction 11-D présente, corps 11-D intact (md5 de prosrc)' as controle, 'ec88e4ac776afc29385bfff969930c1e' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure),'absente'))::text as constate,
       case when (select md5(prosrc) from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure) = 'ec88e4ac776afc29385bfff969930c1e' then 'OK' else 'ECHEC' end as verdict
union all

select 'A. état de départ' as bloc, 'aucun hero.photo.cropsBySkin stocké (brouillons, instantanés)' as controle, '0|0' as attendu,
       ((select count(*) from public.memorial_drafts where content #> '{hero,photo}' ? 'cropsBySkin') || '|' || (select count(*) from public.memorial_published_snapshots where content #> '{hero,photo}' ? 'cropsBySkin'))::text as constate,
       case when not exists (select 1 from public.memorial_drafts where content #> '{hero,photo}' ? 'cropsBySkin') and not exists (select 1 from public.memorial_published_snapshots where content #> '{hero,photo}' ? 'cropsBySkin') then 'OK' else 'ECHEC' end as verdict
union all

select 'A. état de départ' as bloc, 'information : cadrages Intemporel publiés hors [0,85 ; 3] (jamais réévalués si la photo ne change pas)' as controle, '0 attendu' as attendu,
       ((select count(*) from public.memorial_published_snapshots where jsonb_typeof(content #> '{hero,photo,crop,zoom}') = 'number' and (content #>> '{hero,photo,crop,zoom}')::numeric not between 0.85 and 3))::text as constate,
       case when true then 'OK' else 'ECHEC' end as verdict
union all

select 'B. droits' as bloc, 'aucun EXECUTE pour PUBLIC, anon, authenticated, service_role' as controle, 'f|f|f|0' as attendu,
       (has_function_privilege('anon','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute')::text || '|' || has_function_privilege('authenticated','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute')::text || '|' || has_function_privilege('service_role','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute')::text || '|' || (select count(*) from aclexplode((select proacl from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure)) where grantee=0))::text as constate,
       case when not has_function_privilege('anon','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute') and not has_function_privilege('authenticated','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute') and not has_function_privilege('service_role','public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)','execute') and not exists (select 1 from aclexplode((select proacl from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure)) where grantee=0) then 'OK' else 'ECHEC' end as verdict
union all

select 'B. droits' as bloc, 'SECURITY INVOKER et search_path vide, comme 11-D' as controle, 'f|{search_path=""}' as attendu,
       ((select prosecdef::text || '|' || coalesce(proconfig::text,'NULL') from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure))::text as constate,
       case when (select not prosecdef and proconfig = array['search_path=""'] from pg_proc where oid='public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure) then 'OK' else 'ECHEC' end as verdict;
