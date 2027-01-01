-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 1/2 — 20270102090000_cor02_bounded_uploads_and_drafts
-- =====================================================================
-- Source : supabase/rollbacks/20270102090000_cor02_bounded_uploads_and_drafts.down.sql
-- SHA-256 du fichier : ccff291646760c573450b2aef1ef9ac57630a188ce336c3dac54670992196b57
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
  c_version  constant text := '20270102090000';
  c_count    constant integer := 107;
  c_sha256   constant text := 'ccff291646760c573450b2aef1ef9ac57630a188ce336c3dac54670992196b57';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20270102090000_cor02_bounded_uploads_and_drafts.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gSEVSSVRBR0UgSE9NTUFHRSDigJQgQ09SLTAyIDogUkVUT1VSIEFSUknDiFJFIGRlcyBlbnZv
aXMgbm9uIHRlcm1pbsOpcyBldCBkZSBsYQotLSB0YWlsbGUgZGVzIGJyb3VpbGxvbnMuCi0tCi0t
IE5FIEZBSVQgUEFTIFBBUlRJRSBERVMgTUlHUkFUSU9OUyA6IGphbWFpcyBhcHBsaXF1w6kgYXV0
b21hdGlxdWVtZW50LAotLSB1bmlxdWVtZW50IHN1ciBkw6ljaXNpb24gZXhwbGljaXRlIGR1IFFH
LiBBdWN1bmUgZG9ubsOpZSBuJ2VzdCB0b3VjaMOpZS4KLS0gUG91ciBzdXNwZW5kcmUgdW5lIHNl
dWxlIHLDqGdsZSwgdmlkZXIgc29uIHLDqWdsYWdlIHN1ZmZpdCA6Ci0tICAgdXBkYXRlIHB1Ymxp
Yy5tZW1vcmlhbF9hY2Nlc3Nfc2V0dGluZ3Mgc2V0IHBlbmRpbmdfdXBsb2Fkc19wZXJfb3duZXIg
PSBudWxsIHdoZXJlIGlkOwpiZWdpbjsKZHJvcCB0cmlnZ2VyIG1lZGlhX2d1YXJkX3BlbmRpbmdf
dXBsb2FkcyBvbiBwdWJsaWMubWVkaWE7CmRyb3AgZnVuY3Rpb24gcHVibGljLmd1YXJkX3BlbmRp
bmdfdXBsb2Fkc192MSgpOwpkcm9wIHRyaWdnZXIgbWVtb3JpYWxfZHJhZnRzX3p6X2d1YXJkX3Np
emUgb24gcHVibGljLm1lbW9yaWFsX2RyYWZ0czsKZHJvcCBmdW5jdGlvbiBwdWJsaWMuZ3VhcmRf
ZHJhZnRfc2l6ZV92MSgpOwpkcm9wIGluZGV4IHB1YmxpYy5tZWRpYV9vd25lcl9wZW5kaW5nX2lk
eDsKYWx0ZXIgdGFibGUgcHVibGljLm1lbW9yaWFsX2FjY2Vzc19zZXR0aW5ncwogIGRyb3AgY29s
dW1uIHBlbmRpbmdfdXBsb2Fkc19wZXJfb3duZXIsCiAgZHJvcCBjb2x1bW4gZHJhZnRfY29udGVu
dF9tYXhfYnl0ZXM7CnVwZGF0ZSBzdG9yYWdlLmJ1Y2tldHMgc2V0IGZpbGVfc2l6ZV9saW1pdCA9
IDE1NzI4NjQwIHdoZXJlIGlkID0gJ21lbW9yaWFsLW1lZGlhJzsKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20270102090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20270102090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20270102090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 106
            then 'OK — retour arrière 1/2 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
