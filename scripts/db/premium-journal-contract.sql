-- Local, synthetic fixtures only. Run after the full migration sequence.
\set ON_ERROR_STOP on
create schema s2_bench;
create function s2_bench.owner_id() returns uuid language plpgsql as $$
declare o uuid; a uuid := gen_random_uuid(); em text := a || '@example.test';
begin
  insert into public.owners(auth_user_id,email) values(a,em) returning id into o;
  perform public.record_owner_email_verification_v1(a,em,'email_otp');
  return o;
end $$;
create function s2_bench.key_id(h text, managed boolean default false, expiry timestamptz default null)
returns uuid language plpgsql as $$
declare e uuid;
begin
  insert into public.entitlements(access_level,source,offer_id,activation_key_hash)
    values ('complet','direct','intemporel',h) returning id into e;
  if managed then
    insert into heritage_hh1.rights(id,origin,issued_at,expires_at,revision,current_hash,state)
    values(e,'administrative',clock_timestamp()-interval '2 years',expiry,1,h,'available');
  end if;
  return e;
end $$;
create function s2_bench.free(o uuid) returns uuid language sql as $$
  select memorial_id from public.create_free_memorial_v1(o,'intemporel','light')
$$;
create function s2_bench.activate(op uuid,e uuid,h text,o uuid,m uuid,a timestamptz default null,i uuid default null)
returns jsonb language sql as $$
  select public.consume_activation_key_v2(op,e,h,o,'activate',m,'person','intemporel','light',a,i)
$$;
create function s2_bench.convert_key(op uuid,e uuid,h text,o uuid,m uuid,a timestamptz default null,i uuid default null)
returns jsonb language sql as $$
  select public.consume_activation_key_v2(op,e,h,o,'convert',m,null,null,null,a,i)
$$;
-- Incident de restauration OUVERT, par les mêmes instructions que l'outil opérateur
-- (deletion-recovery.mjs replay) : gel, puis rejeu réel d'un reçu par suppression présente.
create function s2_bench.open_recovery(p_incident uuid) returns void language plpgsql as $$
declare
  t record; receipts jsonb := '[]'; previous text := repeat('0',64); n bigint := 0; env text;
begin
  update public.memorial_deletion_register set frozen=true, epoch=coalesce(epoch,gen_random_uuid()) where singleton;
  for t in select x.*, d.id as op, d.envelope as sealed from public.memorial_deletion_tombstones x
      left join public.memorial_deletion_operations d using (memorial_id) order by d.rank nulls last, x.deleted_at, x.memorial_id loop
    n := n+1; env := coalesce(t.sealed,'reçu fictif '||t.memorial_id);
    receipts := receipts || jsonb_build_object('id',coalesce(t.op,md5(t.memorial_id::text)::uuid),'memorialId',t.memorial_id,
      'slug',t.slug,'deletedAt',t.deleted_at,'rank',n,'previousDigest',previous,'envelope',env);
    previous := encode(sha256(convert_to(env,'UTF8')),'hex');
  end loop;
  perform public.restore_memorial_deletion_register_v1(p_incident,(select epoch from public.memorial_deletion_register),n,previous,receipts);
end $$;
-- Libération réelle (deletion-recovery.mjs release).
create function s2_bench.close_recovery(p_incident uuid) returns boolean language sql as $$
  select public.release_memorial_deletion_register_v1(p_incident,r.epoch,r.last_rank,r.last_digest) from public.memorial_deletion_register r
$$;

do $$
declare
  f record;
  entrypoints text[] := array[
    'consume_activation_key_v2','read_entitlement_journal_state_v1','read_premium_access_event_v1',
    'replay_premium_grant_v1','restore_premium_term_v1','open_premium_journal_anomaly_v1'];
begin
  for f in select p.oid,p.proname,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=any(entrypoints)
  loop
    assert f.prosecdef and f.proconfig = array['search_path=""'], f.proname;
    assert has_function_privilege('service_role',f.oid,'execute'), f.proname;
    assert not has_function_privilege('anon',f.oid,'execute') and not has_function_privilege('authenticated',f.oid,'execute'), f.proname;
  end loop;
  assert (select count(*)=6 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any(entrypoints));
  assert not has_function_privilege('service_role','public.commerce_open_incident_v2(text,text,text,uuid,uuid,text,uuid)','execute');
  raise notice 'PASS permissions des six RPC, helper financier privé';
end $$;

do $$
declare
  o uuid := s2_bench.owner_id(); op uuid := gen_random_uuid(); m uuid := gen_random_uuid();
  e uuid := s2_bench.key_id(repeat('1',64)); h text := repeat('1',64);
  incident uuid := gen_random_uuid(); r jsonb; s jsonb;
  v_at timestamptz := '2024-02-29 12:34:56.123456+00';
begin
  begin
    perform s2_bench.activate(op,e,h,o,m,v_at);
    raise exception 'dated consumption accepted without incident';
  exception when sqlstate '22023' then null;
  end;
  perform s2_bench.open_recovery(incident);
  r := s2_bench.activate(op,e,h,o,m,v_at,incident);
  assert r->>'kind'='consumed' and r->>'result'='converted' and (r->>'memorial_id')::uuid=m;
  assert r->'operation'=jsonb_build_object('operation_id',op,'entitlement_id',e,'key_hash',h,
    'owner_id',o,'target','activate','memorial_id',m,'memorial_type','person','skin_id','intemporel','skin_variant','light');
  assert (r->>'at')::timestamptz=v_at and r->>'complete_until' is null;
  assert (select status='draft' and access_level='complet' and first_published_at is null from memorials where id=m);
  assert (select status='redeemed' and consumption_operation_id=op and consumed_at=v_at and memorial_id=m from public.read_entitlement_journal_state_v1(e));
  assert (select count(*)=1 from public.memorial_access_events where memorial_id=m and event='restored_from_journal' and recovery_incident=incident);
  assert s2_bench.activate(op,e,h,o,m)=r;
  assert s2_bench.activate(op,e,h,o,m,clock_timestamp()+interval '1 day',incident)=r;
  assert public.consume_activation_key_v2(op,e,h,o,'activate',m,'person','intemporel','dark',null,null)->>'kind'='operation_mismatch';
  assert s2_bench.activate(op,e,h,o,gen_random_uuid())->>'kind'='operation_mismatch';
  assert s2_bench.activate(op,e,repeat('2',64),o,m)->>'kind'='operation_mismatch';
  assert s2_bench.activate(op,gen_random_uuid(),h,o,m)->>'kind'='operation_mismatch';
  assert s2_bench.activate(gen_random_uuid(),e,h,o,m)->>'kind'='consumed_by_other';
  assert public.restore_premium_term_v1(m,v_at,v_at,((v_at at time zone 'UTC')+interval '10 years') at time zone 'UTC',incident)='restored';
  assert public.restore_premium_term_v1(m,v_at,v_at,((v_at at time zone 'UTC')+interval '10 years') at time zone 'UTC',incident)='already_equal';
  assert public.restore_premium_term_v1(m,date_trunc('milliseconds',v_at),date_trunc('milliseconds',v_at),
    ((date_trunc('milliseconds',v_at) at time zone 'UTC')+interval '10 years') at time zone 'UTC',incident)='divergent';
  assert public.restore_premium_term_v1(m,v_at-interval '1 day',v_at,((v_at at time zone 'UTC')+interval '10 years') at time zone 'UTC',incident)='divergent';
  assert (select status='draft' and not public.memorial_publicly_visible_v1(id,clock_timestamp())
          and complete_until=((v_at at time zone 'UTC')+interval '10 years') at time zone 'UTC'
          from memorials where id=m);
  assert s2_bench.activate(op,e,h,o,m)=r;
  perform public.replay_memorial_deletion_tombstone_v1(m,null,clock_timestamp());
  assert (select memorial_permanently_deleted_at is not null from public.read_entitlement_journal_state_v1(e));
  assert s2_bench.activate(op,e,h,o,m)=r;
  assert public.restore_premium_term_v1(m,v_at,v_at,((v_at at time zone 'UTC')+interval '10 years') at time zone 'UTC',incident)='refused';
  assert s2_bench.close_recovery(incident);
  raise notice 'PASS activation, identité (4 divergences), rejeu daté, échéance UTC, restauration, suppression';
end $$;

do $$
declare
  o uuid := s2_bench.owner_id(); m uuid := s2_bench.free(o); e uuid;
  op uuid := gen_random_uuid(); inc uuid := gen_random_uuid();
  h text := repeat('3',64); r jsonb;
begin
  e := s2_bench.key_id(h,true,clock_timestamp()+interval '1 day');
  perform s2_bench.open_recovery(inc);
  r := s2_bench.convert_key(op,e,h,o,m,clock_timestamp()+interval '1 day',inc);
  assert r->>'kind'='consumed' and r->>'result'='converted' and (r->>'at')::timestamptz<=clock_timestamp();
  assert r->'operation'=jsonb_build_object('operation_id',op,'entitlement_id',e,'key_hash',h,
    'owner_id',o,'target','convert','memorial_id',m,'memorial_type',null,'skin_id',null,'skin_variant',null);
  assert (select state='redeemed' and revision=2 from heritage_hh1.rights where id=e);
  assert (select managed and operation_id is null and attempt_id=op from heritage_hh1.consumptions where entitlement_id=e);
  assert (select status='draft' and access_level='complet' and complete_pending_publication from memorials where id=m);
  assert s2_bench.convert_key(op,e,h,o,m)=r;
  assert (select count(*)=1 from memorial_access_events where memorial_id=m and event='access.upgraded');
  e := s2_bench.key_id(repeat('4',64));
  assert s2_bench.convert_key(gen_random_uuid(),e,repeat('4',64),o,m)->>'reason'='target_already_complete';
  assert (select status='available' from entitlements where id=e);
  e := s2_bench.key_id(repeat('5',64),true,clock_timestamp()+interval '1 day');
  assert s2_bench.convert_key(gen_random_uuid(),e,repeat('5',64),o,m)->>'result'='held';
  assert (select outcome='held' and held_reason='already_premium' from heritage_hh1.consumptions where entitlement_id=e);
  e := s2_bench.key_id(repeat('6',64),true,clock_timestamp()-interval '1 hour');
  assert s2_bench.activate(gen_random_uuid(),e,repeat('6',64),o,gen_random_uuid())->>'reason'='activation_key_expired';
  assert (select status='available' from entitlements where id=e);
  assert s2_bench.activate(gen_random_uuid(),e,repeat('6',64),o,gen_random_uuid(),clock_timestamp()-interval '1 day',inc)->>'kind'='consumed';
  assert s2_bench.close_recovery(inc);
  e := s2_bench.key_id(repeat('7',64));
  assert s2_bench.activate(gen_random_uuid(),e,repeat('8',64),o,gen_random_uuid())->>'reason'='activation_key_superseded';
  update public.entitlements set status='revoked' where id=e;
  assert s2_bench.activate(gen_random_uuid(),e,repeat('7',64),o,gen_random_uuid())->>'reason'='entitlement_not_available:revoked';
  assert s2_bench.activate(gen_random_uuid(),gen_random_uuid(),repeat('7',64),o,gen_random_uuid())->>'reason'='entitlement_not_found';
  e := s2_bench.key_id(repeat('9',64));
  assert s2_bench.convert_key(gen_random_uuid(),e,repeat('9',64),o,gen_random_uuid())->>'reason'='target_not_eligible';
  m := gen_random_uuid();
  perform public.replay_memorial_deletion_tombstone_v1(m,null,clock_timestamp());
  assert s2_bench.activate(gen_random_uuid(),e,repeat('9',64),o,m)->>'reason'='target_not_eligible';
  assert not exists(select 1 from memorials where id=m);
  raise notice 'PASS HH1 géré sans T1, held, refus fermés, expiration à date effective, tombstone absent';
end $$;

do $$
declare
  o uuid := s2_bench.owner_id(); m uuid := s2_bench.free(o); m2 uuid := s2_bench.free(s2_bench.owner_id());
  inc uuid := gen_random_uuid(); a timestamptz := clock_timestamp()-interval '1 day';
  ref text := 'admin:'||gen_random_uuid();
begin
  begin
    perform public.replay_premium_grant_v1(m,o,'admin',ref,a,null);
    raise exception 'unsanctioned date accepted';
  exception when sqlstate '22023' then null;
  end;
  perform s2_bench.open_recovery(inc);
  assert public.replay_premium_grant_v1(m,o,'admin',ref,a,inc)='applied';
  assert public.replay_premium_grant_v1(m,o,'admin',ref,null,null)='already_applied';
  assert public.replay_premium_grant_v1(m2,o,'admin',ref,a,inc)='operation_mismatch';
  assert public.replay_premium_grant_v1(m,s2_bench.owner_id(),'admin',ref,a,inc)='operation_mismatch';
  assert public.replay_premium_grant_v1(m,o,'admin','admin:new',null,null)='refused';
  assert s2_bench.close_recovery(inc);
  assert (select at=a and memorial_id=m and owner_id=o from public.read_premium_access_event_v1('admin',ref));
  assert (select count(*)=1 from public.memorial_access_events where memorial_id=m and event='restored_from_journal' and recovery_incident=inc);
  raise notice 'PASS attribution datée, référence unique, identité, lecture, absence de double droit';
end $$;

-- Contre-épreuve : un identifiant d'incident n'autorise rien seul, pour AUCUNE des trois
-- fonctions, même en rejeu d'une opération déjà faite ; et rien n'est écrit par un refus.
do $$
declare
  o uuid := s2_bench.owner_id(); act uuid := gen_random_uuid(); conv uuid := s2_bench.free(o); grantee uuid := s2_bench.free(o);
  h text := encode(sha256('garde'),'hex'); hc text := encode(sha256('garde-conv'),'hex'); done_h text := encode(sha256('garde-faite'),'hex');
  e uuid := s2_bench.key_id(h); ec uuid := s2_bench.key_id(hc,true,clock_timestamp()+interval '1 day'); ed uuid := s2_bench.key_id(done_h);
  done_op uuid := gen_random_uuid(); done_m uuid := gen_random_uuid(); done_r jsonb; ref text := 'admin:'||gen_random_uuid();
  i uuid := gen_random_uuid(); a timestamptz := '2025-05-06 07:08:09.123456+00'; until timestamptz := '2035-05-06 07:08:09.123456+00';
  etat text; before text; saved public.memorial_deletion_register%rowtype; q text; calls text[];
  facts constant text := 'select md5((select string_agg(x::text,''|'' order by x.id) from public.entitlements x)||(select string_agg(x::text,''|'' order by x.id) from public.memorials x)'
    '||(select string_agg(x::text,''|'' order by x.id) from public.memorial_access_events x)||coalesce((select string_agg(x::text,''|'' order by x.entitlement_id) from heritage_hh1.consumptions x),''''))';
begin
  done_r := s2_bench.activate(done_op,ed,done_h,o,done_m);
  calls := array[
    format('select s2_bench.activate(gen_random_uuid(),%L,%L,%L,%L,%L,%L)',e,h,o,act,a,i),
    format('select s2_bench.activate(gen_random_uuid(),%L,%L,%L,%L,null,%L)',e,h,o,act,i),
    format('select s2_bench.convert_key(gen_random_uuid(),%L,%L,%L,%L,%L,%L)',ec,hc,o,conv,a,i),
    format('select s2_bench.activate(%L,%L,%L,%L,%L,%L,%L)',done_op,ed,done_h,o,done_m,a,i),
    format('select public.replay_premium_grant_v1(%L,%L,''admin'',%L,%L,%L)',grantee,o,ref,a,i),
    format('select public.replay_premium_grant_v1(%L,%L,''direct_payment'',''stripe:cs_test_Garde'',null,%L)',grantee,o,i),
    format('select public.restore_premium_term_v1(%L,%L,%L,%L,%L)',done_m,a,a,until,i)];
  execute facts into before;
  foreach etat in array array['inconnu','gelé sans rejeu','clôturé','registre avancé','autre empreinte','autre époque'] loop
    if etat='gelé sans rejeu' then update public.memorial_deletion_register set frozen=true;
    elsif etat='clôturé' then perform s2_bench.open_recovery(i); assert s2_bench.close_recovery(i);
      select * into saved from public.memorial_deletion_register;
    elsif etat='registre avancé' then update public.memorial_deletion_register set frozen=true,last_rank=saved.last_rank+1;
    elsif etat='autre empreinte' then update public.memorial_deletion_register set last_rank=saved.last_rank,last_digest=repeat('e',64);
    elsif etat='autre époque' then update public.memorial_deletion_register set last_digest=saved.last_digest,epoch=gen_random_uuid(); end if;
    foreach q in array calls loop
      begin execute q; raise exception 'accepté (%) : %',etat,q;
      exception when sqlstate 'HH423' then null; end;
    end loop;
  end loop;
  execute facts into q;
  assert q=before, 'un refus a écrit';
  -- Le même incident, réellement ouvert : chaque restitution légitime passe, à sa date.
  update public.memorial_deletion_register set epoch=saved.epoch;
  assert s2_bench.activate(gen_random_uuid(),e,h,o,act,a,i) @> '{"kind":"consumed"}';
  assert (s2_bench.convert_key(gen_random_uuid(),ec,hc,o,conv,a,i)->>'at')::timestamptz=a;
  assert s2_bench.activate(done_op,ed,done_h,o,done_m,a,i)=done_r;
  assert public.replay_premium_grant_v1(grantee,o,'admin',ref,a,i)='applied';
  assert public.restore_premium_term_v1(done_m,a,a,until,i)='restored';
  begin perform public.restore_premium_term_v1(done_m,a,a,until,gen_random_uuid()); raise exception 'autre incident accepté';
  exception when sqlstate 'HH423' then null; end;
  assert s2_bench.close_recovery(i);
  -- Fonctionnement ordinaire : aucune preuve demandée, registre ouvert ou gelé.
  assert s2_bench.activate(done_op,ed,done_h,o,done_m)=done_r;
  assert public.replay_premium_grant_v1(grantee,o,'admin',ref,null,null)='already_applied';
  -- Le serveur ne peut fabriquer ni la preuve, ni l'événement qui autorise une échéance.
  assert not has_table_privilege('service_role','public.memorial_deletion_recovery_replays','insert,update,delete')
    and not has_table_privilege('service_role','public.memorial_deletion_register','insert,update,delete')
    and not has_table_privilege('service_role','public.memorial_access_events','insert,update,delete')
    and not has_function_privilege('service_role','heritage_hh1.require_open_recovery(uuid)','execute');
  raise notice 'PASS garde de restauration : 7 appels refusés dans 6 états, rien d''écrit ; incident ouvert accepté ; ordinaire inchangé';
end $$;

set role service_role;
select public.open_premium_journal_anomaly_v1('test','journal:bench',null)=
       public.open_premium_journal_anomaly_v1('test','journal:bench',null) as incident_idempotent \gset
\if :incident_idempotent
\else
  select 1/0;
\endif
do $$
begin
  begin
    perform public.open_premium_journal_anomaly_v1('invalid','journal:bench',null);
    raise exception 'invalid environment accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.open_premium_journal_anomaly_v1('test','invalid subject',null);
    raise exception 'invalid subject accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.open_premium_journal_anomaly_v1('test','missing',gen_random_uuid());
    raise exception 'invalid memorial accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.commerce_open_incident_v2('test','duplicate_payment','bypass',null,null,null,null);
    raise exception 'financial helper exposed';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$
begin
  assert (select count(*)=1 from public.commerce_incidents where subject_ref='journal:bench'
    and incident_type='premium_journal_anomaly' and priority='P1' and blocks_new_checkout and recommended_action='investigate');
  assert not exists(select 1 from public.commerce_incidents where subject_ref='bypass');
  raise notice 'PASS incident P1 idempotent, validation et aucun accès financier';
end $$;

-- A real service-role call, not merely an ACL inspection.
select s2_bench.owner_id() as own, s2_bench.key_id(repeat('c',64)) as ent,
       gen_random_uuid() as op, gen_random_uuid() as mem \gset
set role service_role;
select public.consume_activation_key_v2(:'op',:'ent',repeat('c',64),:'own','activate',:'mem',
    'person','intemporel','light',null,null)->>'kind' = 'consumed' as svc_ok \gset
\if :svc_ok
\else
  select 1/0;
\endif
select status='redeemed' and consumption_operation_id=:'op'::uuid as state_ok
from public.read_entitlement_journal_state_v1(:'ent') \gset
\if :state_ok
\else
  select 1/0;
\endif
do $$
begin
  begin
    update public.entitlements set consumption_result='{}' where consumption_operation_id is not null;
    raise exception 'journal identity overwrite accepted';
  exception when check_violation then null;
  end;
end $$;
reset role;

-- Existing published flow: real free anchoring/publication and current
-- Premium continuity trigger, retaining the historical publication.
do $$
declare o uuid := s2_bench.owner_id(); m uuid; e uuid; pub timestamptz;
  rev bigint; contents jsonb := '{"hero":{"displayName":"S2 local"}}';
  v_slug text := 's2-'||substr(md5(random()::text),1,12); r jsonb;
begin
  m:=s2_bench.free(o);
  perform public.anchor_free_memorial_v1(m,o);
  update memorials set language='fr',slug=v_slug,status='ready' where id=m;
  update memorial_drafts set content=contents where memorial_id=m;
  select revision into rev from memorial_drafts where memorial_id=m;
  perform public.commit_memorial_publication_v2(m,o,rev,'ready',null,'fr','intemporel','light',v_slug,'avis',contents,contents);
  select first_published_at into pub from memorials where id=m;
  assert pub is not null and public.memorial_publicly_visible_v1(m,clock_timestamp());
  e:=s2_bench.key_id(repeat('d',64));
  r:=s2_bench.convert_key(gen_random_uuid(),e,repeat('d',64),o,m);
  assert r->>'kind'='consumed' and (r->>'first_published_at')::timestamptz=pub;
  assert (r->>'complete_started_at')::timestamptz=(r->>'at')::timestamptz;
  assert (r->>'complete_until')::timestamptz=(((r->>'at')::timestamptz at time zone 'UTC')+interval '10 years') at time zone 'UTC';
  assert public.memorial_publicly_visible_v1(m,clock_timestamp());
  assert (select status='published' and first_published_at=pub from memorials where id=m);
  raise notice 'PASS publication historique intacte, visibilité et dix années calendaires UTC';
end $$;

-- Persistent synthetic fixtures for the two real, separate psql sessions.
create table s2_bench.races(id int primary key, owner_id uuid, memorial_id uuid, entitlement_id uuid, op uuid, hash text);
do $$
declare o uuid; h text;
begin
  for n in 1..3 loop
    o := s2_bench.owner_id(); h := repeat(chr(96+n),64);
    -- Third race uses an additional distinct hash (c was used above).
    if n=3 then h:=repeat('e',64); end if;
    insert into s2_bench.races values(n,o,s2_bench.free(o),
      s2_bench.key_id(h,n<>2,case when n<>2 then clock_timestamp()+interval '1 day' end),gen_random_uuid(),h);
  end loop;
end $$;
create function s2_bench.race_key(n int) returns jsonb language sql as $$
  select s2_bench.convert_key(op,entitlement_id,hash,owner_id,memorial_id) from s2_bench.races where id=n
$$;
create function s2_bench.race_grant(n int) returns text language sql as $$
  select outcome from s2_bench.races r,
    lateral public.upgrade_memorial_access_v1(r.memorial_id,r.owner_id,'direct_payment','race:'||n)
  where r.id=n
$$;

create function s2_bench.paid_order(o uuid,m uuid,ref text,refunded int,pending int)
returns uuid language plpgsql as $$
declare ord uuid := gen_random_uuid(); t timestamptz:=clock_timestamp();
begin
  insert into public.commerce_orders
    (id,environment,memorial_id,owner_id,payment_state,financial_state,price_ref,product_ref,
     price_version,unit_amount_cents,currency,tax_behavior,idempotency_key,create_params,
     requested_expires_at,replay_deadline,create_started_at,last_create_attempt_at,
     checkout_session_id,payment_intent_id,paid_at,amount_collected,amount_refunded,amount_refund_pending)
  values (ord,'test',m,o,'paid','collected','price_Bench','prod_Bench','s2-bench',11900,'eur','inclusive',
    'heritage-checkout:'||ord,'{}',t+interval '1 hour',t+interval '30 minutes',t,t,'cs_test_'||ref,'pi_'||ref,t,
    11900,refunded,pending);
  insert into public.commerce_payments(environment,payment_intent_id,checkout_session_id,order_id,role,
    amount_cents,currency,amount_refunded,amount_refund_pending)
  values ('test','pi_'||ref,'cs_test_'||ref,ord,'primary',11900,'eur',refunded,pending);
  return ord;
end $$;

do $$
declare o uuid; m uuid; ord uuid; a timestamptz;
begin
  o:=s2_bench.owner_id(); m:=s2_bench.free(o); ord:=s2_bench.paid_order(o,m,'S2Partial',4000,0);
  assert public.commerce_payment_incompatibility_v1(ord) is null;
  assert public.commerce_decide_grant_v1(ord,true,null,'normal','s2bench',null)='granted';
  select access_level_changed_at into a from memorials where id=m;
  update public.commerce_payments set amount_refunded=11900 where order_id=ord;
  assert (select access_level='complet' and access_level_changed_at=a from memorials where id=m);
  assert (select grant_state='granted' from commerce_orders where id=ord);
  o:=s2_bench.owner_id(); m:=s2_bench.free(o); ord:=s2_bench.paid_order(o,m,'S2Full',11900,0);
  assert public.commerce_payment_incompatibility_v1(ord)='refund_recorded';
  assert public.commerce_decide_grant_v1(ord,true,null,'normal','s2bench',null)='held';
  assert (select access_level='avis' from memorials where id=m);
  o:=s2_bench.owner_id(); m:=s2_bench.free(o); ord:=s2_bench.paid_order(o,m,'S2Pending',0,4000);
  assert public.commerce_payment_incompatibility_v1(ord)='refund_recorded';
  assert public.commerce_decide_grant_v1(ord,true,null,'normal','s2bench',null)='held';
  assert (select access_level='avis' from memorials where id=m);
  raise notice 'PASS C4 remboursement partiel confirmé avant attribution, intégral, pending, droit acquis';
end $$;
