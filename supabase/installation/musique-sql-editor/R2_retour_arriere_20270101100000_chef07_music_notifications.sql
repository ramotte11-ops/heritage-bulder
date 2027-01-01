-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 2/2 — 20270101100000_chef07_music_notifications
-- =====================================================================
-- Source : supabase/rollbacks/20270101100000_chef07_music_notifications.down.sql
-- SHA-256 du fichier : e444bfd53386728ba1ddcdbbdce53c0b1e6aa747f01e25f7facf6bfe5a879ead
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
  c_version  constant text := '20270101100000';
  c_count    constant integer := 106;
  c_sha256   constant text := 'e444bfd53386728ba1ddcdbbdce53c0b1e6aa747f01e25f7facf6bfe5a879ead';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20270101100000_chef07_music_notifications.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gSEVSSVRBR0UgSE9NTUFHRSDigJQgMDctTVVTSVFVRSA6IFJFVE9VUiBBUlJJw4hSRSBkZXMg
bm90aWZpY2F0aW9ucyBtdXNpY2FsZXMuCi0tCi0tIE5FIEZBSVQgUEFTIFBBUlRJRSBERVMgTUlH
UkFUSU9OUyA6IGphbWFpcyBhcHBsaXF1w6kgYXV0b21hdGlxdWVtZW50LAotLSB1bmlxdWVtZW50
IHN1ciBkw6ljaXNpb24gZXhwbGljaXRlIGR1IFFHLiDDgCBhcHBsaXF1ZXIgQVZBTlQgbGUgcmV0
b3VyIGFycmnDqHJlCi0tIGRlIDIwMjcwMTAxMDkwMDAwX2NoZWYwN19tdXNpYy4gUsOpdGFibGl0
IMOgIGwnaWRlbnRpcXVlIGxhIGZvbmN0aW9uIGRlCi0tIDIwMjYxMjI1MTAwMDAwX2NoZWYxMl90
ZWNobmljYWxfd2F0Y2guc3FsLiBTZXVsZXMgbGVzIG1hcnF1ZXMgwqsgbHVlIMK7IGRlcyBzaWdu
YWxlbWVudHMgbXVzaWNhdXgKLS0gc29udCBlZmZhY8OpZXMgOyBsZXMgc2lnbmFsZW1lbnRzIGV1
eC1tw6ptZXMgcmVzdGVudC4KYmVnaW47CgpkZWxldGUgZnJvbSBwdWJsaWMuYWRtaW5fbm90aWZp
Y2F0aW9uX3JlYWRzIHdoZXJlIG5vdGlmaWNhdGlvbl9pZCB+ICdeKG11c2ljfGxpc3RlbnN8Y2Vp
bGluZyk6JzsKYWx0ZXIgdGFibGUgcHVibGljLmFkbWluX25vdGlmaWNhdGlvbl9yZWFkcyBkcm9w
IGNvbnN0cmFpbnQgYWRtaW5fbm90aWZpY2F0aW9uX3JlYWRzX25vdGlmaWNhdGlvbl9pZF9jaGVj
azsKYWx0ZXIgdGFibGUgcHVibGljLmFkbWluX25vdGlmaWNhdGlvbl9yZWFkcyBhZGQgY29uc3Ry
YWludCBhZG1pbl9ub3RpZmljYXRpb25fcmVhZHNfbm90aWZpY2F0aW9uX2lkX2NoZWNrCiAgY2hl
Y2sgKG5vdGlmaWNhdGlvbl9pZCB+ICdeKGNyZWF0ZWR8a2V5fHB1Ymxpc2hlZHxwdXJjaGFzZXxj
b252ZXJzaW9ufHZpZ2lsYW5jZXxpbmNpZGVudHxjbG9zZWQpOlswLTlhLWYtXXszNn0kJyk7Cgpj
cmVhdGUgb3IgcmVwbGFjZSBmdW5jdGlvbiBwdWJsaWMuYWRtaW5fbm90aWZpY2F0aW9uX2ZhY3Rz
X3YxKAogIHBfZnJvbSB0aW1lc3RhbXB0eiwgcF91bnRpbCB0aW1lc3RhbXB0eiwgcF9iZWZvcmVf
aWQgdGV4dCwgcF9saW1pdCBpbnRlZ2VyCikgcmV0dXJucyB0YWJsZSAoaWQgdGV4dCwga2luZCB0
ZXh0LCBkZXRhaWwgdGV4dCwgbWVtb3JpYWxfaWQgdXVpZCwgYXQgdGltZXN0YW1wdHopCmxhbmd1
YWdlIHNxbCBzdGFibGUgc2VjdXJpdHkgZGVmaW5lciBzZXQgc2VhcmNoX3BhdGggPSAnJwphcyAk
JAogIHdpdGggc3RhcnRlZCBhcyAoc2VsZWN0IHMuc3RhcnRlZF9hdCBmcm9tIHB1YmxpYy5hZG1p
bl9ub3RpZmljYXRpb25fc2V0dGluZ3MgcykKICBzZWxlY3QgZi5pZCwgZi5raW5kLCBmLmRldGFp
bCwgZi5tZW1vcmlhbF9pZCwgZi5hdCBmcm9tICgKICAgIC0tIENyw6lhdGlvbnMuIFVuIGRyb2l0
IMKrIGNvbXBsZXQgwrsgw6AgbCdvcmlnaW5lIHZpZW50IHRvdWpvdXJzIGQndW5lIGNsw6kuCiAg
ICAoc2VsZWN0IHguKiBmcm9tICgKICAgICAgc2VsZWN0IGNhc2Ugd2hlbiBlLmFjY2Vzc19sZXZl
bCA9ICdhdmlzJyB0aGVuICdjcmVhdGVkOicgfHwgbS5pZCBlbHNlICdrZXk6JyB8fCBlLmlkIGVu
ZCBhcyBpZCwKICAgICAgICBjYXNlIHdoZW4gZS5hY2Nlc3NfbGV2ZWwgPSAnYXZpcycgdGhlbiAn
Y3JlYXRlZCcgZWxzZSAna2V5X2FjdGl2YXRlZCcgZW5kIGFzIGtpbmQsCiAgICAgICAgY2FzZSB3
aGVuIGUuYWNjZXNzX2xldmVsID0gJ2F2aXMnIHRoZW4gJ2ZyZWUnIGVsc2UgJ25ld19tZW1vcmlh
bCcgZW5kIGFzIGRldGFpbCwKICAgICAgICBtLmlkIGFzIG1lbW9yaWFsX2lkLCBtLmNyZWF0ZWRf
YXQgYXMgYXQKICAgICAgZnJvbSBwdWJsaWMubWVtb3JpYWxzIG0gam9pbiBwdWJsaWMuZW50aXRs
ZW1lbnRzIGUgb24gZS5pZCA9IG0uZW50aXRsZW1lbnRfaWQKICAgICAgd2hlcmUgbS5jcmVhdGVk
X2F0ID49IHBfZnJvbSBhbmQgbS5jcmVhdGVkX2F0IDw9IHBfdW50aWwpIHgKICAgICB3aGVyZSB4
LmF0IDwgcF91bnRpbCBvciBwX2JlZm9yZV9pZCBpcyBudWxsIG9yIHguaWQgY29sbGF0ZSAiQyIg
PCBwX2JlZm9yZV9pZAogICAgIG9yZGVyIGJ5IHguYXQgZGVzYywgeC5pZCBjb2xsYXRlICJDIiBk
ZXNjIGxpbWl0IHBfbGltaXQpCiAgICB1bmlvbiBhbGwKICAgIC0tIFByZW1pw6hyZXMgcHVibGlj
YXRpb25zLCBhdmVjIGwnb2ZmcmUgYXUgbW9tZW50IGRlIHB1YmxpZXIuCiAgICAoc2VsZWN0IHgu
KiBmcm9tICgKICAgICAgc2VsZWN0ICdwdWJsaXNoZWQ6JyB8fCBtLmlkIGFzIGlkLCAncHVibGlz
aGVkJzo6dGV4dCBhcyBraW5kLAogICAgICAgIGNhc2Ugd2hlbiBlLmFjY2Vzc19sZXZlbCA9ICdj
b21wbGV0JyBvciBtLmFjY2Vzc19sZXZlbF9jaGFuZ2VkX2F0IDw9IG0uZmlyc3RfcHVibGlzaGVk
X2F0CiAgICAgICAgICB0aGVuICdwcmVtaXVtJyBlbHNlICdmcmVlJyBlbmQgYXMgZGV0YWlsLAog
ICAgICAgIG0uaWQgYXMgbWVtb3JpYWxfaWQsIG0uZmlyc3RfcHVibGlzaGVkX2F0IGFzIGF0CiAg
ICAgIGZyb20gcHVibGljLm1lbW9yaWFscyBtIGpvaW4gcHVibGljLmVudGl0bGVtZW50cyBlIG9u
IGUuaWQgPSBtLmVudGl0bGVtZW50X2lkCiAgICAgIHdoZXJlIG0uZmlyc3RfcHVibGlzaGVkX2F0
ID49IHBfZnJvbSBhbmQgbS5maXJzdF9wdWJsaXNoZWRfYXQgPD0gcF91bnRpbCkgeAogICAgIHdo
ZXJlIHguYXQgPCBwX3VudGlsIG9yIHBfYmVmb3JlX2lkIGlzIG51bGwgb3IgeC5pZCBjb2xsYXRl
ICJDIiA8IHBfYmVmb3JlX2lkCiAgICAgb3JkZXIgYnkgeC5hdCBkZXNjLCB4LmlkIGNvbGxhdGUg
IkMiIGRlc2MgbGltaXQgcF9saW1pdCkKICAgIHVuaW9uIGFsbAogICAgLS0gQWNoYXRzIGVuY2Fp
c3PDqXMgOiBqYW1haXMgdW4gdGVzdCwgamFtYWlzIHVuZSBjb21tYW5kZSBzYW5zIHBhaWVtZW50
LgogICAgKHNlbGVjdCB4LiogZnJvbSAoCiAgICAgIHNlbGVjdCAncHVyY2hhc2U6JyB8fCBvLmlk
IGFzIGlkLCAncHVyY2hhc2UnOjp0ZXh0IGFzIGtpbmQsCiAgICAgICAgY2FzZSB3aGVuIG8uZ3Jh
bnRfc3RhdGUgPSAnZ3JhbnRlZCcgdGhlbiAnZ3JhbnRlZCcgZWxzZSAndG9fY2hlY2snIGVuZCBh
cyBkZXRhaWwsCiAgICAgICAgby5tZW1vcmlhbF9pZCwgby5wYWlkX2F0IGFzIGF0CiAgICAgIGZy
b20gcHVibGljLmNvbW1lcmNlX29yZGVycyBvCiAgICAgIHdoZXJlIG8uZW52aXJvbm1lbnQgPSAn
bGl2ZScgYW5kIG8ucGF5bWVudF9zdGF0ZSA9ICdwYWlkJwogICAgICAgIGFuZCBvLnBhaWRfYXQg
Pj0gcF9mcm9tIGFuZCBvLnBhaWRfYXQgPD0gcF91bnRpbCkgeAogICAgIHdoZXJlIHguYXQgPCBw
X3VudGlsIG9yIHBfYmVmb3JlX2lkIGlzIG51bGwgb3IgeC5pZCBjb2xsYXRlICJDIiA8IHBfYmVm
b3JlX2lkCiAgICAgb3JkZXIgYnkgeC5hdCBkZXNjLCB4LmlkIGNvbGxhdGUgIkMiIGRlc2MgbGlt
aXQgcF9saW1pdCkKICAgIHVuaW9uIGFsbAogICAgLS0gUGFzc2FnZXMgYXUgUHJlbWl1bSA6IHBh
ciBjbMOpLCBvdSBzYW5zIGFjaGF0IGTDqWrDoCBub3RpZmnDqS4KICAgIChzZWxlY3QgeC4qIGZy
b20gKAogICAgICBzZWxlY3QgY2FzZSB3aGVuIGV2LnNvdXJjZSA9ICdhY3RpdmF0aW9uX2tleScg
dGhlbiAna2V5OicgfHwgcmlnaHQoZXYuZXh0ZXJuYWxfcmVmZXJlbmNlLCAzNikKICAgICAgICAg
IGVsc2UgJ2NvbnZlcnNpb246JyB8fCBldi5pZCBlbmQgYXMgaWQsCiAgICAgICAgY2FzZSB3aGVu
IGV2LnNvdXJjZSA9ICdhY3RpdmF0aW9uX2tleScgdGhlbiAna2V5X2FjdGl2YXRlZCcgZWxzZSAn
Y29udmVyc2lvbicgZW5kIGFzIGtpbmQsCiAgICAgICAgY2FzZSB3aGVuIGV2LnNvdXJjZSA9ICdh
Y3RpdmF0aW9uX2tleScgdGhlbiAnY29udmVydGVkJwogICAgICAgICAgd2hlbiBldi5zb3VyY2Ug
PSAnYWRtaW4nIHRoZW4gJ2FkbWluJwogICAgICAgICAgd2hlbiBvLmVudmlyb25tZW50ID0gJ3Rl
c3QnIHRoZW4gJ3Rlc3RfcGF5bWVudCcgZWxzZSAncGF5bWVudCcgZW5kIGFzIGRldGFpbCwKICAg
ICAgICBldi5tZW1vcmlhbF9pZCwgZXYuY3JlYXRlZF9hdCBhcyBhdAogICAgICBmcm9tIHB1Ymxp
Yy5tZW1vcmlhbF9hY2Nlc3NfZXZlbnRzIGV2CiAgICAgIGxlZnQgam9pbiBwdWJsaWMuY29tbWVy
Y2Vfb3JkZXJzIG8gb24gZXYuc291cmNlID0gJ2RpcmVjdF9wYXltZW50JwogICAgICAgIGFuZCBv
Lm1lbW9yaWFsX2lkID0gZXYubWVtb3JpYWxfaWQgYW5kICdzdHJpcGU6JyB8fCBvLmNoZWNrb3V0
X3Nlc3Npb25faWQgPSBldi5leHRlcm5hbF9yZWZlcmVuY2UKICAgICAgd2hlcmUgZXYuZXZlbnQg
PSAnYWNjZXNzLnVwZ3JhZGVkJyBhbmQgZXYuY3JlYXRlZF9hdCA+PSBwX2Zyb20gYW5kIGV2LmNy
ZWF0ZWRfYXQgPD0gcF91bnRpbAogICAgICAgIGFuZCAoby5pZCBpcyBudWxsIG9yIG8uZW52aXJv
bm1lbnQgPD4gJ2xpdmUnIG9yIG8ucGF5bWVudF9zdGF0ZSA8PiAncGFpZCcKICAgICAgICAgICAg
IG9yIG8ucGFpZF9hdCA8IChzZWxlY3Qgc3RhcnRlZF9hdCBmcm9tIHN0YXJ0ZWQpKSkgeAogICAg
IHdoZXJlIHguYXQgPCBwX3VudGlsIG9yIHBfYmVmb3JlX2lkIGlzIG51bGwgb3IgeC5pZCBjb2xs
YXRlICJDIiA8IHBfYmVmb3JlX2lkCiAgICAgb3JkZXIgYnkgeC5hdCBkZXNjLCB4LmlkIGNvbGxh
dGUgIkMiIGRlc2MgbGltaXQgcF9saW1pdCkKICAgIHVuaW9uIGFsbAogICAgLS0gQ2zDqSB1dGls
aXPDqWUgbWFpcyByZXRlbnVlIDogYXVjdW4gcGFzc2FnZSBhdSBQcmVtaXVtLgogICAgKHNlbGVj
dCB4LiogZnJvbSAoCiAgICAgIHNlbGVjdCAna2V5OicgfHwgYy5lbnRpdGxlbWVudF9pZCBhcyBp
ZCwgJ2tleV9hY3RpdmF0ZWQnOjp0ZXh0IGFzIGtpbmQsICdoZWxkJzo6dGV4dCBhcyBkZXRhaWws
CiAgICAgICAgYy5tZW1vcmlhbF9pZCwgYy5jb25zdW1lZF9hdCBhcyBhdAogICAgICBmcm9tIGhl
cml0YWdlX2hoMS5jb25zdW1wdGlvbnMgYwogICAgICB3aGVyZSBjLm91dGNvbWUgPSAnaGVsZCcg
YW5kIGMuY29uc3VtZWRfYXQgPj0gcF9mcm9tIGFuZCBjLmNvbnN1bWVkX2F0IDw9IHBfdW50aWwp
IHgKICAgICB3aGVyZSB4LmF0IDwgcF91bnRpbCBvciBwX2JlZm9yZV9pZCBpcyBudWxsIG9yIHgu
aWQgY29sbGF0ZSAiQyIgPCBwX2JlZm9yZV9pZAogICAgIG9yZGVyIGJ5IHguYXQgZGVzYywgeC5p
ZCBjb2xsYXRlICJDIiBkZXNjIGxpbWl0IHBfbGltaXQpCiAgICB1bmlvbiBhbGwKICAgIC0tIDEy
LUMuNC1CIDogw6l0YXBlcyBkZXMgaW5jaWRlbnRzIHRlY2huaXF1ZXMsIHVuZSBmb2lzIGNoYWN1
bmUuCiAgICAoc2VsZWN0IHguKiBmcm9tICgKICAgICAgc2VsZWN0IHMuc3RlcCB8fCAnOicgfHwg
aS5pZCBhcyBpZCwgJ2FsZXJ0Jzo6dGV4dCBhcyBraW5kLAogICAgICAgIGNhc2Ugd2hlbiBzLnN0
ZXAgPSAnY2xvc2VkJyB0aGVuIGkub3V0Y29tZSBlbHNlIHMuc3RlcCBlbmQgYXMgZGV0YWlsLCBu
dWxsOjp1dWlkIGFzIG1lbW9yaWFsX2lkLCBzLmF0CiAgICAgIGZyb20gcHVibGljLnRlY2huaWNh
bF9pbmNpZGVudHMgaQogICAgICBjcm9zcyBqb2luIGxhdGVyYWwgKHZhbHVlcyAoJ3ZpZ2lsYW5j
ZScsIGkudmlnaWxhbmNlX2F0KSwgKCdpbmNpZGVudCcsIGkuaW5jaWRlbnRfYXQpLCAoJ2Nsb3Nl
ZCcsIGkuY2xvc2VkX2F0KSkgcyhzdGVwLCBhdCkKICAgICAgd2hlcmUgcy5hdCA+PSBwX2Zyb20g
YW5kIHMuYXQgPD0gcF91bnRpbCkgeAogICAgIHdoZXJlIHguYXQgPCBwX3VudGlsIG9yIHBfYmVm
b3JlX2lkIGlzIG51bGwgb3IgeC5pZCBjb2xsYXRlICJDIiA8IHBfYmVmb3JlX2lkCiAgICAgb3Jk
ZXIgYnkgeC5hdCBkZXNjLCB4LmlkIGNvbGxhdGUgIkMiIGRlc2MgbGltaXQgcF9saW1pdCkKICAp
IGYKICBvcmRlciBieSBmLmF0IGRlc2MsIGYuaWQgY29sbGF0ZSAiQyIgZGVzYwogIGxpbWl0IHBf
bGltaXQ7CiQkOwpyZXZva2UgYWxsIG9uIGZ1bmN0aW9uIHB1YmxpYy5hZG1pbl9ub3RpZmljYXRp
b25fZmFjdHNfdjEodGltZXN0YW1wdHosIHRpbWVzdGFtcHR6LCB0ZXh0LCBpbnRlZ2VyKQogIGZy
b20gcHVibGljLCBhbm9uLCBhdXRoZW50aWNhdGVkLCBzZXJ2aWNlX3JvbGU7Cgpub3RpZnkgcGdy
c3QsICdyZWxvYWQgc2NoZW1hJzsKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20270101100000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20270101100000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20270101100000')
             and (select count(*) from supabase_migrations.schema_migrations) = 105
            then 'OK — retour arrière 2/2 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
