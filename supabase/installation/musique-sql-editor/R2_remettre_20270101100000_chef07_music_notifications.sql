-- =====================================================================
-- HERITAGE HOMMAGE — INSTALLATION 2/2 — 20270101100000_chef07_music_notifications
-- =====================================================================
-- Source : supabase/migrations/20270101100000_chef07_music_notifications.sql
-- SHA-256 du fichier : de207607085a673cb8979fe66feeaddf7b26b90087ac3b5de9206fbb9986fb11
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
--
-- Résultat attendu : une ligne « OK » (verdict). Toute erreur commençant
-- par « STOP » ou toute autre erreur : RIEN n'a été modifié ; ne pas
-- relancer, copier le message et prévenir le QG.
-- =====================================================================

do $heritage_install$
declare
  c_version  constant text := '20270101100000';
  c_name     constant text := 'chef07_music_notifications';
  c_previous constant text := '20270101090000';
  c_count    constant integer := 105;
  c_sha256   constant text := 'de207607085a673cb8979fe66feeaddf7b26b90087ac3b5de9206fbb9986fb11';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/migrations/20270101100000_chef07_music_notifications.sql, encodé en base64.
  c_payload  constant text := '
LS0gQ2hlZiAwNyDigJQgMDctTVVTSVFVRSA6IHVuZSBtdXNpcXVlIHNpZ25hbMOpZSwgb3Ugw6lj
b3V0w6llIGRlIGZhw6dvbiBpbmhhYml0dWVsbGUsCi0tIGFwcGFyYcOudCBkYW5zIGxlcyBub3Rp
ZmljYXRpb25zIGFkbWluaXN0cmF0aXZlcyBleGlzdGFudGVzICgxMi1DLjQpLiBMYQotLSBmb25j
dGlvbiBkZSBsZWN0dXJlIGRlcyBmYWl0cyBlc3QgcmVwcmlzZSDDgCBMJ0lERU5USVFVRSBkZQot
LSAyMDI2MTIyNTEwMDAwMF9jaGVmMTJfdGVjaG5pY2FsX3dhdGNoLnNxbCwgYXZlYyBkZXV4IGJy
YW5jaGVzIGRlIHBsdXMuIExhIG1hcnF1ZSDCqyBsdWUgwrsgYWNjZXB0ZSBhdXNzaSBsZXVyIGlk
ZW50aWZpYW50LgpiZWdpbjsKCmFsdGVyIHRhYmxlIHB1YmxpYy5hZG1pbl9ub3RpZmljYXRpb25f
cmVhZHMgZHJvcCBjb25zdHJhaW50IGFkbWluX25vdGlmaWNhdGlvbl9yZWFkc19ub3RpZmljYXRp
b25faWRfY2hlY2s7CmFsdGVyIHRhYmxlIHB1YmxpYy5hZG1pbl9ub3RpZmljYXRpb25fcmVhZHMg
YWRkIGNvbnN0cmFpbnQgYWRtaW5fbm90aWZpY2F0aW9uX3JlYWRzX25vdGlmaWNhdGlvbl9pZF9j
aGVjawogIGNoZWNrIChub3RpZmljYXRpb25faWQgfiAnXihjcmVhdGVkfGtleXxwdWJsaXNoZWR8
cHVyY2hhc2V8Y29udmVyc2lvbnx2aWdpbGFuY2V8aW5jaWRlbnR8Y2xvc2VkfG11c2ljfGxpc3Rl
bnN8Y2VpbGluZyk6WzAtOWEtZi1dezM2fSQnKTsKCmNyZWF0ZSBvciByZXBsYWNlIGZ1bmN0aW9u
IHB1YmxpYy5hZG1pbl9ub3RpZmljYXRpb25fZmFjdHNfdjEoCiAgcF9mcm9tIHRpbWVzdGFtcHR6
LCBwX3VudGlsIHRpbWVzdGFtcHR6LCBwX2JlZm9yZV9pZCB0ZXh0LCBwX2xpbWl0IGludGVnZXIK
KSByZXR1cm5zIHRhYmxlIChpZCB0ZXh0LCBraW5kIHRleHQsIGRldGFpbCB0ZXh0LCBtZW1vcmlh
bF9pZCB1dWlkLCBhdCB0aW1lc3RhbXB0eikKbGFuZ3VhZ2Ugc3FsIHN0YWJsZSBzZWN1cml0eSBk
ZWZpbmVyIHNldCBzZWFyY2hfcGF0aCA9ICcnCmFzICQkCiAgd2l0aCBzdGFydGVkIGFzIChzZWxl
Y3Qgcy5zdGFydGVkX2F0IGZyb20gcHVibGljLmFkbWluX25vdGlmaWNhdGlvbl9zZXR0aW5ncyBz
KQogIHNlbGVjdCBmLmlkLCBmLmtpbmQsIGYuZGV0YWlsLCBmLm1lbW9yaWFsX2lkLCBmLmF0IGZy
b20gKAogICAgLS0gQ3LDqWF0aW9ucy4gVW4gZHJvaXQgwqsgY29tcGxldCDCuyDDoCBsJ29yaWdp
bmUgdmllbnQgdG91am91cnMgZCd1bmUgY2zDqS4KICAgIChzZWxlY3QgeC4qIGZyb20gKAogICAg
ICBzZWxlY3QgY2FzZSB3aGVuIGUuYWNjZXNzX2xldmVsID0gJ2F2aXMnIHRoZW4gJ2NyZWF0ZWQ6
JyB8fCBtLmlkIGVsc2UgJ2tleTonIHx8IGUuaWQgZW5kIGFzIGlkLAogICAgICAgIGNhc2Ugd2hl
biBlLmFjY2Vzc19sZXZlbCA9ICdhdmlzJyB0aGVuICdjcmVhdGVkJyBlbHNlICdrZXlfYWN0aXZh
dGVkJyBlbmQgYXMga2luZCwKICAgICAgICBjYXNlIHdoZW4gZS5hY2Nlc3NfbGV2ZWwgPSAnYXZp
cycgdGhlbiAnZnJlZScgZWxzZSAnbmV3X21lbW9yaWFsJyBlbmQgYXMgZGV0YWlsLAogICAgICAg
IG0uaWQgYXMgbWVtb3JpYWxfaWQsIG0uY3JlYXRlZF9hdCBhcyBhdAogICAgICBmcm9tIHB1Ymxp
Yy5tZW1vcmlhbHMgbSBqb2luIHB1YmxpYy5lbnRpdGxlbWVudHMgZSBvbiBlLmlkID0gbS5lbnRp
dGxlbWVudF9pZAogICAgICB3aGVyZSBtLmNyZWF0ZWRfYXQgPj0gcF9mcm9tIGFuZCBtLmNyZWF0
ZWRfYXQgPD0gcF91bnRpbCkgeAogICAgIHdoZXJlIHguYXQgPCBwX3VudGlsIG9yIHBfYmVmb3Jl
X2lkIGlzIG51bGwgb3IgeC5pZCBjb2xsYXRlICJDIiA8IHBfYmVmb3JlX2lkCiAgICAgb3JkZXIg
YnkgeC5hdCBkZXNjLCB4LmlkIGNvbGxhdGUgIkMiIGRlc2MgbGltaXQgcF9saW1pdCkKICAgIHVu
aW9uIGFsbAogICAgLS0gUHJlbWnDqHJlcyBwdWJsaWNhdGlvbnMsIGF2ZWMgbCdvZmZyZSBhdSBt
b21lbnQgZGUgcHVibGllci4KICAgIChzZWxlY3QgeC4qIGZyb20gKAogICAgICBzZWxlY3QgJ3B1
Ymxpc2hlZDonIHx8IG0uaWQgYXMgaWQsICdwdWJsaXNoZWQnOjp0ZXh0IGFzIGtpbmQsCiAgICAg
ICAgY2FzZSB3aGVuIGUuYWNjZXNzX2xldmVsID0gJ2NvbXBsZXQnIG9yIG0uYWNjZXNzX2xldmVs
X2NoYW5nZWRfYXQgPD0gbS5maXJzdF9wdWJsaXNoZWRfYXQKICAgICAgICAgIHRoZW4gJ3ByZW1p
dW0nIGVsc2UgJ2ZyZWUnIGVuZCBhcyBkZXRhaWwsCiAgICAgICAgbS5pZCBhcyBtZW1vcmlhbF9p
ZCwgbS5maXJzdF9wdWJsaXNoZWRfYXQgYXMgYXQKICAgICAgZnJvbSBwdWJsaWMubWVtb3JpYWxz
IG0gam9pbiBwdWJsaWMuZW50aXRsZW1lbnRzIGUgb24gZS5pZCA9IG0uZW50aXRsZW1lbnRfaWQK
ICAgICAgd2hlcmUgbS5maXJzdF9wdWJsaXNoZWRfYXQgPj0gcF9mcm9tIGFuZCBtLmZpcnN0X3B1
Ymxpc2hlZF9hdCA8PSBwX3VudGlsKSB4CiAgICAgd2hlcmUgeC5hdCA8IHBfdW50aWwgb3IgcF9i
ZWZvcmVfaWQgaXMgbnVsbCBvciB4LmlkIGNvbGxhdGUgIkMiIDwgcF9iZWZvcmVfaWQKICAgICBv
cmRlciBieSB4LmF0IGRlc2MsIHguaWQgY29sbGF0ZSAiQyIgZGVzYyBsaW1pdCBwX2xpbWl0KQog
ICAgdW5pb24gYWxsCiAgICAtLSBBY2hhdHMgZW5jYWlzc8OpcyA6IGphbWFpcyB1biB0ZXN0LCBq
YW1haXMgdW5lIGNvbW1hbmRlIHNhbnMgcGFpZW1lbnQuCiAgICAoc2VsZWN0IHguKiBmcm9tICgK
ICAgICAgc2VsZWN0ICdwdXJjaGFzZTonIHx8IG8uaWQgYXMgaWQsICdwdXJjaGFzZSc6OnRleHQg
YXMga2luZCwKICAgICAgICBjYXNlIHdoZW4gby5ncmFudF9zdGF0ZSA9ICdncmFudGVkJyB0aGVu
ICdncmFudGVkJyBlbHNlICd0b19jaGVjaycgZW5kIGFzIGRldGFpbCwKICAgICAgICBvLm1lbW9y
aWFsX2lkLCBvLnBhaWRfYXQgYXMgYXQKICAgICAgZnJvbSBwdWJsaWMuY29tbWVyY2Vfb3JkZXJz
IG8KICAgICAgd2hlcmUgby5lbnZpcm9ubWVudCA9ICdsaXZlJyBhbmQgby5wYXltZW50X3N0YXRl
ID0gJ3BhaWQnCiAgICAgICAgYW5kIG8ucGFpZF9hdCA+PSBwX2Zyb20gYW5kIG8ucGFpZF9hdCA8
PSBwX3VudGlsKSB4CiAgICAgd2hlcmUgeC5hdCA8IHBfdW50aWwgb3IgcF9iZWZvcmVfaWQgaXMg
bnVsbCBvciB4LmlkIGNvbGxhdGUgIkMiIDwgcF9iZWZvcmVfaWQKICAgICBvcmRlciBieSB4LmF0
IGRlc2MsIHguaWQgY29sbGF0ZSAiQyIgZGVzYyBsaW1pdCBwX2xpbWl0KQogICAgdW5pb24gYWxs
CiAgICAtLSBQYXNzYWdlcyBhdSBQcmVtaXVtIDogcGFyIGNsw6ksIG91IHNhbnMgYWNoYXQgZMOp
asOgIG5vdGlmacOpLgogICAgKHNlbGVjdCB4LiogZnJvbSAoCiAgICAgIHNlbGVjdCBjYXNlIHdo
ZW4gZXYuc291cmNlID0gJ2FjdGl2YXRpb25fa2V5JyB0aGVuICdrZXk6JyB8fCByaWdodChldi5l
eHRlcm5hbF9yZWZlcmVuY2UsIDM2KQogICAgICAgICAgZWxzZSAnY29udmVyc2lvbjonIHx8IGV2
LmlkIGVuZCBhcyBpZCwKICAgICAgICBjYXNlIHdoZW4gZXYuc291cmNlID0gJ2FjdGl2YXRpb25f
a2V5JyB0aGVuICdrZXlfYWN0aXZhdGVkJyBlbHNlICdjb252ZXJzaW9uJyBlbmQgYXMga2luZCwK
ICAgICAgICBjYXNlIHdoZW4gZXYuc291cmNlID0gJ2FjdGl2YXRpb25fa2V5JyB0aGVuICdjb252
ZXJ0ZWQnCiAgICAgICAgICB3aGVuIGV2LnNvdXJjZSA9ICdhZG1pbicgdGhlbiAnYWRtaW4nCiAg
ICAgICAgICB3aGVuIG8uZW52aXJvbm1lbnQgPSAndGVzdCcgdGhlbiAndGVzdF9wYXltZW50JyBl
bHNlICdwYXltZW50JyBlbmQgYXMgZGV0YWlsLAogICAgICAgIGV2Lm1lbW9yaWFsX2lkLCBldi5j
cmVhdGVkX2F0IGFzIGF0CiAgICAgIGZyb20gcHVibGljLm1lbW9yaWFsX2FjY2Vzc19ldmVudHMg
ZXYKICAgICAgbGVmdCBqb2luIHB1YmxpYy5jb21tZXJjZV9vcmRlcnMgbyBvbiBldi5zb3VyY2Ug
PSAnZGlyZWN0X3BheW1lbnQnCiAgICAgICAgYW5kIG8ubWVtb3JpYWxfaWQgPSBldi5tZW1vcmlh
bF9pZCBhbmQgJ3N0cmlwZTonIHx8IG8uY2hlY2tvdXRfc2Vzc2lvbl9pZCA9IGV2LmV4dGVybmFs
X3JlZmVyZW5jZQogICAgICB3aGVyZSBldi5ldmVudCA9ICdhY2Nlc3MudXBncmFkZWQnIGFuZCBl
di5jcmVhdGVkX2F0ID49IHBfZnJvbSBhbmQgZXYuY3JlYXRlZF9hdCA8PSBwX3VudGlsCiAgICAg
ICAgYW5kIChvLmlkIGlzIG51bGwgb3Igby5lbnZpcm9ubWVudCA8PiAnbGl2ZScgb3Igby5wYXlt
ZW50X3N0YXRlIDw+ICdwYWlkJwogICAgICAgICAgICAgb3Igby5wYWlkX2F0IDwgKHNlbGVjdCBz
dGFydGVkX2F0IGZyb20gc3RhcnRlZCkpKSB4CiAgICAgd2hlcmUgeC5hdCA8IHBfdW50aWwgb3Ig
cF9iZWZvcmVfaWQgaXMgbnVsbCBvciB4LmlkIGNvbGxhdGUgIkMiIDwgcF9iZWZvcmVfaWQKICAg
ICBvcmRlciBieSB4LmF0IGRlc2MsIHguaWQgY29sbGF0ZSAiQyIgZGVzYyBsaW1pdCBwX2xpbWl0
KQogICAgdW5pb24gYWxsCiAgICAtLSBDbMOpIHV0aWxpc8OpZSBtYWlzIHJldGVudWUgOiBhdWN1
biBwYXNzYWdlIGF1IFByZW1pdW0uCiAgICAoc2VsZWN0IHguKiBmcm9tICgKICAgICAgc2VsZWN0
ICdrZXk6JyB8fCBjLmVudGl0bGVtZW50X2lkIGFzIGlkLCAna2V5X2FjdGl2YXRlZCc6OnRleHQg
YXMga2luZCwgJ2hlbGQnOjp0ZXh0IGFzIGRldGFpbCwKICAgICAgICBjLm1lbW9yaWFsX2lkLCBj
LmNvbnN1bWVkX2F0IGFzIGF0CiAgICAgIGZyb20gaGVyaXRhZ2VfaGgxLmNvbnN1bXB0aW9ucyBj
CiAgICAgIHdoZXJlIGMub3V0Y29tZSA9ICdoZWxkJyBhbmQgYy5jb25zdW1lZF9hdCA+PSBwX2Zy
b20gYW5kIGMuY29uc3VtZWRfYXQgPD0gcF91bnRpbCkgeAogICAgIHdoZXJlIHguYXQgPCBwX3Vu
dGlsIG9yIHBfYmVmb3JlX2lkIGlzIG51bGwgb3IgeC5pZCBjb2xsYXRlICJDIiA8IHBfYmVmb3Jl
X2lkCiAgICAgb3JkZXIgYnkgeC5hdCBkZXNjLCB4LmlkIGNvbGxhdGUgIkMiIGRlc2MgbGltaXQg
cF9saW1pdCkKICAgIHVuaW9uIGFsbAogICAgLS0gMTItQy40LUIgOiDDqXRhcGVzIGRlcyBpbmNp
ZGVudHMgdGVjaG5pcXVlcywgdW5lIGZvaXMgY2hhY3VuZS4KICAgIChzZWxlY3QgeC4qIGZyb20g
KAogICAgICBzZWxlY3Qgcy5zdGVwIHx8ICc6JyB8fCBpLmlkIGFzIGlkLCAnYWxlcnQnOjp0ZXh0
IGFzIGtpbmQsCiAgICAgICAgY2FzZSB3aGVuIHMuc3RlcCA9ICdjbG9zZWQnIHRoZW4gaS5vdXRj
b21lIGVsc2Ugcy5zdGVwIGVuZCBhcyBkZXRhaWwsIG51bGw6OnV1aWQgYXMgbWVtb3JpYWxfaWQs
IHMuYXQKICAgICAgZnJvbSBwdWJsaWMudGVjaG5pY2FsX2luY2lkZW50cyBpCiAgICAgIGNyb3Nz
IGpvaW4gbGF0ZXJhbCAodmFsdWVzICgndmlnaWxhbmNlJywgaS52aWdpbGFuY2VfYXQpLCAoJ2lu
Y2lkZW50JywgaS5pbmNpZGVudF9hdCksICgnY2xvc2VkJywgaS5jbG9zZWRfYXQpKSBzKHN0ZXAs
IGF0KQogICAgICB3aGVyZSBzLmF0ID49IHBfZnJvbSBhbmQgcy5hdCA8PSBwX3VudGlsKSB4CiAg
ICAgd2hlcmUgeC5hdCA8IHBfdW50aWwgb3IgcF9iZWZvcmVfaWQgaXMgbnVsbCBvciB4LmlkIGNv
bGxhdGUgIkMiIDwgcF9iZWZvcmVfaWQKICAgICBvcmRlciBieSB4LmF0IGRlc2MsIHguaWQgY29s
bGF0ZSAiQyIgZGVzYyBsaW1pdCBwX2xpbWl0KQogICAgdW5pb24gYWxsCiAgICAtLSAwNy1NVVNJ
UVVFIDogdW5lIG11c2lxdWUgc2lnbmFsw6llIGRlcHVpcyBsYSBwYWdlIHB1YmxpcXVlLCB1bmUg
Zm9pcyBwYXIgc2lnbmFsZW1lbnQuCiAgICAoc2VsZWN0IHguKiBmcm9tICgKICAgICAgc2VsZWN0
ICdtdXNpYzonIHx8IHIuaWQgYXMgaWQsICdtdXNpY19yZXBvcnQnOjp0ZXh0IGFzIGtpbmQsICdy
ZWNlaXZlZCc6OnRleHQgYXMgZGV0YWlsLCByLm1lbW9yaWFsX2lkLCByLmNyZWF0ZWRfYXQgYXMg
YXQKICAgICAgZnJvbSBwdWJsaWMubWVtb3JpYWxfbXVzaWNfcmVwb3J0cyByCiAgICAgIHdoZXJl
IHIuY3JlYXRlZF9hdCA+PSBwX2Zyb20gYW5kIHIuY3JlYXRlZF9hdCA8PSBwX3VudGlsKSB4CiAg
ICAgd2hlcmUgeC5hdCA8IHBfdW50aWwgb3IgcF9iZWZvcmVfaWQgaXMgbnVsbCBvciB4LmlkIGNv
bGxhdGUgIkMiIDwgcF9iZWZvcmVfaWQKICAgICBvcmRlciBieSB4LmF0IGRlc2MsIHguaWQgY29s
bGF0ZSAiQyIgZGVzYyBsaW1pdCBwX2xpbWl0KQogICAgdW5pb24gYWxsCiAgICAtLSAwNy1NVVNJ
UVVFIDogw6ljb3V0ZXMgaW5oYWJpdHVlbGxlcyBkJ3VuIGhvbW1hZ2UgKHBhciBqb3VyKSBvdSBk
dSBzaXRlIChwYXIgbW9pcykuCiAgICAoc2VsZWN0IHguKiBmcm9tICgKICAgICAgc2VsZWN0IHMu
c3RlcCB8fCAnOicgfHwgdC5pZCBhcyBpZCwgJ211c2ljX3RyYWZmaWMnOjp0ZXh0IGFzIGtpbmQs
CiAgICAgICAgY2FzZSB3aGVuIHQubWVtb3JpYWxfaWQgaXMgbnVsbCB0aGVuICdzaXRlXycgZWxz
ZSAnbWVtb3JpYWxfJyBlbmQgfHwgcy5zdGVwIGFzIGRldGFpbCwgdC5tZW1vcmlhbF9pZCwgcy5h
dAogICAgICBmcm9tIHB1YmxpYy5tZW1vcmlhbF9tdXNpY190cmFmZmljIHQKICAgICAgY3Jvc3Mg
am9pbiBsYXRlcmFsICh2YWx1ZXMgKCdsaXN0ZW5zJywgdC53YXRjaF9hdCksICgnY2VpbGluZycs
IHQuc3RvcHBlZF9hdCkpIHMoc3RlcCwgYXQpCiAgICAgIHdoZXJlIHQud2F0Y2hfYXQgaXMgbm90
IG51bGwgYW5kIHMuYXQgPj0gcF9mcm9tIGFuZCBzLmF0IDw9IHBfdW50aWwpIHgKICAgICB3aGVy
ZSB4LmF0IDwgcF91bnRpbCBvciBwX2JlZm9yZV9pZCBpcyBudWxsIG9yIHguaWQgY29sbGF0ZSAi
QyIgPCBwX2JlZm9yZV9pZAogICAgIG9yZGVyIGJ5IHguYXQgZGVzYywgeC5pZCBjb2xsYXRlICJD
IiBkZXNjIGxpbWl0IHBfbGltaXQpCiAgKSBmCiAgb3JkZXIgYnkgZi5hdCBkZXNjLCBmLmlkIGNv
bGxhdGUgIkMiIGRlc2MKICBsaW1pdCBwX2xpbWl0OwokJDsKcmV2b2tlIGFsbCBvbiBmdW5jdGlv
biBwdWJsaWMuYWRtaW5fbm90aWZpY2F0aW9uX2ZhY3RzX3YxKHRpbWVzdGFtcHR6LCB0aW1lc3Rh
bXB0eiwgdGV4dCwgaW50ZWdlcikKICBmcm9tIHB1YmxpYywgYW5vbiwgYXV0aGVudGljYXRlZCwg
c2VydmljZV9yb2xlOwoKbm90aWZ5IHBncnN0LCAncmVsb2FkIHNjaGVtYSc7CmNvbW1pdDsK
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20270101100000] : texte de la migration illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
  end;
  -- Le texte décodé est exactement le fichier de GitHub.
  if encode(sha256(convert_to(c_source, 'UTF8')), 'hex') <> c_sha256 then
    raise exception 'STOP [%] : texte de la migration altéré au copier-coller (empreinte différente). Rien n''a été modifié.', c_version;
  end if;
  select count(*) into v_lines from regexp_matches(c_source, '^(begin|commit);[ \t]*$', 'gn');
  if v_lines <> c_txn then
    raise exception 'STOP [%] : structure inattendue (lignes begin/commit). Rien n''a été modifié.', c_version;
  end if;

  -- 2. Historique : présent, à jour, dans l'ordre, sans double application.
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'STOP [%] : table supabase_migrations.schema_migrations absente. Rien n''a été modifié.', c_version;
  end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = c_version) then
    raise exception 'STOP [%] : migration DÉJÀ INSTALLÉE (version présente dans l''historique). Rien n''a été modifié.', c_version;
  end if;
  if (select max(version) from supabase_migrations.schema_migrations) is distinct from c_previous
     or (select count(*) from supabase_migrations.schema_migrations) <> c_count then
    raise exception 'STOP [%] : ordre non respecté (attendu : dernière version %, % versions ; constaté : %, %). Rien n''a été modifié.',
      c_version, c_previous, c_count,
      (select max(version) from supabase_migrations.schema_migrations), (select count(*) from supabase_migrations.schema_migrations);
  end if;

  -- 3. Prérequis présents, objets de cette migration absents.
  if exists (select 1 from pg_constraint where conrelid = 'public.admin_notification_reads'::regclass and conname = 'admin_notification_reads_notification_id_check' and pg_get_constraintdef(oid) like '%music%') then
    raise exception 'STOP [20270101100000] : marque « lue » admin_notification_reads, musique existe déjà alors que la version n''est pas enregistrée. Rien n''a été modifié ; prévenir le QG.';
  end if;

  -- 4. Application : le fichier lui-même, sans ses lignes begin; / commit;
  --    (la transaction est celle de ce DO : tout ou rien).
  execute regexp_replace(c_source, '^(begin|commit);[ \t]*$', '', 'gn');

  -- 5. Inscription dans l'historique, dans la même transaction.
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values (c_version, c_name, array[c_source]);
end
$heritage_install$;

select '20270101100000' as version,
       'chef07_music_notifications' as migration,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when exists (select 1 from supabase_migrations.schema_migrations h
                          where h.version = '20270101100000'
                            and encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex') = 'de207607085a673cb8979fe66feeaddf7b26b90087ac3b5de9206fbb9986fb11')
             and (select count(*) from supabase_migrations.schema_migrations) = 106
            then 'OK — étape 2/2 installée et enregistrée'
            else 'ECHEC — prévenir le QG' end as verdict;
