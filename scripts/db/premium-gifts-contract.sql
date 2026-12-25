-- 12-C.5 — recette locale, données fictives. Exécutée par
-- premium-gifts-contract.sh sur une copie de la base S2-B.
\set ON_ERROR_STOP on
create schema c5_bench;
create function c5_bench.h(n text) returns text language sql as $$ select encode(sha256(convert_to(n, 'UTF8')), 'hex') $$;
create function c5_bench.sales() returns jsonb language sql as $$
  select jsonb_build_object(
    'orders', (select jsonb_agg(to_jsonb(o) order by o.id) from public.commerce_orders o),
    'payments', (select jsonb_agg(to_jsonb(y) order by y.id) from public.commerce_payments y),
    'summary', public.read_commerce_admin_summary_v1('test', now() - interval '300 days', now() + interval '1 day') - 'period')
$$;
-- Une vente fictive de 119 € : la preuve compare un chiffre d'affaires non nul.
insert into public.commerce_settings (environment) values ('test') on conflict do nothing;
do $$
declare o uuid := s2_bench.owner_id();
begin
  perform s2_bench.paid_order(o, s2_bench.free(o), 'C5Vente', 0, 0);
  assert (c5_bench.sales()->'summary'->'money'->0->>'collected_gross_cents')::integer >= 11900;
end $$;

do $$
declare f record;
begin
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
    and proname in ('admin_gift_issue_v1', 'admin_gifts_read_v1', 'admin_right_is_managed_v1')) = 3;
  for f in select p.oid, p.proname, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('admin_gift_issue_v1', 'admin_gifts_read_v1', 'admin_right_is_managed_v1') loop
    assert f.prosecdef and f.proconfig = array['search_path=""'], f.proname;
    assert has_function_privilege('service_role', f.oid, 'execute')
      and not has_function_privilege('anon', f.oid, 'execute')
      and not has_function_privilege('authenticated', f.oid, 'execute'), f.proname;
  end loop;
  assert not has_schema_privilege('service_role', 'heritage_hh1', 'usage');
  raise notice 'PASS droits : service_role seulement, schéma HH1 toujours privé';
end $$;

do $$
declare
  a uuid := gen_random_uuid(); op uuid := gen_random_uuid(); r jsonb; before jsonb; g uuid; n integer;
begin
  -- Porte fermée : état livré. Rien n'est écrit.
  assert not (select enabled from heritage_hh1.gate);
  select count(*) into n from public.entitlements;
  assert public.admin_gift_issue_v1(a, op, 'intemporel', c5_bench.h('ferme')) = '{"outcome":"closed"}';
  assert (select count(*) from public.entitlements) = n and not exists (select from heritage_hh1.operations o where o.id = op);
  assert public.admin_gifts_read_v1(20, 0) @> '{"open":false,"months":12,"created":0,"used":0,"available":0,"items":[]}';
  raise notice 'PASS porte HH1 fermée : aucune émission';

  update heritage_hh1.gate set enabled = true;
  before := c5_bench.sales();
  r := public.admin_gift_issue_v1(a, op, 'intemporel', c5_bench.h('g1'));
  g := (r->>'giftId')::uuid;
  assert r->>'outcome' = 'created';
  assert (select row(x.origin, x.policy_version, x.state, x.provenance_ref, x.expires_at = ((x.issued_at at time zone 'UTC') + interval '12 months') at time zone 'UTC')
    is not distinct from row('heritage_gift', 1, 'available', null::uuid, true) from heritage_hh1.rights x where x.id = g);
  assert (select row(e.source, e.status, e.access_level, e.external_order_id, e.activation_key_hash)
    is not distinct from row('direct', 'available', 'complet', null::text, c5_bench.h('g1')) from public.entitlements e where e.id = g);
  assert (select count(*) from public.admin_audit_events x where x.target_id = g and x.action = 'premium_gift.created'
    and x.admin_auth_user_id = a and x.context = '{"origin":"heritage_gift","offer_id":"intemporel","policy_version":1}') = 1;
  assert public.admin_right_is_managed_v1(g) and not public.admin_right_is_managed_v1(gen_random_uuid());

  -- Même demande renvoyée : ni second cadeau, ni nouvelle clé.
  assert public.admin_gift_issue_v1(a, op, 'intemporel', c5_bench.h('g1-bis')) = jsonb_build_object('outcome', 'already_created', 'giftId', g);
  assert public.admin_gift_issue_v1(gen_random_uuid(), op, 'intemporel', c5_bench.h('x')) = '{"outcome":"conflict"}';
  assert public.admin_gift_issue_v1(a, op, 'juif', c5_bench.h('x')) = '{"outcome":"conflict"}';
  assert (select activation_key_hash from public.entitlements where id = g) = c5_bench.h('g1');
  -- Une empreinte ne sert jamais deux fois ; une offre inconnue est refusée.
  begin perform public.admin_gift_issue_v1(a, gen_random_uuid(), 'intemporel', c5_bench.h('g1')); assert false;
  exception when unique_violation then null; end;
  begin perform public.admin_gift_issue_v1(a, gen_random_uuid(), 'epure', c5_bench.h('g2')); assert false;
  exception when invalid_parameter_value then null; end;
  begin perform public.admin_gift_issue_v1(null, gen_random_uuid(), 'juif', c5_bench.h('g2')); assert false;
  exception when invalid_parameter_value then null; end;
  assert (public.admin_gifts_read_v1(20, 0)->>'created')::integer = 1;
  assert c5_bench.sales() = before;
  raise notice 'PASS émission : origine cadeau, 12 mois, tracée, une seule fois, aucune vente';
end $$;

-- Utilisation par le moteur existant : nouvel hommage, conversion, retenue, expiration.
do $$
declare
  a uuid := gen_random_uuid(); o uuid := s2_bench.owner_id(); o2 uuid := s2_bench.owner_id(); m uuid := gen_random_uuid(); f uuid;
  before jsonb := c5_bench.sales(); ids uuid[]; r jsonb; p jsonb; k text; n jsonb; i integer;
begin
  update public.admin_notification_settings set started_at = clock_timestamp() - interval '1 hour';
  foreach k in array array['new', 'conv', 'held', 'late', 'free'] loop
    ids := ids || (public.admin_gift_issue_v1(a, gen_random_uuid(), 'intemporel', c5_bench.h(k))->>'giftId')::uuid;
  end loop;
  r := s2_bench.activate(gen_random_uuid(), ids[1], c5_bench.h('new'), o, m);
  assert r->>'kind' = 'consumed' and (r->>'memorial_id')::uuid = m, r::text;
  assert s2_bench.activate(gen_random_uuid(), ids[1], c5_bench.h('new'), o2, gen_random_uuid())->>'kind' = 'consumed_by_other';
  f := s2_bench.free(o2);
  r := s2_bench.convert_key(gen_random_uuid(), ids[2], c5_bench.h('conv'), o2, f);
  assert r->>'result' = 'converted', r::text;
  r := s2_bench.convert_key(gen_random_uuid(), ids[3], c5_bench.h('held'), o2, f);
  assert r->>'result' = 'held', r::text;
  update heritage_hh1.rights set issued_at = now() - interval '2 years', expires_at = now() - interval '1 year' where id = ids[4];
  assert s2_bench.activate(gen_random_uuid(), ids[4], c5_bench.h('late'), o, gen_random_uuid())->>'reason' = 'activation_key_expired';

  p := public.admin_gifts_read_v1(50, 0);
  assert p @> '{"open":true,"created":6,"used":3,"available":2,"expired":1,"revoked":0}', p::text;
  assert (select string_agg((x->>'status') || ':' || coalesce(x->'memorial'->>'id', '-'), ',' order by array_position(ids, (x->>'id')::uuid))
    from jsonb_array_elements(p->'items') x where (x->>'id')::uuid = any(ids))
    = format('redeemed:%s,redeemed:%s,held:%s,expired:-,available:-', m, f, f);
  assert p::text !~ '[0-9a-f]{64}' and p::text !~ '@' and p::text !~ 'HH1-';
  assert (select array_agg(x.v->>'id' order by i.n, x.pos) from (values (0), (2), (4)) i(n),
    jsonb_array_elements(public.admin_gifts_read_v1(2, i.n)->'items') with ordinality x(v, pos))
    = (select array_agg(x.v->>'id' order by x.pos) from jsonb_array_elements(p->'items') with ordinality x(v, pos));

  -- Un cadeau utilisé n'est jamais une vente, ni pour la caisse ni pour les notifications.
  assert c5_bench.sales() = before;
  n := public.admin_notifications_read_v1(a, 50)->'items';
  assert (select string_agg(x->>'detail', ',' order by x->>'detail') from jsonb_array_elements(n) x
    where right(x->>'id', 36)::uuid = any(ids) and x->>'kind' = 'key_activated') = 'converted,held,new_memorial', n::text;
  assert not exists (select from jsonb_array_elements(n) x where x->>'kind' = 'purchase' or x::text ~ '[0-9a-f]{64}');
  assert not exists (select from public.memorial_access_events e where e.source = 'direct_payment' and e.memorial_id in (m, f));

  -- Les protections HH1 restent entières.
  begin perform public.admin_revoke_entitlement(ids[5], a); assert false;
  exception when sqlstate 'HH409' then null; end;
  begin perform public.admin_mutate_activation_key(ids[5], a, c5_bench.h('free'), c5_bench.h('autre')); assert false;
  exception when sqlstate 'HH409' then null; end;
  raise notice 'PASS utilisation unique, expiration, historique sans clé, aucune vente, protections HH1 intactes';
end $$;
