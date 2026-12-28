-- =====================================================================
-- HERITAGE HOMMAGE — RETOUR ARRIÈRE 2/5 — 20261226130000_chef13_ux_h_artistic_confirmation
-- =====================================================================
-- Source : supabase/rollbacks/20261226130000_chef13_ux_h_artistic_confirmation.down.sql
-- SHA-256 du fichier : 59077b905fa9983c2bd04da64a76d32586b5c219c525ad0d93802c267c6c814a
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
  c_version  constant text := '20261226130000';
  c_count    constant integer := 99;
  c_sha256   constant text := '59077b905fa9983c2bd04da64a76d32586b5c219c525ad0d93802c267c6c814a';
  c_txn      constant integer := 2;
  -- Texte exact de supabase/rollbacks/20261226130000_chef13_ux_h_artistic_confirmation.down.sql, encodé en base64.
  c_payload  constant text := '
LS0gSEVSSVRBR0UgSE9NTUFHRSDigJQgVVgtSCA6IFJFVE9VUiBBUlJJw4hSRSBkZSBsYSBjb25m
aXJtYXRpb24gYXRvbWlxdWUuCi0tCi0tIE5FIEZBSVQgUEFTIFBBUlRJRSBERVMgTUlHUkFUSU9O
UyA6IGphbWFpcyBhcHBsaXF1w6kgYXV0b21hdGlxdWVtZW50LAotLSB1bmlxdWVtZW50IHN1ciBk
w6ljaXNpb24gZXhwbGljaXRlIGR1IFFHLiBPUkRSRSA6IGQnYWJvcmQgbGUgcmV0b3VyIGR1IGNv
ZGUsCi0tIGVuc3VpdGUgY2UgZmljaGllciwgZXQgVE9VSk9VUlMgQVZBTlQgdW4gw6l2ZW50dWVs
IHJldG91ciBkZSAxMy1CLjAyLCBxdWkKLS0gc3VwcHJpbWUgdW5lIGZvbmN0aW9uIHF1ZSBjZWxs
ZS1jaSBhcHBlbGxlLgotLSBBdWN1bmUgZG9ubsOpZSBuJ2VzdCB0b3VjaMOpZSA6IHJpZW4gw6Ag
cHJvdMOpZ2VyLCBhdWN1bmUgZ2FyZGUgbsOpY2Vzc2FpcmUuCmJlZ2luOwpkcm9wIGZ1bmN0aW9u
IHB1YmxpYy5jb21taXRfbWVtb3JpYWxfYXJ0aXN0aWNfY29uZmlybWF0aW9uX3YxKAogIHV1aWQs
IHV1aWQsIHRleHQsIHRpbWVzdGFtcHR6LCB0ZXh0LCB0ZXh0LCB0ZXh0LCB0ZXh0LCB0ZXh0LCB0
ZXh0LCBiaWdpbnQsIGpzb25iLCB0ZXh0W10pOwpjb21taXQ7Cg==
';
  c_source   text;
  v_lines    integer;
begin
  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.
  begin
    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');
  exception when others then
    raise exception 'STOP [20261226130000] : texte du retour arrière illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';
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

select '20261226130000' as version,
       (select count(*) from supabase_migrations.schema_migrations) as versions_enregistrees,
       case when not exists (select 1 from supabase_migrations.schema_migrations where version = '20261226130000')
             and (select count(*) from supabase_migrations.schema_migrations) = 98
            then 'OK — retour arrière 2/5 effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
