-- =====================================================================
-- HERITAGE HOMMAGE — S2 journal Premium (Chefs 10 et 14) — POSTFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter APRÈS les blocs 01 et 02 de supabase/installation/s2-sql-editor/,
-- sur le projet B uniquement (nudqzbdfnjzlnyffllgs). STOP absolu projet A.
-- Ne modifie RIEN. Comptes agrégés seulement. UN SEUL tableau ; verdicts OK,
-- ECHEC ou INFO. Tout ECHEC = arrêt et rapport au QG.
-- Les quatre lignes INFO doivent être IDENTIQUES à celles du préflight
-- (rien n'est réécrit ni consommé par l'installation).
-- Droits vérifiés par has_function_privilege (indépendant du propriétaire).
-- =====================================================================

with c(bloc, controle, attendu, constate) as (values
  ('A. historique', 'S2-B et S2-R1 enregistrées ; dernière version ; nombre', 'installee|installee|20261221120000|92',
   (select case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261221090000') then 'installee' else 'absente' end
      || '|' || case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261221120000') then 'installee' else 'absente' end
      || '|' || max(version) || '|' || count(*) from supabase_migrations.schema_migrations)),
  ('B. corps', 'set_memorial_complete_term_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', 'f059622d90b564d3a17c2c7ca375febe|false|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.set_memorial_complete_term_v1()')), 'absente')),
  ('C. droits', 'set_memorial_complete_term_v1 : exécution anon|authenticated|service_role (privée (aucun rôle d''API))', 'false|false|false',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.set_memorial_complete_term_v1()')), 'absente')),
  ('B. corps', 'commerce_payment_incompatibility_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '29d35b5312855a85603dad5e1eb9832b|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.commerce_payment_incompatibility_v1(uuid)')), 'absente')),
  ('C. droits', 'commerce_payment_incompatibility_v1 : exécution anon|authenticated|service_role (privée (aucun rôle d''API))', 'false|false|false',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.commerce_payment_incompatibility_v1(uuid)')), 'absente')),
  ('B. corps', 'commerce_open_incident_v2 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '42296632752f2001e2e80334cca2aa02|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.commerce_open_incident_v2(text,text,text,uuid,uuid,text,uuid)')), 'absente')),
  ('C. droits', 'commerce_open_incident_v2 : exécution anon|authenticated|service_role (privée (aucun rôle d''API))', 'false|false|false',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.commerce_open_incident_v2(text,text,text,uuid,uuid,text,uuid)')), 'absente')),
  ('B. corps', 'guard_entitlement_journal_operation_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '9ac5db0f0fc113af098e68ddcedd0c56|false|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.guard_entitlement_journal_operation_v1()')), 'absente')),
  ('C. droits', 'guard_entitlement_journal_operation_v1 : exécution anon|authenticated|service_role (privée (aucun rôle d''API))', 'false|false|false',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.guard_entitlement_journal_operation_v1()')), 'absente')),
  ('B. corps', 'redeem_entitlement_insert_v2 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '349163efc248605e2186dc7abecc1970|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.redeem_entitlement_insert_v2(uuid,uuid,text,text,text,uuid,timestamptz)')), 'absente')),
  ('C. droits', 'redeem_entitlement_insert_v2 : exécution anon|authenticated|service_role (privée (aucun rôle d''API))', 'false|false|false',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.redeem_entitlement_insert_v2(uuid,uuid,text,text,text,uuid,timestamptz)')), 'absente')),
  ('B. corps', 'consume_activation_key_v2 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '68602e4dfa5f33af3b8e1d0ce595d5f8|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamptz,uuid)')), 'absente')),
  ('C. droits', 'consume_activation_key_v2 : exécution anon|authenticated|service_role (service_role seul)', 'false|false|true',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamptz,uuid)')), 'absente')),
  ('B. corps', 'read_entitlement_journal_state_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', 'e69162de83523d3509d06fb147a0833a|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.read_entitlement_journal_state_v1(uuid)')), 'absente')),
  ('C. droits', 'read_entitlement_journal_state_v1 : exécution anon|authenticated|service_role (service_role seul)', 'false|false|true',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.read_entitlement_journal_state_v1(uuid)')), 'absente')),
  ('B. corps', 'read_premium_access_event_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', 'fd2db52f00b283ccd88a847a7e593697|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.read_premium_access_event_v1(text,text)')), 'absente')),
  ('C. droits', 'read_premium_access_event_v1 : exécution anon|authenticated|service_role (service_role seul)', 'false|false|true',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.read_premium_access_event_v1(text,text)')), 'absente')),
  ('B. corps', 'replay_premium_grant_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '601d06ceb540dbcb40588a6dc78888d0|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamptz,uuid)')), 'absente')),
  ('C. droits', 'replay_premium_grant_v1 : exécution anon|authenticated|service_role (service_role seul)', 'false|false|true',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamptz,uuid)')), 'absente')),
  ('B. corps', 'restore_premium_term_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '2ee3df70792c1e3563f78d3c09d9161b|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)')), 'absente')),
  ('C. droits', 'restore_premium_term_v1 : exécution anon|authenticated|service_role (service_role seul)', 'false|false|true',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)')), 'absente')),
  ('B. corps', 'open_premium_journal_anomaly_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', 'c208a3bd5335b9583f0b8bbf65ffaef9|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.open_premium_journal_anomaly_v1(text,text,uuid)')), 'absente')),
  ('C. droits', 'open_premium_journal_anomaly_v1 : exécution anon|authenticated|service_role (service_role seul)', 'false|false|true',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.open_premium_journal_anomaly_v1(text,text,uuid)')), 'absente')),
  ('B. corps', 'list_premium_access_events_v1 = corps S2 (md5, fins de ligne normalisées) ; security definer ; search_path vide', '660718216388d42e1a7c96824fa05816|true|search_path=""',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) || '|' || prosecdef::text || '|' || coalesce(array_to_string(proconfig, ','), '')
      from pg_proc where oid = to_regprocedure('public.list_premium_access_events_v1(timestamptz,timestamptz,uuid,integer)')), 'absente')),
  ('C. droits', 'list_premium_access_events_v1 : exécution anon|authenticated|service_role (service_role seul)', 'false|false|true',
   coalesce((select has_function_privilege('anon', p.oid, 'EXECUTE')::text || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE')::text
      || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE')::text from pg_proc p where p.oid = to_regprocedure('public.list_premium_access_events_v1(timestamptz,timestamptz,uuid,integer)')), 'absente')),
  ('D. contraintes', 'memorial_access_events_event_check (md5 de la définition)', '95aa0cc9f84c0e573911d3f24fb4b40e',
   coalesce((select md5(pg_get_constraintdef(oid)) from pg_constraint where conname = 'memorial_access_events_event_check' and conrelid = 'public.memorial_access_events'::regclass), 'absente')),
  ('D. contraintes', 'memorial_access_events_recovery_coherent (md5 de la définition)', '9479704638bc90640735c303aed337f5',
   coalesce((select md5(pg_get_constraintdef(oid)) from pg_constraint where conname = 'memorial_access_events_recovery_coherent' and conrelid = 'public.memorial_access_events'::regclass), 'absente')),
  ('D. contraintes', 'commerce_incidents_incident_type_check (md5 de la définition)', '4677e8db5dcb14507d46bb4562888f2b',
   coalesce((select md5(pg_get_constraintdef(oid)) from pg_constraint where conname = 'commerce_incidents_incident_type_check' and conrelid = 'public.commerce_incidents'::regclass), 'absente')),
  ('D. contraintes', 'entitlements_s2_operation_coherent (md5 de la définition)', '3de488697918d4d6f504dd567dc80438',
   coalesce((select md5(pg_get_constraintdef(oid)) from pg_constraint where conname = 'entitlements_s2_operation_coherent' and conrelid = 'public.entitlements'::regclass), 'absente')),
  ('D. contraintes', 'consumptions_s2_operation_coherent (md5 de la définition)', 'cd9c67f172e0571df378fc8c6580d7a2',
   coalesce((select md5(pg_get_constraintdef(oid)) from pg_constraint where conname = 'consumptions_s2_operation_coherent' and conrelid = 'heritage_hh1.consumptions'::regclass), 'absente')),
  ('D. contraintes', 'consumptions_s2_authority (md5 de la définition)', 'a5f7611eb45e88f45bfc21345f5a5156',
   coalesce((select md5(pg_get_constraintdef(oid)) from pg_constraint where conname = 'consumptions_s2_authority' and conrelid = 'heritage_hh1.consumptions'::regclass), 'absente')),
  ('D. contraintes', 'ancienne contrainte anonyme (operation_id IS NOT NULL) = managed retirée', '0',
   (select count(*)::text from pg_constraint c where c.conrelid = 'heritage_hh1.consumptions'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) = 'CHECK (((operation_id IS NOT NULL) = managed))')),
  ('D. contraintes', 'déclencheur entitlements_guard_journal_operation actif', 'O',
   coalesce((select tgenabled::text from pg_trigger where tgname = 'entitlements_guard_journal_operation' and tgrelid = 'public.entitlements'::regclass), 'absent')),
  ('D. contraintes', 'index memorial_access_events_premium_page_idx (md5 de la définition)', 'c875842e093c0a66d3d5ee71eba94ffe',
   coalesce((select md5(pg_get_indexdef(to_regclass('public.memorial_access_events_premium_page_idx')))), 'absent')),
  ('E. données inchangées', 'aucune consommation par le journal (opération enregistrée) avant mise en service', '0|0',
   (select count(*) from public.entitlements where consumption_operation_id is not null) || '|'
   || (select count(*) from heritage_hh1.consumptions where journal_operation is not null)),
  ('E. données inchangées', 'aucun événement restored_from_journal avant mise en service', '0',
   (select count(*)::text from public.memorial_access_events where event = 'restored_from_journal')),
  ('F. info', 'hommages complets | gratuits', 'information',
   (select count(*) filter (where access_level = 'complet') || '|' || count(*) filter (where access_level = 'avis') from public.memorials)),
  ('F. info', 'clés historiques disponibles | consommées', 'information',
   (select count(*) filter (where status = 'available') || '|' || count(*) filter (where status = 'redeemed') from public.entitlements)),
  ('F. info', 'consommations HH1 | attributions Premium (access.upgraded)', 'information',
   (select count(*) from heritage_hh1.consumptions) || '|' || (select count(*) from public.memorial_access_events where event = 'access.upgraded')),
  ('F. info', 'incidents commerce | hommages supprimés définitivement', 'information',
   (select count(*) from public.commerce_incidents) || '|' || (select count(*) from public.memorials where permanently_deleted_at is not null))
)
select bloc, controle, attendu, constate,
       case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
  from c
 order by bloc, controle;
