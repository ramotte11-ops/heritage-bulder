-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 2/2 — 20270102100000_cor07_auth_request_limits
-- =====================================================================
-- Source : supabase/rollbacks/20270102100000_cor07_auth_request_limits.down.sql
-- SHA-256 du fichier : a13e0e9f7ae0750910855c3d5fc206b86a033ff72828a2031b4d6b39d19062d9
-- Uniquement sur décision du QG. Ordre inverse : 2, 1.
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
  c_version  constant text := '20270102100000';
  c_count    constant integer := 108;
  c_sha256   constant text := 'a13e0e9f7ae0750910855c3d5fc206b86a033ff72828a2031b4d6b39d19062d9';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20270102100000_cor07_auth_request_limits.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gSEVSSVRBR0UgSE9NTUFHRSDigJQgQ09SLTA3IDogUkVUT1VSIEFSUknDiFJFIGRlcyBsaW1p
dGVzIGRlIGRlbWFuZGVzIGRlIGNvbXB0ZS4KLS0KLS0gTkUgRkFJVCBQQVMgUEFSVElFIERFUyBN
SUdSQVRJT05TIDogamFtYWlzIGFwcGxpcXXDqSBhdXRvbWF0aXF1ZW1lbnQsCi0tIHVuaXF1ZW1l
bnQgc3VyIGTDqWNpc2lvbiBleHBsaWNpdGUgZHUgUUcuIFNldWxzIGRlcyBjb21wdGV1cnMgZGlz
cGFyYWlzc2VudC4KLS0gTGUgc2l0ZSBjb250aW51ZSBzYW5zIGV1eCA6IGlsIGxhaXNzZSBwYXNz
ZXIgbGVzIGRlbWFuZGVzIHF1YW5kIGxhIGZvbmN0aW9uCi0tIG1hbnF1ZSwgZXQgU3VwYWJhc2Ug
QXV0aCBnYXJkZSBzZXMgcHJvcHJlcyBsaW1pdGVzLgpiZWdpbjsKZHJvcCBmdW5jdGlvbiBwdWJs
aWMudGFrZV9hdXRoX3JlcXVlc3RfdjEodGV4dCwgdGV4dCwgdGV4dCk7CmRyb3AgdGFibGUgcHVi
bGljLmF1dGhfcmVxdWVzdF9saW1pdHM7CmNvbW1pdDsK
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20270102100000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20270102100000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20270102100000')
             and (select count(*) from supabase_migrations.schema_migrations) = 107
            then 'OK — retour arrière 2/2 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
