-- Finalisation S2 — contrôles APRÈS la migration 20261226090000 (projet B seulement).
-- Lecture seule. Chaque ligne doit afficher OK (ou INFO). Un ECHEC : arrêt.
with f as (select p.* from pg_proc p where p.pronamespace = 'public'::regnamespace
  and p.proname in ('consume_activation_key_v2', 'replay_premium_grant_v1', 'restore_premium_term_v1')),
g(t) as (values ('if p_recovery_incident is not null then perform heritage_hh1.require_open_recovery(p_recovery_incident); end if;' || chr(10) || '  '))
select controle, etat from (values
  ('Migration enregistrée', (select case when exists (select 1 from supabase_migrations.schema_migrations where version = '20261226090000') then 'OK' else 'ECHEC' end)),
  ('Trois fonctions : la garde ajoutée, rien d''autre', (select case when count(*) = 3 then 'OK' else 'ECHEC' end from f, g
    where (f.proname, md5(replace(replace(f.prosrc, E'\r\n', E'\n'), g.t, ''))) in (
      ('consume_activation_key_v2', '68602e4dfa5f33af3b8e1d0ce595d5f8'), ('replay_premium_grant_v1', '601d06ceb540dbcb40588a6dc78888d0'),
      ('restore_premium_term_v1', '2ee3df70792c1e3563f78d3c09d9161b')) and position(g.t in f.prosrc) > 0)),
  ('Utilisables par le serveur seul', (select case when count(*) = 3 and bool_and(prosecdef and proconfig = array['search_path=""']
    and has_function_privilege('service_role', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')
    and not has_function_privilege('authenticated', oid, 'execute')) then 'OK' else 'ECHEC' end from f)),
  ('Contrôle d''incident : retient le registre, inaccessible au serveur', (select case when p.provolatile = 'v' and p.prosrc like '%for share of r%'
    and not has_function_privilege('service_role', p.oid, 'execute') then 'OK' else 'ECHEC' end
    from pg_proc p where p.oid = to_regprocedure('heritage_hh1.require_open_recovery(uuid)'))),
  ('Preuve d''incident inaccessible au serveur', case when has_table_privilege('service_role', 'public.memorial_deletion_recovery_replays', 'insert,update,delete')
    or has_table_privilege('service_role', 'public.memorial_deletion_register', 'insert,update,delete')
    or has_table_privilege('service_role', 'public.memorial_access_events', 'insert,update,delete') then 'ECHEC' else 'OK' end),
  ('Service ordinaire ouvert (registre non gelé)', (select case when frozen then 'ECHEC' else 'OK' end from public.memorial_deletion_register where singleton)),
  ('Registre des suppressions', (select case when epoch is null then 'INFO : NON initialisé, aucune restitution de droits possible après une restauration'
    else 'INFO : initialisé' end from public.memorial_deletion_register where singleton))
) x(controle, etat);
