-- =====================================================================
-- HERITAGE HOMMAGE — INSTALLATION 3/4 — 20261225110000_chef12_premium_gifts
-- =====================================================================
-- Source : supabase/migrations/20261225110000_chef12_premium_gifts.sql
-- SHA-256 du fichier : 1fd20986c6a4a84efcd1ac20597e570d0412778c80ef4a7410a1b9056b347a6f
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
  c_version  constant text := '20261225110000';
  c_name     constant text := 'chef12_premium_gifts';
  c_previous constant text := '20261225100000';
  c_count    constant integer := 94;
  c_sha256   constant text := '1fd20986c6a4a84efcd1ac20597e570d0412778c80ef4a7410a1b9056b347a6f';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/migrations/20261225110000_chef12_premium_gifts.sql, encodé en base64.
  c_payload  constant text := '
LS0gTWlzc2lvbiAxMi1DLjUg4oCUIGNhZGVhdXggUHJlbWl1bSBkZXB1aXMgbCdhZG1pbmlzdHJh
dGlvbi4KLS0KLS0gQXVjdW4gbW90ZXVyIGQnYWN0aXZhdGlvbiBub3V2ZWF1LiBMJ8OpbWlzc2lv
biBhcHBlbGxlIGxlcyBmb25jdGlvbnMgSEgxCi0tIGV4aXN0YW50ZXMgKGhlcml0YWdlX2hoMS5y
ZXNlcnZlIHB1aXMgaGVyaXRhZ2VfaGgxLnByb2plY3QsIENoZWYgMTQpLCBzYW5zCi0tIGxlcyBt
b2RpZmllciA6IG9yaWdpbmUgwqsgaGVyaXRhZ2VfZ2lmdCDCuywgZHVyw6llIGx1ZSBkYW5zIGxl
dXIgcG9saXRpcXVlLAotLSB1bmljaXTDqSBkZXMgZW1wcmVpbnRlcywgam91cm5hbCBkZXMgb3DD
qXJhdGlvbnMuIEwndXRpbGlzYXRpb24gZGUgbGEgY2zDqQotLSByZXN0ZSBjb25zdW1lX2FjdGl2
YXRpb25fa2V5X3YyIChDaGVmIDEwLCBTMi1CKS4KLS0KLS0gRkVSTcOJRSBQQVIgRMOJRkFVVCA6
IGwnw6ltaXNzaW9uIHLDqXBvbmQgwqsgY2xvc2VkIMK7IHRhbnQgcXVlIGxhIHBvcnRlIEhIMQot
LSAoaGVyaXRhZ2VfaGgxLmdhdGUpIGVzdCBmZXJtw6llLiBDZXR0ZSBtaWdyYXRpb24gbmUgbCdv
dXZyZSBwYXMuCi0tCi0tIMOAIGFyYml0cmVyIHBhciBsZXMgQ2hlZnMgMTAgZXQgMTQgYXZhbnQg
b3V2ZXJ0dXJlIDogVDEgcHLDqXZveWFpdCB1bmUKLS0gYXR0ZXN0YXRpb24gc2lnbsOpZSBwYXIg
dW5lIGF1dG9yaXTDqSBpbmTDqXBlbmRhbnRlLiBFbGxlIGEgw6l0w6kgcmV0aXLDqWUgZGUgbGEK
LS0gVjEgcG91ciBsYSBjb25zb21tYXRpb24gKFMyLUEgwqc1LjEpLiBJY2ksIGxhIGTDqWNpc2lv
biBlc3QgcHJpc2UgcGFyIGxhIGJhc2UsCi0tIGV0IGwnZW1wcmVpbnRlIHRyYW5zbWlzZSDDoCBw
cm9qZWN0IG5lIHByb3V2ZSBhdWN1bmUgc2lnbmF0dXJlIGV4dGVybmUuCmJlZ2luOwoKY3JlYXRl
IGZ1bmN0aW9uIHB1YmxpYy5hZG1pbl9naWZ0X2lzc3VlX3YxKAogIHBfYWRtaW5fYXV0aF91c2Vy
X2lkIHV1aWQsIHBfb3BlcmF0aW9uX2lkIHV1aWQsIHBfb2ZmZXJfaWQgdGV4dCwgcF9rZXlfaGFz
aCB0ZXh0CikgcmV0dXJucyBqc29uYiBsYW5ndWFnZSBwbHBnc3FsIHNlY3VyaXR5IGRlZmluZXIg
c2V0IHNlYXJjaF9wYXRoID0gJycKYXMgJCQKZGVjbGFyZQogIG9wIGhlcml0YWdlX2hoMS5vcGVy
YXRpb25zJXJvd3R5cGU7CiAgcG9saWN5IGhlcml0YWdlX2hoMS5wb2xpY2llcyVyb3d0eXBlOwog
IHZfcmlnaHQgdXVpZCA6PSBnZW5fcmFuZG9tX3V1aWQoKTsKICB2X2RlY2lkZWQgdGltZXN0YW1w
dHo7CiAgdl9leHBpcmVzIHRpbWVzdGFtcHR6OwpiZWdpbgogIGlmIHBfYWRtaW5fYXV0aF91c2Vy
X2lkIGlzIG51bGwgb3IgcF9vcGVyYXRpb25faWQgaXMgbnVsbCBvciBwX29mZmVyX2lkIGlzIG51
bGwKICAgICBvciBwX2tleV9oYXNoIGlzIG51bGwgb3IgcF9rZXlfaGFzaCAhfiAnXlswLTlhLWZd
ezY0fSQnIHRoZW4KICAgIHJhaXNlIGV4Y2VwdGlvbiAnaW52YWxpZCBnaWZ0IHJlcXVlc3QnIHVz
aW5nIGVycmNvZGUgPSAnMjIwMjMnOwogIGVuZCBpZjsKCiAgLS0gTcOqbWUgdmVycm91IHF1ZSBy
ZXNlcnZlIDogZGV1eCBlbnZvaXMgZGUgbGEgbcOqbWUgZGVtYW5kZSBzZSBzdWl2ZW50LgogIHBl
cmZvcm0gcGdfY2F0YWxvZy5wZ19hZHZpc29yeV94YWN0X2xvY2soMTQxMDEsIHBnX2NhdGFsb2cu
aGFzaHRleHQocF9vcGVyYXRpb25faWQ6OnRleHQpKTsKICBzZWxlY3QgKiBpbnRvIG9wIGZyb20g
aGVyaXRhZ2VfaGgxLm9wZXJhdGlvbnMgbyB3aGVyZSBvLmlkID0gcF9vcGVyYXRpb25faWQ7CiAg
aWYgZm91bmQgdGhlbgogICAgaWYgb3Aua2luZCA8PiAnaXNzdWUnIG9yIG9wLnN0YXRlIDw+ICdh
cHBsaWVkJyBvciBvcC5wYXJhbWV0ZXJzLT4+J29yaWdpbicgPD4gJ2hlcml0YWdlX2dpZnQnCiAg
ICAgICBvciBvcC5wYXJhbWV0ZXJzLT4+J2FjdG9ySWQnIDw+IHBfYWRtaW5fYXV0aF91c2VyX2lk
Ojp0ZXh0IG9yIG9wLnBhcmFtZXRlcnMtPj4nb2ZmZXJJZCcgPD4gcF9vZmZlcl9pZCB0aGVuCiAg
ICAgIHJldHVybiAneyJvdXRjb21lIjoiY29uZmxpY3QifSc7CiAgICBlbmQgaWY7CiAgICAtLSBM
YSBjbMOpIG4nZXhpc3RlIHBsdXMgbnVsbGUgcGFydCBlbiBjbGFpciA6IGVsbGUgbmUgcGV1dCBw
YXMgw6p0cmUgcmVkb25uw6llLgogICAgcmV0dXJuIGpzb25iX2J1aWxkX29iamVjdCgnb3V0Y29t
ZScsICdhbHJlYWR5X2NyZWF0ZWQnLCAnZ2lmdElkJywgb3AucmlnaHRfaWQpOwogIGVuZCBpZjsK
ICBpZiAoc2VsZWN0IGcuZW5hYmxlZCBmcm9tIGhlcml0YWdlX2hoMS5nYXRlIGcgd2hlcmUgZy5z
aW5nbGV0b24pIGlzIGRpc3RpbmN0IGZyb20gdHJ1ZSB0aGVuCiAgICByZXR1cm4gJ3sib3V0Y29t
ZSI6ImNsb3NlZCJ9JzsKICBlbmQgaWY7CgogIHNlbGVjdCAqIGludG8gc3RyaWN0IHBvbGljeSBm
cm9tIGhlcml0YWdlX2hoMS5wb2xpY2llcyBwCiAgICB3aGVyZSBwLm9yaWdpbiA9ICdoZXJpdGFn
ZV9naWZ0JyBvcmRlciBieSBwLnZlcnNpb24gZGVzYyBsaW1pdCAxOwogIHBlcmZvcm0gaGVyaXRh
Z2VfaGgxLnJlc2VydmUocF9vcGVyYXRpb25faWQsIHBfb3BlcmF0aW9uX2lkLCB2X3JpZ2h0LCAn
aXNzdWUnLAogICAganNvbmJfYnVpbGRfb2JqZWN0KCdvcGVyYXRpb25JZCcsIHBfb3BlcmF0aW9u
X2lkLCAncmlnaHRJZCcsIHZfcmlnaHQsICdhdXRob3JpemF0aW9uSWQnLCBwX29wZXJhdGlvbl9p
ZCwKICAgICAgJ2FjdG9ySWQnLCBwX2FkbWluX2F1dGhfdXNlcl9pZCwgJ2tpbmQnLCAnaXNzdWUn
LCAnb3JpZ2luJywgJ2hlcml0YWdlX2dpZnQnLCAncHJvdmVuYW5jZVJlZicsIG51bGwsCiAgICAg
ICdvZmZlcklkJywgcF9vZmZlcl9pZCwgJ3BvbGljeVZlcnNpb24nLCBwb2xpY3kudmVyc2lvbiwg
J2V4dGVuZFVudGlsJywgbnVsbCksIHBfa2V5X2hhc2gpOwogIHZfZGVjaWRlZCA6PSBkYXRlX3Ry
dW5jKCdtaWxsaXNlY29uZHMnLCBjbG9ja190aW1lc3RhbXAoKSk7CiAgdl9leHBpcmVzIDo9ICgo
dl9kZWNpZGVkIGF0IHRpbWUgem9uZSAnVVRDJykgKyBtYWtlX2ludGVydmFsKG1vbnRocyA9PiBw
b2xpY3kubW9udGhzKSkgYXQgdGltZSB6b25lICdVVEMnOwogIHBlcmZvcm0gaGVyaXRhZ2VfaGgx
LnByb2plY3QocF9vcGVyYXRpb25faWQsIDEsCiAgICBlbmNvZGUocGdfY2F0YWxvZy5zaGEyNTYo
Y29udmVydF90bygnaGVyaXRhZ2UtYWRtaW4tZ2lmdC12MTonIHx8IHBfb3BlcmF0aW9uX2lkIHx8
ICc6JyB8fCB2X3JpZ2h0IHx8ICc6JwogICAgICB8fCBwX2tleV9oYXNoIHx8ICc6JyB8fCBleHRy
YWN0KGVwb2NoIGZyb20gdl9kZWNpZGVkKSwgJ1VURjgnKSksICdoZXgnKSwgdHJ1ZSwgdl9kZWNp
ZGVkLCB2X2V4cGlyZXMpOwoKICBpbnNlcnQgaW50byBwdWJsaWMuYWRtaW5fYXVkaXRfZXZlbnRz
IChhZG1pbl9hdXRoX3VzZXJfaWQsIGFjdGlvbiwgdGFyZ2V0X3R5cGUsIHRhcmdldF9pZCwgY29u
dGV4dCkKICAgIHZhbHVlcyAocF9hZG1pbl9hdXRoX3VzZXJfaWQsICdwcmVtaXVtX2dpZnQuY3Jl
YXRlZCcsICdlbnRpdGxlbWVudCcsIHZfcmlnaHQsCiAgICAgIGpzb25iX2J1aWxkX29iamVjdCgn
b3JpZ2luJywgJ2hlcml0YWdlX2dpZnQnLCAnb2ZmZXJfaWQnLCBwX29mZmVyX2lkLCAncG9saWN5
X3ZlcnNpb24nLCBwb2xpY3kudmVyc2lvbikpOwogIHJldHVybiBqc29uYl9idWlsZF9vYmplY3Qo
J291dGNvbWUnLCAnY3JlYXRlZCcsICdnaWZ0SWQnLCB2X3JpZ2h0LCAnZXhwaXJlc0F0Jywgdl9l
eHBpcmVzKTsKZW5kOwokJDsKCi0tIExlY3R1cmUgc2V1bGUgOiBuaSBjbMOpLCBuaSBlbXByZWlu
dGUsIG5pIGZhbWlsbGUuCmNyZWF0ZSBmdW5jdGlvbiBwdWJsaWMuYWRtaW5fZ2lmdHNfcmVhZF92
MShwX2xpbWl0IGludGVnZXIsIHBfb2Zmc2V0IGludGVnZXIpCnJldHVybnMganNvbmIgbGFuZ3Vh
Z2UgcGxwZ3NxbCBzdGFibGUgc2VjdXJpdHkgZGVmaW5lciBzZXQgc2VhcmNoX3BhdGggPSAnJwph
cyAkJApkZWNsYXJlCiAgdl9yZXN1bHQganNvbmI7CmJlZ2luCiAgaWYgcF9saW1pdCBpcyBudWxs
IG9yIHBfbGltaXQgbm90IGJldHdlZW4gMSBhbmQgNTAgb3IgcF9vZmZzZXQgaXMgbnVsbCBvciBw
X29mZnNldCA8IDAgdGhlbgogICAgcmFpc2UgZXhjZXB0aW9uICdpbnZhbGlkIGdpZnQgcGFnZScg
dXNpbmcgZXJyY29kZSA9ICcyMjAyMyc7CiAgZW5kIGlmOwogIHdpdGggZ2lmdHMgYXMgKAogICAg
c2VsZWN0IHIuaWQsIHIuaXNzdWVkX2F0LCByLmV4cGlyZXNfYXQsIGNhc2UKICAgICAgICB3aGVu
IHIuc3RhdGUgPSAncmVkZWVtZWQnIGFuZCBjLm91dGNvbWUgPSAnaGVsZCcgdGhlbiAnaGVsZCcK
ICAgICAgICB3aGVuIHIuc3RhdGUgPD4gJ2F2YWlsYWJsZScgdGhlbiByLnN0YXRlCiAgICAgICAg
d2hlbiByLmV4cGlyZXNfYXQgPD0gbm93KCkgdGhlbiAnZXhwaXJlZCcgZWxzZSAnYXZhaWxhYmxl
JyBlbmQgYXMgc3RhdHVzLCBjLm1lbW9yaWFsX2lkIGFzIGNvbnZlcnRlZF9pZAogICAgICBmcm9t
IGhlcml0YWdlX2hoMS5yaWdodHMgciBsZWZ0IGpvaW4gaGVyaXRhZ2VfaGgxLmNvbnN1bXB0aW9u
cyBjIG9uIGMuZW50aXRsZW1lbnRfaWQgPSByLmlkCiAgICAgd2hlcmUgci5vcmlnaW4gPSAnaGVy
aXRhZ2VfZ2lmdCcKICApLCBwYWdlIGFzICgKICAgIHNlbGVjdCBnLmlkLCBnLmlzc3VlZF9hdCwg
Zy5leHBpcmVzX2F0LCBnLnN0YXR1cywgZS5vZmZlcl9pZCwgZS5yZWRlZW1lZF9hdCwgbS5pZCBh
cyBtZW1vcmlhbF9pZCwKICAgICAgICBtLnBlcm1hbmVudGx5X2RlbGV0ZWRfYXQgaXMgbm90IG51
bGwgYXMgZGVsZXRlZAogICAgICBmcm9tIChzZWxlY3QgKiBmcm9tIGdpZnRzIG9yZGVyIGJ5IGlz
c3VlZF9hdCBkZXNjLCBpZCBkZXNjIGxpbWl0IHBfbGltaXQgb2Zmc2V0IHBfb2Zmc2V0KSBnCiAg
ICAgIGpvaW4gcHVibGljLmVudGl0bGVtZW50cyBlIG9uIGUuaWQgPSBnLmlkCiAgICAgIGxlZnQg
am9pbiBwdWJsaWMubWVtb3JpYWxzIG0gb24gbS5pZCA9IGcuY29udmVydGVkX2lkIG9yIChnLmNv
bnZlcnRlZF9pZCBpcyBudWxsIGFuZCBtLmVudGl0bGVtZW50X2lkID0gZy5pZCkKICApCiAgc2Vs
ZWN0IGpzb25iX2J1aWxkX29iamVjdCgKICAgICdvcGVuJywgKHNlbGVjdCBnLmVuYWJsZWQgZnJv
bSBoZXJpdGFnZV9oaDEuZ2F0ZSBnIHdoZXJlIGcuc2luZ2xldG9uKSwKICAgICdtb250aHMnLCAo
c2VsZWN0IHAubW9udGhzIGZyb20gaGVyaXRhZ2VfaGgxLnBvbGljaWVzIHAgd2hlcmUgcC5vcmln
aW4gPSAnaGVyaXRhZ2VfZ2lmdCcgb3JkZXIgYnkgcC52ZXJzaW9uIGRlc2MgbGltaXQgMSksCiAg
ICAnY3JlYXRlZCcsIGNvdW50KCopLCAndXNlZCcsIGNvdW50KCopIGZpbHRlciAod2hlcmUgc3Rh
dHVzIGluICgncmVkZWVtZWQnLCAnaGVsZCcpKSwKICAgICdhdmFpbGFibGUnLCBjb3VudCgqKSBm
aWx0ZXIgKHdoZXJlIHN0YXR1cyA9ICdhdmFpbGFibGUnKSwgJ2V4cGlyZWQnLCBjb3VudCgqKSBm
aWx0ZXIgKHdoZXJlIHN0YXR1cyA9ICdleHBpcmVkJyksCiAgICAncmV2b2tlZCcsIGNvdW50KCop
IGZpbHRlciAod2hlcmUgc3RhdHVzID0gJ3Jldm9rZWQnKSwKICAgICdpdGVtcycsIChzZWxlY3Qg
Y29hbGVzY2UoanNvbmJfYWdnKGpzb25iX2J1aWxkX29iamVjdCgnaWQnLCBwLmlkLCAnb2ZmZXJJ
ZCcsIHAub2ZmZXJfaWQsICdzdGF0dXMnLCBwLnN0YXR1cywKICAgICAgJ2NyZWF0ZWRBdCcsIHAu
aXNzdWVkX2F0LCAnZXhwaXJlc0F0JywgcC5leHBpcmVzX2F0LCAndXNlZEF0JywgcC5yZWRlZW1l
ZF9hdCwKICAgICAgJ21lbW9yaWFsJywgY2FzZSB3aGVuIHAubWVtb3JpYWxfaWQgaXMgbnVsbCB0
aGVuIG51bGwgZWxzZSBqc29uYl9idWlsZF9vYmplY3QoJ2lkJywgcC5tZW1vcmlhbF9pZCwgJ2Rl
bGV0ZWQnLCBwLmRlbGV0ZWQpIGVuZCkKICAgICAgb3JkZXIgYnkgcC5pc3N1ZWRfYXQgZGVzYywg
cC5pZCBkZXNjKSwgJ1tdJykgZnJvbSBwYWdlIHApKQogICAgaW50byB2X3Jlc3VsdCBmcm9tIGdp
ZnRzOwogIHJldHVybiB2X3Jlc3VsdDsKZW5kOwokJDsKCi0tIFVuIGRyb2l0IGfDqXLDqSBwYXIg
SEgxIHJlZnVzZSBsZSByZW1wbGFjZW1lbnQgZXQgbGEgcsOpdm9jYXRpb24gZHUgU3VwcG9ydC4K
LS0gTCdhZG1pbmlzdHJhdGlvbiBsZSBkZW1hbmRlIEFWQU5UIGQnw6ljcmlyZSBhdSBqb3VybmFs
LCBxdWkgc2lub24gcmVzdGVyYWl0Ci0tIGVuIG1haW50ZW5hbmNlIGV0IGJsb3F1ZXJhaXQgbGEg
Y2zDqSBkZSBsYSBmYW1pbGxlLgpjcmVhdGUgZnVuY3Rpb24gcHVibGljLmFkbWluX3JpZ2h0X2lz
X21hbmFnZWRfdjEocF9lbnRpdGxlbWVudF9pZCB1dWlkKQpyZXR1cm5zIGJvb2xlYW4gbGFuZ3Vh
Z2Ugc3FsIHN0YWJsZSBzZWN1cml0eSBkZWZpbmVyIHNldCBzZWFyY2hfcGF0aCA9ICcnCmFzICQk
IHNlbGVjdCBleGlzdHMgKHNlbGVjdCAxIGZyb20gaGVyaXRhZ2VfaGgxLnJpZ2h0cyByIHdoZXJl
IHIuaWQgPSBwX2VudGl0bGVtZW50X2lkKSAkJDsKCnJldm9rZSBhbGwgb24gZnVuY3Rpb24gcHVi
bGljLmFkbWluX2dpZnRfaXNzdWVfdjEodXVpZCwgdXVpZCwgdGV4dCwgdGV4dCksCiAgcHVibGlj
LmFkbWluX2dpZnRzX3JlYWRfdjEoaW50ZWdlciwgaW50ZWdlciksIHB1YmxpYy5hZG1pbl9yaWdo
dF9pc19tYW5hZ2VkX3YxKHV1aWQpCiAgZnJvbSBwdWJsaWMsIGFub24sIGF1dGhlbnRpY2F0ZWQs
IHNlcnZpY2Vfcm9sZTsKZ3JhbnQgZXhlY3V0ZSBvbiBmdW5jdGlvbiBwdWJsaWMuYWRtaW5fZ2lm
dF9pc3N1ZV92MSh1dWlkLCB1dWlkLCB0ZXh0LCB0ZXh0KSwKICBwdWJsaWMuYWRtaW5fZ2lmdHNf
cmVhZF92MShpbnRlZ2VyLCBpbnRlZ2VyKSwgcHVibGljLmFkbWluX3JpZ2h0X2lzX21hbmFnZWRf
djEodXVpZCkgdG8gc2VydmljZV9yb2xlOwoKbm90aWZ5IHBncnN0LCAncmVsb2FkIHNjaGVtYSc7
CmNvbW1pdDsK
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261225110000] : texte de la migration illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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
  if not (to_regprocedure('public.read_entitlement_journal_state_v1(uuid)') is not null) then
    raise exception 'STOP [20261225110000] : prérequis absent (fonction S2-B public.read_entitlement_journal_state_v1(uuid)). Rien n''a été modifié.';
  end if;
  if to_regprocedure('public.admin_right_is_managed_v1(uuid)') is not null then
    raise exception 'STOP [20261225110000] : fonction public.admin_right_is_managed_v1(uuid) existe déjà alors que la version n''est pas enregistrée. Rien n''a été modifié ; prévenir le QG.';
  end if;

  -- 4. Application : le fichier lui-même, sans ses lignes begin; / commit;
  --    (la transaction est celle de ce DO : tout ou rien).
  execute regexp_replace(c_source, '^(begin|commit);[ \t]*$', '', 'gn');

  -- 5. Inscription dans l'historique, dans la même transaction.
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values (c_version, c_name, array[c_source]);
end
$heritage_install$;

select '20261225110000' as version,
       'chef12_premium_gifts' as migration,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when exists (select 1 from supabase_migrations.schema_migrations h
                          where h.version = '20261225110000'
                            and encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex') = '1fd20986c6a4a84efcd1ac20597e570d0412778c80ef4a7410a1b9056b347a6f')
             and (select count(*) from supabase_migrations.schema_migrations) = 95
            then 'OK — étape 3/4 installée et enregistrée'
            else 'ECHEC — prévenir le QG' end as verdict;
