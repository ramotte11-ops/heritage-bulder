-- Finalisation administrative V1 — contrôles AVANT les migrations 20261225090000 à 20261225120000.
-- Lecture seule. Chaque ligne doit afficher OK ; sinon, ne rien appliquer.
select controle, case when ok then 'OK' else 'ECHEC' end as etat from (values
  ('Moteur HH1 présent', to_regprocedure('heritage_hh1.reserve(uuid,uuid,uuid,text,jsonb,text,integer,text,timestamptz,text,integer)') is not null
    and to_regprocedure('heritage_hh1.project(uuid,integer,text,boolean,timestamptz,timestamptz)') is not null),
  ('Moteur HH1 dans la version attendue', coalesce((select bool_and((length(p.prosrc) - length(replace(p.prosrc, c.t, ''))) = length(c.t))
    from pg_proc p, (values ('(select enabled from heritage_hh1.gate where singleton) is distinct from true')) c(t)
    where p.pronamespace = to_regnamespace('heritage_hh1') and p.proname in ('reserve', 'project')), false)),
  ('Fonctions du journal présentes (S2-B)', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('consume_activation_key_v2', 'read_entitlement_journal_state_v1')) = 2),
  ('Fonctions du Support présentes', (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('admin_mutate_activation_key', 'admin_revoke_entitlement')) = 2),
  ('Preuve de restauration présente (Chef 11)', to_regclass('public.memorial_deletion_recovery_replays') is not null
    and to_regclass('public.memorial_deletion_register') is not null),
  ('Migrations pas encore appliquées', to_regprocedure('public.admin_right_is_managed_v1(uuid)') is null
    and to_regprocedure('heritage_hh1.writes_open(text)') is null)
) x(controle, ok);
