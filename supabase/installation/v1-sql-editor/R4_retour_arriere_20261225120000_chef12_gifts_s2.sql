-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 4/4 — 20261225120000_chef12_gifts_s2
-- =====================================================================
-- Source : supabase/rollbacks/20261225120000_chef12_gifts_s2.down.sql
-- SHA-256 du fichier : 97136f56a0e8edc93f0c83630ef478d5acbf9f683876f55c3d04392a4b938864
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
  c_version  constant text := '20261225120000';
  c_count    constant integer := 96;
  c_sha256   constant text := '97136f56a0e8edc93f0c83630ef478d5acbf9f683876f55c3d04392a4b938864';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261225120000_chef12_gifts_s2.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gUmV0b3VyIGFycmnDqHJlIGR1IHJhY2NvcmRlbWVudCBTMiBkZXMgY2FkZWF1eC4gTCfDqW1p
c3Npb24gcydhcnLDqnRlIDsgbGVzCi0tIGNhZGVhdXggZMOpasOgIGNyw6nDqXMgcmVzdGVudCB2
YWxhYmxlcywgdXRpbGlzYWJsZXMgZXQgdHJhY8Opcy4gUmV0aXJlciBkJ2Fib3JkCi0tIGxlIGNv
ZGUgcXVpIGFwcGVsbGUgY2VzIGZvbmN0aW9ucyA6IHNhbnMgYWRtaW5fcHJlbWl1bV9rZXlfY2hh
bmdlX3YxLCB1bmUKLS0gY2zDqSBkZSBjYWRlYXUgbmUgcGV1dCBwbHVzIMOqdHJlIG5pIHJlbXBs
YWPDqWUgbmkgcsOpdm9xdcOpZS4KYmVnaW47CmRyb3AgZnVuY3Rpb24gcHVibGljLmFkbWluX2dp
ZnRfaXNzdWVfdjIodXVpZCwgdXVpZCwgdXVpZCwgdGV4dCwgdGV4dCwgdGV4dCwgaW50ZWdlciwg
dGltZXN0YW1wdHosIHV1aWQpOwpkcm9wIGZ1bmN0aW9uIHB1YmxpYy5yZWFkX2dpZnRfaXNzdWVf
djEodXVpZCk7CmRyb3AgZnVuY3Rpb24gcHVibGljLmFkbWluX3ByZW1pdW1fa2V5X2NoYW5nZV92
MSh1dWlkLCB1dWlkLCBib29sZWFuLCB0ZXh0LCB0ZXh0LCB1dWlkKTsKCmRvICQkCmRlY2xhcmUK
ICBjIHJlY29yZDsKICB2X3NvdXJjZSB0ZXh0OwpiZWdpbgogIGZvciBjIGluIHNlbGVjdCAqIGZy
b20gKHZhbHVlcwogICAgKCdoZXJpdGFnZV9oaDEucmVzZXJ2ZSh1dWlkLHV1aWQsdXVpZCx0ZXh0
LGpzb25iLHRleHQsaW50ZWdlcix0ZXh0LHRpbWVzdGFtcHR6LHRleHQsaW50ZWdlciknOjpyZWdw
cm9jZWR1cmUsCiAgICAgICdub3QgaGVyaXRhZ2VfaGgxLndyaXRlc19vcGVuKGNhc2Ugd2hlbiBv
cF9raW5kID0gJydpc3N1ZScnIHRoZW4gcmVxdWVzdC0+Picnb3JpZ2luJycKICAgICAgIHdoZW4g
b3Bfa2luZCBpbiAoJydyZXBsYWNlJycsICcncmV2b2tlJycpIHRoZW4gKHNlbGVjdCByLm9yaWdp
biBmcm9tIGhlcml0YWdlX2hoMS5yaWdodHMgciB3aGVyZSByLmlkID0gdGFyZ2V0X2lkKSBlbmQp
JywKICAgICAgJyhzZWxlY3QgZW5hYmxlZCBmcm9tIGhlcml0YWdlX2hoMS5nYXRlIHdoZXJlIHNp
bmdsZXRvbikgaXMgZGlzdGluY3QgZnJvbSB0cnVlJyksCiAgICAoJ2hlcml0YWdlX2hoMS5wcm9q
ZWN0KHV1aWQsaW50ZWdlcix0ZXh0LGJvb2xlYW4sdGltZXN0YW1wdHosdGltZXN0YW1wdHopJzo6
cmVncHJvY2VkdXJlLAogICAgICAnbm90IGhlcml0YWdlX2hoMS53cml0ZXNfb3Blbigoc2VsZWN0
IGNhc2Ugd2hlbiBvLmtpbmQgPSAnJ2lzc3VlJycgdGhlbiBvLnBhcmFtZXRlcnMtPj4nJ29yaWdp
bicnCiAgICAgICB3aGVuIG8ua2luZCBpbiAoJydyZXBsYWNlJycsICcncmV2b2tlJycpIHRoZW4g
by5wcmlvcl9vcmlnaW4gZW5kIGZyb20gaGVyaXRhZ2VfaGgxLm9wZXJhdGlvbnMgbyB3aGVyZSBv
LmlkID0gb3BfaWQpKScsCiAgICAgICcoc2VsZWN0IGVuYWJsZWQgZnJvbSBoZXJpdGFnZV9oaDEu
Z2F0ZSB3aGVyZSBzaW5nbGV0b24pIGlzIGRpc3RpbmN0IGZyb20gdHJ1ZScpLAogICAgKCdwdWJs
aWMuYWRtaW5fZ2lmdHNfcmVhZF92MShpbnRlZ2VyLGludGVnZXIpJzo6cmVncHJvY2VkdXJlLAog
ICAgICAnaGVyaXRhZ2VfaGgxLndyaXRlc19vcGVuKCcnaGVyaXRhZ2VfZ2lmdCcnKScsCiAgICAg
ICcoc2VsZWN0IGcuZW5hYmxlZCBmcm9tIGhlcml0YWdlX2hoMS5nYXRlIGcgd2hlcmUgZy5zaW5n
bGV0b24pJykKICApIHgoZm4sIG9sZF90ZXh0LCBuZXdfdGV4dCkgbG9vcAogICAgdl9zb3VyY2Ug
Oj0gcGdfY2F0YWxvZy5wZ19nZXRfZnVuY3Rpb25kZWYoYy5mbik7CiAgICBpZiAobGVuZ3RoKHZf
c291cmNlKSAtIGxlbmd0aChyZXBsYWNlKHZfc291cmNlLCBjLm9sZF90ZXh0LCAnJykpKSA8PiBs
ZW5ndGgoYy5vbGRfdGV4dCkgdGhlbgogICAgICByYWlzZSBleGNlcHRpb24gJ3VuZXhwZWN0ZWQg
ZGVmaW5pdGlvbiBvZiAlJywgYy5mbiB1c2luZyBlcnJjb2RlID0gJ0hINDA5JzsKICAgIGVuZCBp
ZjsKICAgIGV4ZWN1dGUgcmVwbGFjZSh2X3NvdXJjZSwgYy5vbGRfdGV4dCwgYy5uZXdfdGV4dCk7
CiAgZW5kIGxvb3A7CmVuZDsKJCQ7CmRyb3AgZnVuY3Rpb24gaGVyaXRhZ2VfaGgxLndyaXRlc19v
cGVuKHRleHQpOwpkcm9wIGZ1bmN0aW9uIGhlcml0YWdlX2hoMS5yZXF1aXJlX29wZW5fcmVjb3Zl
cnkodXVpZCk7CgpyZXZva2UgYWxsIG9uIGFsbCBmdW5jdGlvbnMgaW4gc2NoZW1hIGhlcml0YWdl
X2hoMSBmcm9tIHB1YmxpYywgYW5vbiwgYXV0aGVudGljYXRlZCwgc2VydmljZV9yb2xlOwpyZXZv
a2UgYWxsIG9uIGZ1bmN0aW9uIHB1YmxpYy5hZG1pbl9naWZ0c19yZWFkX3YxKGludGVnZXIsIGlu
dGVnZXIpIGZyb20gcHVibGljLCBhbm9uLCBhdXRoZW50aWNhdGVkLCBzZXJ2aWNlX3JvbGU7Cmdy
YW50IGV4ZWN1dGUgb24gZnVuY3Rpb24gcHVibGljLmFkbWluX2dpZnRzX3JlYWRfdjEoaW50ZWdl
ciwgaW50ZWdlcikgdG8gc2VydmljZV9yb2xlOwpub3RpZnkgcGdyc3QsICdyZWxvYWQgc2NoZW1h
JzsKY29tbWl0Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261225120000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261225120000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261225120000')
             and (select count(*) from supabase_migrations.schema_migrations) = 95
            then 'OK — retour arrière 4/4 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
