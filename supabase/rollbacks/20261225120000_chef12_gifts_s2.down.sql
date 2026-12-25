-- Retour arrière du raccordement S2 des cadeaux. L'émission s'arrête ; les
-- cadeaux déjà créés restent valables, utilisables et tracés. Retirer d'abord
-- le code qui appelle ces fonctions : sans admin_premium_key_change_v1, une
-- clé de cadeau ne peut plus être ni remplacée ni révoquée.
begin;
drop function public.admin_gift_issue_v2(uuid, uuid, uuid, text, text, text, integer, timestamptz, uuid);
drop function public.read_gift_issue_v1(uuid);
drop function public.admin_premium_key_change_v1(uuid, uuid, boolean, text, text, uuid);

do $$
declare
  c record;
  v_source text;
begin
  for c in select * from (values
    ('heritage_hh1.reserve(uuid,uuid,uuid,text,jsonb,text,integer,text,timestamptz,text,integer)'::regprocedure,
      'not heritage_hh1.writes_open(case when op_kind = ''issue'' then request->>''origin''
       when op_kind in (''replace'', ''revoke'') then (select r.origin from heritage_hh1.rights r where r.id = target_id) end)',
      '(select enabled from heritage_hh1.gate where singleton) is distinct from true'),
    ('heritage_hh1.project(uuid,integer,text,boolean,timestamptz,timestamptz)'::regprocedure,
      'not heritage_hh1.writes_open((select case when o.kind = ''issue'' then o.parameters->>''origin''
       when o.kind in (''replace'', ''revoke'') then o.prior_origin end from heritage_hh1.operations o where o.id = op_id))',
      '(select enabled from heritage_hh1.gate where singleton) is distinct from true'),
    ('public.admin_gifts_read_v1(integer,integer)'::regprocedure,
      'heritage_hh1.writes_open(''heritage_gift'')',
      '(select g.enabled from heritage_hh1.gate g where g.singleton)')
  ) x(fn, old_text, new_text) loop
    v_source := pg_catalog.pg_get_functiondef(c.fn);
    if (length(v_source) - length(replace(v_source, c.old_text, ''))) <> length(c.old_text) then
      raise exception 'unexpected definition of %', c.fn using errcode = 'HH409';
    end if;
    execute replace(v_source, c.old_text, c.new_text);
  end loop;
end;
$$;
drop function heritage_hh1.writes_open(text);
drop function heritage_hh1.require_open_recovery(uuid);

revoke all on all functions in schema heritage_hh1 from public, anon, authenticated, service_role;
revoke all on function public.admin_gifts_read_v1(integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_gifts_read_v1(integer, integer) to service_role;
notify pgrst, 'reload schema';
commit;
