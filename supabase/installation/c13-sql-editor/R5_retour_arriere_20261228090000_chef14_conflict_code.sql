-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 5/5 — 20261228090000_chef14_conflict_code
-- =====================================================================
-- Source : supabase/rollbacks/20261228090000_chef14_conflict_code.down.sql
-- SHA-256 du fichier : d0172d3a4019b14ea2d8df7af086f78beaf094294d644b0f43dbcd7ba5703ea2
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
  c_version  constant text := '20261228090000';
  c_count    constant integer := 102;
  c_sha256   constant text := 'd0172d3a4019b14ea2d8df7af086f78beaf094294d644b0f43dbcd7ba5703ea2';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261228090000_chef14_conflict_code.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gSEVSSVRBR0UgSE9NTUFHRSDigJQgUUctUVVBTC0wMSA6IFJFVE9VUiBBUlJJw4hSRSBkdSBj
b2RlIGRlIGNvbmZsaXQuCi0tCi0tIE5FIEZBSVQgUEFTIFBBUlRJRSBERVMgTUlHUkFUSU9OUyA6
IGphbWFpcyBhcHBsaXF1w6kgYXV0b21hdGlxdWVtZW50LAotLSB1bmlxdWVtZW50IHN1ciBkw6lj
aXNpb24gZXhwbGljaXRlIGR1IFFHLiBSZW5kIGF1eCAyMSBmb25jdGlvbnMgbGV1ciBjb2RlIDQw
MDAxLAotLSBkb25jIGxlIHJlamV1IHNhbnMgZmluIHNvdXMgdW4gUG9zdGdSRVNUIGFudMOpcmll
dXIgw6AgMTYgOiDDoCBuJ2VtcGxveWVyIHF1ZSBwb3VyCi0tIHJldGlyZXIgZW5zdWl0ZSBsZXMg
bWlncmF0aW9ucyBkdSBsb3QuIEF1Y3VuZSBkb25uw6llIHRvdWNow6llLiBMYSBjb25maXJtYXRp
b24KLS0gVVgtSCwgcXVpIHNvcnQgZW4gSEE0MDkgZGVwdWlzIHRvdWpvdXJzLCBuJ2VzdCBwYXMg
ZGFucyBsYSBsaXN0ZS4KYmVnaW47CgpkbyAkY29uZmxpdHMkCmRlY2xhcmUKICBjX2ZvbmN0aW9u
cyBjb25zdGFudCB0ZXh0W10gOj0gYXJyYXlbCiAgICAnY29tbWl0X21lbW9yaWFsX2FydGlzdGlj
X2lkZW50aXR5X3YxJywgJ2NvbW1pdF9tZW1vcmlhbF9jb25maWd1cmF0aW9uX2VkaXRfdjEnLCAn
Y29tbWl0X21lbW9yaWFsX2RyYWZ0X2VkaXRfdjEnLAogICAgJ2NvbW1pdF9tZW1vcmlhbF9wdWJs
aWNhdGlvbl92MScsICdjb21taXRfbWVtb3JpYWxfcHVibGljYXRpb25fdjInLCAnY29tbWl0X21l
bW9yaWFsX3B1YmxpY2F0aW9uX3YzJywKICAgICdjb21taXRfbWVtb3JpYWxfcHVibGljYXRpb25f
djQnLCAnY29tbWl0X21lbW9yaWFsX3B1YmxpY2F0aW9uX3Y1JywgJ2NvbW1pdF9tZW1vcmlhbF9y
ZXB1YmxpY2F0aW9uX3YxJywKICAgICdmaW5hbGl6ZV9tZW1vcmlhbF9tZWRpYV91cGxvYWRfdjEn
LCAnZmluaXNoX2dhbGxlcnlfbWVkaWFfcmV0aXJlbWVudF92MScsICdmaW5pc2hfaGVyb19tZWRp
YV9yZXRpcmVtZW50X3YxJywKICAgICdmaW5pc2hfcGVuZGluZ19tZWRpYV9jbGVhbnVwX3YxJywg
J2ZpbmlzaF9zY2hlZHVsZWRfbWVkaWFfY2xlYW51cF92MScsICdndWFyZF9uZXdfbWVtb3JpYWxf
cGhvdG9fcmVmZXJlbmNlc192MScsCiAgICAnZ3VhcmRfcHVibGlzaGluZ19wZW5kaW5nX2hlcm9f
Y2xlYW51cF92MScsICdndWFyZF9yZXRpcmluZ19tZWRpYV9yZWZlcmVuY2VzX3YxJywgJ3JlY29y
ZF9tZWRpYV9hbGJ1bV92YXJpYW50X3YxJywKICAgICdyZXNlcnZlX2dhbGxlcnlfbWVkaWFfcmV0
aXJlbWVudF92MScsICdyZXNlcnZlX2hlcm9fbWVkaWFfcmV0aXJlbWVudF92MScsICdyZXNlcnZl
X3BlbmRpbmdfbWVkaWFfY2xlYW51cF92MSddOwogIGNfYW5jaWVuICBjb25zdGFudCB0ZXh0IDo9
ICcoZXJyY29kZVxzKj1ccyopJydIQTQwOScnJzsKICBjX25vdXZlYXUgY29uc3RhbnQgdGV4dCA6
PSAnXDEnJzQwMDAxJycnOwogIHZfZmFpdGVzIGludGVnZXIgOj0gMDsKICB2X2Ryb2l0IHJlY29y
ZDsKICB2X2FwcmVzIHBnX2NhdGFsb2cucGdfcHJvYyVyb3d0eXBlOwogIGYgcmVjb3JkOwpiZWdp
bgogIGZvciBmIGluCiAgICBzZWxlY3QgcC5vaWQsIHAub2lkOjpyZWdwcm9jZWR1cmU6OnRleHQg
YXMgbm9tLCBwLnByb293bmVyLCBwLnByb3NyYywKICAgICAgICAgICBjb2FsZXNjZShwLnByb2Fj
bCwgYWNsZGVmYXVsdCgnZicsIHAucHJvb3duZXIpKSBhcyBkcm9pdHMsCiAgICAgICAgICAgLS0g
cHJvYXJnZGVmYXVsdHMgZ2FyZGUgdW5lIHBvc2l0aW9uIGRlIGxlY3R1cmUgaW50ZXJuZSA6IGxl
cyBhcmd1bWVudHMgc2UgY29tcGFyZW50IGVuIGNsYWlyLgogICAgICAgICAgIHRvX2pzb25iKHAp
IC0gJ3Byb3NyYycgLSAncHJvYWNsJyAtICdwcm9hcmdkZWZhdWx0cycgYXMgZmljaGUsIHBnX2dl
dF9mdW5jdGlvbl9hcmd1bWVudHMocC5vaWQpIGFzIGFyZ3VtZW50cwogICAgICBmcm9tIHBnX2Nh
dGFsb2cucGdfcHJvYyBwCiAgICAgd2hlcmUgcC5wcm9uYW1lc3BhY2UgPSAncHVibGljJzo6cmVn
bmFtZXNwYWNlIGFuZCBwLnByb25hbWUgPSBhbnkgKGNfZm9uY3Rpb25zKSBhbmQgcC5wcm9zcmMg
fiBjX2FuY2llbgogICAgIG9yZGVyIGJ5IDIKICBsb29wCiAgICBleGVjdXRlIHJlZ2V4cF9yZXBs
YWNlKHBnX2dldF9mdW5jdGlvbmRlZihmLm9pZCksIGNfYW5jaWVuLCBjX25vdXZlYXUsICdnJyk7
CiAgICBmb3Igdl9kcm9pdCBpbgogICAgICBzZWxlY3QgYS5ncmFudGVlOjpyZWdyb2xlOjp0ZXh0
IGFzIHJvbGUgZnJvbSBhY2xleHBsb2RlKGYuZHJvaXRzKSBhCiAgICAgICB3aGVyZSBhLmdyYW50
ZWUgbm90IGluICgwLCBmLnByb293bmVyKSBhbmQgYS5wcml2aWxlZ2VfdHlwZSA9ICdFWEVDVVRF
JwogICAgbG9vcAogICAgICBleGVjdXRlIGZvcm1hdCgnZ3JhbnQgZXhlY3V0ZSBvbiBmdW5jdGlv
biAlcyB0byAlcycsIGYubm9tLCB2X2Ryb2l0LnJvbGUpOwogICAgZW5kIGxvb3A7CgogICAgc2Vs
ZWN0ICogaW50byBzdHJpY3Qgdl9hcHJlcyBmcm9tIHBnX2NhdGFsb2cucGdfcHJvYyB3aGVyZSBv
aWQgPSBmLm9pZDsKICAgIGlmIHZfYXByZXMucHJvc3JjIGlzIGRpc3RpbmN0IGZyb20gcmVnZXhw
X3JlcGxhY2UoZi5wcm9zcmMsIGNfYW5jaWVuLCBjX25vdXZlYXUsICdnJykKICAgICAgIG9yIHRv
X2pzb25iKHZfYXByZXMpIC0gJ3Byb3NyYycgLSAncHJvYWNsJyAtICdwcm9hcmdkZWZhdWx0cycg
aXMgZGlzdGluY3QgZnJvbSBmLmZpY2hlCiAgICAgICBvciBwZ19nZXRfZnVuY3Rpb25fYXJndW1l
bnRzKGYub2lkKSBpcyBkaXN0aW5jdCBmcm9tIGYuYXJndW1lbnRzCiAgICAgICBvciAoc2VsZWN0
IGFycmF5X2FnZyhhOjp0ZXh0IG9yZGVyIGJ5IGE6OnRleHQpIGZyb20gdW5uZXN0KHZfYXByZXMu
cHJvYWNsKSBhKQogICAgICAgICAgaXMgZGlzdGluY3QgZnJvbSAoc2VsZWN0IGFycmF5X2FnZyhh
Ojp0ZXh0IG9yZGVyIGJ5IGE6OnRleHQpIGZyb20gdW5uZXN0KGYuZHJvaXRzKSBhKSB0aGVuCiAg
ICAgIHJhaXNlIGV4Y2VwdGlvbiAnY29uZmxpdHMgOiAlIGF1cmFpdCBjaGFuZ8OpIGF1LWRlbMOg
IGRlIHNvbiBjb2RlIGRlIGNvbmZsaXQnLCBmLm5vbTsKICAgIGVuZCBpZjsKICAgIHZfZmFpdGVz
IDo9IHZfZmFpdGVzICsgMTsKICBlbmQgbG9vcDsKCiAgaWYgdl9mYWl0ZXMgPD4gY2FyZGluYWxp
dHkoY19mb25jdGlvbnMpIHRoZW4KICAgIHJhaXNlIGV4Y2VwdGlvbiAnY29uZmxpdHMgOiAlIGZv
bmN0aW9ucyB0cm91dsOpZXMsICUgYXR0ZW5kdWVzJywgdl9mYWl0ZXMsIGNhcmRpbmFsaXR5KGNf
Zm9uY3Rpb25zKTsKICBlbmQgaWY7CmVuZAokY29uZmxpdHMkOwoKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261228090000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261228090000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261228090000')
             and (select count(*) from supabase_migrations.schema_migrations) = 101
            then 'OK — retour arrière 5/5 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
