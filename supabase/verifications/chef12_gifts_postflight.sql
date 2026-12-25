-- Finalisation administrative V1 — contrôles APRÈS la migration 20261225120000.
-- Lecture seule : aucun cadeau, aucune clé n'est créé. Chaque ligne doit afficher OK.
with f as (
  select p.oid, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in
    ('admin_gift_issue_v2', 'read_gift_issue_v1', 'admin_premium_key_change_v1', 'admin_gifts_read_v1', 'admin_right_is_managed_v1')
)
select controle, case when ok then 'OK' else 'ECHEC' end as etat from (values
  ('Cinq fonctions présentes', (select count(*) from f) = 5),
  ('Réservées au serveur', (select bool_and(has_function_privilege('service_role', oid, 'execute')
    and not has_function_privilege('anon', oid, 'execute') and not has_function_privilege('authenticated', oid, 'execute')) from f)),
  ('Émission sans journal supprimée', to_regprocedure('public.admin_gift_issue_v1(uuid,uuid,text,text)') is null),
  ('Moteur HH1 toujours privé', not exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
    where p.pronamespace = 'heritage_hh1'::regnamespace and has_function_privilege(r, p.oid, 'execute'))),
  ('Porte HH1 toujours fermée', (select not enabled from heritage_hh1.gate where singleton)),
  ('Restauration : incident vérifié en base', to_regprocedure('heritage_hh1.require_open_recovery(uuid)') is not null
    and (select count(*) from f join pg_proc p using (oid) where p.proname in ('admin_gift_issue_v2', 'admin_premium_key_change_v1')
      and p.prosrc like '%heritage_hh1.require_open_recovery(p_recovery_incident)%') = 2),
  ('Cadeaux ouverts', heritage_hh1.writes_open('heritage_gift')),
  ('Cartes vendues et packs professionnels fermés', not heritage_hh1.writes_open('paid_gift')
    and not heritage_hh1.writes_open('professional') and not heritage_hh1.writes_open(null)),
  ('Lecture administrative', (public.admin_gifts_read_v1(1, 0)->>'open')::boolean)
) x(controle, ok);
