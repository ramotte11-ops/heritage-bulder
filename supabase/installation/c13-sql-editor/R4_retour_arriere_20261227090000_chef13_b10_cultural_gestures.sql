-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 4/5 — 20261227090000_chef13_b10_cultural_gestures
-- =====================================================================
-- Source : supabase/rollbacks/20261227090000_chef13_b10_cultural_gestures.down.sql
-- SHA-256 du fichier : d0138b73a044b0e1fc12e0193e6f075e52871e33045363741a14f5e5f0e0afb0
-- Uniquement sur décision du QG. Ordre inverse : 5, 4, 3, 2, 1.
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
  c_version  constant text := '20261227090000';
  c_count    constant integer := 101;
  c_sha256   constant text := 'd0138b73a044b0e1fc12e0193e6f075e52871e33045363741a14f5e5f0e0afb0';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261227090000_chef13_b10_cultural_gestures.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gSEVSSVRBR0UgSE9NTUFHRSDigJQgMTMtQi4xMCA6IFJFVE9VUiBBUlJJw4hSRSBkZXMgZ2Vz
dGVzIHN5bWJvbGlxdWVzIGN1bHR1cmVscy4KLS0KLS0gTkUgRkFJVCBQQVMgUEFSVElFIERFUyBN
SUdSQVRJT05TIDogamFtYWlzIGFwcGxpcXXDqSBhdXRvbWF0aXF1ZW1lbnQsCi0tIHVuaXF1ZW1l
bnQgc3VyIGTDqWNpc2lvbiBleHBsaWNpdGUgZHUgUUcuCi0tIFJFRlVTRSBkZSBzJ2FwcGxpcXVl
ciBzaSB1biBnZXN0ZSBjdWx0dXJlbCBhIGTDqWrDoCDDqXTDqSBkw6lwb3PDqSA6IGF1Y3VuIGdl
c3RlCi0tIGQndW4gdmlzaXRldXIgbidlc3Qgc3VwcHJpbcOpIG5pIGNvbnZlcnRpIHBvdXIgcmV2
ZW5pciBlbiBhcnJpw6hyZS4KYmVnaW47CmxvY2sgdGFibGUgcHVibGljLnN5bWJvbGljX29mZmVy
aW5ncyBpbiBzaGFyZSByb3cgZXhjbHVzaXZlIG1vZGU7CmRvICQkCmJlZ2luCiAgaWYgZXhpc3Rz
IChzZWxlY3QgMSBmcm9tIHB1YmxpYy5zeW1ib2xpY19vZmZlcmluZ3Mgd2hlcmUga2luZCBub3Qg
aW4gKCdib3VnaWUnLCAnbHlzJywgJ2NvZXVyJykpIHRoZW4KICAgIHJhaXNlIGV4Y2VwdGlvbiAn
Y3VsdHVyYWwgZ2VzdHVyZXMgYWxyZWFkeSByZWNlaXZlZDogcm9sbGJhY2sgcmVmdXNlZCc7CiAg
ZW5kIGlmOwplbmQ7CiQkOwpjcmVhdGUgb3IgcmVwbGFjZSBmdW5jdGlvbiBwdWJsaWMucmVjb3Jk
X3N5bWJvbGljX29mZmVyaW5nX3YxKAogIHBfc2x1ZyB0ZXh0LAogIHBfa2luZCB0ZXh0LAogIHBf
aWRlbXBvdGVuY3lfa2V5IHV1aWQKKQpyZXR1cm5zIHRhYmxlIChvdXRjb21lIHRleHQpCmxhbmd1
YWdlIHBscGdzcWwKc2VjdXJpdHkgZGVmaW5lcgpzZXQgc2VhcmNoX3BhdGggPSAnJwphcyAkJApk
ZWNsYXJlCiAgdl9ub3cgdGltZXN0YW1wdHo7CiAgdl9tZW1vcmlhbF9pZCB1dWlkOwogIHZfc3Rh
dHVzIHRleHQ7CiAgdl9za2luIHRleHQ7CiAgdl9oaWRkZW4ganNvbmI7CiAgdl9tYXhfcGVyX2hv
dXIgaW50ZWdlcjsKICB2X21heF9wZXJfZGF5IGludGVnZXI7CiAgdl9saW1pdHMgcHVibGljLnN5
bWJvbGljX29mZmVyaW5nX3JhdGVfbGltaXRzJXJvd3R5cGU7CmJlZ2luCiAgaWYgbnVsbGlmKGJ0
cmltKHBfc2x1ZyksICcnKSBpcyBudWxsCiAgICAgb3IgcF9raW5kIGlzIG51bGwKICAgICBvciBw
X2tpbmQgbm90IGluICgnYm91Z2llJywgJ2x5cycsICdjb2V1cicpCiAgICAgb3IgcF9pZGVtcG90
ZW5jeV9rZXkgaXMgbnVsbCB0aGVuCiAgICByYWlzZSBleGNlcHRpb24gJ2ludmFsaWQgc3ltYm9s
aWMgb2ZmZXJpbmcgcmVxdWVzdCcgdXNpbmcgZXJyY29kZSA9ICcyMjAyMyc7CiAgZW5kIGlmOwoK
ICBzZWxlY3QgbS5pZCwgbS5zdGF0dXMsIG0uc2tpbl9pZCBpbnRvIHZfbWVtb3JpYWxfaWQsIHZf
c3RhdHVzLCB2X3NraW4KICAgIGZyb20gcHVibGljLm1lbW9yaWFscyBhcyBtCiAgIHdoZXJlIG0u
c2x1ZyA9IHBfc2x1ZwogICBmb3Igc2hhcmU7CiAgdl9ub3cgOj0gY2xvY2tfdGltZXN0YW1wKCk7
CgogIC0tIFB1Ymxpc2hlZCwgSW50ZW1wb3JlbCBvciBFcHVyZSAoMTMtTDE6IHRoZSB0d28gY29s
bGVjdGlvbnMgb2YgdGhlCiAgLS0gSW50ZW1wb3JlbCBvZmZlciwgd2hpY2ggc2hhcmUgdGhlIHJ1
YnJpcXVlKSwgYW5kCiAgLS0gdmlzaWJsZSBpbiB0aGUgTElWRSBwdWJsaXNoZWQgc25hcHNob3Qg
4oCUIHdoYXQgYSB2aXNpdG9yIGFjdHVhbGx5CiAgLS0gc2VlcywgbmV2ZXIgdGhlIGRyYWZ0LiBB
IG1hbGZvcm1lZCBoaWRkZW5TZWN0aW9ucyBjb3VudHMgYXMgIm5vdGhpbmcKICAtLSBoaWRkZW4i
LCBleGFjdGx5IGxpa2UgbGliL21lbW9yaWFsL3NlY3Rpb24tdmlzaWJpbGl0eS50cy4KICBpZiB2
X21lbW9yaWFsX2lkIGlzIG51bGwgb3Igdl9zdGF0dXMgaXMgZGlzdGluY3QgZnJvbSAncHVibGlz
aGVkJyBvciB2X3NraW4gaXMgbnVsbCBvciB2X3NraW4gbm90IGluICgnaW50ZW1wb3JlbCcsICdl
cHVyZScpCiAgICAgb3Igbm90IHB1YmxpYy5tZW1vcmlhbF9wdWJsaWNseV92aXNpYmxlX3YxKHZf
bWVtb3JpYWxfaWQsIHZfbm93KSB0aGVuCiAgICByZXR1cm4gcXVlcnkgc2VsZWN0ICdyZWZ1c2Vk
Jzo6dGV4dDsKICAgIHJldHVybjsKICBlbmQgaWY7CgogIHNlbGVjdCBzLmNvbnRlbnQgLT4gJ3By
ZXNlbnRhdGlvbicgLT4gJ2hpZGRlblNlY3Rpb25zJyBpbnRvIHZfaGlkZGVuCiAgICBmcm9tIHB1
YmxpYy5tZW1vcmlhbF9wdWJsaXNoZWRfc25hcHNob3RzIGFzIHMKICAgd2hlcmUgcy5tZW1vcmlh
bF9pZCA9IHZfbWVtb3JpYWxfaWQ7CgogIGlmIG5vdCBmb3VuZAogICAgIG9yIChqc29uYl90eXBl
b2Yodl9oaWRkZW4pID0gJ2FycmF5JyBhbmQgdl9oaWRkZW4gPyAnc3ltYm9saWNPZmZlcmluZ3Mn
KSB0aGVuCiAgICByZXR1cm4gcXVlcnkgc2VsZWN0ICdyZWZ1c2VkJzo6dGV4dDsKICAgIHJldHVy
bjsKICBlbmQgaWY7CgogIGlmIG5vdCBleGlzdHMgKAogICAgc2VsZWN0IDEKICAgICAgZnJvbSBw
dWJsaWMuc3ltYm9saWNfb2ZmZXJpbmdfZWxpZ2liaWxpdHkgYXMgZQogICAgIHdoZXJlIGUubWVt
b3JpYWxfaWQgPSB2X21lbW9yaWFsX2lkCiAgICAgICBhbmQgZS5vcGVuc19hdCA8PSB2X25vdwog
ICAgICAgYW5kIChlLmNsb3Nlc19hdCBpcyBudWxsIG9yIHZfbm93IDwgZS5jbG9zZXNfYXQpCiAg
KSB0aGVuCiAgICByZXR1cm4gcXVlcnkgc2VsZWN0ICdyZWZ1c2VkJzo6dGV4dDsKICAgIHJldHVy
bjsKICBlbmQgaWY7CgogIHNlbGVjdCBzdC5tYXhfcGVyX2hvdXIsIHN0Lm1heF9wZXJfZGF5IGlu
dG8gdl9tYXhfcGVyX2hvdXIsIHZfbWF4X3Blcl9kYXkKICAgIGZyb20gcHVibGljLnN5bWJvbGlj
X29mZmVyaW5nX3NldHRpbmdzIGFzIHN0CiAgIHdoZXJlIHN0LmlkOwoKICBpZiB2X21heF9wZXJf
aG91ciBpcyBudWxsIG9yIHZfbWF4X3Blcl9kYXkgaXMgbnVsbCB0aGVuCiAgICByZXR1cm4gcXVl
cnkgc2VsZWN0ICdyZWZ1c2VkJzo6dGV4dDsKICAgIHJldHVybjsKICBlbmQgaWY7CgogIC0tIFBl
ci1tZW1vcmlhbCBzZXJpYWxpemF0aW9uIHBvaW50OiBmcm9tIGhlcmUgdG8gY29tbWl0LCBvbmUg
ZGVwb3NpdCBhdAogIC0tIGEgdGltZSBmb3IgdGhpcyBtZW1vcmlhbC4KICBpbnNlcnQgaW50byBw
dWJsaWMuc3ltYm9saWNfb2ZmZXJpbmdfcmF0ZV9saW1pdHMgKG1lbW9yaWFsX2lkLCBob3VyX3dp
bmRvd19zdGFydGVkX2F0LCBkYXlfd2luZG93X3N0YXJ0ZWRfYXQpCiAgdmFsdWVzICh2X21lbW9y
aWFsX2lkLCB2X25vdywgdl9ub3cpCiAgb24gY29uZmxpY3QgKG1lbW9yaWFsX2lkKSBkbyBub3Ro
aW5nOwoKICBzZWxlY3QgKiBpbnRvIHZfbGltaXRzCiAgICBmcm9tIHB1YmxpYy5zeW1ib2xpY19v
ZmZlcmluZ19yYXRlX2xpbWl0cyBhcyByCiAgIHdoZXJlIHIubWVtb3JpYWxfaWQgPSB2X21lbW9y
aWFsX2lkCiAgIGZvciB1cGRhdGU7CgogIGlmIGV4aXN0cyAoCiAgICBzZWxlY3QgMQogICAgICBm
cm9tIHB1YmxpYy5zeW1ib2xpY19vZmZlcmluZ3MgYXMgbwogICAgIHdoZXJlIG8ubWVtb3JpYWxf
aWQgPSB2X21lbW9yaWFsX2lkCiAgICAgICBhbmQgby5pZGVtcG90ZW5jeV9rZXkgPSBwX2lkZW1w
b3RlbmN5X2tleQogICkgdGhlbgogICAgcmV0dXJuIHF1ZXJ5IHNlbGVjdCAnZHVwbGljYXRlJzo6
dGV4dDsKICAgIHJldHVybjsKICBlbmQgaWY7CgogIGlmIHZfbGltaXRzLmhvdXJfd2luZG93X3N0
YXJ0ZWRfYXQgPD0gdl9ub3cgLSBpbnRlcnZhbCAnMSBob3VyJyB0aGVuCiAgICB2X2xpbWl0cy5o
b3VyX3dpbmRvd19zdGFydGVkX2F0IDo9IHZfbm93OwogICAgdl9saW1pdHMuaG91cl9jb3VudCA6
PSAwOwogIGVuZCBpZjsKICBpZiB2X2xpbWl0cy5kYXlfd2luZG93X3N0YXJ0ZWRfYXQgPD0gdl9u
b3cgLSBpbnRlcnZhbCAnMSBkYXknIHRoZW4KICAgIHZfbGltaXRzLmRheV93aW5kb3dfc3RhcnRl
ZF9hdCA6PSB2X25vdzsKICAgIHZfbGltaXRzLmRheV9jb3VudCA6PSAwOwogIGVuZCBpZjsKCiAg
aWYgdl9saW1pdHMuaG91cl9jb3VudCA+PSB2X21heF9wZXJfaG91ciBvciB2X2xpbWl0cy5kYXlf
Y291bnQgPj0gdl9tYXhfcGVyX2RheSB0aGVuCiAgICAtLSBLZWVwIGFueSB3aW5kb3cgcmVzZXQg
anVzdCBjb21wdXRlZDsgbmV2ZXIgY291bnQgdGhlIHJlZnVzYWwuCiAgICB1cGRhdGUgcHVibGlj
LnN5bWJvbGljX29mZmVyaW5nX3JhdGVfbGltaXRzCiAgICAgICBzZXQgaG91cl93aW5kb3dfc3Rh
cnRlZF9hdCA9IHZfbGltaXRzLmhvdXJfd2luZG93X3N0YXJ0ZWRfYXQsCiAgICAgICAgICAgaG91
cl9jb3VudCA9IHZfbGltaXRzLmhvdXJfY291bnQsCiAgICAgICAgICAgZGF5X3dpbmRvd19zdGFy
dGVkX2F0ID0gdl9saW1pdHMuZGF5X3dpbmRvd19zdGFydGVkX2F0LAogICAgICAgICAgIGRheV9j
b3VudCA9IHZfbGltaXRzLmRheV9jb3VudCwKICAgICAgICAgICB1cGRhdGVkX2F0ID0gdl9ub3cK
ICAgICB3aGVyZSBtZW1vcmlhbF9pZCA9IHZfbWVtb3JpYWxfaWQ7CiAgICByZXR1cm4gcXVlcnkg
c2VsZWN0ICdyYXRlX2xpbWl0ZWQnOjp0ZXh0OwogICAgcmV0dXJuOwogIGVuZCBpZjsKCiAgdXBk
YXRlIHB1YmxpYy5zeW1ib2xpY19vZmZlcmluZ19yYXRlX2xpbWl0cwogICAgIHNldCBob3VyX3dp
bmRvd19zdGFydGVkX2F0ID0gdl9saW1pdHMuaG91cl93aW5kb3dfc3RhcnRlZF9hdCwKICAgICAg
ICAgaG91cl9jb3VudCA9IHZfbGltaXRzLmhvdXJfY291bnQgKyAxLAogICAgICAgICBkYXlfd2lu
ZG93X3N0YXJ0ZWRfYXQgPSB2X2xpbWl0cy5kYXlfd2luZG93X3N0YXJ0ZWRfYXQsCiAgICAgICAg
IGRheV9jb3VudCA9IHZfbGltaXRzLmRheV9jb3VudCArIDEsCiAgICAgICAgIHVwZGF0ZWRfYXQg
PSB2X25vdwogICB3aGVyZSBtZW1vcmlhbF9pZCA9IHZfbWVtb3JpYWxfaWQ7CgogIGluc2VydCBp
bnRvIHB1YmxpYy5zeW1ib2xpY19vZmZlcmluZ3MgKG1lbW9yaWFsX2lkLCBraW5kLCBpZGVtcG90
ZW5jeV9rZXksIGNyZWF0ZWRfYXQpCiAgdmFsdWVzICh2X21lbW9yaWFsX2lkLCBwX2tpbmQsIHBf
aWRlbXBvdGVuY3lfa2V5LCB2X25vdyk7CgogIHJldHVybiBxdWVyeSBzZWxlY3QgJ3JlY29yZGVk
Jzo6dGV4dDsKZW5kOwokJDsKCnJldm9rZSBhbGwgb24gZnVuY3Rpb24gcHVibGljLnJlY29yZF9z
eW1ib2xpY19vZmZlcmluZ192MSh0ZXh0LCB0ZXh0LCB1dWlkKSBmcm9tIHB1YmxpYywgYW5vbiwg
YXV0aGVudGljYXRlZCwgc2VydmljZV9yb2xlOwpncmFudCBleGVjdXRlIG9uIGZ1bmN0aW9uIHB1
YmxpYy5yZWNvcmRfc3ltYm9saWNfb2ZmZXJpbmdfdjEodGV4dCwgdGV4dCwgdXVpZCkgdG8gc2Vy
dmljZV9yb2xlOwoKZHJvcCBmdW5jdGlvbiBwdWJsaWMuc3ltYm9saWNfZ2VzdHVyZV9vZmZlcmVk
X3YxKHRleHQsIHRleHQpOwphbHRlciB0YWJsZSBwdWJsaWMuc3ltYm9saWNfb2ZmZXJpbmdzIGRy
b3AgY29uc3RyYWludCBzeW1ib2xpY19vZmZlcmluZ3Nfa2luZF9jaGVjazsKYWx0ZXIgdGFibGUg
cHVibGljLnN5bWJvbGljX29mZmVyaW5ncyBhZGQgY29uc3RyYWludCBzeW1ib2xpY19vZmZlcmlu
Z3Nfa2luZF9jaGVjawogIGNoZWNrIChraW5kIGluICgnYm91Z2llJywgJ2x5cycsICdjb2V1cicp
KTsKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261227090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261227090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261227090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 100
            then 'OK — retour arrière 4/5 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
