-- 13-B.02 (Chef 13-B) — POSTFLIGHT, juste après la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreintes : md5(pg_proc.prosrc) des fichiers relus.

select 'schéma' as bloc, 'colonnes artistic_universe présentes' as controle, '2' as attendu, v as constate, case when v = '2' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_attribute where attname = 'artistic_universe' and not attisdropped and attrelid in ('public.memorials'::regclass, 'public.memorial_published_snapshots'::regclass))::text as v) t
union all
select 'schéma' as bloc, 'contraintes validées' as controle, '2' as attendu, v as constate, case when v = '2' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_constraint where convalidated and conname in ('memorials_artistic_universe_check', 'memorial_published_snapshots_artistic_universe_check'))::text as v) t
union all
select 'schéma' as bloc, 'déclencheurs actifs' as controle, '2' as attendu, v as constate, case when v = '2' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_trigger where tgenabled = 'O' and tgname in ('memorial_snapshots_seed_universe', 'memorials_forget_artistic_universe'))::text as v) t
union all
select 'données' as bloc, 'aucun univers attribué par la migration' as controle, '0|0' as attendu, v as constate, case when v = '0|0' then 'OK' else 'ECHEC' end as verdict
  from (select (select (select count(artistic_universe) from public.memorials) || '|' || (select count(artistic_universe) from public.memorial_published_snapshots))::text as v) t
union all
select 'définitions' as bloc, 'read_public_memorial_v1' as controle, '1e35649323f09bec1c3cf93062143ec1' as attendu, v as constate, case when v = '1e35649323f09bec1c3cf93062143ec1' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'read_memorial_republication_v1' as controle, '8aceae263f1c7c06096d8b1cf77806b4' as attendu, v as constate, case when v = '8aceae263f1c7c06096d8b1cf77806b4' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_republication_v1' as controle, '89f14aab60dd3f045d3dd83df35ffe01' as attendu, v as constate, case when v = '89f14aab60dd3f045d3dd83df35ffe01' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_artistic_identity_v1' as controle, '6b4ecf9ee97798c372b52bc560d942c2' as attendu, v as constate, case when v = '6b4ecf9ee97798c372b52bc560d942c2' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_artistic_identity_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'begin_guest_draft_transfer_v3' as controle, '0a5278f8e92560c5a7edf8c8c8918964' as attendu, v as constate, case when v = '0a5278f8e92560c5a7edf8c8c8918964' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v3(uuid,text,bigint,text,text,text,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_publication_v5' as controle, '3295dc2be5a673ab2f8d29155d67b428' as attendu, v as constate, case when v = '3295dc2be5a673ab2f8d29155d67b428' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_publication_v5(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb,text)')), 'absente'))::text as v) t
union all
select 'droits' as bloc, 'read_public_memorial_v1 : service_role seul (anon, authenticated, service_role)' as controle, 'false|false|true' as attendu, v as constate, case when v = 'false|false|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_function_privilege('anon', 'public.read_public_memorial_v1(text)', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.read_public_memorial_v1(text)', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.read_public_memorial_v1(text)', 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'read_memorial_republication_v1 : service_role seul (anon, authenticated, service_role)' as controle, 'false|false|true' as attendu, v as constate, case when v = 'false|false|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_function_privilege('anon', 'public.read_memorial_republication_v1(uuid,uuid)', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.read_memorial_republication_v1(uuid,uuid)', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.read_memorial_republication_v1(uuid,uuid)', 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'commit_memorial_republication_v1 : service_role seul (anon, authenticated, service_role)' as controle, 'false|false|true' as attendu, v as constate, case when v = 'false|false|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_function_privilege('anon', 'public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)', 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'commit_memorial_artistic_identity_v1 : service_role seul (anon, authenticated, service_role)' as controle, 'false|false|true' as attendu, v as constate, case when v = 'false|false|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_function_privilege('anon', 'public.commit_memorial_artistic_identity_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text)', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.commit_memorial_artistic_identity_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text)', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.commit_memorial_artistic_identity_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text)', 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'begin_guest_draft_transfer_v3 : service_role seul (anon, authenticated, service_role)' as controle, 'false|false|true' as attendu, v as constate, case when v = 'false|false|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_function_privilege('anon', 'public.begin_guest_draft_transfer_v3(uuid,text,bigint,text,text,text,text)', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.begin_guest_draft_transfer_v3(uuid,text,bigint,text,text,text,text)', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.begin_guest_draft_transfer_v3(uuid,text,bigint,text,text,text,text)', 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'commit_memorial_publication_v5 : service_role seul (anon, authenticated, service_role)' as controle, 'false|false|true' as attendu, v as constate, case when v = 'false|false|true' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_function_privilege('anon', 'public.commit_memorial_publication_v5(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb,text)', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.commit_memorial_publication_v5(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb,text)', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.commit_memorial_publication_v5(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb,text)', 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'aucune écriture directe de memorials.artistic_universe (anon, authenticated, service_role)' as controle, 'false|false|false' as attendu, v as constate, case when v = 'false|false|false' then 'OK' else 'ECHEC' end as verdict
  from (select (select has_column_privilege('anon', 'public.memorials', 'artistic_universe', 'UPDATE') || '|' || has_column_privilege('authenticated', 'public.memorials', 'artistic_universe', 'UPDATE') || '|' || has_column_privilege('service_role', 'public.memorials', 'artistic_universe', 'UPDATE'))::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'mémoriaux par (skin_id, skin_variant, statut) : à comparer avant/après' as controle, 'informatif' as attendu, coalesce((select string_agg(k || '=' || n, ', ' order by k) from (select skin_id || '/' || skin_variant || '/' || status k, count(*) n from public.memorials group by 1) t), 'aucun') as constate, 'OK' as verdict;
