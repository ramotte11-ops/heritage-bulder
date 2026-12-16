-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 1/1 — 20261216090000_chef14_t2_premium_conversion
-- =====================================================================
-- Source : supabase/rollbacks/20261216090000_chef14_t2_premium_conversion.down.sql
-- SHA-256 du fichier : 04b284d96440f93ab388dff17a85030737eb1e730627ca9e6e0a118ecd22a811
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
  c_version  constant text := '20261216090000';
  c_count    constant integer := 90;
  c_sha256   constant text := '04b284d96440f93ab388dff17a85030737eb1e730627ca9e6e0a118ecd22a811';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261216090000_chef14_t2_premium_conversion.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gMTQtVDIg4oCUIHJldG91ciBhcnJpw6hyZSBkZSAyMDI2MTIxNjA5MDAwMF9jaGVmMTRfdDJf
cHJlbWl1bV9jb252ZXJzaW9uLnNxbC4KLS0KLS0gUsOpdGFibGl0IMOgIGwnaWRlbnRpcXVlIDoK
LS0gICAqIHVwZ3JhZGVfbWVtb3JpYWxfYWNjZXNzX3YxIChjb3JwcyBNMS1BLCAyMDI2MTAyNDE4
MDAwMCkgOwotLSAgICogbG9ja19lbnRpdGxlbWVudF9tZW1vcmlhbF9mb3JfZGVsZXRpb25fdjEg
KGNvcnBzIDExLUMsIDIwMjYxMjAyMTAwMDAwKSA7Ci0tICAgKiBsYSBjb250cmFpbnRlIGhlcml0
YWdlX2hoMS5yaWdodHMuc3RhdGUgKFQxIDogYXZhaWxhYmxlIHwgcmV2b2tlZCkgOwotLSAgICog
bGUgY29tbWVudGFpcmUgMTEtQiBkZSBtZW1vcmlhbHMudm9sdW50YXJpbHlfd2l0aGRyYXduX2F0
LgotLSBTdXBwcmltZSBsZSBkw6ljbGVuY2hldXIgZGUgY29udGludWl0w6ksIGxlIG1vdGV1ciBj
b21tdW4sIGxlcyBmb25jdGlvbnMgZGUKLS0gY29udmVyc2lvbiBwYXIgY2zDqSBldCBsZSBqb3Vy
bmFsIGhlcml0YWdlX2hoMS5jb25zdW1wdGlvbnMuCi0tCi0tIFJlZnVzw6kgKFNRTFNUQVRFIDU1
MDAwKSBkw6hzIHF1J3VuZSBjbMOpIGEgw6l0w6kgY29uc29tbcOpZSBwYXIgY29udmVyc2lvbgot
LSAoam91cm5hbCBub24gdmlkZSwgZHJvaXQgSEgxIMKrIHJlZGVlbWVkIMK7LCDDqXbDqW5lbWVu
dCDCqyBhY3RpdmF0aW9uX2tleSDCuykgOgotLSBzdXBwcmltZXIgY2VzIHRyYWNlcyBlZmZhY2Vy
YWl0IGxhIHByZXV2ZSBkJ2F0dHJpYnV0aW9uIGQndW4gZHJvaXQgcGF5w6kgb3UKLS0gb2ZmZXJ0
LiBBdWN1bmUgZG9ubsOpZSBuJ2VzdCBqYW1haXMgbW9kaWZpw6llIGljaS4gTGVzIHJldHJhaXRz
IHBvc8OpcyBwYXIgbGEKLS0gcsOoZ2xlIEYxIHJlc3RlbnQgZGVzIGNob2l4IGRlIHB1YmxpY2F0
aW9uIG9yZGluYWlyZXMgKDExLUIpIDogbGEgZmFtaWxsZQotLSBsZXMgbMOodmUgY29tbWUgdG91
dCByZXRyYWl0LgpiZWdpbjsKCmxvY2sgdGFibGUgaGVyaXRhZ2VfaGgxLmNvbnN1bXB0aW9ucywg
aGVyaXRhZ2VfaGgxLnJpZ2h0cywgcHVibGljLm1lbW9yaWFsX2FjY2Vzc19ldmVudHMgaW4gc2hh
cmUgbW9kZTsKCmRvICQkCmJlZ2luCiAgaWYgZXhpc3RzIChzZWxlY3QgMSBmcm9tIGhlcml0YWdl
X2hoMS5jb25zdW1wdGlvbnMpCiAgICAgb3IgZXhpc3RzIChzZWxlY3QgMSBmcm9tIGhlcml0YWdl
X2hoMS5yaWdodHMgd2hlcmUgc3RhdGUgPSAncmVkZWVtZWQnKQogICAgIG9yIGV4aXN0cyAoc2Vs
ZWN0IDEgZnJvbSBwdWJsaWMubWVtb3JpYWxfYWNjZXNzX2V2ZW50cyB3aGVyZSBzb3VyY2UgPSAn
YWN0aXZhdGlvbl9rZXknKSB0aGVuCiAgICByYWlzZSBleGNlcHRpb24gJzE0LVQyIHJvbGxiYWNr
IHJlZnVzZWQ6IGEga2V5IGhhcyBhbHJlYWR5IGJlZW4gY29uc3VtZWQgYnkgYSBQcmVtaXVtIGNv
bnZlcnNpb24nCiAgICAgIHVzaW5nIGVycmNvZGUgPSAnNTUwMDAnOwogIGVuZCBpZjsKZW5kOwok
JDsKCmRyb3AgZnVuY3Rpb24gcHVibGljLmNvbnZlcnRfbWVtb3JpYWxfd2l0aF9hY3RpdmF0aW9u
X2tleV92MSh1dWlkLCB1dWlkLCB1dWlkLCB0ZXh0LCB1dWlkKTsKZHJvcCBmdW5jdGlvbiBwdWJs
aWMucHJldmlld19tZW1vcmlhbF9rZXlfY29udmVyc2lvbl92MSh1dWlkLCB1dWlkLCB1dWlkLCB0
ZXh0KTsKZHJvcCBmdW5jdGlvbiBwdWJsaWMucHJlbWl1bV9rZXlfY29udmVyc2lvbl9jaGVja192
MSh1dWlkLCB1dWlkLCB0ZXh0LCB0aW1lc3RhbXB0eik7CmRyb3AgZnVuY3Rpb24gcHVibGljLnBy
ZW1pdW1fY29udmVyc2lvbl9zdGF0ZV92MSh1dWlkKTsKCmRyb3AgdHJpZ2dlciBtZW1vcmlhbHNf
dDJfY29udmVyc2lvbl9jb250aW51aXR5IG9uIHB1YmxpYy5tZW1vcmlhbHM7CmRyb3AgZnVuY3Rp
b24gcHVibGljLm1lbW9yaWFsc19jb252ZXJzaW9uX2NvbnRpbnVpdHlfdjEoKTsKCmNyZWF0ZSBv
ciByZXBsYWNlIGZ1bmN0aW9uIHB1YmxpYy51cGdyYWRlX21lbW9yaWFsX2FjY2Vzc192MSgKICBw
X21lbW9yaWFsX2lkIHV1aWQsCiAgcF9vd25lcl9pZCB1dWlkLAogIHBfc291cmNlIHRleHQsCiAg
cF9leHRlcm5hbF9yZWZlcmVuY2UgdGV4dAopCnJldHVybnMgdGFibGUgKG91dGNvbWUgdGV4dCkK
bGFuZ3VhZ2UgcGxwZ3NxbApzZWN1cml0eSBkZWZpbmVyCnNldCBzZWFyY2hfcGF0aCA9ICcnCmFz
ICQkCmRlY2xhcmUKICB2X21lbW9yaWFsIHB1YmxpYy5tZW1vcmlhbHMlcm93dHlwZTsKICB2X2V4
aXN0aW5nIHV1aWQ7CiAgdl9ub3cgdGltZXN0YW1wdHogOj0gY2xvY2tfdGltZXN0YW1wKCk7CmJl
Z2luCiAgaWYgcF9tZW1vcmlhbF9pZCBpcyBudWxsIG9yIHBfb3duZXJfaWQgaXMgbnVsbAogICAg
IG9yIHBfc291cmNlIGlzIG51bGwgb3IgcF9zb3VyY2Ugbm90IGluICgnZGlyZWN0X3BheW1lbnQn
LCAnYWRtaW4nKQogICAgIG9yIG51bGxpZihidHJpbShwX2V4dGVybmFsX3JlZmVyZW5jZSksICcn
KSBpcyBudWxsIHRoZW4KICAgIHJhaXNlIGV4Y2VwdGlvbiAnaW52YWxpZCBtZW1vcmlhbCB1cGdy
YWRlIHJlcXVlc3QnIHVzaW5nIGVycmNvZGUgPSAnMjIwMjMnOwogIGVuZCBpZjsKCiAgc2VsZWN0
ICogaW50byB2X21lbW9yaWFsIGZyb20gcHVibGljLm1lbW9yaWFscyBtIHdoZXJlIG0uaWQgPSBw
X21lbW9yaWFsX2lkIGZvciB1cGRhdGU7CiAgaWYgbm90IGZvdW5kIG9yIHZfbWVtb3JpYWwub3du
ZXJfaWQgaXMgZGlzdGluY3QgZnJvbSBwX293bmVyX2lkIG9yIHZfbWVtb3JpYWwuc3RhdHVzID0g
J2FyY2hpdmVkJyB0aGVuCiAgICByZXR1cm4gcXVlcnkgc2VsZWN0ICdyZWZ1c2VkJzo6dGV4dDsK
ICAgIHJldHVybjsKICBlbmQgaWY7CgogIHNlbGVjdCBldi5tZW1vcmlhbF9pZCBpbnRvIHZfZXhp
c3RpbmcKICAgIGZyb20gcHVibGljLm1lbW9yaWFsX2FjY2Vzc19ldmVudHMgZXYKICAgd2hlcmUg
ZXYuc291cmNlID0gcF9zb3VyY2UgYW5kIGV2LmV4dGVybmFsX3JlZmVyZW5jZSA9IHBfZXh0ZXJu
YWxfcmVmZXJlbmNlOwogIGlmIGZvdW5kIHRoZW4KICAgIGlmIHZfZXhpc3RpbmcgPSBwX21lbW9y
aWFsX2lkIHRoZW4KICAgICAgcmV0dXJuIHF1ZXJ5IHNlbGVjdCAnYWxyZWFkeV9jb21wbGV0ZSc6
OnRleHQ7CiAgICBlbHNlCiAgICAgIHJldHVybiBxdWVyeSBzZWxlY3QgJ3JlZnVzZWQnOjp0ZXh0
OwogICAgZW5kIGlmOwogICAgcmV0dXJuOwogIGVuZCBpZjsKCiAgaWYgdl9tZW1vcmlhbC5hY2Nl
c3NfbGV2ZWwgPSAnY29tcGxldCcgdGhlbgogICAgcmV0dXJuIHF1ZXJ5IHNlbGVjdCAnYWxyZWFk
eV9jb21wbGV0ZSc6OnRleHQ7CiAgICByZXR1cm47CiAgZW5kIGlmOwoKICB1cGRhdGUgcHVibGlj
Lm1lbW9yaWFscwogICAgIHNldCBhY2Nlc3NfbGV2ZWwgPSAnY29tcGxldCcsCiAgICAgICAgIGFj
Y2Vzc19sZXZlbF9jaGFuZ2VkX2F0ID0gdl9ub3cKICAgd2hlcmUgaWQgPSBwX21lbW9yaWFsX2lk
OwoKICBiZWdpbgogICAgaW5zZXJ0IGludG8gcHVibGljLm1lbW9yaWFsX2FjY2Vzc19ldmVudHMK
ICAgICAgKG1lbW9yaWFsX2lkLCBvd25lcl9pZCwgZXZlbnQsIGZyb21fbGV2ZWwsIHRvX2xldmVs
LCBzb3VyY2UsIGV4dGVybmFsX3JlZmVyZW5jZSwgY3JlYXRlZF9hdCkKICAgIHZhbHVlcwogICAg
ICAocF9tZW1vcmlhbF9pZCwgcF9vd25lcl9pZCwgJ2FjY2Vzcy51cGdyYWRlZCcsICdhdmlzJywg
J2NvbXBsZXQnLCBwX3NvdXJjZSwgcF9leHRlcm5hbF9yZWZlcmVuY2UsIHZfbm93KTsKICBleGNl
cHRpb24gd2hlbiB1bmlxdWVfdmlvbGF0aW9uIHRoZW4KICAgIC0tIExhIG3Dqm1lIHLDqWbDqXJl
bmNlIHZpZW50IGQnw6p0cmUgY29uc29tbcOpZSBwYXIgdW5lIGF1dHJlIHRyYW5zYWN0aW9uIDoK
ICAgIC0tIHJpZW4gbidlc3QgY29uc2VydsOpIGRlIGNlIHBhc3NhZ2UtY2kuCiAgICByYWlzZSBl
eGNlcHRpb24gJ2V4dGVybmFsIHJlZmVyZW5jZSBhbHJlYWR5IHVzZWQnIHVzaW5nIGVycmNvZGUg
PSAnSEQ0MDknOwogIGVuZDsKCiAgcmV0dXJuIHF1ZXJ5IHNlbGVjdCAndXBncmFkZWQnOjp0ZXh0
OwplbmQ7CiQkOwpyZXZva2UgYWxsIG9uIGZ1bmN0aW9uIHB1YmxpYy51cGdyYWRlX21lbW9yaWFs
X2FjY2Vzc192MSh1dWlkLCB1dWlkLCB0ZXh0LCB0ZXh0KSBmcm9tIHB1YmxpYywgYW5vbiwgYXV0
aGVudGljYXRlZDsKZ3JhbnQgZXhlY3V0ZSBvbiBmdW5jdGlvbiBwdWJsaWMudXBncmFkZV9tZW1v
cmlhbF9hY2Nlc3NfdjEodXVpZCwgdXVpZCwgdGV4dCwgdGV4dCkgdG8gc2VydmljZV9yb2xlOwoK
ZHJvcCBmdW5jdGlvbiBwdWJsaWMucHJlbWl1bV9jb252ZXJzaW9uX2NvcmVfdjEodXVpZCwgdXVp
ZCwgdGV4dCwgdGV4dCk7CmRyb3AgZnVuY3Rpb24gcHVibGljLm1lbW9yaWFsX2NvbnZlcnNpb25f
cmVjb3ZlcmFibGVfdjEocHVibGljLm1lbW9yaWFscywgdGltZXN0YW1wdHopOwoKY3JlYXRlIG9y
IHJlcGxhY2UgZnVuY3Rpb24gcHVibGljLmxvY2tfZW50aXRsZW1lbnRfbWVtb3JpYWxfZm9yX2Rl
bGV0aW9uX3YxKHBfZW50aXRsZW1lbnRfaWQgdXVpZCkKcmV0dXJucyB0YWJsZSAobWVtb3JpYWxf
aWQgdXVpZCwgcGVybWFuZW50bHlfZGVsZXRlZF9hdCB0aW1lc3RhbXB0eikKbGFuZ3VhZ2Ugc3Fs
IHNlY3VyaXR5IGRlZmluZXIgc2V0IHNlYXJjaF9wYXRoID0gJycKYXMgJCQKICBzZWxlY3QgbS5p
ZCxtLnBlcm1hbmVudGx5X2RlbGV0ZWRfYXQgZnJvbSBwdWJsaWMubWVtb3JpYWxzIG0KICB3aGVy
ZSBtLmVudGl0bGVtZW50X2lkPXBfZW50aXRsZW1lbnRfaWQgZm9yIHNoYXJlOwokJDsKcmV2b2tl
IGFsbCBvbiBmdW5jdGlvbiBwdWJsaWMubG9ja19lbnRpdGxlbWVudF9tZW1vcmlhbF9mb3JfZGVs
ZXRpb25fdjEodXVpZCkKICBmcm9tIHB1YmxpYywgYW5vbiwgYXV0aGVudGljYXRlZCwgc2Vydmlj
ZV9yb2xlOwpncmFudCBleGVjdXRlIG9uIGZ1bmN0aW9uIHB1YmxpYy5sb2NrX2VudGl0bGVtZW50
X21lbW9yaWFsX2Zvcl9kZWxldGlvbl92MSh1dWlkKSB0byBzZXJ2aWNlX3JvbGU7Cgpkcm9wIHRh
YmxlIGhlcml0YWdlX2hoMS5jb25zdW1wdGlvbnM7CmRyb3AgZnVuY3Rpb24gaGVyaXRhZ2VfaGgx
LmltbXV0YWJsZV9jb25zdW1wdGlvbigpOwoKYWx0ZXIgdGFibGUgaGVyaXRhZ2VfaGgxLnJpZ2h0
cyBkcm9wIGNvbnN0cmFpbnQgcmlnaHRzX3N0YXRlX2NoZWNrOwphbHRlciB0YWJsZSBoZXJpdGFn
ZV9oaDEucmlnaHRzCiAgYWRkIGNvbnN0cmFpbnQgcmlnaHRzX3N0YXRlX2NoZWNrIGNoZWNrIChz
dGF0ZSBpbiAoJ2F2YWlsYWJsZScsICdyZXZva2VkJykpOwoKY29tbWVudCBvbiBjb2x1bW4gcHVi
bGljLm1lbW9yaWFscy52b2x1bnRhcmlseV93aXRoZHJhd25fYXQgaXMKICAnT3duZXIgcHVibGlj
YXRpb24gY2hvaWNlLiBDb21tZXJjaWFsIGNvbnZlcnNpb24gYW5kIGV4cGlyeSBsZWF2ZSBpdCBp
bnRhY3QuJzsKCm5vdGlmeSBwZ3JzdCwgJ3JlbG9hZCBzY2hlbWEnOwoKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261216090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261216090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261216090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 89
            then 'OK — retour arrière 1/1 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
