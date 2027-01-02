-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 2/2 — 20270103100000_chef10_influence01_partner_functions
-- =====================================================================
-- Source : supabase/rollbacks/20270103100000_chef10_influence01_partner_functions.down.sql
-- SHA-256 du fichier : 424fa94ba09e57b0aea6a189dfb4e0fccf486af0b01e7bbbb63d301cfc5928ea
-- Uniquement sur décision du QG. Ordre inverse : 2, 1.
--
-- AVANT : retirer HERITAGE_PARTNERS du site et publier. Retire seulement
-- le raccordement ; partenaires, ventes, commissions et versements restent.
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
  c_version  constant text := '20270103100000';
  c_count    constant integer := 110;
  c_sha256   constant text := '424fa94ba09e57b0aea6a189dfb4e0fccf486af0b01e7bbbb63d301cfc5928ea';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20270103100000_chef10_influence01_partner_functions.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gUmV0b3VyIGFycmnDqHJlIElORkxVRU5DRS0wMSAoZm9uY3Rpb25zIGV0IHJhY2NvcmRlbWVu
dCkuIMOAIGV4w6ljdXRlciBBVkFOVAotLSBjZWx1aSBkZXMgdGFibGVzLiBDb3VwZXIgZCdhYm9y
ZCBIRVJJVEFHRV9QQVJUTkVSUyA6IHNhbnMKLS0gYmVnaW5fY2hlY2tvdXRfb3JkZXJfdjMsIHVu
IGTDqXBhcnQgYXZlYyB1biBjb2RlIHNlcmFpdCByZWZ1c8OpLgotLSBBdWN1bmUgZm9uY3Rpb24g
Y29tbWVyY2lhbGUgbidhdmFpdCDDqXTDqSByZWTDqWZpbmllIDogcmllbiBuJ2VzdCDDoCByZXN0
aXR1ZXIuCi0tIExlcyBjb21tYW5kZXMgZMOpasOgIHBhecOpZXMsIGxldXJzIGRyb2l0cyBQcmVt
aXVtIGV0IGxldXJzIHJlbWlzZXMgcmVzdGVudC4KYmVnaW47CmRyb3AgdHJpZ2dlciBpZiBleGlz
dHMgY29tbWVyY2Vfb3JkZXJzX3BhcnRuZXJfZGlzY291bnQgb24gcHVibGljLmNvbW1lcmNlX29y
ZGVyczsKZHJvcCB0cmlnZ2VyIGlmIGV4aXN0cyBjb21tZXJjZV9vcmRlcnNfcGFydG5lcl9zeW5j
IG9uIHB1YmxpYy5jb21tZXJjZV9vcmRlcnM7CmRyb3AgdHJpZ2dlciBpZiBleGlzdHMgY29tbWVy
Y2VfZmluYW5jaWFsX29iamVjdHNfcGFydG5lcl9zeW5jIG9uIHB1YmxpYy5jb21tZXJjZV9maW5h
bmNpYWxfb2JqZWN0czsKLS0gUGx1cyBhdWN1bmUgcmVtaXNlIHBhcnRlbmFpcmUgbm91dmVsbGUg
OyB1bmUgc2Vzc2lvbiBkw6lqw6Agb3V2ZXJ0ZSBnYXJkZSBzYSBmZW7DqnRyZSBib3Juw6llLgp1
cGRhdGUgcHVibGljLmNvbW1lcmNlX2F1dGhvcml6ZWRfcHJvbW90aW9ucyBhCiAgIHNldCB2YWxp
ZF91bnRpbCA9IGxlYXN0KGNvYWxlc2NlKGEudmFsaWRfdW50aWwsICdpbmZpbml0eSc6OnRpbWVz
dGFtcHR6KSwgY2xvY2tfdGltZXN0YW1wKCkgKyBzLmNoZWNrb3V0X3Nlc3Npb25fdHRsICsgaW50
ZXJ2YWwgJzEwIG1pbnV0ZXMnKQogIGZyb20gcHVibGljLnBhcnRuZXJfdGVybXMgdCwgcHVibGlj
LmNvbW1lcmNlX3NldHRpbmdzIHMKIHdoZXJlIGEuZW52aXJvbm1lbnQgPSB0LmVudmlyb25tZW50
IGFuZCBhLnByb21vdGlvbl9jb2RlX2lkID0gdC5wcm9tb3Rpb25fY29kZV9pZCBhbmQgdC5zdGF0
ZSA9ICdhY3RpdmUnOwpkbyAkJApkZWNsYXJlCiAgZiByZWdwcm9jZWR1cmU7CmJlZ2luCiAgZm9y
IGYgaW4gc2VsZWN0IHAub2lkOjpyZWdwcm9jZWR1cmUgZnJvbSBwZ19wcm9jIHAgd2hlcmUgcC5w
cm9uYW1lc3BhY2UgPSAncHVibGljJzo6cmVnbmFtZXNwYWNlCiAgICAgICAgICAgICBhbmQgKHAu
cHJvbmFtZSB+ICcoXnxfKXBhcnRuZXJzP18nIG9yIHAucHJvbmFtZSA9ICdiZWdpbl9jaGVja291
dF9vcmRlcl92MycpIGFuZCBwLnByb25hbWUgPD4gJ2d1YXJkX3BhcnRuZXJfcmVjb3Jkc192MScg
bG9vcAogICAgZXhlY3V0ZSBmb3JtYXQoJ2Ryb3AgZnVuY3Rpb24gJXMgY2FzY2FkZScsIGYpOwog
IGVuZCBsb29wOwplbmQ7CiQkOwpub3RpZnkgcGdyc3QsICdyZWxvYWQgc2NoZW1hJzsKY29tbWl0
Owo=
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20270103100000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20270103100000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20270103100000')
             and (select count(*) from supabase_migrations.schema_migrations) = 109
            then 'OK — retour arrière 2/2 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
