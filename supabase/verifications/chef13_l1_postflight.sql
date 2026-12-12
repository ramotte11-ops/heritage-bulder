-- =====================================================================
-- HERITAGE HOMMAGE — 13-L1 (Chef 13) — POSTFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter APRÈS supabase/migrations/20261214090000_chef13_l1_epure_collection_foundation.sql.
-- Contrôle le schéma, l'amorçage historique (sur preuve), l'égalité des
-- définitions avec le fichier relu (md5 de prosrc mesuré sur banc), les
-- permissions effectives après C3, et la préservation de F-I-01 / F-I-02.
-- Ne modifie RIEN. Comptes agrégés seulement. UN SEUL tableau ; verdicts
-- OK ou ECHEC. Tout ECHEC = arrêt et rapport au QG, aucune réparation
-- directe en base.
-- =====================================================================

select 'A. schéma' as bloc, 'memorials_skin_id_check élargi à epure (élargissement seulement)' as controle, 'intemporel,musulman,juif,hindou,epure' as attendu,
       ((select pg_get_constraintdef(oid) from pg_constraint where conname='memorials_skin_id_check' and conrelid='public.memorials'::regclass))::text as constate,
       case when (select pg_get_constraintdef(oid) from pg_constraint where conname='memorials_skin_id_check' and conrelid='public.memorials'::regclass) = 'CHECK ((skin_id = ANY (ARRAY[''intemporel''::text, ''musulman''::text, ''juif''::text, ''hindou''::text, ''epure''::text])))' then 'OK' else 'ECHEC' end as verdict

union all

select 'A. schéma' as bloc, 'memorial_published_snapshots.skin_id présente, contrainte posée' as controle, 'présente|contrainte' as attendu,
       (case when exists (select 1 from pg_attribute where attrelid='public.memorial_published_snapshots'::regclass and attname='skin_id' and not attisdropped) then 'présente' else 'absente' end || '|' || case when exists (select 1 from pg_constraint where conname='memorial_published_snapshots_skin_id_check') then 'contrainte' else 'sans contrainte' end)::text as constate,
       case when exists (select 1 from pg_attribute where attrelid='public.memorial_published_snapshots'::regclass and attname='skin_id' and not attisdropped) and exists (select 1 from pg_constraint where conname='memorial_published_snapshots_skin_id_check') then 'OK' else 'ECHEC' end as verdict

union all

select 'A. schéma' as bloc, 'déclencheur d''amorçage memorial_snapshots_seed_skin actif' as controle, 'O' as attendu,
       (coalesce((select tgenabled::text from pg_trigger where tgname='memorial_snapshots_seed_skin' and tgrelid='public.memorial_published_snapshots'::regclass), 'absent'))::text as constate,
       case when (select tgenabled from pg_trigger where tgname='memorial_snapshots_seed_skin' and tgrelid='public.memorial_published_snapshots'::regclass) = 'O' then 'OK' else 'ECHEC' end as verdict

union all

select 'A. schéma' as bloc, 'gardes 11-D/10-B réactivées après l''amorçage' as controle, 'O|O' as attendu,
       ((select string_agg(tgenabled::text, '|' order by tgname) from pg_trigger where tgrelid='public.memorial_published_snapshots'::regclass and tgname in ('memorial_published_snapshots_guard_expired_complete','memorial_published_snapshots_require_verified_email')))::text as constate,
       case when (select bool_and(tgenabled = 'O') and count(*) = 2 from pg_trigger where tgrelid='public.memorial_published_snapshots'::regclass and tgname in ('memorial_published_snapshots_guard_expired_complete','memorial_published_snapshots_require_verified_email')) then 'OK' else 'ECHEC' end as verdict

union all

select 'B. amorçage historique' as bloc, 'instantanés d''hommages non supprimés : collection = valeur constatée du mémorial' as controle, '0 écart' as attendu,
       ((select count(*) from public.memorial_published_snapshots s join public.memorials m on m.id = s.memorial_id where m.permanently_deleted_at is null and s.skin_id is distinct from m.skin_id) || ' écart')::text as constate,
       case when not exists (select 1 from public.memorial_published_snapshots s join public.memorials m on m.id = s.memorial_id where m.permanently_deleted_at is null and s.skin_id is distinct from m.skin_id) then 'OK' else 'ECHEC' end as verdict

union all

select 'B. amorçage historique' as bloc, 'aucune collection attribuée sans preuve aux hommages supprimés' as controle, '0' as attendu,
       ((select count(*) from public.memorial_published_snapshots s join public.memorials m on m.id = s.memorial_id where m.permanently_deleted_at is not null and s.skin_id is not null))::text as constate,
       case when not exists (select 1 from public.memorial_published_snapshots s join public.memorials m on m.id = s.memorial_id where m.permanently_deleted_at is not null and s.skin_id is not null) then 'OK' else 'ECHEC' end as verdict

union all

select 'B. amorçage historique' as bloc, 'aucun mémorial ni instantané Épure créé par la migration' as controle, '0|0' as attendu,
       ((select count(*) from public.memorials where skin_id = 'epure') || '|' || (select count(*) from public.memorial_published_snapshots where skin_id = 'epure'))::text as constate,
       case when not exists (select 1 from public.memorials where skin_id = 'epure') and not exists (select 1 from public.memorial_published_snapshots where skin_id = 'epure') then 'OK' else 'ECHEC' end as verdict

union all

select 'B. amorçage historique (informatif)' as bloc, 'mémoriaux par (skin_id, skin_variant, statut) — identique au préflight' as controle, 'informatif' as attendu,
       (coalesce((select string_agg(k || '=' || n, ', ' order by k) from (select skin_id || '/' || skin_variant || '/' || status k, count(*) n from public.memorials group by 1) t), 'aucun'))::text as constate,
       case when true then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition create_free_memorial_v1' as controle, '826fddf49de1a115fd0e4159d5351893' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.create_free_memorial_v1(uuid,text,text)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.create_free_memorial_v1(uuid,text,text)')), 'absente') = '826fddf49de1a115fd0e4159d5351893' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition begin_guest_draft_transfer_v1' as controle, '445262a44d70a632d66acf39de82ca41' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)')), 'absente') = '445262a44d70a632d66acf39de82ca41' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition begin_guest_draft_transfer_v2' as controle, 'ab9b9691e2a59d38b777f67d742af6b2' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)')), 'absente') = 'ab9b9691e2a59d38b777f67d742af6b2' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition record_symbolic_offering_v1' as controle, '36059c0aa857e8f863fa01a15bcad596' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')), 'absente') = '36059c0aa857e8f863fa01a15bcad596' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition set_memorial_withdrawal_v1' as controle, 'ce754537359a57dd91eb484247c044f1' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)')), 'absente') = 'ce754537359a57dd91eb484247c044f1' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition commit_memorial_configuration_edit_v1' as controle, '41ae224f513583f6b7f35ffed00a3f29' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])')), 'absente') = '41ae224f513583f6b7f35ffed00a3f29' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition read_public_memorial_v1' as controle, 'a91cfffdaed954015a735f0dfd9c1846' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')), 'absente') = 'a91cfffdaed954015a735f0dfd9c1846' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition read_memorial_republication_v1' as controle, 'e5bf1e62ad71c2a0469bd50a7ee1ba0c' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')), 'absente') = 'e5bf1e62ad71c2a0469bd50a7ee1ba0c' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition commit_memorial_republication_v1' as controle, '50074a39844a3c0577535198f2a67287' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')), 'absente') = '50074a39844a3c0577535198f2a67287' then 'OK' else 'ECHEC' end as verdict

union all

select 'C. définitions L1 (fichier relu)' as bloc, 'définition seed_published_skin_v1' as controle, 'e461940df5c68889a8aab19414890b01' as attendu,
       (coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.seed_published_skin_v1()')), 'absente'))::text as constate,
       case when coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.seed_published_skin_v1()')), 'absente') = 'e461940df5c68889a8aab19414890b01' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'create_free_memorial_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.create_free_memorial_v1(uuid,text,text)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.create_free_memorial_v1(uuid,text,text)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'begin_guest_draft_transfer_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'begin_guest_draft_transfer_v2 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'record_symbolic_offering_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'set_memorial_withdrawal_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'commit_memorial_configuration_edit_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'read_public_memorial_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'read_memorial_republication_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'commit_memorial_republication_v1 : service_role seul, sans option d''octroi' as controle, '{postgres=X/postgres,service_role=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')) = '{postgres=X/postgres,service_role=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'seed_published_skin_v1 : aucun EXECUTE (déclencheur seulement)' as controle, '{postgres=X/postgres}' as attendu,
       (coalesce((select proacl::text from pg_proc where oid = to_regprocedure('public.seed_published_skin_v1()')), 'NULL'))::text as constate,
       case when (select proacl::text from pg_proc where oid = to_regprocedure('public.seed_published_skin_v1()')) = '{postgres=X/postgres}' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'F-I-01 préservé : EXECUTE service_role sur finish_memorial_deletion_purge_v1' as controle, 't' as attendu,
       (has_function_privilege('service_role', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE'))::text as constate,
       case when has_function_privilege('service_role', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE') then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'F-I-01 : aucun EXECUTE client' as controle, 'f|f' as attendu,
       (has_function_privilege('anon', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE')::text || '|' || has_function_privilege('authenticated', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE')::text)::text as constate,
       case when not has_function_privilege('anon', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)', 'EXECUTE') then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'F-I-02 préservé : EXECUTE service_role sur reserve_scheduled_media_cleanup_v1' as controle, 't' as attendu,
       (has_function_privilege('service_role', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE'))::text as constate,
       case when has_function_privilege('service_role', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE') then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'F-I-02 : aucun EXECUTE client' as controle, 'f|f' as attendu,
       (has_function_privilege('anon', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE')::text || '|' || has_function_privilege('authenticated', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE')::text)::text as constate,
       case when not has_function_privilege('anon', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE') and not has_function_privilege('authenticated', 'public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE') then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'déclencheur C3 présent et actif' as controle, 'O' as attendu,
       (coalesce((select evtenabled::text from pg_event_trigger where evtname='heritage_c3_close_public_function_acl'), 'absent'))::text as constate,
       case when (select evtenabled from pg_event_trigger where evtname='heritage_c3_close_public_function_acl') = 'O' then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'aucun droit client sur memorials.skin_id ni sur les instantanés' as controle, 'f|f|f|f' as attendu,
       (has_column_privilege('anon','public.memorials','skin_id','UPDATE')::text || '|' || has_column_privilege('authenticated','public.memorials','skin_id','UPDATE')::text || '|' || has_table_privilege('anon','public.memorial_published_snapshots','SELECT')::text || '|' || has_table_privilege('authenticated','public.memorial_published_snapshots','SELECT')::text)::text as constate,
       case when not has_column_privilege('anon','public.memorials','skin_id','UPDATE') and not has_column_privilege('authenticated','public.memorials','skin_id','UPDATE') and not has_table_privilege('anon','public.memorial_published_snapshots','SELECT') and not has_table_privilege('authenticated','public.memorial_published_snapshots','SELECT') then 'OK' else 'ECHEC' end as verdict

union all

select 'D. permissions' as bloc, 'SECURITY DEFINER et search_path vide conservés sur les fonctions L1' as controle, '10' as attendu,
       ((select count(*) from pg_proc where oid = any(array[to_regprocedure('public.create_free_memorial_v1(uuid,text,text)'),to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)'),to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)'),to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)'),to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)'),to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])'),to_regprocedure('public.read_public_memorial_v1(text)'),to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)'),to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)'),to_regprocedure('public.seed_published_skin_v1()')]::oid[]) and prosecdef and proconfig = array['search_path=""']))::text as constate,
       case when (select count(*) from pg_proc where oid = any(array[to_regprocedure('public.create_free_memorial_v1(uuid,text,text)'),to_regprocedure('public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)'),to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)'),to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)'),to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)'),to_regprocedure('public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])'),to_regprocedure('public.read_public_memorial_v1(text)'),to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)'),to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)'),to_regprocedure('public.seed_published_skin_v1()')]::oid[]) and prosecdef and proconfig = array['search_path=""']) = 10 then 'OK' else 'ECHEC' end as verdict;
