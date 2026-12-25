-- =====================================================================
-- HERITAGE HOMMAGE — TEST DE TRANSPORT DE LA MIGRATION (LECTURE SEULE)
-- =====================================================================
-- Ne modifie RIEN : une seule requête SELECT, aucune donnée de famille.
-- Vérifie que le texte, encodé comme dans le fichier 01,
-- arrive intact dans PostgreSQL.
-- Attendu : 1 lignes OK. Une ligne ECHEC ou une erreur : STOP, prévenir le QG.
--
-- Cible UNIQUE : nudqzbdfnjzlnyffllgs (HERITAGE HOMMAGE - PRODUCTION).
-- INTERDIT : pbgzyyqdbdrhgnkzmxyn (projet historique « heritage hommage »).
-- AVANT de coller : l'adresse du navigateur doit contenir
--   supabase.com/dashboard/project/nudqzbdfnjzlnyffllgs/ . La référence prévaut sur le nom.
-- =====================================================================

select migration,
       left(empreinte, 16) || '…' as empreinte_attendue,
       verdict
  from (
    select migration, empreinte,
           case when encode(sha256(decode(texte, 'base64')), 'hex') = empreinte
                then 'OK' else 'ECHEC' end as verdict
      from (values
  ('20261226090000_chef10_s2_recovery_guard', 'cf742ac6eccfa634f2b88cd653a384297119231b0c70438a8f28985580c413f6',
   '
LS0gRmluYWxpc2F0aW9uIFMyIOKAlCB1biBpbmNpZGVudCBkZSByZXN0YXVyYXRpb24gc2UgcHJv
dXZlLCBpbCBuZSBzZSBub21tZSBwYXMuCi0tCi0tIDIwMjYxMjI1MTIwMDAwIGEgaW50cm9kdWl0
IGhlcml0YWdlX2hoMS5yZXF1aXJlX29wZW5fcmVjb3ZlcnkgcG91ciBsZXMKLS0gY2FkZWF1eCBl
dCBsJ2FkbWluaXN0cmF0aW9uIGRlcyBjbMOpcy4gTGVzIHRyb2lzIGZvbmN0aW9ucyBoaXN0b3Jp
cXVlcyBkdQotLSBqb3VybmFsIChTMi1CKSBhY2NlcHRhaWVudCBlbmNvcmUgdG91dCBpZGVudGlm
aWFudCBkJ2luY2lkZW50IDogZWxsZXMgcGFzc2VudAotLSBpY2kgcGFyIGxlIG3Dqm1lIGNvbnRy
w7RsZSwgQVZBTlQgdG91dGUgbGVjdHVyZSBvdSDDqWNyaXR1cmUuIFNhbnMgaW5jaWRlbnQsIGxl
dXIKLS0gY29tcG9ydGVtZW50IGVzdCBpbmNoYW5nw6ksIGF1IGNhcmFjdMOocmUgcHLDqHMuCi0t
Ci0tIExlIGNvbnRyw7RsZSByZXRpZW50IGF1c3NpIGxlIHJlZ2lzdHJlIGp1c3F1J8OgIGxhIGZp
biBkZSBsYSB0cmFuc2FjdGlvbiA6IHVuZQotLSBsaWLDqXJhdGlvbiBhdHRlbmQgbGEgcmVzdGl0
dXRpb24gZW4gY291cnMsIGV0IHVuZSByZXN0aXR1dGlvbiBxdWkgYXR0ZW5kYWl0Ci0tIGxhIGxp
YsOpcmF0aW9uIGVzdCByZWZ1c8OpZS4gTcOqbWUgY29udHJhdCwgbcOqbWVzIGFwcGVsYW50cywg
YXVjdW5lIHRhYmxlLgpiZWdpbjsKCmNyZWF0ZSBvciByZXBsYWNlIGZ1bmN0aW9uIGhlcml0YWdl
X2hoMS5yZXF1aXJlX29wZW5fcmVjb3ZlcnkocF9pbmNpZGVudCB1dWlkKQpyZXR1cm5zIHZvaWQg
bGFuZ3VhZ2UgcGxwZ3NxbCB2b2xhdGlsZSBzZXQgc2VhcmNoX3BhdGggPSAnJwphcyAkJApiZWdp
bgogIHBlcmZvcm0gMSBmcm9tIHB1YmxpYy5tZW1vcmlhbF9kZWxldGlvbl9yZWNvdmVyeV9yZXBs
YXlzIHAKICAgIGpvaW4gcHVibGljLm1lbW9yaWFsX2RlbGV0aW9uX3JlZ2lzdGVyIHIgb24gci5z
aW5nbGV0b24gYW5kIHIuZnJvemVuCiAgICAgIGFuZCByLmVwb2NoID0gcC5lcG9jaCBhbmQgci5s
YXN0X3JhbmsgPSBwLmxhc3RfcmFuayBhbmQgci5sYXN0X2RpZ2VzdCA9IHAubGFzdF9kaWdlc3QK
ICAgIHdoZXJlIHAuaW5jaWRlbnQgPSBwX2luY2lkZW50CiAgICBmb3Igc2hhcmUgb2YgcjsKICBp
ZiBub3QgZm91bmQgdGhlbgogICAgcmFpc2UgZXhjZXB0aW9uICdubyBvcGVuIHJlY292ZXJ5IGZv
ciB0aGlzIGluY2lkZW50JyB1c2luZyBlcnJjb2RlID0gJ0hINDIzJzsKICBlbmQgaWY7CmVuZDsK
JCQ7CgotLSBSw6nDqWNyaXR1cmUgY2libMOpZSA6IGNoYXF1ZSBhbmNyZSBkb2l0IHMneSB0cm91
dmVyIGV4YWN0ZW1lbnQgdW5lIGZvaXMsIHNpbm9uCi0tIGxhIG1pZ3JhdGlvbiBzJ2FycsOqdGUg
c2FucyByaWVuIGNoYW5nZXIuCmRvICQkCmRlY2xhcmUKICBjIHJlY29yZDsKICB2X3NvdXJjZSB0
ZXh0OwogIHZfZ3VhcmQgY29uc3RhbnQgdGV4dCA6PSAnaWYgcF9yZWNvdmVyeV9pbmNpZGVudCBp
cyBub3QgbnVsbCB0aGVuIHBlcmZvcm0gaGVyaXRhZ2VfaGgxLnJlcXVpcmVfb3Blbl9yZWNvdmVy
eShwX3JlY292ZXJ5X2luY2lkZW50KTsgZW5kIGlmOwogICc7CmJlZ2luCiAgZm9yIGMgaW4gc2Vs
ZWN0ICogZnJvbSAodmFsdWVzCiAgICAoJ3B1YmxpYy5jb25zdW1lX2FjdGl2YXRpb25fa2V5X3Yy
KHV1aWQsdXVpZCx0ZXh0LHV1aWQsdGV4dCx1dWlkLHRleHQsdGV4dCx0ZXh0LHRpbWVzdGFtcHR6
LHV1aWQpJzo6cmVncHJvY2VkdXJlLAogICAgICAnaWYgcF9vcGVyYXRpb25faWQgaXMgbnVsbCB0
aGVuJyksCiAgICAoJ3B1YmxpYy5yZXBsYXlfcHJlbWl1bV9ncmFudF92MSh1dWlkLHV1aWQsdGV4
dCx0ZXh0LHRpbWVzdGFtcHR6LHV1aWQpJzo6cmVncHJvY2VkdXJlLAogICAgICAnaWYgcF9tZW1v
cmlhbF9pZCBpcyBudWxsIG9yIHBfb3duZXJfaWQgaXMgbnVsbCBvciBwX3NvdXJjZSBpcyBudWxs
JyksCiAgICAoJ3B1YmxpYy5yZXN0b3JlX3ByZW1pdW1fdGVybV92MSh1dWlkLHRpbWVzdGFtcHR6
LHRpbWVzdGFtcHR6LHRpbWVzdGFtcHR6LHV1aWQpJzo6cmVncHJvY2VkdXJlLAogICAgICAnaWYg
cF9tZW1vcmlhbF9pZCBpcyBudWxsIG9yIHBfZmlyc3RfcHVibGlzaGVkX2F0IGlzIG51bGwnKQog
ICkgeChmbiwgYW5jaG9yKSBsb29wCiAgICB2X3NvdXJjZSA6PSBwZ19jYXRhbG9nLnBnX2dldF9m
dW5jdGlvbmRlZihjLmZuKTsKICAgIGlmIChsZW5ndGgodl9zb3VyY2UpIC0gbGVuZ3RoKHJlcGxh
Y2Uodl9zb3VyY2UsIGMuYW5jaG9yLCAnJykpKSA8PiBsZW5ndGgoYy5hbmNob3IpCiAgICAgICBv
ciBwb3NpdGlvbigncmVxdWlyZV9vcGVuX3JlY292ZXJ5JyBpbiB2X3NvdXJjZSkgPiAwIHRoZW4K
ICAgICAgcmFpc2UgZXhjZXB0aW9uICd1bmV4cGVjdGVkIGRlZmluaXRpb24gb2YgJScsIGMuZm4g
dXNpbmcgZXJyY29kZSA9ICdISDQwOSc7CiAgICBlbmQgaWY7CiAgICBleGVjdXRlIHJlcGxhY2Uo
dl9zb3VyY2UsIGMuYW5jaG9yLCB2X2d1YXJkIHx8IGMuYW5jaG9yKTsKICBlbmQgbG9vcDsKZW5k
OwokJDsKCi0tIExhIHByb3RlY3Rpb24gQzMgcmVmZXJtZSB0b3V0ZSBmb25jdGlvbiBwdWJsaXF1
ZSByw6nDqWNyaXRlIDogbGUgc2V1bCBkcm9pdAotLSBkJ29yaWdpbmUsIGNlbHVpIGR1IHNlcnZl
dXIsIGVzdCByZW5kdSBleHBsaWNpdGVtZW50LgpyZXZva2UgYWxsIG9uIGZ1bmN0aW9uCiAgcHVi
bGljLmNvbnN1bWVfYWN0aXZhdGlvbl9rZXlfdjIodXVpZCwgdXVpZCwgdGV4dCwgdXVpZCwgdGV4
dCwgdXVpZCwgdGV4dCwgdGV4dCwgdGV4dCwgdGltZXN0YW1wdHosIHV1aWQpLAogIHB1YmxpYy5y
ZXBsYXlfcHJlbWl1bV9ncmFudF92MSh1dWlkLCB1dWlkLCB0ZXh0LCB0ZXh0LCB0aW1lc3RhbXB0
eiwgdXVpZCksCiAgcHVibGljLnJlc3RvcmVfcHJlbWl1bV90ZXJtX3YxKHV1aWQsIHRpbWVzdGFt
cHR6LCB0aW1lc3RhbXB0eiwgdGltZXN0YW1wdHosIHV1aWQpCiAgZnJvbSBwdWJsaWMsIGFub24s
IGF1dGhlbnRpY2F0ZWQsIHNlcnZpY2Vfcm9sZTsKZ3JhbnQgZXhlY3V0ZSBvbiBmdW5jdGlvbgog
IHB1YmxpYy5jb25zdW1lX2FjdGl2YXRpb25fa2V5X3YyKHV1aWQsIHV1aWQsIHRleHQsIHV1aWQs
IHRleHQsIHV1aWQsIHRleHQsIHRleHQsIHRleHQsIHRpbWVzdGFtcHR6LCB1dWlkKSwKICBwdWJs
aWMucmVwbGF5X3ByZW1pdW1fZ3JhbnRfdjEodXVpZCwgdXVpZCwgdGV4dCwgdGV4dCwgdGltZXN0
YW1wdHosIHV1aWQpLAogIHB1YmxpYy5yZXN0b3JlX3ByZW1pdW1fdGVybV92MSh1dWlkLCB0aW1l
c3RhbXB0eiwgdGltZXN0YW1wdHosIHRpbWVzdGFtcHR6LCB1dWlkKQogIHRvIHNlcnZpY2Vfcm9s
ZTsKCm5vdGlmeSBwZ3JzdCwgJ3JlbG9hZCBzY2hlbWEnOwpjb21taXQ7Cg==
')
      ) as v(migration, empreinte, texte)
  ) t
 order by migration;
