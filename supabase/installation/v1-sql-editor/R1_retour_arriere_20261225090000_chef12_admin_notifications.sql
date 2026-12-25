-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 1/4 — 20261225090000_chef12_admin_notifications
-- =====================================================================
-- Source : supabase/rollbacks/20261225090000_chef12_admin_notifications.down.sql
-- SHA-256 du fichier : 30d57dcbb5d8cb22b9d539a5003a536c8df83660ad438c4b0e39c25e00322950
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
  c_version  constant text := '20261225090000';
  c_count    constant integer := 93;
  c_sha256   constant text := '30d57dcbb5d8cb22b9d539a5003a536c8df83660ad438c4b0e39c25e00322950';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261225090000_chef12_admin_notifications.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gMTItQy40LUEg4oCUIHJldG91ciBhcnJpw6hyZSBkZSAyMDI2MTIyNTA5MDAwMF9jaGVmMTJf
YWRtaW5fbm90aWZpY2F0aW9ucy5zcWwuCi0tIEVmZmFjZSB1bmlxdWVtZW50IGxlcyDDqXRhdHMg
wqsgbHUgwrsgZXQgbGEgZGF0ZSBkZSBtaXNlIGVuIHNlcnZpY2UuIEF1Y3VuCi0tIGhvbW1hZ2Us
IHBhaWVtZW50LCBkcm9pdCBvdSBqb3VybmFsIG4nZXN0IHRvdWNow6kuIFVuZSByw6lhcHBsaWNh
dGlvbiByZXBhcnQKLS0gZCd1bmUgbm91dmVsbGUgZGF0ZSBkZSBtaXNlIGVuIHNlcnZpY2UuCmJl
Z2luOwpkcm9wIGZ1bmN0aW9uIHB1YmxpYy5hZG1pbl9ub3RpZmljYXRpb25zX21hcmtfYWxsX3Jl
YWRfdjEodXVpZCwgdGltZXN0YW1wdHopOwpkcm9wIGZ1bmN0aW9uIHB1YmxpYy5hZG1pbl9ub3Rp
ZmljYXRpb25zX21hcmtfcmVhZF92MSh1dWlkLCB0ZXh0LCB0aW1lc3RhbXB0eik7CmRyb3AgZnVu
Y3Rpb24gcHVibGljLmFkbWluX25vdGlmaWNhdGlvbnNfcmVhZF92MSh1dWlkLCBpbnRlZ2VyLCB0
aW1lc3RhbXB0eiwgdGV4dCwgYm9vbGVhbik7CmRyb3AgZnVuY3Rpb24gcHVibGljLmFkbWluX25v
dGlmaWNhdGlvbl9mYWN0c192MSh0aW1lc3RhbXB0eiwgdGltZXN0YW1wdHosIHRleHQsIGludGVn
ZXIpOwpkcm9wIGluZGV4IHB1YmxpYy5tZW1vcmlhbF9hY2Nlc3NfZXZlbnRzX3VwZ3JhZGVkX2F0
X2lkeDsKZHJvcCBpbmRleCBwdWJsaWMuY29tbWVyY2Vfb3JkZXJzX2xpdmVfcGFpZF9hdF9pZHg7
CmRyb3AgaW5kZXggcHVibGljLm1lbW9yaWFsc19maXJzdF9wdWJsaXNoZWRfYXRfaWR4Owpkcm9w
IGluZGV4IHB1YmxpYy5tZW1vcmlhbHNfY3JlYXRlZF9hdF9pZHg7CmRyb3AgdGFibGUgcHVibGlj
LmFkbWluX25vdGlmaWNhdGlvbl9yZWFkZXJzOwpkcm9wIHRhYmxlIHB1YmxpYy5hZG1pbl9ub3Rp
ZmljYXRpb25fcmVhZHM7CmRyb3AgdGFibGUgcHVibGljLmFkbWluX25vdGlmaWNhdGlvbl9zZXR0
aW5nczsKbm90aWZ5IHBncnN0LCAncmVsb2FkIHNjaGVtYSc7CmNvbW1pdDsK
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261225090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261225090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261225090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 92
            then 'OK — retour arrière 1/4 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
