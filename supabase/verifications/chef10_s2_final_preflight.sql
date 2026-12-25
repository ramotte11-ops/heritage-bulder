-- Finalisation S2 — contrôles AVANT la migration 20261226090000 (projet B seulement).
-- Lecture seule. Chaque ligne doit afficher OK (ou INFO) ; sinon, ne rien appliquer.
select controle, etat from (values
  ('Les quatre migrations administratives sont installées (96 versions)', (select case when count(*) = 96 and max(version) = '20261225120000'
    then 'OK' else 'ECHEC' end from supabase_migrations.schema_migrations)),
  ('Contrôle d''incident présent (cadeaux)', case when to_regprocedure('heritage_hh1.require_open_recovery(uuid)') is not null then 'OK' else 'ECHEC' end),
  ('Trois fonctions S2 dans leur texte d''origine', (select case when count(*) = 3 then 'OK' else 'ECHEC' end from pg_proc p
    where p.pronamespace = 'public'::regnamespace and (p.proname, md5(replace(p.prosrc, E'\r\n', E'\n'))) in (
      ('consume_activation_key_v2', '68602e4dfa5f33af3b8e1d0ce595d5f8'), ('replay_premium_grant_v1', '601d06ceb540dbcb40588a6dc78888d0'),
      ('restore_premium_term_v1', '2ee3df70792c1e3563f78d3c09d9161b')))),
  ('Aucune restauration en cours', (select case when frozen then 'ECHEC' else 'OK' end from public.memorial_deletion_register where singleton)),
  ('Registre des suppressions', (select case when epoch is null then 'INFO : NON initialisé, aucune restitution de droits possible après une restauration'
    else 'INFO : initialisé' end from public.memorial_deletion_register where singleton))
) x(controle, etat);
