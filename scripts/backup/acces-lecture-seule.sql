-- COR-03 — PROPOSITION, à exécuter une seule fois à la mise en service, après
-- accord écrit. Ce fichier n'est pas une migration : aucun outil ne le lance.
-- Deux accès de LECTURE pour la machine de sauvegarde, à la place des clés
-- « postgres » et « service_role » qui peuvent tout effacer.
--   psql … -v mot_de_passe='…' -v compte='<uuid du compte Auth créé pour la sauvegarde>' -f acces-lecture-seule.sql
\set ON_ERROR_STOP on
begin;

-- 1. Base : lit toutes les tables, n'en modifie aucune.
create role heritage_sauvegarde login noinherit nocreatedb nocreaterole bypassrls password :'mot_de_passe';
grant pg_read_all_data to heritage_sauvegarde with inherit true, set false;
alter role heritage_sauvegarde set default_transaction_read_only = on;
alter role heritage_sauvegarde set statement_timeout = 0;

-- 2. Fichiers : un compte sans aucun hommage, qui lit le compartiment et rien d'autre.
create policy heritage_sauvegarde_lecture on storage.objects for select to authenticated
  using (bucket_id = 'memorial-media' and (select auth.uid()) = :'compte'::uuid);

commit;
