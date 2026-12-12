-- =====================================================================
-- HERITAGE HOMMAGE — 13-L1 (Chef 13) — PRÉFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter AVANT supabase/migrations/20261214090000_chef13_l1_epure_collection_foundation.sql.
-- Vérifie que la base est exactement dans l'état du SHA de départ
-- 0de6312c3e1d32bc1678195d02ef6e29424249bd (85 migrations) que la migration
-- attend, et que l'amorçage de memorial_published_snapshots.skin_id depuis
-- memorials.skin_id repose sur une preuve (valeur jamais modifiable après
-- création). Ne modifie RIEN. Ne lit aucune donnée personnelle (comptes
-- agrégés seulement). UN SEUL tableau ; verdicts OK ou ECHEC.
-- Tout ECHEC = ne pas migrer (directive SYNC-01 : arrêt et rapport au QG).
--
-- Empreintes C : md5(pg_proc.prosrc), mesurées sur banc PostgreSQL jetable
-- à l'état des 85 migrations ; elles égalent le texte des migrations
-- sources (indépendant de la version du serveur).
-- =====================================================================

select 'A. référentiel' as bloc, 'historique des migrations (Supabase) : 85, dernière 20261213090000' as controle, '85|20261213090000' as attendu,
       (case when to_regclass('supabase_migrations.schema_migrations') is null then 'non vérifiable ici (hors Supabase)' else (xpath('/row/v/text()', query_to_xml('select count(*)::text || ''|'' || max(version) as v from supabase_migrations.schema_migrations', false, false, '')))[1]::text end)::text as constate,
       case when to_regclass('supabase_migrations.schema_migrations') is null or (xpath('/row/v/text()', query_to_xml('select count(*)::text || ''|'' || max(version) as v from supabase_migrations.schema_migrations', false, false, '')))[1]::text = '85|20261213090000' then 'OK' else 'ECHEC' end as verdict

union all

select 'B. schéma' as bloc, 'memorials_skin_id_check : quatre skins, sans epure' as controle, 'intemporel,musulman,juif,hindou' as attendu,
       ((select pg_get_constraintdef(oid) from pg_constraint where conname='memorials_skin_id_check' and conrelid='public.memorials'::regclass))::text as constate,
       case when (select pg_get_constraintdef(oid) from pg_constraint where conname='memorials_skin_id_check' and conrelid='public.memorials'::regclass) = 'CHECK ((skin_id = ANY (ARRAY[''intemporel''::text, ''musulman''::text, ''juif''::text, ''hindou''::text])))' then 'OK' else 'ECHEC' end as verdict

union all

select 'B. schéma' as bloc, 'colonne memorial_published_snapshots.skin_id encore absente' as controle, 'absente' as attendu,
       (case when exists (select 1 from pg_attribute where attrelid='public.memorial_published_snapshots'::regclass and attname='skin_id' and not attisdropped) then 'présente' else 'absente' end)::text as constate,
       case when not exists (select 1 from pg_attribute where attrelid='public.memorial_published_snapshots'::regclass and attname='skin_id' and not attisdropped) then 'OK' else 'ECHEC' end as verdict

union all

select 'B. schéma' as bloc, 'begin_guest_draft_transfer_v2 et seed_published_skin_v1 encore absentes' as controle, 'absentes' as attendu,
       (coalesce(to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)')::text, 'absente') || '|' || coalesce(to_regprocedure('public.seed_published_skin_v1()')::text, 'absente'))::text as constate,
       case when to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)') is null and to_regprocedure('public.seed_published_skin_v1()') is null then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition create_free_memorial_v1' as controle, 'd2ab40fdf34f340cd25ab14109a98479' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.create_free_memorial_v1(uuid,text,text)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.create_free_memorial_v1(uuid,text,text)')), 'absente') = 'd2ab40fdf34f340cd25ab14109a98479' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition begin_guest_draft_transfer_v1' as controle, '445262a44d70a632d66acf39de82ca41' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)')), 'absente') = '445262a44d70a632d66acf39de82ca41' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition record_symbolic_offering_v1' as controle, 'e355f515d0bdf84d51e0be4e9d9483b6' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')), 'absente') = 'e355f515d0bdf84d51e0be4e9d9483b6' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition set_memorial_withdrawal_v1' as controle, '8dfd48ceccf1491c8cdcd1920ab78571' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)')), 'absente') = '8dfd48ceccf1491c8cdcd1920ab78571' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition commit_memorial_configuration_edit_v1' as controle, '202f715d1ce60f8796559ecee8b11c72' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])')), 'absente') = '202f715d1ce60f8796559ecee8b11c72' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition read_public_memorial_v1' as controle, 'b1ae3077ea5f25db6a42dde5d02b1a3b' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')), 'absente') = 'b1ae3077ea5f25db6a42dde5d02b1a3b' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition read_memorial_republication_v1' as controle, '5121913a0051748ef9df1ca344159104' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')), 'absente') = '5121913a0051748ef9df1ca344159104' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions sources (SHA 0de6312c)' as bloc, 'définition commit_memorial_republication_v1' as controle, '7b5b3cbc3abe311e77f100b38c95f736' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')), 'absente') = '7b5b3cbc3abe311e77f100b38c95f736' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. sécurité' as bloc, 'F-I-01 : EXECUTE service_role conservé sur finish_memorial_deletion_purge_v1' as controle, 't' as attendu,
       (has_function_privilege('service_role', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE'))::text as constate,
       case when has_function_privilege('service_role', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE') then 'OK' else 'ECHEC' end as verdict

union all

select 'D. sécurité' as bloc, 'F-I-02 : EXECUTE service_role conservé sur reserve_scheduled_media_cleanup_v1' as controle, 't' as attendu,
       (has_function_privilege('service_role', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE'))::text as constate,
       case when has_function_privilege('service_role', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE') then 'OK' else 'ECHEC' end as verdict

union all

select 'D. sécurité' as bloc, 'déclencheur C3 présent et actif' as controle, 'O' as attendu,
       (coalesce((select evtenabled::text from pg_event_trigger where evtname='heritage_c3_close_public_function_acl'), 'absent'))::text as constate,
       case when (select evtenabled from pg_event_trigger where evtname='heritage_c3_close_public_function_acl') = 'O' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. sécurité' as bloc, 'aucun droit client d''écriture sur memorials.skin_id' as controle, 'f|f|f' as attendu,
       (has_column_privilege('anon','public.memorials','skin_id','UPDATE')::text || '|' || has_column_privilege('authenticated','public.memorials','skin_id','UPDATE')::text || '|' || has_column_privilege('service_role','public.memorials','skin_id','UPDATE')::text)::text as constate,
       case when not has_column_privilege('anon','public.memorials','skin_id','UPDATE') and not has_column_privilege('authenticated','public.memorials','skin_id','UPDATE') and not has_column_privilege('service_role','public.memorials','skin_id','UPDATE') then 'OK' else 'ECHEC' end as verdict

union all

select 'E. données (amorçage sur preuve)' as bloc, 'aucune fonction publique n''a jamais modifié memorials.skin_id après création' as controle, '0' as attendu,
       ((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc ~* 'update\s+(public\.)?memorials\s+set[^;]*\mskin_id\s*='))::text as constate,
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc ~* 'update\s+(public\.)?memorials\s+set[^;]*\mskin_id\s*=') = 0 then 'OK' else 'ECHEC' end as verdict

union all

select 'E. données (amorçage sur preuve)' as bloc, 'aucun événement d''audit configuration.skin' as controle, '0' as attendu,
       ((select count(*) from public.memorial_edit_audit_events where operation = 'configuration.skin'))::text as constate,
       case when (select count(*) from public.memorial_edit_audit_events where operation = 'configuration.skin') = 0 then 'OK' else 'ECHEC' end as verdict

union all

select 'E. données (amorçage sur preuve)' as bloc, 'toutes les collections enregistrées appartiennent aux quatre skins' as controle, '0 hors liste' as attendu,
       ((select count(*) from public.memorials where skin_id not in ('intemporel','musulman','juif','hindou')) || ' hors liste')::text as constate,
       case when not exists (select 1 from public.memorials where skin_id not in ('intemporel','musulman','juif','hindou')) then 'OK' else 'ECHEC' end as verdict

union all

select 'E. données (inventaire, informatif)' as bloc, 'instantanés publiés par collection constatée (mémorial non supprimé) / supprimés' as controle, 'informatif' as attendu,
       (coalesce((select string_agg(k || '=' || n, ', ' order by k) from (select coalesce(case when m.permanently_deleted_at is null then m.skin_id || '/' || m.skin_variant end, 'supprimé') k, count(*) n from public.memorial_published_snapshots s join public.memorials m on m.id = s.memorial_id group by 1) t), 'aucun'))::text as constate,
       case when true then 'OK' else 'ECHEC' end as verdict

union all

select 'E. données (inventaire, informatif)' as bloc, 'mémoriaux par (skin_id, skin_variant, statut) — à comparer au postflight' as controle, 'informatif' as attendu,
       (coalesce((select string_agg(k || '=' || n, ', ' order by k) from (select skin_id || '/' || skin_variant || '/' || status k, count(*) n from public.memorials group by 1) t), 'aucun'))::text as constate,
       case when true then 'OK' else 'ECHEC' end as verdict;
