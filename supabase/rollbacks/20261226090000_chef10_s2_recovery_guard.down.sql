-- Retour arrière de la garde de restauration S2. Rend aux quatre fonctions leur
-- texte exact d'avant. Aucune donnée touchée. ATTENTION : les fonctions du
-- journal acceptent alors de nouveau un identifiant d'incident non prouvé ;
-- n'exécuter que pour revenir à une version antérieure complète.
begin;
do $$
declare
  c record;
  v_source text;
  v_guard constant text := 'if p_recovery_incident is not null then perform heritage_hh1.require_open_recovery(p_recovery_incident); end if;
  ';
begin
  for c in select * from (values
    ('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamptz,uuid)'::regprocedure),
    ('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamptz,uuid)'::regprocedure),
    ('public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)'::regprocedure)
  ) x(fn) loop
    v_source := pg_catalog.pg_get_functiondef(c.fn);
    if (length(v_source) - length(replace(v_source, v_guard, ''))) <> length(v_guard) then
      raise exception 'unexpected definition of %', c.fn using errcode = 'HH409';
    end if;
    execute replace(v_source, v_guard, '');
  end loop;
end;
$$;

create or replace function heritage_hh1.require_open_recovery(p_incident uuid)
returns void language plpgsql stable set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.memorial_deletion_recovery_replays p
      join public.memorial_deletion_register r on r.singleton and r.frozen
        and r.epoch = p.epoch and r.last_rank = p.last_rank and r.last_digest = p.last_digest
    where p.incident = p_incident
  ) then
    raise exception 'no open recovery for this incident' using errcode = 'HH423';
  end if;
end;
$$;
-- La protection C3 referme toute fonction publique réécrite : le seul droit
-- d'origine, celui du serveur, est rendu explicitement.
revoke all on function
  public.consume_activation_key_v2(uuid, uuid, text, uuid, text, uuid, text, text, text, timestamptz, uuid),
  public.replay_premium_grant_v1(uuid, uuid, text, text, timestamptz, uuid),
  public.restore_premium_term_v1(uuid, timestamptz, timestamptz, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.consume_activation_key_v2(uuid, uuid, text, uuid, text, uuid, text, text, text, timestamptz, uuid),
  public.replay_premium_grant_v1(uuid, uuid, text, text, timestamptz, uuid),
  public.restore_premium_term_v1(uuid, timestamptz, timestamptz, timestamptz, uuid)
  to service_role;

notify pgrst, 'reload schema';
commit;
