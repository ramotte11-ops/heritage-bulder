-- 12-C.4-A — recette locale, données fictives. Exécutée par
-- admin-notifications-contract.sh sur une copie de la base S2-B, donc AVEC un
-- historique antérieur. Passe par les fonctions réelles des moteurs.
\set ON_ERROR_STOP on
create schema c4a_bench;
create function c4a_bench.item(a uuid, m uuid, k text) returns jsonb language sql as $$
  select i from jsonb_array_elements(public.admin_notifications_read_v1(a, 50)->'items') i
   where i->>'memorialId' = m::text and i->>'kind' = k
$$;
create function c4a_bench.kinds(a uuid, m uuid) returns text language sql as $$
  select coalesce(string_agg((i->>'kind') || ':' || (i->>'detail'), ',' order by i->>'kind', i->>'detail'), '-')
    from jsonb_array_elements(public.admin_notifications_read_v1(a, 50)->'items') i where i->>'memorialId' = m::text
$$;
create function c4a_bench.publish(m uuid, level text) returns void language plpgsql as $$
declare
  o uuid; r bigint; c jsonb; s text := substr(md5(m::text), 1, 12);
begin
  select owner_id into o from public.memorials where id = m;
  if level = 'avis' then perform public.anchor_free_memorial_v1(m, o); end if;
  update public.memorials set language = 'fr', slug = s, status = 'ready' where id = m;
  update public.memorial_drafts set content = '{"hero":{"displayName":"Banc"}}' where memorial_id = m;
  select revision, content into r, c from public.memorial_drafts where memorial_id = m;
  perform public.commit_memorial_publication_v2(m, o, r, 'ready', null, 'fr', 'intemporel', 'light', s, level, c, c);
end $$;
create function c4a_bench.order_open(env text, m uuid) returns uuid language plpgsql as $$
declare
  o uuid; w uuid;
begin
  select owner_id into w from public.memorials where id = m;
  o := (public.begin_checkout_order_v1(env, w, m,
    '{"price_id":"price_Bench","product_id":"prod_Bench","unit_amount":11900,"currency":"eur","tax_behavior":"inclusive","version":"bench"}',
    'https://heritage.test/ok', 'https://heritage.test/cancel')->>'order_id')::uuid;
  perform public.record_checkout_session_v1(env, o, 'cs_' || env || '_' || replace(o::text, '-', ''),
    'https://checkout.stripe.com/c/pay/x', (select requested_expires_at from public.commerce_orders where id = o));
  return o;
end $$;
create function c4a_bench.order_pay(o uuid, status text default 'complete', pay text default 'paid', total integer default 11900)
returns jsonb language sql as $$
  select public.apply_checkout_session_v1(c.environment, jsonb_build_object('id', c.checkout_session_id,
    'livemode', c.environment = 'live', 'mode', 'payment', 'status', status, 'payment_status', pay,
    'client_reference_id', c.id::text, 'metadata_order_id', c.id::text, 'metadata_memorial_id', c.memorial_id::text,
    'metadata_environment', c.environment, 'currency', 'eur', 'line_count', 1, 'price_id', c.price_ref,
    'product_id', c.product_ref, 'quantity', 1, 'amount_subtotal', c.unit_amount_cents, 'amount_discount', 0,
    'amount_tax', 0, 'amount_total', total,
    'payment_intent_id', case when pay = 'paid' then 'pi_' || substr(md5(c.id::text), 1, 24) end,
    'discount_count', 0, 'async_payment_failed', false), 'bench')
  from public.commerce_orders c where c.id = o
$$;

do $$
declare
  t text; f record;
begin
  foreach t in array array['admin_notification_settings', 'admin_notification_reads', 'admin_notification_readers'] loop
    assert (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t;
    assert not exists (select 1 from unnest(array['anon','authenticated','service_role']) r,
      unnest(array['select','insert','update','delete','truncate','references','trigger']) p
      where has_table_privilege(r, 'public.' || t, p)), t;
  end loop;
  for f in select p.oid, p.proname, p.prosecdef, p.proconfig from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname like 'admin\_notification%' loop
    assert f.prosecdef and f.proconfig = array['search_path=""'], f.proname;
    assert not has_function_privilege('anon', f.oid, 'execute')
       and not has_function_privilege('authenticated', f.oid, 'execute'), f.proname;
    assert has_function_privilege('service_role', f.oid, 'execute') = (f.proname <> 'admin_notification_facts_v1'), f.proname;
  end loop;
  assert not has_table_privilege('service_role', 'public.commerce_orders', 'select')
     and not has_table_privilege('service_role', 'public.memorial_access_events', 'select');
  raise notice 'PASS droits : tables fermées, trois fonctions pour service_role seulement, journaux toujours fermés';
end $$;

do $$
declare
  a uuid := gen_random_uuid();
begin
  assert (select count(*) > 10 from public.memorials);
  update public.admin_notification_settings set started_at = clock_timestamp();
  assert public.admin_notifications_read_v1(a, 50) @> '{"unread":0,"items":[],"hasMore":false}';
  raise notice 'PASS mise en service : aucun fait antérieur n''est notifié';
end $$;

do $$
declare
  a uuid := gen_random_uuid(); m uuid; o uuid; e uuid; h text; n uuid; g jsonb;
begin
  -- Gratuit : création puis première publication, une fois chacune.
  m := s2_bench.free(s2_bench.owner_id());
  assert c4a_bench.kinds(a, m) = 'created:free';
  perform c4a_bench.publish(m, 'avis');
  assert c4a_bench.kinds(a, m) = 'created:free,published:free', c4a_bench.kinds(a, m);

  -- Passage accordé par l'administration ; la publication reste « gratuite ».
  perform public.upgrade_memorial_access_v1(m, (select owner_id from public.memorials where id = m), 'admin', 'bench-1');
  perform public.upgrade_memorial_access_v1(m, (select owner_id from public.memorials where id = m), 'admin', 'bench-1');
  assert c4a_bench.kinds(a, m) = 'conversion:admin,created:free,published:free', c4a_bench.kinds(a, m);

  -- Clé sur un hommage gratuit : une seule notification, jamais un achat ; rejeu sans effet.
  h := encode(sha256('c4a-convert'), 'hex'); e := s2_bench.key_id(h); m := s2_bench.free(s2_bench.owner_id()); n := gen_random_uuid();
  perform s2_bench.convert_key(n, e, h, (select owner_id from public.memorials where id = m), m);
  perform s2_bench.convert_key(n, e, h, (select owner_id from public.memorials where id = m), m);
  assert c4a_bench.kinds(a, m) = 'created:free,key_activated:converted', c4a_bench.kinds(a, m);
  perform c4a_bench.publish(m, 'complet');
  assert c4a_bench.kinds(a, m) = 'created:free,key_activated:converted,published:premium', c4a_bench.kinds(a, m);

  -- Clé retenue sur un hommage déjà Premium.
  h := encode(sha256('c4a-held'), 'hex'); e := s2_bench.key_id(h, true, clock_timestamp() + interval '1 day');
  perform s2_bench.convert_key(gen_random_uuid(), e, h, (select owner_id from public.memorials where id = m), m);
  assert c4a_bench.kinds(a, m) = 'created:free,key_activated:converted,key_activated:held,published:premium', c4a_bench.kinds(a, m);

  -- Clé qui crée l'hommage : ni « créé » en double, ni achat.
  h := encode(sha256('c4a-activate'), 'hex'); e := s2_bench.key_id(h); m := gen_random_uuid();
  perform s2_bench.activate(gen_random_uuid(), e, h, s2_bench.owner_id(), m);
  assert c4a_bench.kinds(a, m) = 'key_activated:new_memorial', c4a_bench.kinds(a, m);
  perform c4a_bench.publish(m, 'complet');
  assert c4a_bench.kinds(a, m) = 'key_activated:new_memorial,published:premium', c4a_bench.kinds(a, m);
  raise notice 'PASS création, publication, passage administratif, clés (création, conversion, retenue, rejeu)';

  -- Paiement de test : jamais un achat.
  insert into public.commerce_settings (environment) values ('test') on conflict do nothing;
  m := s2_bench.free(s2_bench.owner_id());
  perform c4a_bench.order_pay(c4a_bench.order_open('test', m));
  assert c4a_bench.kinds(a, m) = 'conversion:test_payment,created:free', c4a_bench.kinds(a, m);

  update public.commerce_settings set environment = 'live';
  -- Achat réel : rien avant le paiement, puis UNE notification malgré la
  -- conversion et trois rejeux.
  m := s2_bench.free(s2_bench.owner_id());
  o := c4a_bench.order_open('live', m);
  assert c4a_bench.kinds(a, m) = 'created:free';
  for i in 1..3 loop perform c4a_bench.order_pay(o); end loop;
  assert (select access_level = 'complet' from public.memorials where id = m);
  assert (select count(*) = 1 from public.memorial_access_events where memorial_id = m and event = 'access.upgraded');
  assert c4a_bench.kinds(a, m) = 'created:free,purchase:granted', c4a_bench.kinds(a, m);

  -- Session expirée sans paiement : aucune vente.
  m := s2_bench.free(s2_bench.owner_id());
  perform c4a_bench.order_pay(c4a_bench.order_open('live', m), 'expired', 'unpaid');
  assert c4a_bench.kinds(a, m) = 'created:free', c4a_bench.kinds(a, m);

  -- Encaissé, mais une clé a déjà converti l'hommage : achat à vérifier, et clé.
  m := s2_bench.free(s2_bench.owner_id());
  o := c4a_bench.order_open('live', m);
  perform public.upgrade_memorial_access_v1(m, (select owner_id from public.memorials where id = m), 'admin', 'bench-2');
  perform c4a_bench.order_pay(o);
  assert c4a_bench.kinds(a, m) = 'conversion:admin,created:free,purchase:to_check', c4a_bench.kinds(a, m);
  raise notice 'PASS achats : test exclu, une seule notification par achat, non payé absent, encaissé non accordé à vérifier';

  -- Rien d'autre que les six champs annoncés.
  g := public.admin_notifications_read_v1(a, 50);
  assert (select bool_and((select array_agg(k order by k) from jsonb_object_keys(i) k)
    = array['at', 'detail', 'id', 'kind', 'memorialId', 'read']) from jsonb_array_elements(g->'items') i);
  assert g::text !~ '(@|pi_|cs_|price_|11900|Banc)';
  assert (select count(*) = count(distinct i->>'id') from jsonb_array_elements(g->'items') i);
  raise notice 'PASS aucune donnée familiale, financière ou secrète, identifiants uniques';
end $$;

do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); g jsonb; i jsonb; total integer; seen text[] := '{}'; pages integer := 0; late uuid;
begin
  g := public.admin_notifications_read_v1(a, 50);
  total := jsonb_array_length(g->'items');
  assert (g->>'unread')::integer = total and total > 10;

  i := g->'items'->3;
  assert public.admin_notifications_mark_read_v1(a, i->>'id', (i->>'at')::timestamptz);
  assert public.admin_notifications_mark_read_v1(a, i->>'id', (i->>'at')::timestamptz);
  assert (public.admin_notifications_read_v1(a, 50)->>'unread')::integer = total - 1;
  assert (public.admin_notifications_read_v1(a, 50)->'items'->3->>'read')::boolean;
  assert (public.admin_notifications_read_v1(b, 50)->>'unread')::integer = total;
  assert not public.admin_notifications_mark_read_v1(a, 'created:' || gen_random_uuid(), (i->>'at')::timestamptz);
  assert not public.admin_notifications_mark_read_v1(a, i->>'id', '2020-01-01');
  assert (select count(*) = 1 from public.admin_notification_reads);

  -- Pages de 3, une nouveauté arrivant en cours de lecture : ni saut, ni doublon.
  g := public.admin_notifications_read_v1(a, 3);
  loop
    pages := pages + 1;
    seen := seen || array(select x->>'id' from jsonb_array_elements(g->'items') x);
    if pages = 2 then late := s2_bench.free(s2_bench.owner_id()); end if;
    exit when not (g->>'hasMore')::boolean;
    g := public.admin_notifications_read_v1(a, 3, (g->'items'->-1->>'at')::timestamptz, g->'items'->-1->>'id');
  end loop;
  assert cardinality(seen) = total and (select count(distinct x) = total from unnest(seen) x), seen::text;

  -- « Toutes lues » jusqu'à l'instant de lecture : la suivante reste non lue.
  assert public.admin_notifications_mark_all_read_v1(a, (select created_at - interval '1 microsecond' from public.memorials where id = late)) = total - 1;
  assert (public.admin_notifications_read_v1(a, 50)->>'unread')::integer = 1;
  assert public.admin_notifications_read_v1(a, 50, null, null, true)->'items'->0->>'memorialId' = late::text;
  assert jsonb_array_length(public.admin_notifications_read_v1(a, 50, null, null, true)->'items') = 1;
  assert public.admin_notifications_mark_all_read_v1(a, 'infinity') = 1;
  assert public.admin_notifications_mark_all_read_v1(a, 'infinity') = 0;
  assert (public.admin_notifications_read_v1(b, 50)->>'unread')::integer = total + 1;

  -- Un fait plus ancien que la borne de 35 jours est lu sans ligne, un fait
  -- récent daté d'avant « tout marquer » mais inconnu alors reste non lu.
  update public.admin_notification_settings set started_at = now() - interval '90 days';
  delete from public.admin_notification_readers where admin_auth_user_id = a;
  update public.memorials set created_at = now() - interval '60 days' where id = late;
  assert public.admin_notifications_mark_all_read_v1(a, 'infinity') >= 0;
  assert (select read_through < now() - interval '34 days'
    from public.admin_notification_readers where admin_auth_user_id = a);
  assert (public.admin_notifications_read_v1(a, 50)->>'unread')::integer = 0;
  assert (select (x->>'read')::boolean from jsonb_array_elements(
    public.admin_notifications_read_v1(a, 5, now() - interval '59 days', 'zzz')->'items') x where x->>'memorialId' = late::text);
  assert (public.admin_notifications_read_v1(b, 50)->>'unread')::integer > 0;
  assert not exists (select 1 from public.admin_notification_reads where admin_auth_user_id = a and notification_at < now() - interval '36 days');
  late := s2_bench.free(s2_bench.owner_id());
  update public.memorials set created_at = now() - interval '10 days' where id = late;
  assert (public.admin_notifications_read_v1(a, 50)->>'unread')::integer = 1;
  raise notice 'PASS lectures persistantes et isolées, pages stables de 3 (% pages), tout marquer', pages;
end $$;

-- Dates identiques (celle de la transaction) : l'ordre reste total.
do $$
declare
  a uuid := gen_random_uuid(); t timestamptz := now(); g jsonb; seen text[] := '{}';
begin
  perform s2_bench.free(s2_bench.owner_id()) from generate_series(1, 7);
  g := public.admin_notifications_read_v1(a, 2);
  for i in 1..4 loop
    seen := seen || array(select x->>'id' from jsonb_array_elements(g->'items') x);
    g := public.admin_notifications_read_v1(a, 2, (g->'items'->-1->>'at')::timestamptz, g->'items'->-1->>'id');
  end loop;
  assert cardinality(seen) = 8 and (select count(distinct x) = 8 from unnest(seen) x);
  assert (select count(*) = 7 from public.memorials m where m.created_at = t and 'created:' || m.id = any(seen));
  raise notice 'PASS sept faits à la même microseconde : ni saut, ni doublon';
end $$;

do $$
begin
  perform public.admin_notifications_read_v1(null, 10);
  raise exception 'administrateur absent accepté';
exception when sqlstate '22023' then null;
end $$;
do $$
begin
  perform public.admin_notifications_read_v1(gen_random_uuid(), 51);
  raise exception 'page trop grande acceptée';
exception when sqlstate '22023' then null;
end $$;
