-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 3/4 — 20261225110000_chef12_premium_gifts
-- =====================================================================
-- Source : supabase/rollbacks/20261225110000_chef12_premium_gifts.down.sql
-- SHA-256 du fichier : 373254502737672c4a6598f378adc9d796278145622cd2739dd6ee855a0a5c52
-- Uniquement sur décision du QG. Ordre inverse : 4, 3, 2, 1.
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
  c_version  constant text := '20261225110000';
  c_count    constant integer := 95;
  c_sha256   constant text := '373254502737672c4a6598f378adc9d796278145622cd2739dd6ee855a0a5c52';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261225110000_chef12_premium_gifts.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gUmV0b3VyIGFycmnDqHJlIDEyLUMuNS4gUmV0aXJlIHNldWxlbWVudCBsZXMgdHJvaXMgZm9u
Y3Rpb25zIGFqb3V0w6llcyA6IGxlcwotLSBjYWRlYXV4IGTDqWrDoCBjcsOpw6lzIHJlc3RlbnQg
ZGVzIGRyb2l0cyBISDEgdmFsYWJsZXMsIGF2ZWMgbGV1ciB0cmHDp2FiaWxpdMOpLgotLSBTJ2ls
IGV4aXN0ZSBkZXMgY2FkZWF1eCBub24gdXRpbGlzw6lzLCByZXRpcmVyIGF1c3NpIGxlIGNvZGUg
MTItQy41IDogc2FucwotLSBhZG1pbl9yaWdodF9pc19tYW5hZ2VkX3YxLCB1bmUgYWN0aW9uIGR1
IFN1cHBvcnQgbGFpc3NlcmFpdCBsZXVyIGNsw6kgZW4KLS0gbWFpbnRlbmFuY2UgZGFucyBsZSBq
b3VybmFsIFByZW1pdW0uCmJlZ2luOwotLSBhZG1pbl9naWZ0X2lzc3VlX3YxIGEgZMOpasOgIGRp
c3BhcnUgc2kgMjAyNjEyMjUxMjAwMDAgYSDDqXTDqSBhcHBsaXF1w6llLgpkcm9wIGZ1bmN0aW9u
IGlmIGV4aXN0cyBwdWJsaWMuYWRtaW5fZ2lmdF9pc3N1ZV92MSh1dWlkLCB1dWlkLCB0ZXh0LCB0
ZXh0KTsKZHJvcCBmdW5jdGlvbiBwdWJsaWMuYWRtaW5fZ2lmdHNfcmVhZF92MShpbnRlZ2VyLCBp
bnRlZ2VyKTsKZHJvcCBmdW5jdGlvbiBwdWJsaWMuYWRtaW5fcmlnaHRfaXNfbWFuYWdlZF92MSh1
dWlkKTsKbm90aWZ5IHBncnN0LCAncmVsb2FkIHNjaGVtYSc7CmNvbW1pdDsK
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261225110000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261225110000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261225110000')
             and (select count(*) from supabase_migrations.schema_migrations) = 94
            then 'OK — retour arrière 3/4 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
