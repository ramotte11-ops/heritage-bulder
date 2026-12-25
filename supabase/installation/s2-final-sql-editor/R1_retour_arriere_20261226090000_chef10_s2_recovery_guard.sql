-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 1/1 — 20261226090000_chef10_s2_recovery_guard
-- =====================================================================
-- Source : supabase/rollbacks/20261226090000_chef10_s2_recovery_guard.down.sql
-- SHA-256 du fichier : ca693d1d8347d230e0d6a21a59fac6c50c8f2f17292177394a40cda652bf30ad
-- Uniquement sur décision du QG. Ordre inverse : 1.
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
  c_version  constant text := '20261226090000';
  c_count    constant integer := 97;
  c_sha256   constant text := 'ca693d1d8347d230e0d6a21a59fac6c50c8f2f17292177394a40cda652bf30ad';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261226090000_chef10_s2_recovery_guard.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gUmV0b3VyIGFycmnDqHJlIGRlIGxhIGdhcmRlIGRlIHJlc3RhdXJhdGlvbiBTMi4gUmVuZCBh
dXggcXVhdHJlIGZvbmN0aW9ucyBsZXVyCi0tIHRleHRlIGV4YWN0IGQnYXZhbnQuIEF1Y3VuZSBk
b25uw6llIHRvdWNow6llLiBBVFRFTlRJT04gOiBsZXMgZm9uY3Rpb25zIGR1Ci0tIGpvdXJuYWwg
YWNjZXB0ZW50IGFsb3JzIGRlIG5vdXZlYXUgdW4gaWRlbnRpZmlhbnQgZCdpbmNpZGVudCBub24g
cHJvdXbDqSA7Ci0tIG4nZXjDqWN1dGVyIHF1ZSBwb3VyIHJldmVuaXIgw6AgdW5lIHZlcnNpb24g
YW50w6lyaWV1cmUgY29tcGzDqHRlLgpiZWdpbjsKZG8gJCQKZGVjbGFyZQogIGMgcmVjb3JkOwog
IHZfc291cmNlIHRleHQ7CiAgdl9ndWFyZCBjb25zdGFudCB0ZXh0IDo9ICdpZiBwX3JlY292ZXJ5
X2luY2lkZW50IGlzIG5vdCBudWxsIHRoZW4gcGVyZm9ybSBoZXJpdGFnZV9oaDEucmVxdWlyZV9v
cGVuX3JlY292ZXJ5KHBfcmVjb3ZlcnlfaW5jaWRlbnQpOyBlbmQgaWY7CiAgJzsKYmVnaW4KICBm
b3IgYyBpbiBzZWxlY3QgKiBmcm9tICh2YWx1ZXMKICAgICgncHVibGljLmNvbnN1bWVfYWN0aXZh
dGlvbl9rZXlfdjIodXVpZCx1dWlkLHRleHQsdXVpZCx0ZXh0LHV1aWQsdGV4dCx0ZXh0LHRleHQs
dGltZXN0YW1wdHosdXVpZCknOjpyZWdwcm9jZWR1cmUpLAogICAgKCdwdWJsaWMucmVwbGF5X3By
ZW1pdW1fZ3JhbnRfdjEodXVpZCx1dWlkLHRleHQsdGV4dCx0aW1lc3RhbXB0eix1dWlkKSc6OnJl
Z3Byb2NlZHVyZSksCiAgICAoJ3B1YmxpYy5yZXN0b3JlX3ByZW1pdW1fdGVybV92MSh1dWlkLHRp
bWVzdGFtcHR6LHRpbWVzdGFtcHR6LHRpbWVzdGFtcHR6LHV1aWQpJzo6cmVncHJvY2VkdXJlKQog
ICkgeChmbikgbG9vcAogICAgdl9zb3VyY2UgOj0gcGdfY2F0YWxvZy5wZ19nZXRfZnVuY3Rpb25k
ZWYoYy5mbik7CiAgICBpZiAobGVuZ3RoKHZfc291cmNlKSAtIGxlbmd0aChyZXBsYWNlKHZfc291
cmNlLCB2X2d1YXJkLCAnJykpKSA8PiBsZW5ndGgodl9ndWFyZCkgdGhlbgogICAgICByYWlzZSBl
eGNlcHRpb24gJ3VuZXhwZWN0ZWQgZGVmaW5pdGlvbiBvZiAlJywgYy5mbiB1c2luZyBlcnJjb2Rl
ID0gJ0hINDA5JzsKICAgIGVuZCBpZjsKICAgIGV4ZWN1dGUgcmVwbGFjZSh2X3NvdXJjZSwgdl9n
dWFyZCwgJycpOwogIGVuZCBsb29wOwplbmQ7CiQkOwoKY3JlYXRlIG9yIHJlcGxhY2UgZnVuY3Rp
b24gaGVyaXRhZ2VfaGgxLnJlcXVpcmVfb3Blbl9yZWNvdmVyeShwX2luY2lkZW50IHV1aWQpCnJl
dHVybnMgdm9pZCBsYW5ndWFnZSBwbHBnc3FsIHN0YWJsZSBzZXQgc2VhcmNoX3BhdGggPSAnJwph
cyAkJApiZWdpbgogIGlmIG5vdCBleGlzdHMgKAogICAgc2VsZWN0IDEgZnJvbSBwdWJsaWMubWVt
b3JpYWxfZGVsZXRpb25fcmVjb3ZlcnlfcmVwbGF5cyBwCiAgICAgIGpvaW4gcHVibGljLm1lbW9y
aWFsX2RlbGV0aW9uX3JlZ2lzdGVyIHIgb24gci5zaW5nbGV0b24gYW5kIHIuZnJvemVuCiAgICAg
ICAgYW5kIHIuZXBvY2ggPSBwLmVwb2NoIGFuZCByLmxhc3RfcmFuayA9IHAubGFzdF9yYW5rIGFu
ZCByLmxhc3RfZGlnZXN0ID0gcC5sYXN0X2RpZ2VzdAogICAgd2hlcmUgcC5pbmNpZGVudCA9IHBf
aW5jaWRlbnQKICApIHRoZW4KICAgIHJhaXNlIGV4Y2VwdGlvbiAnbm8gb3BlbiByZWNvdmVyeSBm
b3IgdGhpcyBpbmNpZGVudCcgdXNpbmcgZXJyY29kZSA9ICdISDQyMyc7CiAgZW5kIGlmOwplbmQ7
CiQkOwotLSBMYSBwcm90ZWN0aW9uIEMzIHJlZmVybWUgdG91dGUgZm9uY3Rpb24gcHVibGlxdWUg
csOpw6ljcml0ZSA6IGxlIHNldWwgZHJvaXQKLS0gZCdvcmlnaW5lLCBjZWx1aSBkdSBzZXJ2ZXVy
LCBlc3QgcmVuZHUgZXhwbGljaXRlbWVudC4KcmV2b2tlIGFsbCBvbiBmdW5jdGlvbgogIHB1Ymxp
Yy5jb25zdW1lX2FjdGl2YXRpb25fa2V5X3YyKHV1aWQsIHV1aWQsIHRleHQsIHV1aWQsIHRleHQs
IHV1aWQsIHRleHQsIHRleHQsIHRleHQsIHRpbWVzdGFtcHR6LCB1dWlkKSwKICBwdWJsaWMucmVw
bGF5X3ByZW1pdW1fZ3JhbnRfdjEodXVpZCwgdXVpZCwgdGV4dCwgdGV4dCwgdGltZXN0YW1wdHos
IHV1aWQpLAogIHB1YmxpYy5yZXN0b3JlX3ByZW1pdW1fdGVybV92MSh1dWlkLCB0aW1lc3RhbXB0
eiwgdGltZXN0YW1wdHosIHRpbWVzdGFtcHR6LCB1dWlkKQogIGZyb20gcHVibGljLCBhbm9uLCBh
dXRoZW50aWNhdGVkLCBzZXJ2aWNlX3JvbGU7CmdyYW50IGV4ZWN1dGUgb24gZnVuY3Rpb24KICBw
dWJsaWMuY29uc3VtZV9hY3RpdmF0aW9uX2tleV92Mih1dWlkLCB1dWlkLCB0ZXh0LCB1dWlkLCB0
ZXh0LCB1dWlkLCB0ZXh0LCB0ZXh0LCB0ZXh0LCB0aW1lc3RhbXB0eiwgdXVpZCksCiAgcHVibGlj
LnJlcGxheV9wcmVtaXVtX2dyYW50X3YxKHV1aWQsIHV1aWQsIHRleHQsIHRleHQsIHRpbWVzdGFt
cHR6LCB1dWlkKSwKICBwdWJsaWMucmVzdG9yZV9wcmVtaXVtX3Rlcm1fdjEodXVpZCwgdGltZXN0
YW1wdHosIHRpbWVzdGFtcHR6LCB0aW1lc3RhbXB0eiwgdXVpZCkKICB0byBzZXJ2aWNlX3JvbGU7
Cgpub3RpZnkgcGdyc3QsICdyZWxvYWQgc2NoZW1hJzsKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261226090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261226090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261226090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 96
            then 'OK — retour arrière 1/1 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
