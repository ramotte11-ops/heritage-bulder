-- =====================================================================
-- HERITAGE HOMMAGE — S2 journal Premium (Chefs 10 et 14) — PRÉFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter AVANT les blocs 01 et 02 de supabase/installation/s2-sql-editor/,
-- sur le projet B uniquement (nudqzbdfnjzlnyffllgs). STOP absolu projet A.
-- Ne modifie RIEN. Comptes agrégés seulement, aucune donnée familiale lue en
-- clair. UN SEUL tableau ; verdicts OK, ECHEC ou INFO. Tout ECHEC = arrêt et
-- rapport au QG, aucune réparation directe en base.
-- Les lignes INFO sont à noter : le postflight les redemande à l'identique.
-- =====================================================================
-- Empreintes des corps : md5 de prosrc après normalisation des fins de ligne
-- (CRLF -> LF), comme pour 14-T2. Toute autre différence reste un ECHEC :
-- S2-B remplace ces trois fonctions et ces deux contraintes ; un corps de
-- production divergent serait écrasé sans être vu.

with c(bloc, controle, attendu, constate) as (values
  ('A. départ', 'migrations S2-B et S2-R1 non enregistrées', 'absente|absente',
   (select case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261221090000') then 'installee' else 'absente' end
      || '|' || case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261221120000') then 'installee' else 'absente' end)),
  ('A. départ', 'dernière version enregistrée et nombre de versions', '20261216090000|90',
   (select max(version) || '|' || count(*) from supabase_migrations.schema_migrations)),
  ('A. départ', 'fondations 14-T2 présentes (heritage_hh1.consumptions, premium_conversion_core_v1)', 'true|true',
   (to_regclass('heritage_hh1.consumptions') is not null)::text || '|'
   || (to_regprocedure('public.premium_conversion_core_v1(uuid,uuid,text,text,timestamptz)') is not null)::text),
  ('A. départ', 'objets S2 absents (colonne opération, déclencheur, moteur v2, rejeu, restitution, anomalie, lecture paginée)', 'false|false|false|false|false|false|false',
   exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'entitlements' and column_name = 'consumption_operation_id')::text || '|'
   || exists (select 1 from pg_trigger where tgname = 'entitlements_guard_journal_operation')::text || '|'
   || (to_regprocedure('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamptz,uuid)') is not null)::text || '|'
   || (to_regprocedure('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamptz,uuid)') is not null)::text || '|'
   || (to_regprocedure('public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)') is not null)::text || '|'
   || (to_regprocedure('public.open_premium_journal_anomaly_v1(text,text,uuid)') is not null)::text || '|'
   || (to_regprocedure('public.list_premium_access_events_v1(timestamptz,timestamptz,uuid,integer)') is not null)::text),
  ('B. corps remplacés', 'set_memorial_complete_term_v1 = corps courant du dépôt (md5 de prosrc, fins de ligne normalisées)', 'b01f5fe92a6aa7f688f06ab617d4f882',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.set_memorial_complete_term_v1()')), 'absente')),
  ('B. corps remplacés', 'commerce_payment_incompatibility_v1 = corps C1-B (md5 de prosrc, fins de ligne normalisées)', '2fecdada574cab0becdceb4fff40d571',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.commerce_payment_incompatibility_v1(uuid)')), 'absente')),
  ('B. corps remplacés', 'commerce_open_incident_v2 = corps courant du dépôt (md5 de prosrc, fins de ligne normalisées)', 'b497b0e9ee4fda817999ca9c5f0ebadd',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.commerce_open_incident_v2(text,text,text,uuid,uuid,text,uuid)')), 'absente')),
  ('B. corps remplacés', 'contrainte memorial_access_events_event_check = sept événements', 'CHECK ((event = ANY (ARRAY[''free.created''::text, ''free.window_opened''::text, ''free.anchored''::text, ''free.anchored_without_window''::text, ''free.first_published''::text, ''free.waiver_used''::text, ''access.upgraded''::text])))',
   coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'memorial_access_events_event_check' and conrelid = 'public.memorial_access_events'::regclass), 'absente')),
  ('B. corps remplacés', 'contrainte commerce_incidents_incident_type_check = seize types', 'CHECK ((incident_type = ANY (ARRAY[''deleted_memorial_payment''::text, ''duplicate_payment''::text, ''payment_mismatch''::text, ''unauthorized_discount''::text, ''no_payment_required''::text, ''upgrade_refused''::text, ''late_payment_correction''::text, ''session_conflict''::text, ''orphan_session''::text, ''creation_unresolved''::text, ''event_unprocessable''::text, ''dispute_opened''::text, ''refund_recorded''::text, ''financial_mismatch''::text, ''excess_payment''::text, ''financial_incompatibility''::text])))',
   coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'commerce_incidents_incident_type_check' and conrelid = 'public.commerce_incidents'::regclass), 'absente')),
  ('B. corps remplacés', 'contrainte anonyme heritage_hh1.consumptions (operation_id IS NOT NULL) = managed présente une fois', '1',
   (select count(*)::text from pg_constraint c where c.conrelid = 'heritage_hh1.consumptions'::regclass and c.contype = 'c'
      and pg_get_constraintdef(c.oid) = 'CHECK (((operation_id IS NOT NULL) = managed))')),
  ('C. données compatibles', 'consommations HH1 contraires à la nouvelle règle d''autorité', '0',
   (select count(*)::text from heritage_hh1.consumptions where (operation_id is not null) <> managed)),
  ('C. données compatibles', 'événements d''accès hors des sept valeurs', '0',
   (select count(*)::text from public.memorial_access_events where event not in ('free.created', 'free.window_opened', 'free.anchored',
      'free.anchored_without_window', 'free.first_published', 'free.waiver_used', 'access.upgraded'))),
  ('D. info', 'hommages complets | gratuits', 'information',
   (select count(*) filter (where access_level = 'complet') || '|' || count(*) filter (where access_level = 'avis') from public.memorials)),
  ('D. info', 'clés historiques disponibles | consommées', 'information',
   (select count(*) filter (where status = 'available') || '|' || count(*) filter (where status = 'redeemed') from public.entitlements)),
  ('D. info', 'consommations HH1 | attributions Premium (access.upgraded)', 'information',
   (select count(*) from heritage_hh1.consumptions) || '|' || (select count(*) from public.memorial_access_events where event = 'access.upgraded')),
  ('D. info', 'incidents commerce | hommages supprimés définitivement', 'information',
   (select count(*) from public.commerce_incidents) || '|' || (select count(*) from public.memorials where permanently_deleted_at is not null))
)
select bloc, controle, attendu, constate,
       case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
  from c
 order by bloc, controle;
