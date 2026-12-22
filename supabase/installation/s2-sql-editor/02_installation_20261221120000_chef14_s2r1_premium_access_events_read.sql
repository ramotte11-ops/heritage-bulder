-- =====================================================================
-- HERITAGE HOMMAGE — INSTALLATION 2/2 — 20261221120000_chef14_s2r1_premium_access_events_read
-- =====================================================================
-- Source : supabase/migrations/20261221120000_chef14_s2r1_premium_access_events_read.sql
-- SHA-256 du fichier : cd0406a43404cec97dad9be919a3e742a9390f4768467fd4088b6608c9322ee1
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
  c_version  constant text := '20261221120000';
  c_name     constant text := 'chef14_s2r1_premium_access_events_read';
  c_previous constant text := '20261221090000';
  c_count    constant integer := 91;
  c_sha256   constant text := 'cd0406a43404cec97dad9be919a3e742a9390f4768467fd4088b6608c9322ee1';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/migrations/20261221120000_chef14_s2r1_premium_access_events_read.sql, encodé en base64.
  c_payload  constant text := '
LS0gUzItUjEgKENoZWYgMTQpIOKAlCBsZWN0dXJlIHBhZ2luw6llIGRlcyBhdHRyaWJ1dGlvbnMg
UHJlbWl1bSBwb3VyIGxlIGpvdXJuYWwKLS0gaW5kw6lwZW5kYW50IDogZXhwb3J0IGluaXRpYWwg
ZXQgYmFsYXlhZ2UgZGUgcm91dGluZSAoY29udHJhdCBTMi1BIMKnNiwgwqc3LjIpLgotLQotLSBg
bWVtb3JpYWxfYWNjZXNzX2V2ZW50c2AgcmVzdGUgZmVybcOpZSDDoCBgc2VydmljZV9yb2xlYCAo
Zm9uZGF0aW9uKSA6IGNldHRlCi0tIG1pZ3JhdGlvbiBuJ291dnJlIEFVQ1VORSB0YWJsZSBldCBu
ZSBtb2RpZmllIG5pIGxhIG1pZ3JhdGlvbiBDb2RleAotLSAyMDI2MTIyMTA5MDAwMCBuaSBhdWN1
bmUgcGVybWlzc2lvbiBmaW5hbmNpw6hyZS4gRWxsZSBham91dGUgdW5lIHNldWxlCi0tIGZvbmN0
aW9uIGRlIGxlY3R1cmUsIGV4w6ljdXRhYmxlIHBhciBgc2VydmljZV9yb2xlYCBzZXVsZW1lbnQg
OgotLSAgICogZXhoYXVzdGl2ZSA6IHRvdXRlcyBsZXMgYXR0cmlidXRpb25zIGBhY2Nlc3MudXBn
cmFkZWRgIGRlcyBzb3VyY2VzCi0tICAgICBqb3VybmFsaXPDqWVzIChgZGlyZWN0X3BheW1lbnRg
LCBgYWRtaW5gKSwgc2FucyBhdXRyZSBmaWx0cmUgcXVlIGxhIGRhdGUKLS0gICAgIGRlIGTDqWJ1
dCBmYWN1bHRhdGl2ZSA7Ci0tICAgKiBzdGFibGUgOiBvcmRyZSB0b3RhbCAoY3JlYXRlZF9hdCwg
aWQpLCBwYWdpbmF0aW9uIHBhciBjdXJzZXVyIHN0cmljdAotLSAgICAgc3VyIGNlIGNvdXBsZSA7
IHVuZSBwYWdlIG5lIGTDqXBlbmQgcGFzIGRlIGxhIHRhaWxsZSBkZXMgcHLDqWPDqWRlbnRlcyA7
Ci0tICAgKiBtaW5pbWFsZSA6IGxlcyBzaXggdmFsZXVycyBuw6ljZXNzYWlyZXMgw6AgbCdlbnRy
w6llIGR1IGpvdXJuYWwsIHJpZW4KLS0gICAgIGQnYXV0cmUgKG5pIG1vbnRhbnQsIG5pIGNvbW1h
bmRlLCBuaSBkb25uw6llIGZpbmFuY2nDqHJlKS4KLS0gVW5lIGF0dHJpYnV0aW9uIHZhbGlkw6ll
IGFwcsOocyBsZSBwYXNzYWdlIGR1IGN1cnNldXIgw6Agc2EgcG9zaXRpb24gZXN0IGx1ZQotLSBw
YXIgbGUgcGFzc2FnZSBzdWl2YW50IChiYWxheWFnZSBnbGlzc2FudCBkZSAzNSBqb3VycyA7IGV4
cG9ydCByZWpvdcOpCi0tIGp1c3F1J8OgIG5lIHBsdXMgcmllbiDDqWNyaXJlKS4KYmVnaW47Cgpj
cmVhdGUgaW5kZXggbWVtb3JpYWxfYWNjZXNzX2V2ZW50c19wcmVtaXVtX3BhZ2VfaWR4CiAgb24g
cHVibGljLm1lbW9yaWFsX2FjY2Vzc19ldmVudHMgKGNyZWF0ZWRfYXQsIGlkKQogIHdoZXJlIGV2
ZW50ID0gJ2FjY2Vzcy51cGdyYWRlZCcgYW5kIHNvdXJjZSBpbiAoJ2RpcmVjdF9wYXltZW50Jywg
J2FkbWluJyk7CgpjcmVhdGUgZnVuY3Rpb24gcHVibGljLmxpc3RfcHJlbWl1bV9hY2Nlc3NfZXZl
bnRzX3YxKAogIHBfc2luY2UgdGltZXN0YW1wdHosCiAgcF9hZnRlcl9jcmVhdGVkX2F0IHRpbWVz
dGFtcHR6LAogIHBfYWZ0ZXJfaWQgdXVpZCwKICBwX2xpbWl0IGludGVnZXIKKSByZXR1cm5zIHRh
YmxlICgKICBpZCB1dWlkLCBzb3VyY2UgdGV4dCwgZXh0ZXJuYWxfcmVmZXJlbmNlIHRleHQsIG1l
bW9yaWFsX2lkIHV1aWQsIG93bmVyX2lkIHV1aWQsIGNyZWF0ZWRfYXQgdGltZXN0YW1wdHoKKSBs
YW5ndWFnZSBwbHBnc3FsIHN0YWJsZSBzZWN1cml0eSBkZWZpbmVyIHNldCBzZWFyY2hfcGF0aCA9
ICcnCmFzICQkCmJlZ2luCiAgaWYgcF9saW1pdCBpcyBudWxsIG9yIHBfbGltaXQgPCAxIG9yIHBf
bGltaXQgPiA1MDAKICAgICBvciAocF9hZnRlcl9jcmVhdGVkX2F0IGlzIG51bGwpIDw+IChwX2Fm
dGVyX2lkIGlzIG51bGwpIHRoZW4KICAgIHJhaXNlIGV4Y2VwdGlvbiAnaW52YWxpZCBwcmVtaXVt
IGFjY2VzcyBldmVudCBwYWdlJyB1c2luZyBlcnJjb2RlID0gJzIyMDIzJzsKICBlbmQgaWY7CiAg
cmV0dXJuIHF1ZXJ5CiAgICBzZWxlY3QgZXYuaWQsIGV2LnNvdXJjZSwgZXYuZXh0ZXJuYWxfcmVm
ZXJlbmNlLCBldi5tZW1vcmlhbF9pZCwgZXYub3duZXJfaWQsIGV2LmNyZWF0ZWRfYXQKICAgIGZy
b20gcHVibGljLm1lbW9yaWFsX2FjY2Vzc19ldmVudHMgZXYKICAgIHdoZXJlIGV2LmV2ZW50ID0g
J2FjY2Vzcy51cGdyYWRlZCcKICAgICAgYW5kIGV2LnNvdXJjZSBpbiAoJ2RpcmVjdF9wYXltZW50
JywgJ2FkbWluJykKICAgICAgYW5kIChwX3NpbmNlIGlzIG51bGwgb3IgZXYuY3JlYXRlZF9hdCA+
PSBwX3NpbmNlKQogICAgICBhbmQgKHBfYWZ0ZXJfaWQgaXMgbnVsbCBvciAoZXYuY3JlYXRlZF9h
dCwgZXYuaWQpID4gKHBfYWZ0ZXJfY3JlYXRlZF9hdCwgcF9hZnRlcl9pZCkpCiAgICBvcmRlciBi
eSBldi5jcmVhdGVkX2F0LCBldi5pZAogICAgbGltaXQgcF9saW1pdDsKZW5kOwokJDsKCnJldm9r
ZSBhbGwgb24gZnVuY3Rpb24gcHVibGljLmxpc3RfcHJlbWl1bV9hY2Nlc3NfZXZlbnRzX3YxKHRp
bWVzdGFtcHR6LCB0aW1lc3RhbXB0eiwgdXVpZCwgaW50ZWdlcikKICBmcm9tIHB1YmxpYywgYW5v
biwgYXV0aGVudGljYXRlZCwgc2VydmljZV9yb2xlOwpncmFudCBleGVjdXRlIG9uIGZ1bmN0aW9u
IHB1YmxpYy5saXN0X3ByZW1pdW1fYWNjZXNzX2V2ZW50c192MSh0aW1lc3RhbXB0eiwgdGltZXN0
YW1wdHosIHV1aWQsIGludGVnZXIpCiAgdG8gc2VydmljZV9yb2xlOwoKbm90aWZ5IHBncnN0LCAn
cmVsb2FkIHNjaGVtYSc7CmNvbW1pdDsK
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261221120000] : texte de la migration illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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
  if not (to_regprocedure('public.read_premium_access_event_v1(text,text)') is not null) then
    raise exception 'STOP [20261221120000] : prérequis absent (fonction S2-B public.read_premium_access_event_v1(text,text)). Rien n''a été modifié.';
  end if;
  if to_regprocedure('public.list_premium_access_events_v1(timestamp with time zone,timestamp with time zone,uuid,integer)') is not null then
    raise exception 'STOP [20261221120000] : fonction public.list_premium_access_events_v1(timestamptz,timestamptz,uuid,integer) existe déjà alors que la version n''est pas enregistrée. Rien n''a été modifié ; prévenir le QG.';
  end if;
  if to_regclass('public.memorial_access_events_premium_page_idx') is not null then
    raise exception 'STOP [20261221120000] : index public.memorial_access_events_premium_page_idx existe déjà alors que la version n''est pas enregistrée. Rien n''a été modifié ; prévenir le QG.';
  end if;

  -- 4. Application : le fichier lui-même, sans ses lignes begin; / commit;
  --    (la transaction est celle de ce DO : tout ou rien).
  execute regexp_replace(c_source, '^(begin|commit);[ \t]*$', '', 'gn');

  -- 5. Inscription dans l'historique, dans la même transaction.
  insert into supabase_migrations.schema_migrations (version, name, statements)
  values (c_version, c_name, array[c_source]);
end
$heritage_install$;

select '20261221120000' as version,
       'chef14_s2r1_premium_access_events_read' as migration,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when exists (select 1 from supabase_migrations.schema_migrations h
                          where h.version = '20261221120000'
                            and encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex') = 'cd0406a43404cec97dad9be919a3e742a9390f4768467fd4088b6608c9322ee1')
             and (select count(*) from supabase_migrations.schema_migrations) = 92
            then 'OK — étape 2/2 installée et enregistrée'
            else 'ECHEC — prévenir le QG' end as verdict;
