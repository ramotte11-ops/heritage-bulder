-- Finalisation administrative V1 — émission HH1 des cadeaux raccordée à S2.
--
-- Arbitrage QG du 20 décembre 2026 : l'autorité signataire indépendante
-- (T5-B) quitte aussi l'émission. La base décide ; le journal indépendant
-- (Netlify Blobs) porte la preuve, écrite AVANT l'appel, et permet de
-- restituer un cadeau après une restauration.
--
-- Le moteur HH1 (reserve / project, Chef 14) est réutilisé. Une seule chose y
-- change : la condition d'ouverture. Origine « heritage_gift » : ouverte pour
-- créer, remplacer la clé et révoquer. Toute autre origine et toute autre
-- opération restent derrière heritage_hh1.gate, que rien n'ouvre ici : cartes
-- cadeaux vendues et packs professionnels demeurent fermés.
begin;

create function heritage_hh1.writes_open(p_origin text)
returns boolean language sql stable set search_path = ''
as $$ select coalesce(p_origin = 'heritage_gift', false)
  or coalesce((select g.enabled from heritage_hh1.gate g where g.singleton), false) $$;

-- Un identifiant d'incident n'est qu'un nom : il n'autorise rien. L'incident est
-- ouvert si l'opérateur a rejoué le registre des suppressions sur CETTE base
-- (procédure Chef 11 : coupure signée, registre gelé, preuve de rejeu), que
-- cette preuve est celle de l'état courant du registre, et que la libération
-- ne l'a pas encore dégelé. Aucun accès serveur ne peut écrire ces deux tables.
create function heritage_hh1.require_open_recovery(p_incident uuid)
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

-- Réécriture ciblée : la condition d'origine doit s'y trouver exactement une
-- fois, sinon la migration s'arrête sans rien changer.
do $$
declare
  c record;
  v_source text;
begin
  for c in select * from (values
    ('heritage_hh1.reserve(uuid,uuid,uuid,text,jsonb,text,integer,text,timestamptz,text,integer)'::regprocedure,
      '(select enabled from heritage_hh1.gate where singleton) is distinct from true',
      'not heritage_hh1.writes_open(case when op_kind = ''issue'' then request->>''origin''
       when op_kind in (''replace'', ''revoke'') then (select r.origin from heritage_hh1.rights r where r.id = target_id) end)'),
    ('heritage_hh1.project(uuid,integer,text,boolean,timestamptz,timestamptz)'::regprocedure,
      '(select enabled from heritage_hh1.gate where singleton) is distinct from true',
      'not heritage_hh1.writes_open((select case when o.kind = ''issue'' then o.parameters->>''origin''
       when o.kind in (''replace'', ''revoke'') then o.prior_origin end from heritage_hh1.operations o where o.id = op_id))'),
    ('public.admin_gifts_read_v1(integer,integer)'::regprocedure,
      '(select g.enabled from heritage_hh1.gate g where g.singleton)',
      'heritage_hh1.writes_open(''heritage_gift'')')
  ) x(fn, old_text, new_text) loop
    v_source := pg_catalog.pg_get_functiondef(c.fn);
    if (length(v_source) - length(replace(v_source, c.old_text, ''))) <> length(c.old_text) then
      raise exception 'unexpected definition of %', c.fn using errcode = 'HH409';
    end if;
    execute replace(v_source, c.old_text, c.new_text);
  end loop;
end;
$$;

-- L'émission sans preuve au journal disparaît avec sa fonction.
drop function public.admin_gift_issue_v1(uuid, uuid, text, text);

-- Une demande, un cadeau. Rejouée avec les mêmes valeurs, elle rend le même
-- cadeau ; avec d'autres valeurs, elle est refusée. Une date n'est acceptée
-- que pendant un incident de restauration réellement ouvert en base (S2-A §5.0).
create function public.admin_gift_issue_v2(
  p_operation_id uuid, p_gift_id uuid, p_admin_auth_user_id uuid, p_offer_id text, p_key_hash text,
  p_journal_digest text, p_policy_version integer, p_at timestamptz, p_recovery_incident uuid
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  op heritage_hh1.operations%rowtype;
  policy heritage_hh1.policies%rowtype;
  v_now timestamptz;
begin
  if p_operation_id is null or p_gift_id is null or p_admin_auth_user_id is null or p_offer_id is null
     or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$'
     or p_journal_digest is null or p_journal_digest !~ '^[0-9a-f]{64}$'
     or (p_at is null) <> (p_recovery_incident is null) then
    raise exception 'invalid gift request' using errcode = '22023';
  end if;
  if p_recovery_incident is not null then perform heritage_hh1.require_open_recovery(p_recovery_incident); end if;

  -- Même verrou que reserve : deux envois de la même demande se suivent.
  perform pg_catalog.pg_advisory_xact_lock(14101, pg_catalog.hashtext(p_operation_id::text));
  select * into op from heritage_hh1.operations o where o.id = p_operation_id;
  if not found then
    select * into policy from heritage_hh1.policies p
      where p.origin = 'heritage_gift' and (p_policy_version is null or p.version = p_policy_version)
      order by p.version desc limit 1;
    if not found then raise exception 'unknown gift policy' using errcode = '22023'; end if;
    perform heritage_hh1.reserve(p_operation_id, p_operation_id, p_gift_id, 'issue',
      jsonb_build_object('operationId', p_operation_id, 'rightId', p_gift_id, 'authorizationId', p_operation_id,
        'actorId', p_admin_auth_user_id, 'kind', 'issue', 'origin', 'heritage_gift', 'provenanceRef', null,
        'offerId', p_offer_id, 'policyVersion', policy.version, 'extendUntil', null), p_key_hash);
    v_now := least(coalesce(p_at, clock_timestamp()), clock_timestamp());
    perform heritage_hh1.project(p_operation_id, 1, p_journal_digest, true, v_now,
      ((v_now at time zone 'UTC') + make_interval(months => policy.months)) at time zone 'UTC');
    insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
      values (p_admin_auth_user_id, 'premium_gift.created', 'entitlement', p_gift_id,
        jsonb_strip_nulls(jsonb_build_object('origin', 'heritage_gift', 'offer_id', p_offer_id,
          'policy_version', policy.version, 'recovery_incident', p_recovery_incident)));
  elsif op.kind <> 'issue' or op.state <> 'applied' or op.right_id <> p_gift_id or op.next_hash <> p_key_hash
     or op.parameters->>'origin' <> 'heritage_gift' or op.parameters->>'offerId' <> p_offer_id
     or op.parameters->>'actorId' <> p_admin_auth_user_id::text then
    return '{"outcome":"conflict"}';
  end if;
  return public.read_gift_issue_v1(p_gift_id) || '{"outcome":"issued"}';
end;
$$;

-- Lecture seule, pour la vérification et la restitution par le journal.
create function public.read_gift_issue_v1(p_gift_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('operationId', o.id, 'adminUserId', o.parameters->>'actorId',
    'offerId', o.parameters->>'offerId', 'keyHash', o.next_hash, 'policyVersion', r.policy_version,
    'issuedAt', r.issued_at, 'expiresAt', r.expires_at)
  from heritage_hh1.rights r join heritage_hh1.operations o on o.right_id = r.id and o.kind = 'issue' and o.state = 'applied'
  where r.id = p_gift_id and r.origin = 'heritage_gift';
$$;

-- Point d'entrée unique du journal pour l'administration d'une clé. Droit
-- historique : fonctions existantes, inchangées. Cadeau : remplacement ou
-- révocation par le moteur HH1. Mêmes réponses et même trace dans les deux cas.
create function public.admin_premium_key_change_v1(
  p_entitlement_id uuid, p_admin_auth_user_id uuid, p_revoke boolean,
  p_expected_key_hash text, p_next_key_hash text, p_recovery_incident uuid
) returns text language plpgsql security definer set search_path = ''
as $$
declare
  e public.entitlements%rowtype;
  r heritage_hh1.rights%rowtype;
  v_op uuid := gen_random_uuid();
  v_kind text := case when p_revoke then 'revoke' else 'replace' end;
  v_now timestamptz;
begin
  if p_admin_auth_user_id is null or p_revoke is null or p_next_key_hash !~ '^[0-9a-f]{64}$'
     or (p_revoke and coalesce(p_expected_key_hash, p_next_key_hash) is not null) then
    raise exception 'invalid key change' using errcode = '22023';
  end if;
  if p_recovery_incident is not null then perform heritage_hh1.require_open_recovery(p_recovery_incident); end if;
  if not exists (select 1 from heritage_hh1.rights x where x.id = p_entitlement_id) then
    if p_revoke then
      return (select x.outcome from public.admin_revoke_entitlement(p_entitlement_id, p_admin_auth_user_id) x);
    end if;
    return (select x.outcome from public.admin_mutate_activation_key(
      p_entitlement_id, p_admin_auth_user_id, p_expected_key_hash, p_next_key_hash) x);
  end if;

  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(p_entitlement_id::text));
  select * into e from public.entitlements x where x.id = p_entitlement_id for update;
  select * into r from heritage_hh1.rights x where x.id = p_entitlement_id;
  -- Une clé payante ou professionnelle garde son circuit fermé ; une clé de
  -- cadeau ne s'invalide pas seule : elle se remplace ou le cadeau se révoque.
  if e.status <> 'available' or not heritage_hh1.writes_open(r.origin)
     or (not p_revoke and (p_next_key_hash is null or e.activation_key_hash is null)) then
    return 'not_available';
  end if;
  if not p_revoke and e.activation_key_hash is distinct from p_expected_key_hash then return 'key_mismatch'; end if;
  if not p_revoke and e.activation_key_hash = p_next_key_hash then return 'same_activation_key'; end if;
  v_now := clock_timestamp();
  if not p_revoke and v_now >= r.expires_at then
    if p_recovery_incident is null then return 'not_available'; end if;
    -- Restauration : le remplacement journalisé a eu lieu avant l'échéance, qui ne bouge pas.
    v_now := r.expires_at - interval '1 microsecond';
  end if;
  perform heritage_hh1.reserve(v_op, v_op, p_entitlement_id, v_kind, jsonb_build_object('operationId', v_op,
    'rightId', p_entitlement_id, 'authorizationId', v_op, 'actorId', p_admin_auth_user_id, 'kind', v_kind), p_next_key_hash);
  perform heritage_hh1.project(v_op, 1, encode(pg_catalog.sha256(convert_to('heritage-admin-key-change-v1:' || v_op, 'UTF8')), 'hex'),
    true, v_now, r.expires_at);
  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
    values (p_admin_auth_user_id, case when p_revoke then 'entitlement.revoked' else 'activation_key.replaced' end,
      'entitlement', p_entitlement_id, case when p_revoke
        then '{"had_activation_key":true,"from_status":"available","to_status":"revoked"}'::jsonb
        else '{"had_activation_key":true,"key_changed":true}'::jsonb end);
  return case when p_revoke then 'revoked' else 'replaced' end;
end;
$$;

revoke all on all functions in schema heritage_hh1 from public, anon, authenticated, service_role;
revoke all on function public.admin_gift_issue_v2(uuid, uuid, uuid, text, text, text, integer, timestamptz, uuid),
  public.read_gift_issue_v1(uuid), public.admin_premium_key_change_v1(uuid, uuid, boolean, text, text, uuid),
  public.admin_gifts_read_v1(integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_gift_issue_v2(uuid, uuid, uuid, text, text, text, integer, timestamptz, uuid),
  public.read_gift_issue_v1(uuid), public.admin_premium_key_change_v1(uuid, uuid, boolean, text, text, uuid),
  public.admin_gifts_read_v1(integer, integer) to service_role;

notify pgrst, 'reload schema';
commit;
