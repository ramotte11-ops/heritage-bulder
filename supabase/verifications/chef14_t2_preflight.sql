-- =====================================================================
-- HERITAGE HOMMAGE — 14-T2 (Chef 14) — PRÉFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter AVANT supabase/migrations/20261216090000_chef14_t2_premium_conversion.sql,
-- sur le projet B uniquement (nudqzbdfnjzlnyffllgs). STOP absolu projet A.
-- Ne modifie RIEN. Comptes agrégés seulement, aucune donnée familiale lue en
-- clair. UN SEUL tableau ; verdicts OK, ECHEC ou INFO. Tout ECHEC = arrêt et
-- rapport au QG, aucune réparation directe en base.
-- Les lignes INFO sont à noter : le postflight les redemande à l'identique.
-- =====================================================================
-- Empreintes des corps : md5 de prosrc après normalisation des fins de ligne
-- (CRLF -> LF). Un corps installé depuis un poste Windows via le SQL Editor
-- est enregistré avec CRLF (cas constaté en production pour
-- upgrade_memorial_access_v1, M1-A) : même texte, même comportement. Toute
-- autre différence, même d'un caractère, reste un ECHEC.

with c(bloc, controle, attendu, constate) as (values
  ('A. départ', 'migration 14-T2 non enregistrée', 'absente',
   (select case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261216090000') then 'installee' else 'absente' end)),
  ('A. départ', 'dernière version enregistrée et nombre de versions', '20261215090000|89',
   (select max(version) || '|' || count(*) from supabase_migrations.schema_migrations)),
  ('A. départ', 'fondations T1 présentes (heritage_hh1.rights, gate, operations)', 'true|true|true',
   (to_regclass('heritage_hh1.rights') is not null)::text || '|' || (to_regclass('heritage_hh1.gate') is not null)::text || '|' || (to_regclass('heritage_hh1.operations') is not null)::text),
  ('A. départ', 'objets 14-T2 absents (journal, moteur, déclencheur, conversion par clé, colonne F1, index redeem)', 'false|false|false|false|false|false',
   (to_regclass('heritage_hh1.consumptions') is not null)::text || '|'
   || (to_regprocedure('public.premium_conversion_core_v1(uuid,uuid,text,text,timestamptz)') is not null)::text || '|'
   || exists (select 1 from pg_trigger where tgname = 'memorials_t2_conversion_continuity')::text || '|'
   || (to_regprocedure('public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)') is not null)::text || '|'
   || exists (select 1 from pg_attribute where attrelid = 'public.memorials'::regclass and attname = 'conversion_kept_private_at' and not attisdropped)::text || '|'
   || (to_regclass('heritage_hh1.hh1_pending_redeem_memorial') is not null)::text),
  ('B. corps remplacés', 'upgrade_memorial_access_v1 = corps M1-A (md5 de prosrc, fins de ligne normalisées)', 'b303cabbc7157b86303bf5112ddc941b',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.upgrade_memorial_access_v1(uuid,uuid,text,text)')), 'absente')),
  ('B. corps remplacés', 'lock_entitlement_memorial_for_deletion_v1 = corps 11-C (md5 de prosrc, fins de ligne normalisées)', '77e26534a78acc398b0d88d98efbd16e',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.lock_entitlement_memorial_for_deletion_v1(uuid)')), 'absente')),
  ('B. corps remplacés', 'heritage_hh1.reserve = corps T1 (md5 de prosrc, fins de ligne normalisées)', 'c1d70fa5fde95d27b86876ee73d28fd5',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where pronamespace = 'heritage_hh1'::regnamespace and proname = 'reserve'), 'absente')),
  ('B. corps remplacés', 'heritage_hh1.project = corps T1 (md5 de prosrc, fins de ligne normalisées)', '1eaeadcba1bb9fd04918449d00b83bbe',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('heritage_hh1.project(uuid,integer,text,boolean,timestamptz,timestamptz)')), 'absente')),
  ('B. corps remplacés', 'memorial_publicly_visible_v1 = corps 11-C (md5 de prosrc, fins de ligne normalisées)', '6aa97f44235af8eff58326cff4a0e3d1',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.memorial_publicly_visible_v1(uuid,timestamptz)')), 'absente')),
  ('B. corps remplacés', 'set_memorial_withdrawal_v1 = corps 13-L1 (md5 de prosrc, fins de ligne normalisées)', 'ce754537359a57dd91eb484247c044f1',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)')), 'absente')),
  ('B. corps remplacés', 'contrainte heritage_hh1.operations.kind = T1', 'CHECK ((kind = ANY (ARRAY[''issue''::text, ''replace''::text, ''invalidate''::text, ''revoke''::text, ''extend''::text])))',
   coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'operations_kind_check' and conrelid = to_regclass('heritage_hh1.operations')), 'absente')),
  ('B. corps remplacés', 'contrainte heritage_hh1.rights.state = T1', 'CHECK ((state = ANY (ARRAY[''available''::text, ''revoked''::text])))',
   coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'rights_state_check' and conrelid = to_regclass('heritage_hh1.rights')), 'absente')),
  ('C. dépendances inchangées', 'redeem_entitlement (chemin /activate) = corps 11-C (md5)', 'c533f1d20545c62de5cdb751e5bd734a',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.redeem_entitlement(uuid,uuid,text,text,text)')), 'absente')),
  ('C. dépendances inchangées', 'memorial_publication_entitled_v1 (règle F1) = corps courant (md5)', '3d2100ef22222b06b79b49b68e22c8d7',
   coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.memorial_publication_entitled_v1(public.memorials,timestamptz)')), 'absente')),
  ('C. dépendances inchangées', 'aucune opération HH1 en attente (reserved)', '0',
   (select count(*)::text from heritage_hh1.operations where state = 'reserved')),
  ('C. dépendances inchangées', 'aucun droit HH1 hors available|revoked', '0',
   (select count(*)::text from heritage_hh1.rights where state not in ('available', 'revoked'))),
  ('D. info', 'porte HH1 (émission T1) ouverte ?', 'information',
   coalesce((select enabled::text from heritage_hh1.gate), 'absente')),
  ('D. info', 'hommages complets | gratuits', 'information',
   (select count(*) filter (where access_level = 'complet') || '|' || count(*) filter (where access_level = 'avis') from public.memorials)),
  ('D. info', 'hommages retirés par la famille (voluntarily_withdrawn_at)', 'information',
   (select count(*)::text from public.memorials where voluntarily_withdrawn_at is not null)),
  ('D. info', 'gratuits publiés dont la visibilité publique est échue (resteraient privés si convertis : F1)', 'information',
   (select count(*)::text from public.memorials m where m.access_level = 'avis' and m.status = 'published'
      and m.voluntarily_withdrawn_at is null and not public.memorial_publication_entitled_v1(m, now()))),
  ('D. info', 'droits HH1 disponibles | clés historiques disponibles', 'information',
   (select count(*) from heritage_hh1.rights where state = 'available') || '|' || (select count(*) from public.entitlements where status = 'available'))
)
select bloc, controle, attendu, constate,
       case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
  from c
 order by bloc, controle;
