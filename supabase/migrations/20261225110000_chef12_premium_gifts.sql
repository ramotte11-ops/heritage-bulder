-- Mission 12-C.5 — cadeaux Premium depuis l'administration.
--
-- Aucun moteur d'activation nouveau. L'émission appelle les fonctions HH1
-- existantes (heritage_hh1.reserve puis heritage_hh1.project, Chef 14), sans
-- les modifier : origine « heritage_gift », durée lue dans leur politique,
-- unicité des empreintes, journal des opérations. L'utilisation de la clé
-- reste consume_activation_key_v2 (Chef 10, S2-B).
--
-- FERMÉE PAR DÉFAUT : l'émission répond « closed » tant que la porte HH1
-- (heritage_hh1.gate) est fermée. Cette migration ne l'ouvre pas.
--
-- À arbitrer par les Chefs 10 et 14 avant ouverture : T1 prévoyait une
-- attestation signée par une autorité indépendante. Elle a été retirée de la
-- V1 pour la consommation (S2-A §5.1). Ici, la décision est prise par la base,
-- et l'empreinte transmise à project ne prouve aucune signature externe.
begin;

create function public.admin_gift_issue_v1(
  p_admin_auth_user_id uuid, p_operation_id uuid, p_offer_id text, p_key_hash text
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  op heritage_hh1.operations%rowtype;
  policy heritage_hh1.policies%rowtype;
  v_right uuid := gen_random_uuid();
  v_decided timestamptz;
  v_expires timestamptz;
begin
  if p_admin_auth_user_id is null or p_operation_id is null or p_offer_id is null
     or p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid gift request' using errcode = '22023';
  end if;

  -- Même verrou que reserve : deux envois de la même demande se suivent.
  perform pg_catalog.pg_advisory_xact_lock(14101, pg_catalog.hashtext(p_operation_id::text));
  select * into op from heritage_hh1.operations o where o.id = p_operation_id;
  if found then
    if op.kind <> 'issue' or op.state <> 'applied' or op.parameters->>'origin' <> 'heritage_gift'
       or op.parameters->>'actorId' <> p_admin_auth_user_id::text or op.parameters->>'offerId' <> p_offer_id then
      return '{"outcome":"conflict"}';
    end if;
    -- La clé n'existe plus nulle part en clair : elle ne peut pas être redonnée.
    return jsonb_build_object('outcome', 'already_created', 'giftId', op.right_id);
  end if;
  if (select g.enabled from heritage_hh1.gate g where g.singleton) is distinct from true then
    return '{"outcome":"closed"}';
  end if;

  select * into strict policy from heritage_hh1.policies p
    where p.origin = 'heritage_gift' order by p.version desc limit 1;
  perform heritage_hh1.reserve(p_operation_id, p_operation_id, v_right, 'issue',
    jsonb_build_object('operationId', p_operation_id, 'rightId', v_right, 'authorizationId', p_operation_id,
      'actorId', p_admin_auth_user_id, 'kind', 'issue', 'origin', 'heritage_gift', 'provenanceRef', null,
      'offerId', p_offer_id, 'policyVersion', policy.version, 'extendUntil', null), p_key_hash);
  v_decided := date_trunc('milliseconds', clock_timestamp());
  v_expires := ((v_decided at time zone 'UTC') + make_interval(months => policy.months)) at time zone 'UTC';
  perform heritage_hh1.project(p_operation_id, 1,
    encode(pg_catalog.sha256(convert_to('heritage-admin-gift-v1:' || p_operation_id || ':' || v_right || ':'
      || p_key_hash || ':' || extract(epoch from v_decided), 'UTF8')), 'hex'), true, v_decided, v_expires);

  insert into public.admin_audit_events (admin_auth_user_id, action, target_type, target_id, context)
    values (p_admin_auth_user_id, 'premium_gift.created', 'entitlement', v_right,
      jsonb_build_object('origin', 'heritage_gift', 'offer_id', p_offer_id, 'policy_version', policy.version));
  return jsonb_build_object('outcome', 'created', 'giftId', v_right, 'expiresAt', v_expires);
end;
$$;

-- Lecture seule : ni clé, ni empreinte, ni famille.
create function public.admin_gifts_read_v1(p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_limit is null or p_limit not between 1 and 50 or p_offset is null or p_offset < 0 then
    raise exception 'invalid gift page' using errcode = '22023';
  end if;
  with gifts as (
    select r.id, r.issued_at, r.expires_at, case
        when r.state = 'redeemed' and c.outcome = 'held' then 'held'
        when r.state <> 'available' then r.state
        when r.expires_at <= now() then 'expired' else 'available' end as status, c.memorial_id as converted_id
      from heritage_hh1.rights r left join heritage_hh1.consumptions c on c.entitlement_id = r.id
     where r.origin = 'heritage_gift'
  ), page as (
    select g.id, g.issued_at, g.expires_at, g.status, e.offer_id, e.redeemed_at, m.id as memorial_id,
        m.permanently_deleted_at is not null as deleted
      from (select * from gifts order by issued_at desc, id desc limit p_limit offset p_offset) g
      join public.entitlements e on e.id = g.id
      left join public.memorials m on m.id = g.converted_id or (g.converted_id is null and m.entitlement_id = g.id)
  )
  select jsonb_build_object(
    'open', (select g.enabled from heritage_hh1.gate g where g.singleton),
    'months', (select p.months from heritage_hh1.policies p where p.origin = 'heritage_gift' order by p.version desc limit 1),
    'created', count(*), 'used', count(*) filter (where status in ('redeemed', 'held')),
    'available', count(*) filter (where status = 'available'), 'expired', count(*) filter (where status = 'expired'),
    'revoked', count(*) filter (where status = 'revoked'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'offerId', p.offer_id, 'status', p.status,
      'createdAt', p.issued_at, 'expiresAt', p.expires_at, 'usedAt', p.redeemed_at,
      'memorial', case when p.memorial_id is null then null else jsonb_build_object('id', p.memorial_id, 'deleted', p.deleted) end)
      order by p.issued_at desc, p.id desc), '[]') from page p))
    into v_result from gifts;
  return v_result;
end;
$$;

-- Un droit géré par HH1 refuse le remplacement et la révocation du Support.
-- L'administration le demande AVANT d'écrire au journal, qui sinon resterait
-- en maintenance et bloquerait la clé de la famille.
create function public.admin_right_is_managed_v1(p_entitlement_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from heritage_hh1.rights r where r.id = p_entitlement_id) $$;

revoke all on function public.admin_gift_issue_v1(uuid, uuid, text, text),
  public.admin_gifts_read_v1(integer, integer), public.admin_right_is_managed_v1(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_gift_issue_v1(uuid, uuid, text, text),
  public.admin_gifts_read_v1(integer, integer), public.admin_right_is_managed_v1(uuid) to service_role;

notify pgrst, 'reload schema';
commit;
