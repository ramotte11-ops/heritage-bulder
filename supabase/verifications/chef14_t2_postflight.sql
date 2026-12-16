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

with f(sig, md5_attendu, definer, service_role) as (values
  ('public.upgrade_memorial_access_v1(uuid,uuid,text,text)', '790e8449566b6d3fad9989f784966de0', true, true),
  ('public.lock_entitlement_memorial_for_deletion_v1(uuid)', '3127a36baa9e371b98390b20d20e76d2', true, true),
  ('public.preview_memorial_key_conversion_v1(uuid,uuid,uuid,text)', '8b95a7df760281c1dfba37c71ce5960d', true, true),
  ('public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)', '8037860f1fa39a9c43484340f8c4551c', true, true),
  ('public.premium_conversion_core_v1(uuid,uuid,text,text)', '2542e2f300360d5834984f2cbef94d57', true, false),
  ('public.premium_conversion_state_v1(uuid)', '48db44eea4f7c59ee04d6b0ba8497ef1', true, false),
  ('public.premium_key_conversion_check_v1(uuid,uuid,text,timestamptz)', 'c5eed819a7e73ed98ebbbe59cd68bcc6', true, false),
  ('public.memorials_conversion_continuity_v1()', '13f9faa32c89e1813066c4ef1629cfd4', true, false),
  ('public.memorial_conversion_recoverable_v1(public.memorials,timestamptz)', 'b83f9bc8e21bd62b11cbaaa9c4cc9fd4', false, false),
  ('heritage_hh1.immutable_consumption()', '4b61f744439635b9d4e81a7554ed8846', false, false)
),
fp as (
  select f.*, p.oid, p.prosrc, p.prosecdef, p.proconfig, p.proacl
    from f left join pg_proc p on p.oid = to_regprocedure(f.sig)
),
c(bloc, controle, attendu, constate) as (
  select 'A. version', 'migration enregistrée, texte = fichier GitHub (SHA-256)',
         'cc78a206d4154fc875f683cd7257a2a7072e3d00619f441436ab154123a91a10',
         coalesce((select encode(sha256(convert_to(statements[1], 'UTF8')), 'hex') from supabase_migrations.schema_migrations where version = '20261216090000'), 'absente')
  union all
  select 'A. version', 'dernière version enregistrée et nombre de versions', '20261216090000|90',
         (select max(version) || '|' || count(*) from supabase_migrations.schema_migrations)
  union all
  select 'B. corps', sig || ' (md5 de prosrc)', md5_attendu, coalesce(md5(prosrc), 'absente') from fp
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
  select 'D. journal', 'contrainte heritage_hh1.rights.state', 'CHECK ((state = ANY (ARRAY[''available''::text, ''revoked''::text, ''redeemed''::text])))',
         coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'rights_state_check' and conrelid = to_regclass('heritage_hh1.rights')), 'absente')
  union all
  select 'E. continuité F1', 'déclencheur memorials_t2_conversion_continuity actif, avis -> complet seulement', 'O|true',
         coalesce((select tgenabled::text || '|' || (pg_get_triggerdef(oid) like '%BEFORE UPDATE OF access_level ON public.memorials FOR EACH ROW WHEN (((old.access_level = ''avis''::text) AND (new.access_level = ''complet''::text)))%')::text
                     from pg_trigger where tgname = 'memorials_t2_conversion_continuity'), 'absent')
  union all
  select 'F. inchangés', 'redeem_entitlement (chemin /activate) inchangé (md5)', 'c533f1d20545c62de5cdb751e5bd734a',
         coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.redeem_entitlement(uuid,uuid,text,text,text)')), 'absente')
  union all
  select 'F. inchangés', 'memorial_publication_entitled_v1 inchangé (md5)', '3d2100ef22222b06b79b49b68e22c8d7',
         coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.memorial_publication_entitled_v1(public.memorials,timestamptz)')), 'absente')
  union all
  select 'F. inchangés', 'aucun droit HH1 consommé, aucune conversion par clé', '0|0',
         (select count(*) from heritage_hh1.rights where state = 'redeemed') || '|' || (select count(*) from public.memorial_access_events where source = 'activation_key')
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
