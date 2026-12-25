-- Finalisation S2 — un incident de restauration se prouve, il ne se nomme pas.
--
-- 20261225120000 a introduit heritage_hh1.require_open_recovery pour les
-- cadeaux et l'administration des clés. Les trois fonctions historiques du
-- journal (S2-B) acceptaient encore tout identifiant d'incident : elles passent
-- ici par le même contrôle, AVANT toute lecture ou écriture. Sans incident, leur
-- comportement est inchangé, au caractère près.
--
-- Le contrôle retient aussi le registre jusqu'à la fin de la transaction : une
-- libération attend la restitution en cours, et une restitution qui attendait
-- la libération est refusée. Même contrat, mêmes appelants, aucune table.
begin;

create or replace function heritage_hh1.require_open_recovery(p_incident uuid)
returns void language plpgsql volatile set search_path = ''
as $$
begin
  perform 1 from public.memorial_deletion_recovery_replays p
    join public.memorial_deletion_register r on r.singleton and r.frozen
      and r.epoch = p.epoch and r.last_rank = p.last_rank and r.last_digest = p.last_digest
    where p.incident = p_incident
    for share of r;
  if not found then
    raise exception 'no open recovery for this incident' using errcode = 'HH423';
  end if;
end;
$$;

-- Réécriture ciblée : chaque ancre doit s'y trouver exactement une fois, sinon
-- la migration s'arrête sans rien changer.
do $$
declare
  c record;
  v_source text;
  v_guard constant text := 'if p_recovery_incident is not null then perform heritage_hh1.require_open_recovery(p_recovery_incident); end if;
  ';
begin
  for c in select * from (values
    ('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamptz,uuid)'::regprocedure,
      'if p_operation_id is null then'),
    ('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamptz,uuid)'::regprocedure,
      'if p_memorial_id is null or p_owner_id is null or p_source is null'),
    ('public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)'::regprocedure,
      'if p_memorial_id is null or p_first_published_at is null')
  ) x(fn, anchor) loop
    v_source := pg_catalog.pg_get_functiondef(c.fn);
    if (length(v_source) - length(replace(v_source, c.anchor, ''))) <> length(c.anchor)
       or position('require_open_recovery' in v_source) > 0 then
      raise exception 'unexpected definition of %', c.fn using errcode = 'HH409';
    end if;
    execute replace(v_source, c.anchor, v_guard || c.anchor);
  end loop;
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
