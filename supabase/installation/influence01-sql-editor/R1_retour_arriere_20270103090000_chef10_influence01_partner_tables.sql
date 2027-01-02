-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 1/2 — 20270103090000_chef10_influence01_partner_tables
-- =====================================================================
-- Source : supabase/rollbacks/20270103090000_chef10_influence01_partner_tables.down.sql
-- SHA-256 du fichier : 235c771cb43d6d6c169719eaecb92413b562bb451dd3ea8b9f008996da9c4450
-- Uniquement sur décision du QG. Ordre inverse : 2, 1.
--
-- Le script du dépôt REFUSE lui-même dès qu'une vente ou un versement
-- partenaire existe (historique comptable) : rien n'est modifié.
--
-- Cible UNIQUE : nudqzbdfnjzlnyffllgs (HERITAGE HOMMAGE - PRODUCTION).
-- INTERDIT : pbgzyyqdbdrhgnkzmxyn (projet historique « heritage hommage »).
-- AVANT de coller : l'adresse du navigateur doit contenir
--   supabase.com/dashboard/project/nudqzbdfnjzlnyffllgs/ . La référence prévaut sur le nom.
-- Coller TOUT le fichier dans une requête vide du SQL Editor, sans rien
-- sélectionner, puis « Run ». Une fenêtre peut avertir d'opérations
-- destructives (drop, revoke) : c'est attendu pour ce fichier.
-- Fichier généré par scripts/db/build-sql-editor-installation.py :
-- NE PAS MODIFIER À LA MAIN.
-- =====================================================================

do $heritage_rollback$
declare
  c_version  constant text := '20270103090000';
  c_count    constant integer := 109;
  c_sha256   constant text := '235c771cb43d6d6c169719eaecb92413b562bb451dd3ea8b9f008996da9c4450';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20270103090000_chef10_influence01_partner_tables.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gUmV0b3VyIGFycmnDqHJlIElORkxVRU5DRS0wMSAodGFibGVzKS4gUmVmdXPDqSBkw6hzIHF1
J3VuZSB2ZW50ZSBvdSB1bgotLSB2ZXJzZW1lbnQgZXhpc3RlIDogY2V0IGhpc3RvcmlxdWUgZXN0
IGNvbXB0YWJsZSwgaWwgcydleHBvcnRlIGV0IHNlCi0tIGNvbnNlcnZlLCBpbCBuZSBzZSBzdXBw
cmltZSBwYXMgcGFyIHVuIHJldG91ciBhcnJpw6hyZS4KYmVnaW47CmRvICQkCmJlZ2luCiAgaWYg
ZXhpc3RzIChzZWxlY3QgMSBmcm9tIHB1YmxpYy5wYXJ0bmVyX3NhbGVzKSBvciBleGlzdHMgKHNl
bGVjdCAxIGZyb20gcHVibGljLnBhcnRuZXJfcGF5b3V0cykgdGhlbgogICAgcmFpc2UgZXhjZXB0
aW9uICdwYXJ0bmVyIGFjY291bnRpbmcgaGlzdG9yeSBleGlzdHM6IGV4cG9ydCBpdCBhbmQga2Vl
cCB0aGUgdGFibGVzJyB1c2luZyBlcnJjb2RlID0gJzU1MDAwJzsKICBlbmQgaWY7CmVuZDsKJCQ7
CmRyb3AgdGFibGUgcHVibGljLnBhcnRuZXJfc3luY19mYWlsdXJlcywgcHVibGljLnBhcnRuZXJf
cGF5b3V0X2NsZWFyYW5jZXMsIHB1YmxpYy5wYXJ0bmVyX3BheW91dF9pdGVtcywgcHVibGljLnBh
cnRuZXJfcGF5b3V0cywKICBwdWJsaWMucGFydG5lcl9jb21taXNzaW9uX2VudHJpZXMsIHB1Ymxp
Yy5wYXJ0bmVyX2RlYnRfc2V0dGxlbWVudHMsIHB1YmxpYy5wYXJ0bmVyX3NhbGVzLCBwdWJsaWMu
cGFydG5lcl9yZWZlcnJhbHMsIHB1YmxpYy5wYXJ0bmVyX2ludml0YXRpb25zLCBwdWJsaWMucGFy
dG5lcl90ZXJtcywgcHVibGljLnBhcnRuZXJzLAogIHB1YmxpYy5wYXJ0bmVyX3ZhdF9yZWdpbWVz
LCBwdWJsaWMucGFydG5lcl9zZXR0aW5nczsKZHJvcCBmdW5jdGlvbiBwdWJsaWMuZ3VhcmRfcGFy
dG5lcl9yZWNvcmRzX3YxKCk7Cm5vdGlmeSBwZ3JzdCwgJ3JlbG9hZCBzY2hlbWEnOwpjb21taXQ7
Cg==
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20270103090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
  end;
  if encode(sha256(convert_to(c_source, 'UTF8')), 'hex') <> c_sha256 then
    raise exception 'STOP [%] : texte du retour arrière altéré au copier-coller. Rien n''a été modifié.', c_version;
  end if;
  select count(*) into v_lines from regexp_matches(c_source, '^(begin|commit);[ \t]*$', 'gn');
  if v_lines <> c_txn then
    raise exception 'STOP [%] : structure inattendue (lignes begin/commit). Rien n''a été modifié.', c_version;
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = c_version) then
    raise exception 'STOP [%] : cette migration n''est pas enregistrée comme installée. Rien n''a été modifié.', c_version;
  end if;
  if (select max(version) from supabase_migrations.schema_migrations) <> c_version or (select count(*) from supabase_migrations.schema_migrations) <> c_count then
    raise exception 'STOP [%] : une migration plus récente est encore installée ; retirer d''abord les plus récentes. Rien n''a été modifié.', c_version;
  end if;

  execute regexp_replace(c_source, '^(begin|commit);[ \t]*$', '', 'gn');
  delete from supabase_migrations.schema_migrations where version = c_version;
end
$heritage_rollback$;

select '20270103090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20270103090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 108
            then 'OK — retour arrière 1/2 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
