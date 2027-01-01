-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 1/2 — 20270101090000_chef07_music
-- =====================================================================
-- Source : supabase/rollbacks/20270101090000_chef07_music.down.sql
-- SHA-256 du fichier : 1f2bd4134dcfada0b7944a1cb1fc08bf919e3cd4491913c59c150e83ba81db5f
-- Uniquement sur décision du QG. Ordre inverse : 2, 1.
--
-- Le script du dépôt REFUSE lui-même dès qu'une chanson a été importée
-- (« rollback refused ») : rien n'est modifié. Le retour se fait alors
-- par l'application seule (ancienne publication Netlify).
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
  c_version  constant text := '20270101090000';
  c_count    constant integer := 105;
  c_sha256   constant text := '1f2bd4134dcfada0b7944a1cb1fc08bf919e3cd4491913c59c150e83ba81db5f';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20270101090000_chef07_music.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gSEVSSVRBR0UgSE9NTUFHRSDigJQgMDctTVVTSVFVRSA6IFJFVE9VUiBBUlJJw4hSRS4KLS0K
LS0gTkUgRkFJVCBQQVMgUEFSVElFIERFUyBNSUdSQVRJT05TIDogamFtYWlzIGFwcGxpcXXDqSBh
dXRvbWF0aXF1ZW1lbnQsCi0tIHVuaXF1ZW1lbnQgc3VyIGTDqWNpc2lvbiBleHBsaWNpdGUgZHUg
UUcsIGFwcsOocyByZXRyYWl0IGR1IGNvZGUgYXBwbGljYXRpZi4KLS0KLS0gUkVGVVNFIGRlIHMn
YXBwbGlxdWVyIHRhbnQgcXUndW5lIG11c2lxdWUgYSDDqXTDqSBpbXBvcnTDqWUgOiBzZXMgZmlj
aGllcnMsIGxlcwotLSBkw6ljbGFyYXRpb25zIGRlcyBmYW1pbGxlcyBldCBsZXMgc2lnbmFsZW1l
bnRzIHNlcmFpZW50IHBlcmR1cyBzYW5zIHRyYWNlLgpiZWdpbjsKbG9jayB0YWJsZSBwdWJsaWMu
bWVtb3JpYWxfbXVzaWMgaW4gYWNjZXNzIGV4Y2x1c2l2ZSBtb2RlOwpkbyAkJApiZWdpbgogIGlm
IGV4aXN0cyAoc2VsZWN0IGZyb20gcHVibGljLm1lbW9yaWFsX211c2ljKQogICAgIG9yIGV4aXN0
cyAoc2VsZWN0IGZyb20gcHVibGljLm1lbW9yaWFsX211c2ljX21vZGVyYXRpb24pCiAgICAgb3Ig
ZXhpc3RzIChzZWxlY3QgZnJvbSBwdWJsaWMubWVtb3JpYWxfZHJhZnRzIHdoZXJlIGNvbnRlbnQg
PyAnbXVzaWMnKQogICAgIG9yIGV4aXN0cyAoc2VsZWN0IGZyb20gcHVibGljLm1lbW9yaWFsX3B1
Ymxpc2hlZF9zbmFwc2hvdHMgd2hlcmUgY29udGVudCA/ICdtdXNpYycpIHRoZW4KICAgIHJhaXNl
IGV4Y2VwdGlvbiAncm9sbGJhY2sgcmVmdXNlZDogbWVtb3JpYWwgbXVzaWMgaXMgaW4gdXNlJyB1
c2luZyBlcnJjb2RlID0gJzIzNTE0JzsKICBlbmQgaWY7CmVuZDsKJCQ7CmRyb3AgdHJpZ2dlciBt
ZW1vcmlhbF9kZWxldGlvbl9xdWV1ZV9wdXJnZV9tdXNpYyBvbiBwdWJsaWMubWVtb3JpYWxfZGVs
ZXRpb25fcXVldWU7CmRyb3AgdHJpZ2dlciBtZW1vcmlhbF9zbmFwc2hvdHNfcmV0aXJlX211c2lj
IG9uIHB1YmxpYy5tZW1vcmlhbF9wdWJsaXNoZWRfc25hcHNob3RzOwpkcm9wIHRyaWdnZXIgbWVt
b3JpYWxfZHJhZnRzX3JldGlyZV9tdXNpYyBvbiBwdWJsaWMubWVtb3JpYWxfZHJhZnRzOwpkcm9w
IHRyaWdnZXIgbWVtb3JpYWxfc25hcHNob3RzX3p6X2d1YXJkX211c2ljIG9uIHB1YmxpYy5tZW1v
cmlhbF9wdWJsaXNoZWRfc25hcHNob3RzOwpkcm9wIHRyaWdnZXIgbWVtb3JpYWxfZHJhZnRzX3p6
X2d1YXJkX211c2ljIG9uIHB1YmxpYy5tZW1vcmlhbF9kcmFmdHM7CmRyb3AgdGFibGUgcHVibGlj
Lm1lbW9yaWFsX211c2ljX3RyYWZmaWMsIHB1YmxpYy5tZW1vcmlhbF9tdXNpY19saW1pdHMsCiAg
cHVibGljLm1lbW9yaWFsX211c2ljX3JlcG9ydHMsIHB1YmxpYy5tZW1vcmlhbF9tdXNpY19tb2Rl
cmF0aW9uLCBwdWJsaWMubWVtb3JpYWxfbXVzaWNfZGVjbGFyYXRpb25zLCBwdWJsaWMubWVtb3Jp
YWxfbXVzaWM7CmRyb3AgZnVuY3Rpb24KICBwdWJsaWMuZmluaXNoX21lbW9yaWFsX211c2ljX2Ns
ZWFudXBfdjEodXVpZCwgdXVpZCwgYm9vbGVhbiksCiAgcHVibGljLmNsYWltX21lbW9yaWFsX211
c2ljX2NsZWFudXBfdjEodXVpZCwgaW50ZWdlciksCiAgcHVibGljLmFkbWluX211c2ljX21vZGVy
YXRlX3YxKHV1aWQsIHV1aWQsIHRleHQsIHV1aWQsIHRleHQpLAogIHB1YmxpYy5hZG1pbl9tdXNp
Y19yZWFkX3YxKHRleHQsIGludGVnZXIsIGludGVnZXIpLAogIHB1YmxpYy5yZXBvcnRfbWVtb3Jp
YWxfbXVzaWNfdjEodGV4dCwgdGV4dCwgdGV4dCwgdGV4dCksCiAgcHVibGljLmlzc3VlX3B1Ymxp
Y19tZW1vcmlhbF9tdXNpY192MSh0ZXh0KSwgcHVibGljLnJlYWRfcHVibGljX21lbW9yaWFsX211
c2ljX3YxKHRleHQpLAogIHB1YmxpYy5tZW1vcmlhbF9tdXNpY193aXRoaW5fbGltaXRzX3YxKHV1
aWQpLAogIHB1YmxpYy5yZWFkX21lbW9yaWFsX211c2ljX3YxKHV1aWQsIHV1aWQpLAogIHB1Ymxp
Yy5jb21wbGV0ZV9tZW1vcmlhbF9tdXNpY192MSh1dWlkLCB1dWlkLCB1dWlkLCB1dWlkLCB0ZXh0
LCB0ZXh0KSwKICBwdWJsaWMuYmVnaW5fbWVtb3JpYWxfbXVzaWNfdjEodXVpZCwgdXVpZCwgdGV4
dCwgaW50ZWdlciwgaW50ZWdlciwgdGV4dCksCiAgcHVibGljLnB1cmdlX21lbW9yaWFsX211c2lj
X3YxKCksIHB1YmxpYy5yZXRpcmVfZGV0YWNoZWRfbWVtb3JpYWxfbXVzaWNfdjEoKSwKICBwdWJs
aWMuZ3VhcmRfbWVtb3JpYWxfbXVzaWNfcmVmZXJlbmNlX3YxKCksIHB1YmxpYy5tZW1vcmlhbF9j
b250ZW50X211c2ljX3YxKGpzb25iKSwKICBwdWJsaWMua2VlcF9tZW1vcmlhbF9tdXNpY19kZWNs
YXJhdGlvbl92MSgpOwpkbyAkJApiZWdpbgogIGlmIHRvX3JlZ2NsYXNzKCdzdG9yYWdlLmJ1Y2tl
dHMnKSBpcyBub3QgbnVsbCBhbmQgZXhpc3RzIChzZWxlY3QgZnJvbSBpbmZvcm1hdGlvbl9zY2hl
bWEuY29sdW1ucwogICAgICB3aGVyZSB0YWJsZV9zY2hlbWEgPSAnc3RvcmFnZScgYW5kIHRhYmxl
X25hbWUgPSAnYnVja2V0cycgYW5kIGNvbHVtbl9uYW1lID0gJ2FsbG93ZWRfbWltZV90eXBlcycp
IHRoZW4KICAgIGV4ZWN1dGUgJHEkdXBkYXRlIHN0b3JhZ2UuYnVja2V0cyBzZXQgYWxsb3dlZF9t
aW1lX3R5cGVzID0gYXJyYXlfcmVtb3ZlKGFsbG93ZWRfbWltZV90eXBlcywgJ2F1ZGlvL21wZWcn
KSB3aGVyZSBpZCA9ICdtZW1vcmlhbC1tZWRpYSckcSQ7CiAgZW5kIGlmOwplbmQ7CiQkOwpub3Rp
ZnkgcGdyc3QsICdyZWxvYWQgc2NoZW1hJzsKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20270101090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20270101090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20270101090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 104
            then 'OK — retour arrière 1/2 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
