-- T1-B candidate. New write entry points are private and disabled unless
-- the disposable database owner explicitly enables the local test gate.
create schema heritage_hh1;
revoke all on schema heritage_hh1 from public, anon, authenticated, service_role;

create table heritage_hh1.policies (
  origin text not null check (origin in ('heritage_gift','paid_gift','professional')),
  version integer not null check (version > 0),
  months integer not null check (months > 0),
  primary key (origin, version)
);
insert into heritage_hh1.policies values
  ('heritage_gift',1,12), ('paid_gift',1,24), ('professional',1,24);

create table heritage_hh1.gate (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into heritage_hh1.gate default values;

create table heritage_hh1.rights (
  id uuid primary key references public.entitlements(id),
  origin text not null check (origin in
    ('stripe_direct','paid_gift','heritage_gift','professional','administrative','historical_etsy','historical_unknown')),
  provenance_ref uuid,
  policy_version integer,
  issued_at timestamptz not null,
  expires_at timestamptz,
  revision integer not null check (revision > 0),
  current_hash text check (current_hash ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('available','revoked')),
  foreign key (origin, policy_version) references heritage_hh1.policies(origin, version),
  check (expires_at is null or expires_at > issued_at),
  check (state <> 'revoked' or current_hash is null)
);

create table heritage_hh1.fingerprints (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  right_id uuid not null
);

create table heritage_hh1.operations (
  id uuid primary key,
  scope uuid not null unique,
  right_id uuid not null,
  kind text not null check (kind in ('issue','replace','invalidate','revoke','extend')),
  parameters jsonb not null,
  prior_hash text check (prior_hash ~ '^[0-9a-f]{64}$'),
  prior_expiry timestamptz,
  prior_revision integer not null check (prior_revision >= 0),
  prior_origin text,
  next_hash text check (next_hash ~ '^[0-9a-f]{64}$'),
  authority_generation integer not null default 1 check (authority_generation > 0),
  state text not null default 'reserved' check (state in ('reserved','applied','cancelled')),
  proof_digest text unique check (proof_digest ~ '^[0-9a-f]{64}$'),
  decided_at timestamptz,
  check ((state = 'reserved') = (proof_digest is null and decided_at is null))
);
create unique index hh1_pending_right on heritage_hh1.operations(right_id) where state = 'reserved';

alter table heritage_hh1.policies enable row level security;
alter table heritage_hh1.gate enable row level security;
alter table heritage_hh1.rights enable row level security;
alter table heritage_hh1.fingerprints enable row level security;
alter table heritage_hh1.operations enable row level security;
revoke all on all tables in schema heritage_hh1 from public, anon, authenticated, service_role;

create function heritage_hh1.immutable_policy() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'HH1 policy versions are immutable' using errcode = '23514';
end
$$;
create trigger hh1_preserve_policy
  before update or delete on heritage_hh1.policies
  for each row execute function heritage_hh1.immutable_policy();

create function heritage_hh1.guard_legacy_entitlement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  effective_id uuid;
  managed heritage_hh1.rights%rowtype;
begin
  if tg_op <> 'DELETE' and new.activation_key_hash is not null then
    perform pg_catalog.pg_advisory_xact_lock(14103, pg_catalog.hashtext(new.activation_key_hash));
  end if;
  if tg_op = 'INSERT' then
    if exists (select from heritage_hh1.fingerprints f where f.hash = new.activation_key_hash) and
       not exists (select from heritage_hh1.operations o
         where o.right_id = new.id and o.kind = 'issue' and o.state = 'applied'
           and o.next_hash = new.activation_key_hash and new.status = 'available') then
      raise exception 'HH1 fingerprint is reserved or has been used' using errcode = '23505';
    end if;
    return new;
  end if;
  effective_id := old.id;
  if exists (select from heritage_hh1.operations o where o.right_id = effective_id and o.state = 'reserved') then
    raise exception 'HH1 operation pending' using errcode = 'HH409';
  end if;
  select * into managed from heritage_hh1.rights where id = effective_id;
  if tg_op = 'DELETE' then
    if found then raise exception 'HH1 managed right cannot be deleted' using errcode = 'HH409'; end if;
    return old;
  end if;
  if managed.id is not null then
    if new.id <> effective_id or new.activation_key_hash is distinct from managed.current_hash
       or new.status <> managed.state then
      raise exception 'HH1 managed right requires an independent decision' using errcode = 'HH409';
    end if;
  elsif new.activation_key_hash is distinct from old.activation_key_hash and exists (
    select from heritage_hh1.fingerprints f where f.hash = new.activation_key_hash
  ) then
    raise exception 'HH1 fingerprint is reserved or has been used' using errcode = '23505';
  end if;
  return new;
end
$$;
create trigger hh1_guard_entitlement_insert
  before insert on public.entitlements for each row execute function heritage_hh1.guard_legacy_entitlement();
create trigger hh1_guard_entitlement_mutation
  before update of id, activation_key_hash, status or delete on public.entitlements
  for each row execute function heritage_hh1.guard_legacy_entitlement();

-- Serialize the same id/scope before taking the existing entitlement lock.
-- The pending row is checked by the legacy UPDATE trigger under that lock.
create function heritage_hh1.reserve(
  op_id uuid, op_scope uuid, target_id uuid, op_kind text, request jsonb, candidate_hash text,
  expected_revision integer default null, expected_hash text default null,
  expected_expiry timestamptz default null, expected_origin text default null, replay_months integer default null
) returns heritage_hh1.operations language plpgsql set search_path = '' as $$
declare
  old_operation heritage_hh1.operations%rowtype;
  entitlement public.entitlements%rowtype;
  managed heritage_hh1.rights%rowtype;
  expiry timestamptz;
  revision integer := 0;
  v_origin text := request->>'origin';
  baseline_origin text;
begin
  if (select enabled from heritage_hh1.gate where singleton) is distinct from true then
    raise exception 'HH1 writes closed' using errcode = '42501';
  end if;
  if op_id is null or op_scope is null or target_id is null or request is null
     or jsonb_typeof(request) <> 'object' or op_kind is null
     or op_kind not in ('issue','replace','invalidate','revoke','extend')
     or request->>'actorId' is null or request->>'authorizationId' is distinct from op_scope::text
     or request->>'operationId' is distinct from op_id::text or request->>'rightId' is distinct from target_id::text
     or request->>'kind' is distinct from op_kind
     or request - array['operationId','rightId','authorizationId','actorId','kind','origin',
       'provenanceRef','offerId','policyVersion','extendUntil'] <> '{}'::jsonb then
    raise exception 'Invalid HH1 reservation' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(14101, pg_catalog.hashtext(op_scope::text));
  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(target_id::text));
  select * into old_operation from heritage_hh1.operations where scope = op_scope;
  if found then
    if old_operation.id <> op_id or old_operation.right_id <> target_id or old_operation.kind <> op_kind
       or old_operation.parameters <> request then
      raise exception 'HH1 operation parameters changed' using errcode = '23505';
    end if;
    return old_operation;
  end if;
  select * into entitlement from public.entitlements where id = target_id for update;
  if op_kind = 'issue' then
    -- Only the isolated, attestation-aware replay adapter supplies this
    -- value. A backup may predate a policy used by a confirmed issuance.
    if expected_revision = 0 and replay_months is not null then
      insert into heritage_hh1.policies (origin,version,months)
        values (v_origin,(request->>'policyVersion')::integer,replay_months)
        on conflict (origin,version) do nothing;
      if not exists (select from heritage_hh1.policies p where p.origin = v_origin
          and p.version::text = request->>'policyVersion' and p.months = replay_months) then
        raise exception 'HH1 replay policy mismatch' using errcode = 'HH409';
      end if;
    end if;
    if entitlement.id is not null or v_origin is null
       or v_origin not in ('stripe_direct','paid_gift','heritage_gift','professional','administrative')
       or request->>'offerId' is null or request->>'offerId' not in ('intemporel','musulman','juif','hindou')
       or (v_origin in ('stripe_direct','paid_gift','professional') and request->>'provenanceRef' is null)
       or (v_origin in ('paid_gift','heritage_gift','professional') and not exists (
         select from heritage_hh1.policies p where p.origin = v_origin
           and p.version::text = request->>'policyVersion'))
       or (v_origin in ('stripe_direct','administrative') and request->>'policyVersion' is not null) then
      raise exception 'Invalid HH1 issuance' using errcode = '22023';
    end if;
  else
    if not found or entitlement.status <> 'available' then
      raise exception 'HH1 right unavailable' using errcode = 'HH409';
    end if;
    select * into managed from heritage_hh1.rights where id = target_id;
    expiry := managed.expires_at;
    revision := coalesce(managed.revision, 0);
    baseline_origin := coalesce(managed.origin, case when entitlement.source = 'etsy'
      then 'historical_etsy' else 'historical_unknown' end);
    if op_kind in ('replace','invalidate','extend') and entitlement.activation_key_hash is null then
      raise exception 'HH1 has no current key' using errcode = 'HH409';
    end if;
    if op_kind = 'extend' and (expiry is null or request->>'extendUntil' is null
       or (request->>'extendUntil')::timestamptz <= expiry) then
      raise exception 'HH1 requires a known expiry and a later extension' using errcode = '22023';
    end if;
    if entitlement.activation_key_hash is not null then
      insert into heritage_hh1.fingerprints values (entitlement.activation_key_hash,target_id)
        on conflict (hash) do nothing;
    end if;
  end if;
  if expected_revision is not null and
     (revision <> expected_revision or entitlement.activation_key_hash is distinct from expected_hash
       or expiry is distinct from expected_expiry or baseline_origin is distinct from expected_origin) then
    raise exception 'HH1 replay prior state mismatch' using errcode = 'HH409';
  end if;
  if candidate_hash is not null then
    perform pg_catalog.pg_advisory_xact_lock(14103, pg_catalog.hashtext(candidate_hash));
  end if;
  if (op_kind in ('issue','replace')) <> (candidate_hash is not null)
     or candidate_hash is not null and exists (
       select from public.entitlements where activation_key_hash = candidate_hash) then
    raise exception 'Invalid or reused HH1 fingerprint' using errcode = '23505';
  end if;
  if candidate_hash is not null then
    insert into heritage_hh1.fingerprints values (candidate_hash,target_id);
  end if;
  insert into heritage_hh1.operations
    (id,scope,right_id,kind,parameters,prior_hash,prior_expiry,prior_revision,prior_origin,next_hash)
    values (op_id,op_scope,target_id,op_kind,request,entitlement.activation_key_hash,expiry,revision,baseline_origin,candidate_hash)
    returning * into old_operation;
  return old_operation;
end
$$;

create function heritage_hh1.advance_generation(op_id uuid, next_generation integer)
returns void language plpgsql set search_path = '' as $$
begin
  if (select enabled from heritage_hh1.gate where singleton) is distinct from true then
    raise exception 'HH1 writes closed' using errcode = '42501';
  end if;
  update heritage_hh1.operations set authority_generation = next_generation
    where id = op_id and state = 'reserved' and authority_generation in (next_generation-1,next_generation);
  if not found then raise exception 'HH1 stale generation' using errcode = 'HH409'; end if;
end
$$;

-- Only the isolated database owner can call this adapter boundary. The
-- caller verifies the signed attestation and exact candidate before entry.
create function heritage_hh1.project(
  op_id uuid, generation integer, attestation_digest text, accepted boolean,
  decided timestamptz, expires timestamptz
) returns text language plpgsql set search_path = '' as $$
declare
  op heritage_hh1.operations%rowtype;
  entitlement public.entitlements%rowtype;
  prior heritage_hh1.rights%rowtype;
  policy heritage_hh1.policies%rowtype;
  effective_expiry timestamptz;
  effective_hash text;
  effective_state text := 'available';
begin
  if (select enabled from heritage_hh1.gate where singleton) is distinct from true then
    raise exception 'HH1 writes closed' using errcode = '42501';
  end if;
  if attestation_digest is null or attestation_digest !~ '^[0-9a-f]{64}$'
     or decided is null or generation is null or accepted is null then
    raise exception 'Invalid HH1 decision' using errcode = '22023';
  end if;
  select * into strict op from heritage_hh1.operations where id = op_id;
  perform pg_catalog.pg_advisory_xact_lock(14102, pg_catalog.hashtext(op.right_id::text));
  select * into entitlement from public.entitlements where id = op.right_id for update;
  select * into strict op from heritage_hh1.operations where id = op_id for update;
  if op.state <> 'reserved' then
    if op.proof_digest = attestation_digest then return op.state; end if;
    raise exception 'HH1 decision divergence' using errcode = 'HH409';
  end if;
  if generation <> op.authority_generation then
    raise exception 'HH1 stale decision' using errcode = 'HH409';
  end if;
  if not accepted then
    update heritage_hh1.operations set state='cancelled',proof_digest=attestation_digest,decided_at=decided where id=op_id;
    return 'cancelled';
  end if;

  if op.kind = 'issue' then
    if entitlement.id is not null then raise exception 'HH1 target already exists' using errcode = 'HH409'; end if;
    select * into policy from heritage_hh1.policies
      where origin = op.parameters->>'origin' and version::text = op.parameters->>'policyVersion';
    if found then effective_expiry := ((decided at time zone 'UTC') + make_interval(months => policy.months)) at time zone 'UTC'; end if;
    effective_hash := op.next_hash;
  else
    select * into prior from heritage_hh1.rights where id = op.right_id;
    if entitlement.status is distinct from 'available'
       or entitlement.activation_key_hash is distinct from op.prior_hash
       or coalesce(prior.revision,0) <> op.prior_revision or prior.expires_at is distinct from op.prior_expiry
       or coalesce(prior.origin, case when entitlement.source='etsy' then 'historical_etsy' else 'historical_unknown' end)
         is distinct from op.prior_origin then
      raise exception 'HH1 projection prior state mismatch' using errcode = 'HH409';
    end if;
    effective_expiry := case when op.kind = 'extend' then (op.parameters->>'extendUntil')::timestamptz else op.prior_expiry end;
    if op.kind = 'extend' and effective_expiry <= decided then
      raise exception 'HH1 extension already expired' using errcode = 'HH409';
    end if;
    if op.kind = 'replace' and decided >= op.prior_expiry then
      raise exception 'HH1 replacement expired' using errcode = 'HH409';
    end if;
    effective_hash := case when op.kind = 'extend' then op.prior_hash else op.next_hash end;
    if op.kind = 'revoke' then effective_state := 'revoked'; end if;
  end if;
  if expires is distinct from effective_expiry then
    raise exception 'HH1 decision expiry mismatch' using errcode = 'HH409';
  end if;

  update heritage_hh1.operations set state='applied',proof_digest=attestation_digest,decided_at=decided where id=op_id;
  if op.kind = 'issue' then
    insert into public.entitlements(id,source,offer_id,status,access_level,activation_key_hash,created_at)
      values(op.right_id,'direct',op.parameters->>'offerId','available','complet',effective_hash,decided);
    insert into heritage_hh1.rights values (op.right_id,op.parameters->>'origin',
      (op.parameters->>'provenanceRef')::uuid,policy.version,decided,effective_expiry,1,effective_hash,effective_state);
  else
    insert into heritage_hh1.rights values (op.right_id,op.prior_origin,
      prior.provenance_ref,prior.policy_version,coalesce(prior.issued_at,entitlement.created_at),
      effective_expiry,op.prior_revision+1,effective_hash,effective_state)
      on conflict (id) do update set expires_at=excluded.expires_at,revision=excluded.revision,
        current_hash=excluded.current_hash,state=excluded.state;
    update public.entitlements set status=effective_state,activation_key_hash=effective_hash where id=op.right_id;
  end if;
  return 'applied';
end
$$;

revoke all on all functions in schema heritage_hh1 from public, anon, authenticated, service_role;
