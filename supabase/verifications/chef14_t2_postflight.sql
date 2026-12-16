-- =====================================================================
-- HERITAGE HOMMAGE — 14-T2 (Chef 14) — POSTFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter APRÈS supabase/migrations/20261216090000_chef14_t2_premium_conversion.sql,
-- sur le projet B uniquement (nudqzbdfnjzlnyffllgs). STOP absolu projet A.
-- Ne modifie RIEN. Comptes agrégés seulement, aucune donnée familiale lue en
-- clair. UN SEUL tableau ; verdicts OK, ECHEC ou INFO. Tout ECHEC = arrêt et
-- rapport au QG, aucune réparation directe en base.
-- Les lignes INFO doivent être IDENTIQUES à celles du préflight (la
-- migration ne réécrit aucune donnée).
-- =====================================================================
-- Empreintes des corps : md5 de prosrc après normalisation des fins de ligne
-- (CRLF -> LF). Un corps installé depuis un poste Windows via le SQL Editor
-- est enregistré avec CRLF (cas constaté en production pour
-- upgrade_memorial_access_v1, M1-A) : même texte, même comportement. Toute
-- autre différence, même d'un caractère, reste un ECHEC.

with f(sig, md5_attendu, definer, service_role) as (values
  ('public.upgrade_memorial_access_v1(uuid,uuid,text,text)', '790e8449566b6d3fad9989f784966de0', true, true),
  ('public.lock_entitlement_memorial_for_deletion_v1(uuid)', '3127a36baa9e371b98390b20d20e76d2', true, true),
  ('public.preview_memorial_key_conversion_v1(uuid,uuid,uuid,text)', '53e76ca30b5358f2bf3316b735210e2d', true, true),
  ('public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)', 'a4525ca192f0918c7c30e16046b7dfbe', true, true),
  ('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)', '83c7781069ddde10699b74ab19dab53a', true, true),
  ('public.memorial_publicly_visible_v1(uuid,timestamptz)', '3e8c3239750874865ae72690b8d16ef9', true, false),
  ('public.premium_conversion_core_v1(uuid,uuid,text,text,timestamptz)', 'eced714f3a2de50f2c6345082f058ae3', true, false),
  ('public.premium_conversion_state_v1(uuid)', '8134462a49d814a3336cc9cc7c092faf', true, false),
  ('public.premium_key_conversion_check_v1(uuid,uuid,text,timestamptz)', '5113e3ad4a72a6b3f219fbfc508a4173', true, false),
  ('public.memorials_conversion_continuity_v1()', 'dafc06b29ea9e740572aa19ed212a686', true, false),
  ('heritage_hh1.reserve(uuid,uuid,uuid,text,jsonb,text,integer,text,timestamptz,text,integer)', 'c50bc920d1606e088a2bf91a49cfaee5', false, false),
  ('heritage_hh1.project(uuid,integer,text,boolean,timestamptz,timestamptz)', 'ede38ccb4fc4f43a3af8b6a1f8a06687', false, false),
  ('public.memorial_conversion_recoverable_v1(public.memorials,timestamptz)', 'b83f9bc8e21bd62b11cbaaa9c4cc9fd4', false, false),
  ('heritage_hh1.immutable_consumption()', '4b61f744439635b9d4e81a7554ed8846', false, false)
),
fp as (
  select f.*, p.oid, p.prosrc, p.prosecdef, p.proconfig, p.proacl
    from f left join pg_proc p on p.oid = to_regprocedure(f.sig)
),
c(bloc, controle, attendu, constate) as (
  select 'A. version', 'migration enregistrée, texte = fichier GitHub (SHA-256)',
         'ceca6293991eb2ce813c474c421acb13c59949dc5c3d81dea025bd9dd6a10338',
         coalesce((select encode(sha256(convert_to(statements[1], 'UTF8')), 'hex') from supabase_migrations.schema_migrations where version = '20261216090000'), 'absente')
  union all
  select 'A. version', 'dernière version enregistrée et nombre de versions', '20261216090000|90',
         (select max(version) || '|' || count(*) from supabase_migrations.schema_migrations)
  union all
  select 'B. corps', sig || ' (md5 de prosrc, fins de ligne normalisées)', md5_attendu, coalesce(md5(replace(prosrc, E'\r\n', E'\n')), 'absente') from fp
  union all
  select 'C. droits', sig || ' : SECURITY DEFINER, search_path vide', definer::text || '|true',
         coalesce(prosecdef::text || '|' || coalesce(proconfig = array['search_path=""'], false)::text, 'absente') from fp
  union all
  select 'C. droits', sig || ' : EXECUTE anon|authenticated|PUBLIC|service_role', 'false|false|0|' || service_role::text,
         case when oid is null then 'absente' else
           has_function_privilege('anon', oid, 'execute')::text || '|' || has_function_privilege('authenticated', oid, 'execute')::text
           || '|' || (select count(*) from aclexplode(coalesce(proacl, acldefault('f', 10::oid))) where grantee = 0)
           || '|' || has_function_privilege('service_role', oid, 'execute')::text end from fp
  union all
  select 'D. journal', 'heritage_hh1.consumptions : RLS active, aucun droit anon|authenticated|service_role', 'true|false|false|false',
         coalesce((select relrowsecurity::text from pg_class where oid = to_regclass('heritage_hh1.consumptions')), 'absente')
         || '|' || has_table_privilege('anon', 'heritage_hh1.consumptions', 'select,insert,update,delete')::text
         || '|' || has_table_privilege('authenticated', 'heritage_hh1.consumptions', 'select,insert,update,delete')::text
         || '|' || has_table_privilege('service_role', 'heritage_hh1.consumptions', 'select,insert,update,delete')::text
  union all
  select 'D. journal', 'heritage_hh1.consumptions : en ajout seul (déclencheur actif) et vide', 'O|0',
         coalesce((select tgenabled::text from pg_trigger where tgname = 'hh1_consumptions_append_only' and tgrelid = to_regclass('heritage_hh1.consumptions')), 'absent')
         || '|' || (select count(*) from heritage_hh1.consumptions)
  union all
  select 'D. journal', 'heritage_hh1.consumptions : issue converted|held, un seul converti par hommage', 'true|true',
         exists (select 1 from pg_constraint where conrelid = to_regclass('heritage_hh1.consumptions')
                   and pg_get_constraintdef(oid) like '%outcome = ANY (ARRAY[''converted''::text, ''held''::text])%')::text
         || '|' || coalesce((select (indisunique and pg_get_indexdef(indexrelid) like '%(memorial_id) WHERE (outcome = ''converted''::text)%')::text
                     from pg_index where indexrelid = to_regclass('heritage_hh1.hh1_consumptions_converted_memorial')), 'absent')
  union all
  select 'D. journal', 'contrainte heritage_hh1.rights.state', 'CHECK ((state = ANY (ARRAY[''available''::text, ''revoked''::text, ''redeemed''::text])))',
         coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'rights_state_check' and conrelid = to_regclass('heritage_hh1.rights')), 'absente')
  union all
  select 'D. journal', 'contrainte heritage_hh1.operations.kind (avec redeem)', 'CHECK ((kind = ANY (ARRAY[''issue''::text, ''replace''::text, ''invalidate''::text, ''revoke''::text, ''extend''::text, ''redeem''::text])))',
         coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'operations_kind_check' and conrelid = to_regclass('heritage_hh1.operations')), 'absente')
  union all
  select 'D. journal', 'index unique : une seule consommation en attente par hommage', 'true|true',
         coalesce((select indisunique::text || '|' || (pg_get_indexdef(indexrelid) like '%((parameters ->> ''memorialId''::text))%WHERE ((state = ''reserved''::text) AND (kind = ''redeem''::text))%')::text
                     from pg_index where indexrelid = to_regclass('heritage_hh1.hh1_pending_redeem_memorial')), 'absent')
  union all
  select 'E. continuité F1', 'colonne memorials.conversion_kept_private_at présente, vide, contrainte de cohérence', 'timestamp with time zone|0|true',
         coalesce((select format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'public.memorials'::regclass and attname = 'conversion_kept_private_at' and not attisdropped), 'absente')
         || '|' || (select count(*) from public.memorials where conversion_kept_private_at is not null)
         || '|' || exists (select 1 from pg_constraint where conname = 'memorials_conversion_kept_private_coherent' and conrelid = 'public.memorials'::regclass and convalidated)::text
  union all
  select 'E. continuité F1', 'déclencheur memorials_t2_conversion_continuity actif, avis -> complet seulement', 'O|true',
         coalesce((select tgenabled::text || '|' || (pg_get_triggerdef(oid) like '%BEFORE UPDATE OF access_level ON public.memorials FOR EACH ROW WHEN (((old.access_level = ''avis''::text) AND (new.access_level = ''complet''::text)))%')::text
                     from pg_trigger where tgname = 'memorials_t2_conversion_continuity'), 'absent')
  union all
  select 'F. inchangés', 'redeem_entitlement (chemin /activate) inchangé (md5)', 'c533f1d20545c62de5cdb751e5bd734a',
         coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.redeem_entitlement(uuid,uuid,text,text,text)')), 'absente')
  union all
  select 'F. inchangés', 'memorial_publication_entitled_v1 inchangé (md5)', '3d2100ef22222b06b79b49b68e22c8d7',
         coalesce((select md5(replace(prosrc, E'\r\n', E'\n')) from pg_proc where oid = to_regprocedure('public.memorial_publication_entitled_v1(public.memorials,timestamptz)')), 'absente')
  union all
  select 'F. inchangés', 'aucun droit HH1 consommé, aucune conversion par clé, aucune opération redeem', '0|0|0',
         (select count(*) from heritage_hh1.rights where state = 'redeemed') || '|' || (select count(*) from public.memorial_access_events where source = 'activation_key')
         || '|' || (select count(*) from heritage_hh1.operations where kind = 'redeem')
  union all
  select 'G. info (= préflight)', 'porte HH1 (émission T1) ouverte ?', 'information', coalesce((select enabled::text from heritage_hh1.gate), 'absente')
  union all
  select 'G. info (= préflight)', 'hommages complets | gratuits', 'information',
         (select count(*) filter (where access_level = 'complet') || '|' || count(*) filter (where access_level = 'avis') from public.memorials)
  union all
  select 'G. info (= préflight)', 'hommages retirés par la famille (voluntarily_withdrawn_at)', 'information',
         (select count(*)::text from public.memorials where voluntarily_withdrawn_at is not null)
  union all
  select 'G. info (= préflight)', 'gratuits publiés dont la visibilité publique est échue (resteraient privés si convertis : F1)', 'information',
         (select count(*)::text from public.memorials m where m.access_level = 'avis' and m.status = 'published'
            and m.voluntarily_withdrawn_at is null and not public.memorial_publication_entitled_v1(m, now()))
  union all
  select 'G. info (= préflight)', 'droits HH1 disponibles | clés historiques disponibles', 'information',
         (select count(*) from heritage_hh1.rights where state = 'available') || '|' || (select count(*) from public.entitlements where status = 'available')
)
select bloc, controle, attendu, constate,
       case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
  from c
 order by bloc, controle;
