-- 12-C.5 et raccordement S2 — recette locale, données fictives. Exécutée par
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

-- L'émission telle que le journal l'appelle : identifiants dérivés, empreinte de l'intention.
create function c5_bench.issue(a uuid, op uuid, g uuid, k text, offer text default 'intemporel', at timestamptz default null, incident uuid default null)
returns jsonb language sql as $$
  select public.admin_gift_issue_v2(op, g, a, offer, c5_bench.h(k), c5_bench.h('preuve' || op), null, at, incident) $$;

do $$
declare
  f record;
  names text[] := array['admin_gift_issue_v2', 'read_gift_issue_v1', 'admin_premium_key_change_v1', 'admin_gifts_read_v1', 'admin_right_is_managed_v1'];
begin
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = any(names)) = 5;
  assert not exists (select from pg_proc where proname = 'admin_gift_issue_v1'), 'émission sans preuve encore possible';
  for f in select p.oid, p.proname, p.prosecdef, p.proconfig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any(names) loop
    assert f.prosecdef and f.proconfig = array['search_path=""'], f.proname;
    assert has_function_privilege('service_role', f.oid, 'execute')
      and not has_function_privilege('anon', f.oid, 'execute')
      and not has_function_privilege('authenticated', f.oid, 'execute'), f.proname;
  end loop;
  assert not has_schema_privilege('service_role', 'heritage_hh1', 'usage');
  assert not exists (select from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
    where p.pronamespace = 'heritage_hh1'::regnamespace and has_function_privilege(r, p.oid, 'execute'));
  raise notice 'PASS droits : service_role seulement, moteur HH1 toujours privé';
end $$;

do $$
declare
  a uuid := gen_random_uuid(); op uuid := gen_random_uuid(); g uuid := gen_random_uuid(); r jsonb; before jsonb; o text; x uuid; i uuid;
begin
  -- La porte HH1 reste fermée : seule l'origine cadeau est ouverte.
  assert not (select enabled from heritage_hh1.gate);
  assert public.admin_gifts_read_v1(20, 0) @> '{"open":true,"months":12,"created":0,"used":0,"available":0,"items":[]}';
  foreach o in array array['paid_gift', 'professional', 'stripe_direct', 'administrative'] loop
    x := gen_random_uuid();
    begin
      perform heritage_hh1.reserve(x, x, x, 'issue', jsonb_build_object('operationId', x, 'rightId', x, 'authorizationId', x,
        'actorId', a, 'kind', 'issue', 'origin', o, 'provenanceRef', x, 'offerId', 'intemporel',
        'policyVersion', case when o in ('paid_gift', 'professional') then 1 end), c5_bench.h(o));
      assert false, o;
    exception when insufficient_privilege then null; end;
  end loop;
  raise notice 'PASS cartes vendues, packs professionnels, achats et droits directs : émission HH1 toujours fermée';

  before := c5_bench.sales();
  r := c5_bench.issue(a, op, g, 'g1');
  assert r->>'outcome' = 'issued' and r->>'keyHash' = c5_bench.h('g1') and r->>'policyVersion' = '1', r::text;
  assert (select row(x.origin, x.policy_version, x.state, x.provenance_ref, x.expires_at = ((x.issued_at at time zone 'UTC') + interval '12 months') at time zone 'UTC')
    is not distinct from row('heritage_gift', 1, 'available', null::uuid, true) from heritage_hh1.rights x where x.id = g);
  assert (select row(e.source, e.status, e.access_level, e.external_order_id, e.activation_key_hash)
    is not distinct from row('direct', 'available', 'complet', null::text, c5_bench.h('g1')) from public.entitlements e where e.id = g);
  assert (select count(*) from public.admin_audit_events x where x.target_id = g and x.action = 'premium_gift.created'
    and x.admin_auth_user_id = a and x.context = '{"origin":"heritage_gift","offer_id":"intemporel","policy_version":1}') = 1;
  assert public.admin_right_is_managed_v1(g) and not public.admin_right_is_managed_v1(gen_random_uuid());
  assert public.read_gift_issue_v1(g) = r - 'outcome' and public.read_gift_issue_v1(gen_random_uuid()) is null;

  -- Même demande renvoyée : même réponse, mêmes dates. Autres valeurs : refus.
  assert c5_bench.issue(a, op, g, 'g1') = r;
  assert c5_bench.issue(a, op, g, 'g1-bis') = '{"outcome":"conflict"}';
  assert c5_bench.issue(gen_random_uuid(), op, g, 'g1') = '{"outcome":"conflict"}';
  assert c5_bench.issue(a, op, gen_random_uuid(), 'g1') = '{"outcome":"conflict"}';
  assert c5_bench.issue(a, op, g, 'g1', 'juif') = '{"outcome":"conflict"}';
  -- Une empreinte ne sert jamais deux fois ; offre inconnue, preuve absente ou date sans incident : refusées.
  begin perform c5_bench.issue(a, gen_random_uuid(), gen_random_uuid(), 'g1'); assert false;
  exception when unique_violation then null; end;
  begin perform c5_bench.issue(a, gen_random_uuid(), gen_random_uuid(), 'g2', 'epure'); assert false;
  exception when invalid_parameter_value then null; end;
  begin perform public.admin_gift_issue_v2(gen_random_uuid(), gen_random_uuid(), a, 'intemporel', c5_bench.h('g2'), null, null, null, null); assert false;
  exception when invalid_parameter_value then null; end;
  begin perform c5_bench.issue(a, gen_random_uuid(), gen_random_uuid(), 'g2', at => now() - interval '1 day'); assert false;
  exception when invalid_parameter_value then null; end;
  assert (public.admin_gifts_read_v1(20, 0)->>'created')::integer = 1;

  -- Restitution pendant un incident ouvert : dates d'origine.
  x := gen_random_uuid(); i := gen_random_uuid(); perform s2_bench.open_recovery(i);
  r := c5_bench.issue(a, gen_random_uuid(), x, 'restitué', at => '2026-12-01T10:00:00.123456Z', incident => i);
  assert s2_bench.close_recovery(i);
  assert (r->>'issuedAt')::timestamptz = '2026-12-01T10:00:00.123456Z' and (r->>'expiresAt')::timestamptz = '2027-12-01T10:00:00.123456Z', r::text;
  assert c5_bench.sales() = before;
  raise notice 'PASS émission : origine cadeau, 12 mois, tracée, une seule fois, restituable à sa date, aucune vente';
end $$;

-- Un identifiant d'incident n'autorise rien seul : il faut le rejeu opérateur, sur cette base, non libéré.
do $$
declare
  a uuid := gen_random_uuid(); g uuid := gen_random_uuid(); op uuid := gen_random_uuid(); i uuid := gen_random_uuid();
  hist uuid := s2_bench.key_id(c5_bench.h('incident-historique')); etat text; facts jsonb;
begin
  perform c5_bench.issue(a, op, g, 'incident');
  select to_jsonb(r) into facts from heritage_hh1.rights r where r.id = g;
  foreach etat in array array['jamais rejoué', 'registre gelé sans rejeu', 'libéré', 'registre avancé depuis', 'autre époque'] loop
    if etat = 'registre gelé sans rejeu' then update public.memorial_deletion_register set frozen = true;
    elsif etat = 'libéré' then perform s2_bench.open_recovery(i); assert s2_bench.close_recovery(i);
    elsif etat = 'registre avancé depuis' then update public.memorial_deletion_register set frozen = true, last_rank = last_rank + 1;
    elsif etat = 'autre époque' then update public.memorial_deletion_register set last_rank = last_rank - 1, epoch = gen_random_uuid(); end if;
    begin perform c5_bench.issue(a, gen_random_uuid(), gen_random_uuid(), 'forgée', at => now() - interval '1 year', incident => i); assert false, etat;
    exception when sqlstate 'HH423' then null; end;
    begin perform c5_bench.issue(a, op, g, 'incident', at => now() - interval '1 year', incident => i); assert false, etat;
    exception when sqlstate 'HH423' then null; end;
    begin perform public.admin_premium_key_change_v1(g, a, false, c5_bench.h('incident'), c5_bench.h('forgée'), i); assert false, etat;
    exception when sqlstate 'HH423' then null; end;
    begin perform public.admin_premium_key_change_v1(g, a, true, null, null, i); assert false, etat;
    exception when sqlstate 'HH423' then null; end;
    begin perform public.admin_premium_key_change_v1(hist, a, false, c5_bench.h('incident-historique'), c5_bench.h('forgée'), i); assert false, etat;
    exception when sqlstate 'HH423' then null; end;
  end loop;
  assert (select to_jsonb(r) = facts from heritage_hh1.rights r where r.id = g);
  assert not exists (select from public.entitlements where activation_key_hash = c5_bench.h('forgée'));
  update public.memorial_deletion_register r set epoch = p.epoch from public.memorial_deletion_recovery_replays p where p.incident = i;
  -- Même incident, réellement ouvert : accepté, et un autre identifiant reste refusé.
  assert public.admin_premium_key_change_v1(g, a, false, c5_bench.h('incident'), c5_bench.h('incident-2'), i) = 'replaced';
  begin perform public.admin_premium_key_change_v1(g, a, true, null, null, gen_random_uuid()); assert false;
  exception when sqlstate 'HH423' then null; end;
  assert s2_bench.close_recovery(i);
  -- Le serveur ne peut ni fabriquer la preuve, ni geler le registre, ni appeler le contrôle.
  assert not has_table_privilege('service_role', 'public.memorial_deletion_recovery_replays', 'insert,update,delete')
    and not has_table_privilege('service_role', 'public.memorial_deletion_register', 'insert,update,delete')
    and not has_function_privilege('service_role', 'public.restore_memorial_deletion_register_v1(uuid,uuid,bigint,text,jsonb)', 'execute')
    and not has_function_privilege('service_role', 'heritage_hh1.require_open_recovery(uuid)', 'execute');
  raise notice 'PASS incident : fictif, non rejoué, libéré ou périmé refusé ; réellement ouvert accepté ; preuve inaccessible au serveur';
end $$;

-- Clé perdue et révocation : même point d'entrée que les clés historiques.
do $$
declare
  a uuid := gen_random_uuid(); g uuid := gen_random_uuid(); late uuid := gen_random_uuid(); paid uuid := gen_random_uuid(); h uuid; x timestamptz; i uuid := gen_random_uuid();
begin
  perform c5_bench.issue(a, gen_random_uuid(), g, 'perdue');
  select expires_at into x from heritage_hh1.rights where id = g;
  assert public.admin_premium_key_change_v1(g, a, false, c5_bench.h('autre'), c5_bench.h('neuve'), null) = 'key_mismatch';
  assert public.admin_premium_key_change_v1(g, a, false, c5_bench.h('perdue'), c5_bench.h('perdue'), null) = 'same_activation_key';
  assert public.admin_premium_key_change_v1(g, a, false, c5_bench.h('perdue'), null, null) = 'not_available';
  assert public.admin_premium_key_change_v1(g, a, false, c5_bench.h('perdue'), c5_bench.h('neuve'), null) = 'replaced';
  assert (select row(r.current_hash, r.revision, r.expires_at) = row(c5_bench.h('neuve'), 2, x) from heritage_hh1.rights r where r.id = g);
  begin perform public.admin_premium_key_change_v1(g, a, false, c5_bench.h('neuve'), c5_bench.h('perdue'), null); assert false, 'ancienne clé réutilisée';
  exception when unique_violation then null; end;
  assert public.admin_premium_key_change_v1(g, a, true, null, null, null) = 'revoked';
  assert public.admin_premium_key_change_v1(g, a, true, null, null, null) = 'not_available';
  assert (select row(e.status, e.activation_key_hash) is not distinct from row('revoked', null::text) from public.entitlements e where e.id = g);
  assert (select string_agg(e.action, ',' order by e.created_at, e.action) from public.admin_audit_events e where e.target_id = g and e.admin_auth_user_id = a)
    is not null and (select count(*) from public.admin_audit_events e where e.target_id = g and e.action in
      ('premium_gift.created', 'activation_key.replaced', 'entitlement.revoked')) = 3;

  -- Expiré : ni prolongé ni remplacé ; seule une restauration restitue un remplacement antérieur.
  perform s2_bench.open_recovery(i);
  perform c5_bench.issue(a, gen_random_uuid(), late, 'expirée', at => now() - interval '2 years', incident => i);
  select expires_at into x from heritage_hh1.rights where id = late;
  assert public.admin_premium_key_change_v1(late, a, false, c5_bench.h('expirée'), c5_bench.h('expirée-2'), null) = 'not_available';
  assert public.admin_premium_key_change_v1(late, a, false, c5_bench.h('expirée'), c5_bench.h('expirée-2'), i) = 'replaced';
  assert (select r.expires_at = x and x < now() from heritage_hh1.rights r where r.id = late);
  assert s2_bench.close_recovery(i);

  -- Une carte vendue reste intouchable tant que son circuit est fermé.
  update heritage_hh1.gate set enabled = true;
  perform heritage_hh1.reserve(paid, paid, paid, 'issue', jsonb_build_object('operationId', paid, 'rightId', paid, 'authorizationId', paid,
    'actorId', a, 'kind', 'issue', 'origin', 'paid_gift', 'provenanceRef', paid, 'offerId', 'intemporel', 'policyVersion', 1), c5_bench.h('vendue'));
  perform heritage_hh1.project(paid, 1, c5_bench.h('preuve vendue'), true, x - interval '1 year', ((x - interval '1 year') at time zone 'UTC' + interval '24 months') at time zone 'UTC');
  update heritage_hh1.gate set enabled = false;
  assert public.admin_premium_key_change_v1(paid, a, true, null, null, null) = 'not_available';
  assert public.admin_premium_key_change_v1(paid, a, false, c5_bench.h('vendue'), c5_bench.h('vendue-2'), null) = 'not_available';
  assert public.read_gift_issue_v1(paid) is null;

  -- Clé historique : mêmes fonctions, mêmes réponses qu'avant.
  h := s2_bench.key_id(c5_bench.h('historique'));
  assert public.admin_premium_key_change_v1(h, a, false, c5_bench.h('x'), c5_bench.h('y'), null) = 'key_mismatch';
  assert public.admin_premium_key_change_v1(h, a, false, c5_bench.h('historique'), c5_bench.h('historique-2'), null) = 'replaced';
  assert public.admin_premium_key_change_v1(h, a, false, c5_bench.h('historique-2'), null, null) = 'invalidated';
  assert public.admin_premium_key_change_v1(h, a, true, null, null, null) = 'revoked';
  assert public.admin_premium_key_change_v1(gen_random_uuid(), a, true, null, null, null) = 'not_found';
  raise notice 'PASS clé perdue remplacée, cadeau révoqué, échéance inchangée, clés vendues intouchables, clés historiques inchangées';
end $$;

-- Utilisation par le moteur existant : nouvel hommage, conversion, retenue, expiration.
do $$
declare
  a uuid := gen_random_uuid(); o uuid := s2_bench.owner_id(); o2 uuid := s2_bench.owner_id(); m uuid := gen_random_uuid(); f uuid;
  before jsonb := c5_bench.sales(); ids uuid[]; r jsonb; p jsonb; p0 jsonb := public.admin_gifts_read_v1(1, 0); k text; n jsonb; i integer;
begin
  update public.admin_notification_settings set started_at = clock_timestamp() - interval '1 hour';
  foreach k in array array['new', 'conv', 'held', 'late', 'free'] loop
    ids := ids || gen_random_uuid();
    perform c5_bench.issue(a, gen_random_uuid(), ids[array_length(ids, 1)], k);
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
  assert (select jsonb_object_agg(c, (p->>c)::integer - (p0->>c)::integer) from unnest(array['created', 'used', 'available', 'expired', 'revoked']) c)
    = '{"created":5,"used":3,"available":1,"expired":1,"revoked":0}', p::text;
  assert (select string_agg((x->>'status') || ':' || coalesce(x->'memorial'->>'id', '-'), ',' order by array_position(ids, (x->>'id')::uuid))
    from jsonb_array_elements(p->'items') x where (x->>'id')::uuid = any(ids))
    = format('redeemed:%s,redeemed:%s,held:%s,expired:-,available:-', m, f, f);
  assert p::text !~ '[0-9a-f]{64}' and p::text !~ '@' and p::text !~ 'HH1-';
  assert (select array_agg(x.v->>'id' order by i.n, x.pos) from generate_series(0, 48, 2) i(n),
    jsonb_array_elements(public.admin_gifts_read_v1(2, i.n)->'items') with ordinality x(v, pos))
    = (select array_agg(x.v->>'id' order by x.pos) from jsonb_array_elements(p->'items') with ordinality x(v, pos));

  -- Un cadeau utilisé n'est jamais une vente, ni pour la caisse ni pour les notifications.
  assert c5_bench.sales() = before;
  n := public.admin_notifications_read_v1(a, 50)->'items';
  assert (select string_agg(x->>'detail', ',' order by x->>'detail') from jsonb_array_elements(n) x
    where right(x->>'id', 36)::uuid = any(ids) and x->>'kind' = 'key_activated') = 'converted,held,new_memorial', n::text;
  assert not exists (select from jsonb_array_elements(n) x where x->>'kind' = 'purchase' or x::text ~ '[0-9a-f]{64}');
  assert not exists (select from public.memorial_access_events e where e.source = 'direct_payment' and e.memorial_id in (m, f));

  -- Un cadeau utilisé n'est plus administrable ; les anciens accès directs restent refusés.
  assert public.admin_premium_key_change_v1(ids[1], a, true, null, null, null) = 'not_available';
  begin perform public.admin_revoke_entitlement(ids[5], a); assert false;
  exception when sqlstate 'HH409' then null; end;
  begin perform public.admin_mutate_activation_key(ids[5], a, c5_bench.h('free'), c5_bench.h('autre')); assert false;
  exception when sqlstate 'HH409' then null; end;
  raise notice 'PASS utilisation unique, expiration, historique sans clé, aucune vente, protections HH1 intactes';
end $$;
