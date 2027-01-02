-- INFLUENCE-01 — recette SQL du programme de partenariats, sur une base
-- jetable entièrement migrée. Aucun appel Stripe : les sessions, remboursements
-- et contestations sont construits sous la forme normalisée que l'application
-- produit après relecture. Données exclusivement fictives.
-- Chaque attente non tenue lève une erreur et arrête la recette.
\set QUIET on
set timezone = 'UTC';
create schema inf_bench;

create function inf_bench.expect(p_label text, p_expected text, p_actual text) returns void language plpgsql as $$
begin
  if p_expected is distinct from p_actual then
    raise exception 'FAIL % — attendu [%], obtenu [%]', p_label, p_expected, p_actual;
  end if;
  raise notice 'PASS %', p_label;
end $$;
-- Code d'erreur d'une instruction exécutée sous un rôle donné ('ok' sinon).
create function inf_bench.attempt(p_role text, p_sql text) returns text language plpgsql as $$
begin
  perform set_config('role', p_role, true);
  execute p_sql;
  perform set_config('role', 'postgres', true);
  return 'ok';
exception when others then
  perform set_config('role', 'postgres', true);
  return sqlstate;
end $$;
-- Lecture faite APRÈS les appels précédents de la même instruction (une sous-requête verrait l'état d'avant).
create function inf_bench.q(p_sql text, variadic p_args text[] default '{}') returns text language plpgsql volatile as $$
declare v text;
begin
  execute format(p_sql, variadic p_args) into v;
  return v;
end $$;
create function inf_bench.offer(p_owner uuid, p_memorial uuid) returns jsonb language plpgsql volatile as $$ begin return read_partner_offer_v1('test', p_owner, p_memorial); end $$;
create function inf_bench.totals(p_partner uuid) returns jsonb language plpgsql volatile as $$ begin return partner_totals_v1('test', p_partner); end $$;
create function inf_bench.space(p_user uuid) returns jsonb language plpgsql volatile as $$ begin return read_partner_space_v1('test', p_user); end $$;
create function inf_bench.code(p_code text) returns jsonb language plpgsql volatile as $$ begin return read_partner_code_v1('test', p_code); end $$;
create function inf_bench.actor() returns uuid language sql immutable as $$ select 'aaaaaaaa-0000-4000-8000-000000000001'::uuid $$;

insert into commerce_settings (environment) values ('test') on conflict do nothing;
do $$
begin
  if not exists (select 1 from commerce_price_versions where environment = 'test' and state = 'active') then
    set local session_replication_role = replica;
    insert into commerce_price_versions (environment, amount_cents, source, stripe_product_ref, stripe_price_ref, state, request_id,
      created_by, verification, verified_at, activated_by, activated_at)
    values ('test', 11900, 'adopt', 'prod_InfBench', 'price_InfBench', 'active', gen_random_uuid(), inf_bench.actor(), '{}', now(), inf_bench.actor(), now());
  end if;
end $$;

create function inf_bench.owner_id(p_email text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into owners (auth_user_id, email) values (gen_random_uuid(), coalesce(p_email, 'famille-' || replace(gen_random_uuid()::text, '-', '') || '@example.test')) returning id into v;
  perform record_owner_email_verification_v1(auth_user_id, email, 'email_otp') from owners where id = v;
  return v;
end $$;
create function inf_bench.draft(p_owner uuid default null) returns uuid language plpgsql as $$
begin
  return (select memorial_id from create_free_memorial_v1(coalesce(p_owner, inf_bench.owner_id()), 'intemporel', 'light'));
end $$;
create function inf_bench.partner(p_name text, p_code text, p_discount int default 1000, p_commission int default 2000) returns uuid language sql as $$
  select (save_partner_v1('test', inf_bench.actor(), null, jsonb_build_object('display_name', p_name,
    'contact_email', lower(p_code) || '@example.test', 'code', p_code, 'discount_basis_points', p_discount,
    'commission_basis_points', p_commission, 'established_in_france', true, 'legal_name', p_name || ' EI',
    'business_id', '732 829 320 00074', 'billing_address', '1 rue du Banc, 75001 Paris'))->>'partner_id')::uuid $$;
create function inf_bench.verify(p_partner uuid) returns text language sql as $$
  select coalesce(r->>'reason', r->>'outcome') from (select verify_partner_business_v1(inf_bench.actor(), p_partner, 'Annuaire des entreprises, banc') r) x $$;
create function inf_bench.settings(p_delay int default 30, p_threshold int default 5000) returns text language sql as $$
  select set_partner_settings_v1('test', inf_bench.actor(), jsonb_build_object('default_discount_basis_points', 1000,
    'default_commission_basis_points', 2000, 'validation_delay_days', p_delay, 'payout_threshold_cents', p_threshold, 'referral_days', 90))->>'outcome' $$;
create function inf_bench.vat(p_rate int, p_evidence text) returns text language sql as $$
  select confirm_partner_vat_regime_v1('test', inf_bench.actor(), p_rate, '2026-12-30', p_evidence)->>'outcome' $$;
-- Identifiant de la reprise en cours, fourni hors base par l'application.
create function inf_bench.recovery() returns text language sql stable as $$ select md5(coalesce(nullif(current_setting('inf_bench.incident', true), ''), 'initial')) $$;
-- Recule une vente dans le temps (échéance comprise), comme si elle avait été encaissée il y a N jours.
create function inf_bench.age(p_order uuid, p_days int) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update partner_sales set sold_at = sold_at - make_interval(days => p_days), validates_at = validates_at - make_interval(days => p_days) where order_id = p_order;
  set local session_replication_role = origin;
end $$;
-- Prépare puis active, avec un code promotionnel fictif propre à la version.
create function inf_bench.activate(p_partner uuid) returns text language plpgsql as $$
declare r jsonb;
begin
  r := prepare_partner_terms_v1('test', inf_bench.actor(), p_partner);
  if r->>'outcome' <> 'prepared' then return coalesce(r->>'reason', r->>'outcome'); end if;
  return activate_partner_terms_v1('test', inf_bench.actor(), (r->>'terms_id')::uuid, 'promo_' || substr(replace(r->>'terms_id', '-', ''), 1, 24))->>'outcome';
end $$;
create function inf_bench.begin_order(p_memorial uuid, p_code text, p_total int default null, p_amount int default 11900) returns jsonb language sql as $$
  select begin_checkout_order_v3('test', m.owner_id, m.id, jsonb_build_object('version', v.version_key, 'amount_cents', p_amount),
    jsonb_build_object('price_id', v.stripe_price_ref, 'product_id', v.stripe_product_ref, 'unit_amount', v.amount_cents, 'currency', 'eur', 'tax_behavior', 'inclusive', 'version', v.version_key),
    'https://heritage.test/ok', 'https://heritage.test/cancel', null, null,
    case when p_code is not null then jsonb_build_object('code', p_code, 'total_cents', coalesce(p_total,
      p_amount - round(p_amount::numeric * (select t.discount_basis_points from partner_terms t where t.code_text = upper(p_code) and t.state = 'active') / 10000)::int, 0)) end)
  from memorials m, commerce_price_versions v where m.id = p_memorial and v.environment = 'test' and v.state = 'active' $$;
create function inf_bench.opened(p_order uuid) returns uuid language plpgsql as $$
begin
  perform record_checkout_session_v1('test', p_order, 'cs_test_' || replace(p_order::text, '-', ''), 'https://checkout.stripe.com/c/pay/x', requested_expires_at)
     from commerce_orders where id = p_order;
  return p_order;
end $$;
-- Session relue chez Stripe. p_promotion : code réellement appliqué (celui de la session, sinon saisi sur la page Stripe).
create function inf_bench.session(p_order uuid, p_status text, p_pay text, p_promotion text default null, p_over jsonb default '{}') returns jsonb language sql as $$
  with x as (
    select o.*, coalesce(o.create_params#>>'{discounts,0,promotion_code}', p_promotion) as promo from commerce_orders o where o.id = p_order
  ), d as (
    select x.*, a.coupon_id as cp, a.code_text as ct,
           coalesce((select round(x.unit_amount_cents::numeric * t.discount_basis_points / 10000)::int from partner_terms t where t.promotion_code_id = x.promo), 0) as cut
      from x left join commerce_authorized_promotions a on a.promotion_code_id = x.promo and a.environment = 'test'
  )
  select jsonb_build_object('id', 'cs_test_' || replace(id::text, '-', ''), 'livemode', false, 'mode', 'payment', 'status', p_status,
    'payment_status', p_pay, 'client_reference_id', id::text, 'metadata_order_id', id::text, 'metadata_memorial_id', memorial_id::text,
    'metadata_environment', 'test', 'currency', 'eur', 'line_count', 1, 'price_id', price_ref, 'product_id', product_ref, 'quantity', 1,
    'amount_subtotal', unit_amount_cents, 'amount_discount', cut, 'amount_tax', 0, 'amount_total', unit_amount_cents - cut,
    'payment_intent_id', case when p_pay = 'paid' then 'pi_' || substr(md5(id::text), 1, 24) end,
    'discount_count', case when promo is null then 0 else 1 end, 'promotion_code_id', promo, 'promotion_code_text', ct, 'coupon_id', cp,
    'async_payment_failed', false) || p_over from d $$;
create function inf_bench.pay(p_order uuid, p_promotion text default null, p_over jsonb default '{}') returns text language sql as $$
  select r->>'payment_state' || '|' || (r->>'grant_state')
    from (select apply_checkout_session_v1('test', inf_bench.session(p_order, 'complete', 'paid', p_promotion, p_over), 'bench') r) x $$;
create function inf_bench.sale(p_code text) returns uuid language plpgsql as $$
declare o uuid;
begin
  o := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(), p_code)->>'order_id')::uuid);
  if inf_bench.pay(o) <> 'paid|granted' then raise exception 'bench sale not granted'; end if;
  return o;
end $$;
create function inf_bench.refund(p_order uuid, p_ref text, p_amount int, p_status text default 'succeeded') returns text language sql as $$
  select record_commerce_refund_v1('test', jsonb_build_object('object_id', 're_' || p_ref, 'payment_intent_id', o.payment_intent_id,
    'amount', p_amount, 'currency', 'eur', 'status', p_status), clock_timestamp())->>'outcome' from commerce_orders o where o.id = p_order $$;
create function inf_bench.dispute(p_order uuid, p_ref text, p_amount int, p_status text) returns text language sql as $$
  select record_commerce_dispute_v1('test', jsonb_build_object('object_id', 'du_' || p_ref, 'payment_intent_id', o.payment_intent_id,
    'amount', p_amount, 'currency', 'eur', 'status', p_status), clock_timestamp(), null)->>'outcome' from commerce_orders o where o.id = p_order $$;
create function inf_bench.commission(p_order uuid) returns text language sql as $$
  select coalesce((select b.commission_cents || '|' || b.status || '|' || (select count(*) from partner_commission_entries e where e.sale_id = s.id)
    from partner_sales s join lateral partner_sale_balances_v1('test', s.partner_id) b on b.sale_id = s.id where s.order_id = p_order), 'aucune') $$;
create function inf_bench.sale_id(p_order uuid) returns uuid language sql as $$ select id from partner_sales where order_id = p_order $$;
create function inf_bench.partner_of(p_code text) returns uuid language sql as $$ select id from partners where planned_code = p_code $$;
create function inf_bench.decide(p_order uuid, p_decision text, p_reason text default 'Examen du banc') returns text language sql as $$
  select r->>'done' || '/' || (r->>'skipped') from (select decide_partner_sales_v1('test', inf_bench.actor(), s.partner_id, array[s.id], p_decision, p_reason) r
    from partner_sales s where s.order_id = p_order) x $$;
create function inf_bench.payout(p_request uuid, p_partner uuid, p_orders uuid[], p_amount int, p_reference text, p_recovered boolean default false) returns text language sql as $$
  select coalesce(r->>'reason', r->>'outcome') || coalesce('|' || (r->>'expected_cents'), '') || coalesce('|' || (r->>'replayed'), '')
    from (select record_partner_payout_v1('test', inf_bench.actor(), p_request, p_partner,
      (select array_agg(id) from partner_sales where order_id = any(p_orders)), p_amount, (clock_timestamp() at time zone 'Europe/Paris')::date, p_reference, null, inf_bench.recovery(), p_recovered) r) x $$;
create function inf_bench.settle(p_partner uuid, p_kind text, p_amount int, p_reason text default 'Décision du banc') returns text language sql as $$
  select coalesce(r->>'reason', r->>'outcome') || coalesce('|' || (r->>'expected_cents'), '')
    from (select settle_partner_debt_v1('test', inf_bench.actor(), p_partner, p_kind, p_amount, p_reason) r) x $$;

\echo '-- INF-0 : posture, droits, fermeture par défaut'
do $$
declare v_fns text[] := array['read_partner_settings_v1','set_partner_settings_v1','confirm_partner_vat_regime_v1','save_partner_v1','verify_partner_business_v1',
    'prepare_partner_terms_v1','activate_partner_terms_v1','stop_partner_v1','list_partner_promotions_to_close_v1',
    'confirm_partner_promotion_closed_v1','create_partner_invitation_v1','read_partner_invitation_v1','accept_partner_invitation_v1',
    'revoke_partner_access_v1','read_partner_code_v1','keep_partner_code_v1','forget_partner_code_v1','read_partner_offer_v1',
    'begin_checkout_order_v3','reconcile_partner_sales_v1','decide_partner_sales_v1','open_partner_payouts_v1','record_partner_payout_v1','settle_partner_debt_v1','cancel_partner_payout_v1',
    'read_partner_space_v1','read_partners_admin_v1','read_partner_admin_v1','export_partner_accounting_v1'];
begin
  perform inf_bench.expect('INF-0 : 13 tables, RLS active, aucun privilège pour les rôles applicatifs', '13|13|0',
    (select count(*) || '|' || count(*) filter (where c.relrowsecurity) || '|' || count(*) filter (where exists (
       select 1 from unnest(array['anon','authenticated','service_role']) r, unnest(array['select','insert','update','delete','truncate','references','trigger']) p
        where has_table_privilege(r, c.oid, p)))
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner(s|_)'));
  perform inf_bench.expect('INF-T16 : 29 fonctions ouvertes au serveur seul, SECURITY DEFINER, search_path vide', '29|29|29|0',
    (select count(*) || '|' || count(*) filter (where p.prosecdef and p.proconfig @> array['search_path=""']) || '|'
        || count(*) filter (where has_function_privilege('service_role', p.oid, 'execute')) || '|'
        || count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any(v_fns)));
  perform inf_bench.expect('INF-0 : aucune aide interne exécutable par un rôle applicatif', '0',
    (select count(*)::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname ~ 'partner' and not (p.proname = any(v_fns))
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))));
  perform inf_bench.expect('INF-T16 : lecture directe refusée aux trois rôles', '42501|42501|42501',
    inf_bench.attempt('anon', 'select * from public.partner_sales') || '|' || inf_bench.attempt('authenticated', 'select * from public.partners')
      || '|' || inf_bench.attempt('service_role', 'select * from public.partner_payouts'));
  perform inf_bench.expect('INF-T16 : un compte connecté ne peut appeler ni son espace, ni un versement', '42501|42501',
    inf_bench.attempt('authenticated', 'select public.read_partner_space_v1(''test'', gen_random_uuid())') || '|'
      || inf_bench.attempt('authenticated', 'select public.record_partner_payout_v1(''test'', gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), null, 1, ''2026-12-31'', ''abc'')'));
  perform inf_bench.expect('INF-0 : mauvais environnement refusé', 'HC403', inf_bench.attempt('service_role', 'select public.read_partners_admin_v1(''live'')'));
end $$;

\echo '-- INF-1 : création, régime de TVA, activation'
do $$
declare p uuid; q jsonb;
begin
  p := inf_bench.partner('Camille Test', 'CAMILLE10');
  perform inf_bench.expect('INF-1 : partenaire créé en préparation, code inutilisable', 'draft|unavailable',
    (select status from partners where id = p) || '|' || (inf_bench.code('CAMILLE10')->>'outcome'));
  perform inf_bench.expect('INF-A04 : partenaire non vérifié, activation refusée', 'business_unverified', inf_bench.activate(p));
  perform inf_bench.verify(p);
  perform inf_bench.expect('INF-A01 : franchise envisagée, mais aucune confirmation enregistrée', '0|0', concat_ws('|',
    read_partner_settings_v1('test')->>'planned_vat_basis_points', jsonb_array_length(read_partner_settings_v1('test')->'vat_regimes')));
  perform inf_bench.expect('INF-A01 : régime non confirmé, activation interdite (jamais 0 ni 20 % supposés)', 'vat_unconfirmed', inf_bench.activate(p));
  perform inf_bench.expect('INF-A01 : confirmation sans origine, sans date ou future refusée', '22023|22023|22023', concat_ws('|',
    inf_bench.attempt('postgres', 'select public.confirm_partner_vat_regime_v1(''test'', inf_bench.actor(), 0, ''2026-12-30'', '' '')'),
    inf_bench.attempt('postgres', 'select public.confirm_partner_vat_regime_v1(''test'', inf_bench.actor(), 0, null, ''abc'')'),
    inf_bench.attempt('postgres', 'select public.confirm_partner_vat_regime_v1(''test'', inf_bench.actor(), 0, ''2099-01-01'', ''abc'')')));
  perform inf_bench.expect('INF-T07 : régime à 20 % confirmé', 'confirmed', inf_bench.vat(2000, 'Banc : 20 %'));
  perform inf_bench.expect('INF-1 : activation', 'active|active', inf_bench.activate(p) || '|' || inf_bench.q('select status from partners where id = %L', p::text));
  perform inf_bench.expect('INF-1 : activer de nouveau sans changement ne crée rien', 'unchanged|1', inf_bench.activate(p) || '|' || inf_bench.q('select count(*) from partner_terms where partner_id = %L', p::text));
  q := read_partner_code_v1('test', '  camille10 ');
  perform inf_bench.expect('INF-T02 : code reconnu sans tenir compte de la casse', 'valid|CAMILLE10|1000', concat_ws('|', q->>'outcome', q->>'code', q->>'discount_basis_points'));
  perform inf_bench.expect('INF-T04 : code inconnu, vide ou mal formé', 'unavailable|unavailable|unavailable',
    concat_ws('|', read_partner_code_v1('test', 'INCONNU')->>'outcome', read_partner_code_v1('test', '')->>'outcome', read_partner_code_v1('test', 'a''; drop table partners; --')->>'outcome'));
  perform inf_bench.expect('INF-1 : code ou adresse déjà pris', 'code_taken|email_taken', concat_ws('|',
    save_partner_v1('test', inf_bench.actor(), null, '{"display_name":"X","contact_email":"x@example.test","code":"camille10","established_in_france":true,"discount_basis_points":1000,"commission_basis_points":2000}')->>'reason',
    save_partner_v1('test', inf_bench.actor(), null, '{"display_name":"X","contact_email":"CAMILLE10@example.test","code":"AUTRE","established_in_france":true,"discount_basis_points":1000,"commission_basis_points":2000}')->>'reason'));
  p := inf_bench.partner('Trop', 'TROP60', 6000);
  perform inf_bench.expect('INF-1 : remise au-dessus du plafond commercial existant refusée', 'discount_above_cap', inf_bench.activate(p));
  perform inf_bench.partner('Bruno Test', 'BRUNO', 1500, 1000); perform inf_bench.verify(inf_bench.partner_of('BRUNO'));
  perform inf_bench.expect('INF-1 : second partenaire actif, conditions propres', 'active', inf_bench.activate(inf_bench.partner_of('BRUNO')));
  perform inf_bench.expect('INF-1 : une remise = une ligne du registre EXISTANT, plafonnée à la remise + 5 points de base', '1005,1505',
    (select string_agg(a.max_discount_basis_points::text, ',' order by a.max_discount_basis_points) from commerce_authorized_promotions a join partner_terms t on t.promotion_code_id = a.promotion_code_id));
end $$;

\echo '-- INF-2 : ventes, calcul, idempotence'
do $$
declare m uuid; o uuid; r jsonb; s partner_sales%rowtype; p uuid := inf_bench.partner_of('CAMILLE10'); v text;
begin
  -- T01
  m := inf_bench.draft();
  r := inf_bench.begin_order(m, null);
  perform inf_bench.expect('INF-T01/T20 : sans code, les paramètres Stripe sont exactement ceux de v2', 'create|true|',
    concat_ws('|', r->>'outcome', r#>>'{create_params,allow_promotion_codes}', coalesce(r#>>'{create_params,discounts}', '')));
  o := inf_bench.opened((r->>'order_id')::uuid);
  perform inf_bench.expect('INF-T01 : vente sans partenaire, Premium accordé, aucune commission', 'paid|granted|aucune', inf_bench.pay(o) || '|' || inf_bench.commission(o));
  -- T02, T07
  m := inf_bench.draft();
  r := inf_bench.begin_order(m, 'camille10');
  perform inf_bench.expect('INF-T02 : une remise unique remplace la saisie libre chez Stripe', '|1|true',
    coalesce(r#>>'{create_params,allow_promotion_codes}', '') || '|' || jsonb_array_length(r#>'{create_params,discounts}') || '|'
      || ((r#>>'{create_params,discounts,0,promotion_code}') = (select promotion_code_id from partner_terms where code_text = 'CAMILLE10' and state = 'active')));
  o := inf_bench.opened((r->>'order_id')::uuid);
  perform inf_bench.expect('INF-T10 : une session créée ne rapporte rien', 'aucune', inf_bench.commission(o));
  perform inf_bench.expect('INF-T02 : achat Premium avec code valide', 'paid|granted|complet', inf_bench.pay(o) || '|' || inf_bench.q('select access_level from memorials where id = %L', m::text));
  select * into s from partner_sales where order_id = o;
  perform inf_bench.expect('INF-T07 : 119,00 → 107,10 TTC → 89,25 HT → 17,85 €', '11900|1190|10710|8925|1785|2000',
    (select concat_ws('|', s.list_cents, s.discount_cents, e.net_gross_cents, e.net_excl_tax_cents, e.amount_cents, s.vat_basis_points) from partner_commission_entries e where e.sale_id = s.id));
  perform inf_bench.expect('INF-T07 : montant encaissé restant après commission 71,40 €', '7140', (8925 - 1785)::text);
  -- T09
  perform inf_bench.pay(o); perform inf_bench.pay(o);
  perform reconcile_partner_sales_v1('test'); perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-T09 : webhook et rapprochement rejoués, une seule commission', '1785|pending|1', inf_bench.commission(o));
  -- Code saisi directement sur la page Stripe
  o := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(), null)->>'order_id')::uuid);
  perform inf_bench.expect('INF-T02 : code saisi sur la page de paiement, même attribution', 'paid|granted|1785|pending|1',
    inf_bench.pay(o, (select promotion_code_id from partner_terms where code_text = 'CAMILLE10' and state = 'active')) || '|' || inf_bench.commission(o));
  -- T10
  o := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(), 'CAMILLE10')->>'order_id')::uuid);
  perform apply_checkout_session_v1('test', inf_bench.session(o, 'expired', 'unpaid'), 'bench');
  v := inf_bench.commission(o);
  o := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(), 'CAMILLE10')->>'order_id')::uuid);
  perform apply_checkout_session_v1('test', inf_bench.session(o, 'complete', 'unpaid', null, '{"async_payment_failed":true}'), 'bench');
  perform inf_bench.expect('INF-T10 : abandon puis échec, aucune commission', 'aucune|aucune', v || '|' || inf_bench.commission(o));
  -- Tarif et offre montrés
  m := inf_bench.draft();
  perform inf_bench.expect('INF-T02 : total montré différent du total réel, rien n''est engagé', 'partner_offer_changed|0',
    (inf_bench.begin_order(m, 'CAMILLE10', 10000)->>'reason') || '|' || (select count(*) from commerce_orders where memorial_id = m));
  perform inf_bench.expect('INF-T02 : tarif montré périmé, la règle 10-C.2 est conservée', 'price_changed', inf_bench.begin_order(m, 'CAMILLE10', null, 9900)->>'outcome');
  perform inf_bench.expect('INF-T04 : code invalide au départ, rien n''est engagé', 'partner_code_unavailable|0',
    (inf_bench.begin_order(m, 'FAUX', 1)->>'reason') || '|' || (select count(*) from commerce_orders where memorial_id = m));
  perform inf_bench.expect('INF-T16 : hommage d''une autre famille', 'not_owner',
    begin_checkout_order_v3('test', inf_bench.owner_id(), m, null, null, 'https://a.test', 'https://a.test', null, null, '{"code":"CAMILLE10","total_cents":10710}')->>'reason');
  -- Changement de code avec une session ouverte
  r := inf_bench.begin_order(m, 'CAMILLE10');
  o := inf_bench.opened((r->>'order_id')::uuid);
  perform inf_bench.expect('INF-T05 : reprise avec le même code, même session', 'reuse|t', concat_ws('|', inf_bench.begin_order(m, 'CAMILLE10')->>'outcome', (inf_bench.begin_order(m, 'CAMILLE10')->>'order_id') = o::text));
  perform inf_bench.expect('INF-T06 : autre code ou code retiré, l''ancienne session est d''abord expirée', 'expire_first|expire_first',
    concat_ws('|', inf_bench.begin_order(m, 'BRUNO')->>'outcome', inf_bench.begin_order(m, null)->>'outcome'));
  perform apply_checkout_session_v1('test', inf_bench.session(o, 'expired', 'unpaid'), 'bench');
  o := inf_bench.opened((inf_bench.begin_order(m, 'BRUNO')->>'order_id')::uuid);
  perform inf_bench.expect('INF-T06 : une vente, une attribution, un partenaire', 'paid|granted|843|1',
    inf_bench.pay(o) || '|' || split_part(inf_bench.commission(o), '|', 1) || '|' || inf_bench.q('select count(*) from partner_sales where order_id = %L', o::text));
  perform inf_bench.expect('INF-T06 : la remise demandée ne survit pas à la transaction', '', coalesce(current_setting('heritage.partner_promotion', true), ''));
end $$;

\echo '-- INF-3 : code retenu, lien, conflit'
do $$
declare m uuid := inf_bench.draft(); ow uuid; other uuid := inf_bench.owner_id();
begin
  select owner_id into ow from memorials where id = m;
  perform inf_bench.expect('INF-T03 : lien accepté, retenu pour l''hommage', 'kept|CAMILLE10|link', concat_ws('|', keep_partner_code_v1('test', ow, m, 'CAMILLE10', 'link')->>'outcome',
    inf_bench.offer(ow, m)->>'code', inf_bench.offer(ow, m)->>'source'));
  perform inf_bench.expect('INF-T06 : un lien plus récent remplace un lien', 'BRUNO', keep_partner_code_v1('test', ow, m, 'BRUNO', 'link')->>'code');
  perform inf_bench.expect('INF-T06 : le code confirmé l''emporte sur un lien, même plus récent', 'kept|kept_confirmed_code|CAMILLE10|code', concat_ws('|',
    keep_partner_code_v1('test', ow, m, 'camille10', 'code')->>'outcome', keep_partner_code_v1('test', ow, m, 'BRUNO', 'link')->>'outcome',
    inf_bench.offer(ow, m)->>'code', inf_bench.offer(ow, m)->>'source'));
  perform inf_bench.expect('INF-T17 : une autre famille ne lit ni n''écrit ce choix', 'none|refused', concat_ws('|', inf_bench.offer(other, m)->>'outcome', keep_partner_code_v1('test', other, m, 'BRUNO', 'code')->>'outcome'));
  perform forget_partner_code_v1(other, m);
  perform inf_bench.expect('INF-T17 : ni ne l''efface', 'offer', inf_bench.offer(ow, m)->>'outcome');
  perform forget_partner_code_v1(ow, m);
  perform inf_bench.expect('INF-T06 : code retiré par la famille', 'none', inf_bench.offer(ow, m)->>'outcome');
  perform keep_partner_code_v1('test', ow, m, 'CAMILLE10', 'link');
  update partner_referrals set confirmed_at = now() - interval '91 days', expires_at = now() - interval '1 day' where memorial_id = m;
  perform inf_bench.expect('INF-T05 : au-delà de la durée de conservation, plus rien', 'none', inf_bench.offer(ow, m)->>'outcome');
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-T05 : la ligne expirée est supprimée', '0', (select count(*)::text from partner_referrals where memorial_id = m));
end $$;

\echo '-- INF-4 : nouvelles conditions, sans rétroactivité'
do $$
declare before uuid := inf_bench.sale('CAMILLE10'); engaged uuid; after_ uuid; p uuid := inf_bench.partner_of('CAMILLE10'); old_promo text;
begin
  engaged := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(), 'CAMILLE10')->>'order_id')::uuid);
  select promotion_code_id into old_promo from partner_terms where partner_id = p and state = 'active';
  perform save_partner_v1('test', inf_bench.actor(), p, '{"display_name":"Camille Test","contact_email":"camille10@example.test","code":"CAMILLE10","discount_basis_points":1500,"commission_basis_points":3000,"established_in_france":true,"legal_name":"Camille Test EI","business_id":"73282932000074","billing_address":"1 rue du Banc, 75001 Paris"}');
  perform inf_bench.expect('INF-T08 : enregistrer de nouvelles conditions ne change rien avant l''activation', '1000', inf_bench.code('CAMILLE10')->>'discount_basis_points');
  perform inf_bench.expect('INF-T08 : nouvelles conditions activées', 'active|1500|2', inf_bench.activate(p) || '|' || (inf_bench.code('CAMILLE10')->>'discount_basis_points') || '|' || inf_bench.q('select max(version) from partner_terms where partner_id = %L', p::text));
  after_ := inf_bench.sale('CAMILLE10');
  perform reconcile_partner_sales_v1('test');
  -- 11900 - 1785 = 10115 TTC ; HT 8429 ; 30 % = 2529
  perform inf_bench.expect('INF-T08 : la vente passée garde 20 %, la nouvelle suit 30 %', '1785|pending|1 / 2529|pending|1', inf_bench.commission(before) || ' / ' || inf_bench.commission(after_));
  perform inf_bench.expect('INF-T08 : la commande déjà engagée garde ses conditions d''origine et son droit Premium', 'paid|granted|1785|pending|1', inf_bench.pay(engaged) || '|' || inf_bench.commission(engaged));
  perform inf_bench.expect('INF-T08 : l''ancien code reste à fermer chez Stripe, fenêtre d''engagement bornée', 'true|true', concat_ws('|',
    (select (list_partner_promotions_to_close_v1('test') @> jsonb_build_array(jsonb_build_object('promotion_code_id', old_promo))))::text,
    (select valid_until between now() + interval '1 hour' and now() + interval '3 hours' from commerce_authorized_promotions where promotion_code_id = old_promo)::text));
  perform confirm_partner_promotion_closed_v1('test', (select id from partner_terms where promotion_code_id = old_promo));
  perform inf_bench.expect('INF-T08 : fermeture prouvée', '0', jsonb_array_length(list_partner_promotions_to_close_v1('test'))::text);
  perform inf_bench.expect('INF-T08 : une version ne se modifie ni ne se supprime', '23514|23514', inf_bench.attempt('postgres', 'update public.partner_terms set commission_basis_points = 1') || '|' || inf_bench.attempt('postgres', 'delete from public.partner_terms'));
  -- Régime de TVA modifié ensuite
  perform inf_bench.vat(0, 'Banc : franchise');
  engaged := inf_bench.sale('BRUNO');
  perform reconcile_partner_sales_v1('test');
  -- 11900 - 1785 = 10115 ; sans TVA ; 10 % = 1012 (arrondi)
  perform inf_bench.expect('INF-T08 : un nouveau régime de TVA ne s''applique qu''aux ventes suivantes', '1785|pending|1 / 1012|pending|1', inf_bench.commission(before) || ' / ' || inf_bench.commission(engaged));
  perform inf_bench.vat(2000, 'Banc : 20 %');
end $$;
-- Paiement daté avant la première déclaration (Stripe date à la seconde) : la commission due n'est jamais perdue.
alter table commerce_orders disable trigger commerce_orders_partner_sync;
do $$
declare o uuid;
begin
  o := inf_bench.sale('BRUNO');
  set local session_replication_role = replica;
  update commerce_orders set provider_paid_at = '2020-01-01' where id = o;
  set local session_replication_role = origin;
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-T07 : paiement daté avant la déclaration de TVA, premier régime appliqué', '843|validated|1', inf_bench.commission(o));
end $$;
alter table commerce_orders enable trigger commerce_orders_partner_sync;

\echo '-- INF-5 : remboursements et contestations'
do $$
declare o uuid; q uuid;
begin
  o := inf_bench.sale('BRUNO');
  perform inf_bench.expect('INF-T12 : commission de départ', '843|pending|1', inf_bench.commission(o));
  perform inf_bench.refund(o, 'Total1', 10115);
  perform inf_bench.expect('INF-T12 : remboursement total avant versement, commission annulée et tracée', '0|cancelled|2', inf_bench.commission(o));
  perform inf_bench.refund(o, 'Total1', 10115);
  perform inf_bench.expect('INF-T12 : même remboursement rejoué, aucun effet', '0|cancelled|2', inf_bench.commission(o));
  perform inf_bench.expect('INF-T12/T20 : le droit Premium n''est pas touché par la régularisation', 'granted|complet', (select o2.grant_state || '|' || m.access_level from commerce_orders o2 join memorials m on m.id = o2.memorial_id where o2.id = o));
  o := inf_bench.sale('BRUNO');
  perform inf_bench.refund(o, 'Part1', 3015);
  -- 7100 TTC ; 5917 HT ; 10 % = 592
  perform inf_bench.expect('INF-T13 : remboursement partiel, commission recalculée sur le net', '592|pending|2', inf_bench.commission(o));
  perform inf_bench.refund(o, 'Part2', 1000, 'pending');
  perform inf_bench.expect('INF-T13 : remboursement en attente, montant inchangé mais vente en suspens', '592|pending|2|true|0/1',
    inf_bench.commission(o) || '|' || (select (b.hold = 'refund') from partner_sale_balances_v1('test', null) b where b.sale_id = inf_bench.sale_id(o)) || '|' || inf_bench.decide(o, 'validate'));
  perform inf_bench.refund(o, 'Part2', 1000, 'failed');
  perform inf_bench.expect('INF-T13 : remboursement échoué, la vente redevient validable', '1/0|592|validated|2', inf_bench.decide(o, 'validate') || '|' || inf_bench.commission(o));
  q := inf_bench.sale('BRUNO');
  perform inf_bench.decide(q, 'validate');
  perform inf_bench.dispute(q, 'Lit1', 10115, 'needs_response');
  perform inf_bench.expect('INF-T14 : contestation ouverte, commission validée remise en suspens', '843|pending|1', inf_bench.commission(q));
  perform inf_bench.dispute(q, 'Lit1', 10115, 'won');
  perform inf_bench.expect('INF-T14 : contestation gagnée, commission de nouveau due', '843|validated|1', inf_bench.commission(q));
  q := inf_bench.sale('BRUNO');
  perform inf_bench.dispute(q, 'Lit2', 10115, 'needs_response');
  perform inf_bench.dispute(q, 'Lit2', 10115, 'lost');
  perform inf_bench.expect('INF-T14 : contestation perdue, commission annulée', '0|cancelled|2', inf_bench.commission(q));
end $$;

\echo '-- INF-6 : paiements en double, refusés, suspendus'
do $$
declare m uuid; o uuid; o2 uuid; r text;
begin
  -- Double paiement : une seconde session payée pour la MÊME commande.
  o := inf_bench.sale('BRUNO');
  perform apply_checkout_session_v1('test', inf_bench.session(o, 'complete', 'paid', null, jsonb_build_object('id', 'cs_test_InfExcess', 'payment_intent_id', 'pi_InfExcess')), 'bench');
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-T11 : encaissement en trop, une seule commission', 'excess|843|pending|1', (select role from commerce_payments where payment_intent_id = 'pi_InfExcess') || '|' || inf_bench.commission(o));
  perform record_commerce_refund_v1('test', '{"object_id":"re_InfExcess","payment_intent_id":"pi_InfExcess","amount":10115,"currency":"eur","status":"succeeded"}', clock_timestamp());
  perform inf_bench.expect('INF-T11 : rembourser l''encaissement en trop ne touche pas la commission légitime', '843|pending|1', inf_bench.commission(o));
  -- Premium refusé : le même hommage est converti par un autre canal pendant le paiement.
  m := inf_bench.draft();
  o := inf_bench.opened((inf_bench.begin_order(m, 'BRUNO')->>'order_id')::uuid);
  perform upgrade_memorial_access_v1(m, (select owner_id from memorials where id = m), 'direct_payment', 'stripe:bench-other-' || m::text);
  r := inf_bench.pay(o);
  perform inf_bench.expect('INF-T11 : paiement en double, Premium refusé, aucune commission', 'paid|refused_duplicate|aucune', r || '|' || inf_bench.commission(o));
  perform inf_bench.expect('INF-T11 : aucun échec de calcul inscrit', '0', (select count(*)::text from partner_sync_failures));
  -- Montant incohérent : suspendu, puis accordé par décision.
  o := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(), 'BRUNO')->>'order_id')::uuid);
  r := inf_bench.pay(o, null, '{"amount_discount":5000,"amount_total":6900}');
  perform inf_bench.expect('INF-T04/T20 : remise supérieure au plafond autorisé, droits suspendus, aucune commission', 'paid|held|aucune', r || '|' || inf_bench.commission(o));
  perform decide_held_commerce_order_v1('test', o, 'grant', inf_bench.actor(), 'bench');
  -- 6900 TTC ; 5750 HT ; 10 % = 575
  perform inf_bench.expect('INF-2 : accordé après examen, commission sur le montant réellement encaissé', '575|pending|1', inf_bench.commission(o));
end $$;

\echo '-- INF-7 : validation, versement, régularisation après versement'
do $$
declare p uuid; a uuid; b uuid; c uuid; rq uuid := gen_random_uuid(); rq2 uuid := gen_random_uuid(); rq3 uuid := gen_random_uuid(); t jsonb;
begin
  perform inf_bench.settings(30, 0);
  perform inf_bench.partner('Dora Test', 'DORA'); p := inf_bench.partner_of('DORA'); perform inf_bench.verify(p); perform inf_bench.activate(p);
  perform inf_bench.expect('INF-R : versements fermés tant que le rapprochement n''est pas attesté', 'payouts_suspended', inf_bench.payout(rq, p, null, 1785, 'VIR-000'));
  perform open_partner_payouts_v1('test', inf_bench.actor(), inf_bench.recovery(), 'Première ouverture, aucun virement antérieur');
  a := inf_bench.sale('DORA'); b := inf_bench.sale('DORA'); c := inf_bench.sale('DORA');
  perform inf_bench.expect('INF-T18 : une commission non validée n''est pas payable', 'selection_changed', inf_bench.payout(rq, p, array[a], 1785, 'VIR-001'));
  perform inf_bench.decide(a, 'validate'); perform inf_bench.decide(b, 'validate');
  perform inf_bench.expect('INF-T18 : montant différent du dû, refusé avec le montant attendu', 'amount_changed|3570', inf_bench.payout(rq, p, array[a, b], 3000, 'VIR-001'));
  perform inf_bench.expect('INF-T18 : versement enregistré', 'recorded|false', inf_bench.payout(rq, p, array[a, b], 3570, 'VIR-001'));
  perform inf_bench.expect('INF-T18 : même demande rejouée (double clic), même versement', 'recorded|true|1', inf_bench.payout(rq, p, array[a, b], 3570, 'VIR-001') || '|' || inf_bench.q('select count(*) from partner_payouts where partner_id = %L', p::text));
  perform inf_bench.expect('INF-T18 : même référence, ou ventes déjà réglées', 'reference_already_recorded|selection_changed', inf_bench.payout(rq2, p, array[a, b], 3570, 'vir-001') || '|' || inf_bench.payout(rq2, p, array[a, b], 3570, 'VIR-002'));
  t := inf_bench.totals(p);
  perform inf_bench.expect('INF-T18 : en attente, validé, versé, solde', '1785|0|3570|0', concat_ws('|', t->>'pending_cents', t->>'validated_cents', t->>'paid_cents', t->>'balance_cents'));
  -- T15
  perform inf_bench.refund(a, 'Apres1', 10710);
  t := inf_bench.totals(p);
  perform inf_bench.expect('INF-T15 : remboursement après versement, la commission versée reste visible et devient à déduire', '0|regularisation|2 / 3570|1785|-1785',
    inf_bench.commission(a) || ' / ' || concat_ws('|', t->>'paid_cents', t->>'deduction_cents', t->>'balance_cents'));
  perform inf_bench.expect('INF-T15 : aucun versement négatif', '22023', inf_bench.attempt('postgres', format('select inf_bench.payout(%L, %L, null, -1785, ''VIR-NEG'')', rq2, p)));
  perform inf_bench.decide(c, 'validate');
  c := inf_bench.sale('DORA'); perform inf_bench.decide(c, 'validate');
  perform inf_bench.expect('INF-T15 : la régularisation est déduite d''office du versement suivant', 'amount_changed|0', inf_bench.payout(rq2, p, array[c], 1785, 'VIR-002'));
  perform inf_bench.expect('INF-T15 : versement suivant, déduction comprise', 'recorded|false', inf_bench.payout(rq2, p, (select array_agg(s.order_id) from partner_sales s join partner_sale_balances_v1('test', p) x on x.sale_id = s.id where x.payable and x.due_cents > 0), 1785, 'VIR-002'));
  t := inf_bench.totals(p);
  perform inf_bench.expect('INF-T15 : compte soldé', '5355|0|0', concat_ws('|', t->>'paid_cents', t->>'deduction_cents', t->>'balance_cents'));
  perform inf_bench.expect('INF-T18 : historique non modifiable', '23514|23514|23514|23514', concat_ws('|',
    inf_bench.attempt('postgres', 'update public.partner_payouts set amount_cents = 1'), inf_bench.attempt('postgres', 'delete from public.partner_payouts'),
    inf_bench.attempt('postgres', 'update public.partner_commission_entries set amount_cents = 1'), inf_bench.attempt('postgres', 'truncate public.partner_payout_items')));
  -- Annulation d'une saisie
  perform inf_bench.expect('INF-T18 : saisie annulée avec motif, conservée, commissions de nouveau dues', 'cancelled|2|1785', concat_ws('|',
    cancel_partner_payout_v1('test', inf_bench.actor(), rq2, 'Virement rejeté par la banque')->>'outcome', inf_bench.q('select count(*) from partner_payouts where partner_id = %L', p::text), inf_bench.totals(p)->>'balance_cents'));
  perform inf_bench.expect('INF-T18 : une annulation est définitive, la référence redevient utilisable', 'unchanged|recorded|false', concat_ws('|', cancel_partner_payout_v1('test', inf_bench.actor(), rq2, 'Encore')->>'outcome',
    inf_bench.payout(rq3, p, (select array_agg(s.order_id) from partner_sales s join partner_sale_balances_v1('test', p) x on x.sale_id = s.id where x.payable and x.due_cents > 0), 1785, 'VIR-002')));
  -- Contestation gagnée APRÈS déduction
  perform inf_bench.dispute(b, 'Apres2', 10710, 'needs_response'); perform inf_bench.dispute(b, 'Apres2', 10710, 'lost');
  perform inf_bench.expect('INF-T14 : contestation perdue après versement', '0|regularisation|2', inf_bench.commission(b));
  perform inf_bench.dispute(b, 'Apres2', 10710, 'won');
  perform inf_bench.expect('INF-T14 : puis gagnée en appel, la vente est de nouveau soldée', '1785|paid|3', inf_bench.commission(b));
end $$;

\echo '-- INF-8 : écarter, auto-achat, validation différée'
do $$
declare o uuid; p uuid := inf_bench.partner_of('BRUNO'); own uuid; m uuid;
begin
  o := inf_bench.sale('BRUNO');
  perform inf_bench.expect('INF-8 : vente écartée avec motif', '1/0|0|cancelled|2', inf_bench.decide(o, 'reject', 'Achat fictif') || '|' || inf_bench.commission(o));
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-8 : un rapprochement ne la rétablit pas', '0|cancelled|2', inf_bench.commission(o));
  perform inf_bench.expect('INF-8 : rétablie par décision, trois écritures', '1/0|843|pending|3', inf_bench.decide(o, 'restore') || '|' || inf_bench.commission(o));
  perform inf_bench.expect('INF-8 : écarter sans motif refusé', '22023', inf_bench.attempt('postgres', format('select inf_bench.decide(%L, ''reject'', null)', o)));
  own := inf_bench.owner_id('bruno@example.test'); m := inf_bench.draft(own);
  o := inf_bench.opened((inf_bench.begin_order(m, 'BRUNO')->>'order_id')::uuid); perform inf_bench.pay(o);
  perform inf_bench.expect('INF-8 : achat du partenaire lui-même, signalé', 'true', (select self_purchase::text from partner_sales where order_id = o));
  -- Échéance atteinte pour tout le partenaire : tout ce qui n'est pas bloqué est validé, l'auto-achat reste à examiner.
  perform inf_bench.age(x.order_id, 31) from partner_sales x where x.partner_id = p;
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A02 : à l''échéance, tout est validé sauf auto-achat et ventes en suspens', '0|true', (select count(*) from partner_sale_balances_v1('test', p) b join partner_sales s on s.id = b.sale_id where b.status = 'pending' and not s.self_purchase and b.hold is null)::text
     || '|' || (select (validated_at is null)::text from partner_sales where order_id = o));
end $$;

\echo '-- INF-9 : espace partenaire, invitation, isolation'
do $$
declare a uuid := inf_bench.partner_of('CAMILLE10'); b uuid := inf_bench.partner_of('BRUNO'); ua uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); ha text := repeat('a', 64); hb text := repeat('b', 64); s jsonb; txt text;
begin
  perform inf_bench.expect('INF-9 : invitation créée, une seule ouverte', 'created|created|1', concat_ws('|', create_partner_invitation_v1(inf_bench.actor(), a, repeat('c', 64), 7)->>'outcome',
    create_partner_invitation_v1(inf_bench.actor(), a, ha, 7)->>'outcome', inf_bench.q('select count(*) from partner_invitations where partner_id = %L and accepted_at is null and revoked_at is null', a::text)));
  perform inf_bench.expect('INF-9 : ancien lien expiré, lien inconnu', 'expired|unknown', concat_ws('|', read_partner_invitation_v1(repeat('c', 64))->>'outcome', read_partner_invitation_v1(repeat('0', 64))->>'outcome'));
  perform inf_bench.expect('INF-T16 : une autre adresse ne peut pas accepter l''invitation', 'wrong_account', accept_partner_invitation_v1(ha, ub, 'bruno@example.test')->>'outcome');
  perform inf_bench.expect('INF-9 : acceptée une seule fois', 'linked|linked|used', concat_ws('|', accept_partner_invitation_v1(ha, ua, 'Camille10@Example.test')->>'outcome',
    accept_partner_invitation_v1(ha, ua, 'camille10@example.test')->>'outcome', accept_partner_invitation_v1(ha, ub, 'camille10@example.test')->>'outcome'));
  perform create_partner_invitation_v1(inf_bench.actor(), b, hb, 7);
  update partner_invitations set created_at = now() - interval '8 days', expires_at = now() - interval '1 day' where token_hash = hb;
  perform inf_bench.expect('INF-9 : invitation expirée', 'expired', accept_partner_invitation_v1(hb, ub, 'bruno@example.test')->>'outcome');
  perform create_partner_invitation_v1(inf_bench.actor(), b, repeat('d', 64), 7);
  perform inf_bench.expect('INF-T16 : second partenaire lié', 'linked', accept_partner_invitation_v1(repeat('d', 64), ub, 'bruno@example.test')->>'outcome');
  s := inf_bench.space(ua);
  perform inf_bench.expect('INF-T16 : chacun ne voit que son code et ses ventes', 'CAMILLE10|BRUNO|0', concat_ws('|', s#>>'{terms,code}', inf_bench.space(ub)#>>'{terms,code}',
    (select count(*) from jsonb_array_elements(s->'sales') x join partner_sales ps on ps.reference = x->>'reference' where ps.partner_id <> a)));
  perform inf_bench.expect('INF-T16 : compte sans partenariat, compte absent', 'none|none', concat_ws('|', read_partner_space_v1('test', gen_random_uuid())->>'outcome', read_partner_space_v1('test', null)->>'outcome'));
  txt := s::text;
  perform inf_bench.expect('INF-T17 : aucun identifiant, adresse, hommage, commande ou paiement dans l''espace partenaire', '0',
    (select count(*)::text from commerce_orders o join owners w on w.id = o.owner_id join partner_sales ps on ps.order_id = o.id
      where position(o.id::text in txt) > 0 or position(o.memorial_id::text in txt) > 0 or position(o.owner_id::text in txt) > 0 or position(w.email in txt) > 0
         or position(o.payment_intent_id in txt) > 0 or position(ps.id::text in txt) > 0));
  perform inf_bench.expect('INF-T17 : champs d''une vente, liste fermée', 'commission_basis_points,commission_cents,due_cents,eligible_cents,hold,reference,regularisations,sold_on,status,validates_on,vat_free',
    (select string_agg(k, ',' order by k) from jsonb_object_keys(s#>'{sales,0}') k));
  perform inf_bench.expect('INF-T17 : le total facturé et la remise globale ne sont pas exposés', '0', (select count(*)::text from jsonb_object_keys(s->'totals') k where k in ('revenue_cents', 'discount_cents')));
  perform revoke_partner_access_v1(inf_bench.actor(), b);
  perform inf_bench.expect('INF-T16 : accès révoqué, effet immédiat', 'none', inf_bench.space(ub)->>'outcome');
end $$;

\echo '-- INF-10 : suspension sans perte de droits'
do $$
declare p uuid := inf_bench.partner_of('CAMILLE10'); m uuid := inf_bench.draft(); o uuid; paid uuid := inf_bench.sale('CAMILLE10'); before text; ev text;
begin
  o := inf_bench.opened((inf_bench.begin_order(m, 'CAMILLE10')->>'order_id')::uuid);
  perform keep_partner_code_v1('test', (select owner_id from memorials where id = m), m, 'CAMILLE10', 'code');
  select string_agg(id || access_level || coalesce(status::text, ''), ',' order by id) into before from memorials where id <> m;
  select md5(string_agg(e::text, ',' order by e.id)) into ev from memorial_access_events e;
  perform inf_bench.expect('INF-T21 : suspension', 'suspended', stop_partner_v1('test', inf_bench.actor(), p, 'suspended', 'Vérification en cours')->>'outcome');
  perform inf_bench.expect('INF-T21 : aucun droit Premium ni événement d''accès modifié par la suspension', 'true|true', concat_ws('|',
    (before = (select string_agg(id || access_level || coalesce(status::text, ''), ',' order by id) from memorials where id <> m))::text,
    (ev = (select md5(string_agg(e::text, ',' order by e.id)) from memorial_access_events e))::text));
  perform inf_bench.expect('INF-T04 : code suspendu, inutilisable pour une nouvelle opération', 'unavailable|partner_code_unavailable', concat_ws('|', inf_bench.code('CAMILLE10')->>'outcome', inf_bench.begin_order(inf_bench.draft(), 'CAMILLE10', 10115)->>'reason'));
  perform inf_bench.expect('INF-T21 : reprise de la commande engagée, même session, même remise', 'offer|1500|reuse|partner_code_unavailable', concat_ws('|',
    inf_bench.offer((select owner_id from memorials where id = m), m)->>'outcome', inf_bench.offer((select owner_id from memorials where id = m), m)->>'discount_basis_points',
    inf_bench.begin_order(m, 'CAMILLE10', 10115)->>'outcome', inf_bench.begin_order(inf_bench.draft(), 'CAMILLE10', 10115)->>'reason'));
  perform inf_bench.expect('INF-T21 : la commande déjà engagée est honorée, droit accordé et commission due', 'paid|granted|2529|pending|1', inf_bench.pay(o) || '|' || inf_bench.commission(o));
  perform inf_bench.expect('INF-T21 : une vente acquise peut encore être validée', '1/0|2529|validated|1', inf_bench.decide(paid, 'validate') || '|' || inf_bench.commission(paid));
  perform inf_bench.expect('INF-T21 : l''espace reste consultable, sans code actif', 'suspended|', concat_ws('|', inf_bench.space((select auth_user_id from partners where id = p))#>>'{partner,status}', coalesce(inf_bench.space((select auth_user_id from partners where id = p))#>>'{terms,code}', '')));
  perform inf_bench.expect('INF-T21 : réactivation, nouvelle version', 'active|valid', inf_bench.activate(p) || '|' || (inf_bench.code('CAMILLE10')->>'outcome'));
  o := inf_bench.sale('CAMILLE10');
  perform stop_partner_v1('test', inf_bench.actor(), p, 'closed', 'Fin du partenariat');
  perform inf_bench.expect('INF-T21 : fin du partenariat, vente conservée, plus de réactivation', '2529|pending|1|closed', inf_bench.commission(o) || '|' || inf_bench.activate(p));
end $$;

\echo '-- INF-11 : une erreur du programme n''atteint jamais le paiement'
do $$
declare m uuid := inf_bench.draft(); o uuid; r text;
begin
  o := inf_bench.opened((inf_bench.begin_order(m, 'BRUNO')->>'order_id')::uuid);
  -- Panne provoquée : le journal des commissions refuse toute écriture.
  alter table partner_commission_entries add constraint inf_bench_outage check (amount_cents = 0) not valid;
  r := inf_bench.pay(o);
  perform inf_bench.expect('INF-T20 : journal des commissions en panne, paiement et Premium intacts', 'paid|granted|complet|aucune|23514', r || '|' || (select access_level from memorials where id = m) || '|' || inf_bench.commission(o) || '|' || (select error_code from partner_sync_failures where order_id = o));
  alter table partner_commission_entries drop constraint inf_bench_outage;
  perform inf_bench.expect('INF-T19 : la reprise rattrape la commission, une seule fois', '1|0|843|pending|1|0', concat_ws('|', reconcile_partner_sales_v1('test')->>'recorded', reconcile_partner_sales_v1('test')->>'recorded', inf_bench.commission(o), inf_bench.q('select count(*) from partner_sync_failures')));
end $$;

\echo '-- INF-12 : reconstruction après restauration'
do $$
declare before text; after_ text; sales int; p uuid := inf_bench.partner_of('DORA'); paid int;
begin
  -- Avant : référence, commission nette et partenaire de chaque vente non écartée.
  select md5(string_agg(s.reference || b.commission_cents || s.partner_id || s.vat_basis_points || s.commission_basis_points, ',' order by s.reference)), count(*) into before, sales
    from partner_sales s join partner_sale_balances_v1('test', null) b on b.sale_id = s.id;
  paid := (inf_bench.totals(p)->>'paid_cents')::int;
  -- Perte simulée des commissions et des versements ; preuves commerciales et conditions conservées.
  set local session_replication_role = replica;
  delete from partner_payout_items; delete from partner_payouts; delete from partner_commission_entries; delete from partner_sales;
  set local session_replication_role = origin;
  perform inf_bench.expect('INF-T19 : toutes les ventes sont reconstruites depuis les preuves commerciales', sales || '|0', (select (r->>'examined') || '|' || (r->>'failed') from (select reconcile_partner_sales_v1('test', null, 500) r) x));
  select md5(string_agg(s.reference || b.commission_cents || s.partner_id || s.vat_basis_points || s.commission_basis_points, ',' order by s.reference)) into after_
    from partner_sales s join partner_sale_balances_v1('test', null) b on b.sale_id = s.id;
  perform inf_bench.expect('INF-T19 : mêmes références, conditions et commissions nettes', before, after_);
  perform inf_bench.expect('INF-T19 : seconde reconstruction sans effet', '0', reconcile_partner_sales_v1('test', null, 500)->>'recorded');
  -- Les versements ne se devinent pas : ils se ressaisissent depuis l'export ; le montant doit correspondre au dû.
  perform decide_partner_sales_v1('test', inf_bench.actor(), p, (select array_agg(id) from partner_sales where partner_id = p), 'validate', 'Reprise du banc');
  perform inf_bench.expect('INF-T19 : versements ressaisis, compte de nouveau soldé', 'recorded|false|' || paid || '|0', inf_bench.payout(gen_random_uuid(), p, (select array_agg(s.order_id) from partner_sales s join partner_sale_balances_v1('test', p) x on x.sale_id = s.id where x.payable), paid, 'REPRISE-001')
     || '|' || (inf_bench.totals(p)->>'paid_cents') || '|' || (inf_bench.totals(p)->>'balance_cents'));
  perform inf_bench.expect('INF-T19 : pagination de la reprise', 'true', ((reconcile_partner_sales_v1('test', null, 2)->>'next') is not null)::text);
end $$;

\echo '-- INF-13 : export et audit'
do $$
declare e jsonb := export_partner_accounting_v1('test', (now() - interval '1 day')::date, (now() + interval '1 day')::date);
begin
  perform inf_bench.expect('INF-13 : l''export contient chaque écriture et chaque versement', (select count(*) from partner_commission_entries) || '|' || (select count(*) from partner_payouts), jsonb_array_length(e->'entries') || '|' || jsonb_array_length(e->'payouts'));
  perform inf_bench.expect('INF-T17 : aucune adresse électronique dans l''export', '0', (select count(*)::text from regexp_matches(e::text, '@example', 'g')));
  perform inf_bench.expect('INF-13 : chaque décision est auditée, sans coordonnée', 'true|0', concat_ws('|', ((select count(*) from admin_audit_events where action like 'partner.%') > 20)::text, (select count(*) from admin_audit_events where action like 'partner.%' and context::text ~ '@')));
end $$;
\echo '-- INF-14 : arbitrages A01, A02 — franchise, validation à trente jours'
select inf_bench.settings(), inf_bench.vat(0, 'Banc : franchise en base'), inf_bench.partner('Fanny Test', 'FANNY'), inf_bench.verify(inf_bench.partner_of('FANNY')), inf_bench.activate(inf_bench.partner_of('FANNY'));
do $$
declare o uuid; a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; own uuid; r jsonb; p uuid := inf_bench.partner_of('FANNY'); sp jsonb;
begin
  o := inf_bench.sale('FANNY');
  perform inf_bench.expect('INF-A01 : franchise, 119,00 → 107,10 encaissés → base 107,10 → 21,42 €, reste 85,68 €', '10710|10710|2142|0|8568',
    (select concat_ws('|', s.collected_cents, x.net_excl_tax_cents, x.amount_cents, s.vat_basis_points, s.collected_cents - x.amount_cents)
       from partner_sales s join partner_commission_entries x on x.sale_id = s.id where s.order_id = o));
  perform inf_bench.expect('INF-A01 : la vente garde la confirmation fiscale qui la fonde', 'Banc : franchise en base',
    (select v.evidence from partner_sales s join partner_vat_regimes v on v.id = s.vat_regime_id where s.order_id = o));
  perform inf_bench.vat(2000, 'Banc : passage à la TVA');
  a := inf_bench.sale('FANNY');
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A01 : passage à la TVA sans développement ni effet rétroactif', '2142|pending|1 / 1785|pending|1', inf_bench.commission(o) || ' / ' || inf_bench.commission(a));
  perform inf_bench.expect('INF-A01 : une confirmation ne se modifie ni ne se supprime', '23514|23514', inf_bench.attempt('postgres', 'update public.partner_vat_regimes set rate_basis_points = 0') || '|' || inf_bench.attempt('postgres', 'delete from public.partner_vat_regimes'));
  perform inf_bench.vat(0, 'Banc : retour en franchise');

  perform inf_bench.expect('INF-A02 : échéance fixée à 30 jours de l''encaissement confirmé', 'true', (select (validates_at = sold_at + interval '30 days')::text from partner_sales where order_id = o));
  perform inf_bench.age(o, 29);
  perform reconcile_partner_sales_v1('test'); perform reconcile_partner_sales_v1('test', null, 200, 'due');
  perform inf_bench.expect('INF-A02 : au 29e jour, aucune validation prématurée', '2142|pending|1', inf_bench.commission(o));
  perform inf_bench.age(o, 1);
  r := reconcile_partner_sales_v1('test', null, 200, 'due');
  perform inf_bench.expect('INF-A02 : au 30e jour, validée et tracée, sans aucun versement', '1|1|2142|validated|1|delay||0', concat_ws('|', r->>'examined', r->>'validated', inf_bench.commission(o),
    (select validation_kind || '|' || coalesce(validated_by::text, '') from partner_sales where order_id = o), inf_bench.q('select count(*) from partner_payouts where partner_id = %L', p::text)));
  perform inf_bench.expect('INF-A02 : rejouée, elle ne fait rien', '0|0', concat_ws('|', reconcile_partner_sales_v1('test', null, 200, 'due')->>'examined', reconcile_partner_sales_v1('test')->>'validated'));

  -- Exclusions
  b := inf_bench.sale('FANNY'); perform inf_bench.dispute(b, 'A02a', 10710, 'needs_response');
  c := inf_bench.sale('FANNY'); perform inf_bench.refund(c, 'A02b', 1000, 'pending');
  d := inf_bench.sale('FANNY'); -- encaissement en trop, non remboursé : anomalie commerciale ouverte
  perform apply_checkout_session_v1('test', inf_bench.session(d, 'complete', 'paid', null, jsonb_build_object('id', 'cs_test_A02c', 'payment_intent_id', 'pi_A02c')), 'bench');
  own := inf_bench.owner_id('fanny@example.test');
  e := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(own), 'FANNY')->>'order_id')::uuid); perform inf_bench.pay(e);
  f := inf_bench.sale('FANNY'); perform inf_bench.decide(f, 'reject', 'Achat fictif');
  perform inf_bench.age(x, 60) from unnest(array[b, c, d, e, f]) x;
  r := reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A02 : contestation, remboursement en cours, anomalie, auto-achat, vente écartée : rien n''est validé', '0|dispute|refund|anomaly|cancelled',
    concat_ws('|', r->>'validated', (select string_agg(h.hold, '|' order by array_position(array[b, c, d], h.o)) from (select s.order_id as o, x.hold from partner_sale_balances_v1('test', p) x join partner_sales s on s.id = x.sale_id where x.hold is not null) h),
      split_part(inf_bench.commission(f), '|', 2)));
  perform inf_bench.expect('INF-A02 : les ventes bloquées ne sont pas relues à chaque passage planifié', '0', reconcile_partner_sales_v1('test', null, 200, 'due')->>'examined');
  perform inf_bench.expect('INF-A02 : une contestation ou un remboursement en cours ne se force pas, même avec un motif', '0/1|0/1', inf_bench.decide(b, 'validate') || '|' || inf_bench.decide(c, 'validate'));
  perform inf_bench.dispute(b, 'A02a', 10710, 'won'); perform inf_bench.refund(c, 'A02b', 1000, 'succeeded');
  -- 9710 encaissés nets x 20 % = 1942
  perform inf_bench.expect('INF-A02 : blocages levés, validation reprise d''elle-même, remboursement partiel déduit', '2|2142|validated|1|1942|validated|2', concat_ws('|', reconcile_partner_sales_v1('test', null, 200, 'due')->>'validated', inf_bench.commission(b), inf_bench.commission(c)));
  perform inf_bench.expect('INF-A02 : anomalie examinée, validation motivée et historisée', '1/0|2142|validated|1|manual|Encaissement en trop examiné', inf_bench.decide(d, 'validate', 'Encaissement en trop examiné') || '|' || inf_bench.commission(d) || '|' || inf_bench.q('select validation_kind || ''|'' || validation_reason from partner_sales where order_id = %L', d::text));
  perform inf_bench.expect('INF-A02 : sans motif, aucune intervention', '22023', inf_bench.attempt('postgres', format('select inf_bench.decide(%L, ''validate'', '' '')', e)));
  perform record_commerce_refund_v1('test', '{"object_id":"re_A02c","payment_intent_id":"pi_A02c","amount":10710,"currency":"eur","status":"succeeded"}', clock_timestamp());

  -- Interruption : la tâche s'arrête après une page, puis ne tourne plus pendant des semaines.
  perform inf_bench.age(inf_bench.sale('FANNY'), 75) from generate_series(1, 5);
  r := reconcile_partner_sales_v1('test', null, 2, 'due');
  perform inf_bench.expect('INF-A02 : une reprise interrompue garde ce qui est fait', '2|true', concat_ws('|', r->>'validated', ((r->>'next') is not null)::text));
  perform inf_bench.expect('INF-A02 : la suivante rattrape le reste, une seule fois', '3|0', concat_ws('|', reconcile_partner_sales_v1('test', null, 200, 'due')->>'validated', reconcile_partner_sales_v1('test', null, 200, 'due')->>'validated'));
  -- Changer le délai ne change pas l'échéance d'une vente déjà faite.
  a := inf_bench.sale('FANNY'); perform inf_bench.settings(0, 5000); perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A02 : un nouveau délai ne vaut que pour les ventes suivantes', '2142|pending|1', inf_bench.commission(a));
  perform inf_bench.settings();
  -- Ce que voit le partenaire
  update partners set auth_user_id = gen_random_uuid(), access_linked_at = now() where id = p;
  sp := inf_bench.space((select auth_user_id from partners where id = p));
  perform inf_bench.expect('INF-A02 : l''espace partenaire dit quand, et à quelles règles', 'true|30|5000|0', concat_ws('|',
    (select (x->>'validates_on')::date = ((select sold_at from partner_sales where order_id = a) at time zone 'Europe/Paris' + interval '30 days')::date from jsonb_array_elements(sp->'sales') x where x->>'reference' = (select reference from partner_sales where order_id = a))::text,
    sp#>>'{rules,validation_delay_days}', sp#>>'{rules,payout_threshold_cents}', sp#>>'{rules,vat_basis_points}'));
end $$;

\echo '-- INF-15 : arbitrages A03, A05 — seuil, solde négatif, renonciation'
select inf_bench.partner('Gaspard Test', 'GASPARD'), inf_bench.verify(inf_bench.partner_of('GASPARD')), inf_bench.activate(inf_bench.partner_of('GASPARD'));
do $$
declare p uuid := inf_bench.partner_of('GASPARD'); a uuid; b uuid; c uuid; d uuid; v jsonb; rq uuid := gen_random_uuid(); n int;
begin
  a := inf_bench.sale('GASPARD'); b := inf_bench.sale('GASPARD');
  perform inf_bench.age(x, 30) from unnest(array[a, b]) x; perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A03 : 42,84 € dus, sous 50 € : versement refusé, solde reporté sans perte', 'below_threshold|5000|4284', inf_bench.payout(gen_random_uuid(), p, array[a, b], 4284, 'GAS-0') || '|' || (inf_bench.totals(p)->>'balance_cents'));
  c := inf_bench.sale('GASPARD'); perform inf_bench.age(c, 30); perform reconcile_partner_sales_v1('test');
  perform inf_bench.refund(b, 'A03a', 7710);
  -- 2142 + (3000 x 20 % = 600) + 2142 = 4884
  perform inf_bench.expect('INF-A03 : seuil apprécié après régularisation, 48,84 €', 'below_threshold|5000', inf_bench.payout(gen_random_uuid(), p, array[a, b, c], 4884, 'GAS-0'));
  d := inf_bench.sale('GASPARD');
  perform inf_bench.expect('INF-A03 : une commission en attente ne compte pas dans le seuil', '4884|2142', (inf_bench.totals(p)->>'balance_cents') || '|' || (inf_bench.totals(p)->>'pending_cents'));
  perform inf_bench.age(d, 30); perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A03 : seuil atteint, 70,26 € enregistrés', 'recorded|false|0', inf_bench.payout(rq, p, array[a, b, c, d], 7026, 'GAS-1') || '|' || (inf_bench.totals(p)->>'balance_cents'));

  -- Solde négatif
  perform inf_bench.refund(a, 'A05a', 10710); perform inf_bench.refund(c, 'A05c', 10710);
  perform inf_bench.expect('INF-A05 : deux ventes remboursées après versement, solde négatif conservé', '-4284', inf_bench.totals(p)->>'balance_cents');
  b := inf_bench.sale('GASPARD'); perform inf_bench.age(b, 30); perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A05 : la commission suivante est déduite', '-2142', inf_bench.totals(p)->>'balance_cents');
  perform inf_bench.expect('INF-A05 : montant différent, ou sans motif : rien', 'amount_changed|2142|22023', inf_bench.settle(p, 'waiver', 2000) || '|' || inf_bench.attempt('postgres', format('select inf_bench.settle(%L, ''waiver'', 2142, '' '')', p)));
  select count(*) into n from partner_commission_entries where partner_id = p;
  perform inf_bench.expect('INF-A05 : renonciation motivée, puis plus aucune dette', 'settled|no_debt|0|2142', inf_bench.settle(p, 'waiver', 2142, 'Geste commercial exceptionnel') || '|' || inf_bench.settle(p, 'waiver', 2142) || '|' || (inf_bench.totals(p)->>'balance_cents') || '|' || (inf_bench.totals(p)->>'waived_cents'));
  perform inf_bench.expect('INF-A05 : rien n''est effacé, une écriture s''ajoute, le versement reste', (n + 1) || '|7026|1', (select count(*) from partner_commission_entries where partner_id = p) || '|' || (inf_bench.totals(p)->>'paid_cents') || '|' || (select count(*) from admin_audit_events where action = 'partner.debt_waiver' and target_id = p and context->>'reason' = 'Geste commercial exceptionnel'));
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A05 : un rapprochement ne rétablit pas la dette', '0', inf_bench.totals(p)->>'balance_cents');
  perform inf_bench.expect('INF-A05 : historique non modifiable', '23514|23514', inf_bench.attempt('postgres', 'update public.partner_debt_settlements set amount_cents = 1') || '|' || inf_bench.attempt('postgres', 'delete from public.partner_debt_settlements'));

  -- Somme rendue par le partenaire
  perform inf_bench.refund(d, 'A05d', 10710);
  perform inf_bench.expect('INF-A05 : remboursement par le partenaire constaté, avec sa référence', '-2142|settled|0|2142', (inf_bench.totals(p)->>'balance_cents') || '|' || inf_bench.settle(p, 'repayment', 2142, 'Virement reçu REMB-7') || '|' || (inf_bench.totals(p)->>'balance_cents') || '|' || (inf_bench.totals(p)->>'repaid_cents'));

  -- Fin de partenariat
  a := inf_bench.sale('GASPARD'); perform inf_bench.age(a, 30); perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-A03 : partenariat en cours, 21,42 € restent reportés', 'below_threshold|5000', inf_bench.payout(gen_random_uuid(), p, array[a, b], 2142, 'GAS-2'));
  perform stop_partner_v1('test', inf_bench.actor(), p, 'closed', 'Fin du partenariat');
  perform inf_bench.expect('INF-A03 : fin de partenariat, règlement final sous le seuil', 'recorded|false|0', inf_bench.payout(gen_random_uuid(), p, array[a, b], 2142, 'GAS-2') || '|' || (inf_bench.totals(p)->>'balance_cents'));
  perform inf_bench.refund(a, 'A05e', 10710);
  v := read_partners_admin_v1('test');
  perform inf_bench.expect('INF-A05 : après la fin, la dette reste identifiée et récupérable', 'closed|-2142|settled', (select (x->>'status') || '|' || (x#>>'{totals,balance_cents}') from jsonb_array_elements(v->'partners') x where x->>'id' = p::text) || '|' || inf_bench.settle(p, 'repayment', 2142, 'Virement reçu REMB-8'));
end $$;

\echo '-- INF-16 : renonciation devenue sans objet, jamais payée deux fois'
select inf_bench.partner('Hugo Test', 'HUGO'), inf_bench.verify(inf_bench.partner_of('HUGO')), inf_bench.activate(inf_bench.partner_of('HUGO')), inf_bench.settings(30, 0);
do $$
declare p uuid := inf_bench.partner_of('HUGO'); a uuid; b uuid; rq uuid := gen_random_uuid(); rq2 uuid := gen_random_uuid(); given int;
begin
  a := inf_bench.sale('HUGO'); perform inf_bench.decide(a, 'validate'); perform inf_bench.payout(rq, p, array[a], 2142, 'HUG-1');
  perform inf_bench.dispute(a, 'A16a', 10710, 'needs_response'); perform inf_bench.dispute(a, 'A16a', 10710, 'lost');
  perform inf_bench.settle(p, 'waiver', 2142);
  perform inf_bench.dispute(a, 'A16a', 10710, 'won');
  perform inf_bench.expect('INF-A05 : contestation gagnée après renonciation, rien n''est dû une seconde fois', '0|0|2142|paid', concat_ws('|', inf_bench.totals(p)->>'balance_cents', inf_bench.totals(p)->>'waived_cents', split_part(inf_bench.commission(a), '|', 1), split_part(inf_bench.commission(a), '|', 2)));
  perform inf_bench.refund(a, 'A16b', 10710); perform inf_bench.settle(p, 'waiver', 2142);
  perform cancel_partner_payout_v1('test', inf_bench.actor(), rq, 'Virement jamais parti');
  perform inf_bench.expect('INF-A05 : versement annulé après renonciation, aucune somme fictive due', '0|0|0', concat_ws('|', inf_bench.totals(p)->>'balance_cents', inf_bench.totals(p)->>'waived_cents', inf_bench.totals(p)->>'validated_cents'));
  -- Bilan de bout en bout : les versements en vigueur moins les sommes rendues = commissions nettes + renonciations.
  b := inf_bench.sale('HUGO'); perform inf_bench.decide(b, 'validate'); perform inf_bench.payout(rq2, p, array[b], 2142, 'HUG-2');
  perform inf_bench.refund(b, 'A16c', 5355);
  perform inf_bench.settle(p, 'waiver', 1071);
  perform inf_bench.refund(b, 'A16d', 5355);
  a := inf_bench.sale('HUGO'); perform inf_bench.decide(a, 'validate');
  perform inf_bench.expect('INF-A05 : renonciation partielle, puis reste déduit du versement suivant', 'recorded|false|0', inf_bench.payout(gen_random_uuid(), p, array[a], 1071, 'HUG-3') || '|' || (inf_bench.totals(p)->>'balance_cents'));
  select sum(b2.commission_cents) into given from partner_sale_balances_v1('test', p) b2;
  perform inf_bench.expect('INF-A05 : versé = commissions nettes + renonciation, au centime', (given + 1071)::text, inf_bench.totals(p)->>'paid_cents');
  perform inf_bench.settings();
end $$;
-- Vérité comptable de tout le banc : aucun versement en vigueur ne diffère de ses écritures.
do $$ begin
  perform inf_bench.expect('INF-A03 : chaque versement en vigueur égale la somme de ses écritures', '0', (select count(*)::text from partner_payouts z where z.cancelled_at is null
    and z.amount_cents <> (select coalesce(sum(e.amount_cents), 0) from partner_payout_items i join partner_commission_entries e on e.id = i.entry_id where i.payout_id = z.id and i.released_at is null)));
end $$;

\echo '-- INF-17 : arbitrages A04, A06 — professionnels, quatre-vingt-dix jours'
do $$
declare p uuid; m uuid := inf_bench.draft(); ow uuid; j text; today date := (now() at time zone 'Europe/Paris')::date;
begin
  j := '{"display_name":"Ines","contact_email":"ines@example.test","code":"INES","discount_basis_points":1000,"commission_basis_points":2000,"established_in_france":true%s}';
  perform inf_bench.expect('INF-A04 : SIRET mal formé refusé', 'siret_invalid', save_partner_v1('test', inf_bench.actor(), null, format(j, ',"business_id":"12345"')::jsonb)->>'reason');
  p := (save_partner_v1('test', inf_bench.actor(), null, format(j, '')::jsonb)->>'partner_id')::uuid;
  perform inf_bench.expect('INF-A04 : identification incomplète, vérification impossible', 'business_incomplete|business_unverified', inf_bench.verify(p) || '|' || inf_bench.activate(p));
  perform save_partner_v1('test', inf_bench.actor(), p, format(j, ',"legal_name":"Ines EI","business_id":"73282932000074","billing_address":"Paris"')::jsonb);
  perform inf_bench.expect('INF-A04 : complète mais non vérifiée, activation refusée ; vérifiée à la main, activée', 'business_unverified|verified|active', concat_ws('|', inf_bench.activate(p), inf_bench.verify(p), inf_bench.activate(p)));
  perform inf_bench.expect('INF-A04 : une note modifiée garde la vérification, un SIRET modifié la retire', 'false|true|business_unverified', concat_ws('|',
    save_partner_v1('test', inf_bench.actor(), p, format(j, ',"legal_name":"Ines EI","business_id":"73282932000074","billing_address":"Paris","internal_note":"RAS"')::jsonb)->>'verification_lost',
    save_partner_v1('test', inf_bench.actor(), p, format(j, ',"legal_name":"Ines EI","business_id":"73282932000082","billing_address":"Paris"')::jsonb)->>'verification_lost', inf_bench.activate(p)));
  perform inf_bench.expect('INF-A04 : aucune colonne bancaire ni pièce', '0', (select count(*)::text from information_schema.columns where table_schema = 'public' and table_name ~ '^partner' and column_name ~* '(^|_)(iban|bic|bank|document|file|birth)'));

  select owner_id into ow from memorials where id = m;
  perform keep_partner_code_v1('test', ow, m, 'INES', 'link', today + 40);
  perform inf_bench.expect('INF-A06 : rattacher un lien ne prolonge pas ses 90 jours', (today + 40)::text, (select ((expires_at - interval '1 second') at time zone 'Europe/Paris')::date::text from partner_referrals where memorial_id = m));
  perform keep_partner_code_v1('test', ow, m, 'INES', 'link', today + 400);
  perform inf_bench.expect('INF-A06 : ni un délai fabriqué', 'true', (select (expires_at <= now() + interval '90 days 1 minute')::text from partner_referrals where memorial_id = m));
  perform inf_bench.expect('INF-A06 : lien échu, rien n''est retenu', 'unavailable', keep_partner_code_v1('test', ow, m, 'INES', 'link', today - 1)->>'outcome');
  perform keep_partner_code_v1('test', ow, m, 'INES', 'code');
  perform inf_bench.expect('INF-A06 : un code confirmé est gardé 90 jours, association retrouvée à la reprise', '90|offer|INES', concat_ws('|',
    (select extract(day from expires_at - confirmed_at) from partner_referrals where memorial_id = m), inf_bench.offer(ow, m)->>'outcome', inf_bench.offer(ow, m)->>'code'));
  update partner_referrals set confirmed_at = now() - interval '90 days', expires_at = now() where memorial_id = m;
  perform inf_bench.expect('INF-A06 : au 90e jour révolu, le code n''est plus proposé', 'none', inf_bench.offer(ow, m)->>'outcome');
  perform keep_partner_code_v1('test', ow, m, 'INES', 'code');
  perform stop_partner_v1('test', inf_bench.actor(), p, 'suspended', 'Contrôle');
  perform inf_bench.expect('INF-A06 : code désactivé, conservation en cours mais aucune nouvelle remise', 'expired|partner_code_unavailable', concat_ws('|', inf_bench.offer(ow, m)->>'outcome', inf_bench.begin_order(m, 'INES', 10710)->>'reason'));
end $$;

\echo '-- INF-18 : restauration, jamais deux versements'
select inf_bench.partner('Jade Test', 'JADE'), inf_bench.verify(inf_bench.partner_of('JADE')), inf_bench.activate(inf_bench.partner_of('JADE'));
do $$
declare p uuid := inf_bench.partner_of('JADE'); a uuid; b uuid; c uuid; before text;
begin
  a := inf_bench.sale('JADE'); b := inf_bench.sale('JADE'); c := inf_bench.sale('JADE');
  perform inf_bench.age(x, 35) from unnest(array[a, b, c]) x; perform reconcile_partner_sales_v1('test');
  perform inf_bench.payout(gen_random_uuid(), p, array[a, b, c], 6426, 'JAD-1');
  perform inf_bench.refund(a, 'A18a', 10710);
  before := inf_bench.totals(p)::text;
  -- Restauration à un point antérieur : ventes, commissions et versement perdus. Preuves commerciales conservées.
  set local session_replication_role = replica;
  delete from partner_payout_items i using partner_payouts z where z.id = i.payout_id and z.partner_id = p;
  delete from partner_payouts where partner_id = p; delete from partner_commission_entries where partner_id = p; delete from partner_sales where partner_id = p;
  set local session_replication_role = origin;
  -- Chef 11 : un nouvel identifiant d'incident est affecté, hors base.
  perform set_config('inf_bench.incident', 'reprise-2', true);
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.age(x, 35) from unnest(array[a, b, c]) x; perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-R : la base croit devoir 42,84 € déjà versés', '4284|0', concat_ws('|', inf_bench.totals(p)->>'balance_cents', inf_bench.totals(p)->>'paid_cents'));
  perform inf_bench.settings(30, 0);
  perform inf_bench.expect('INF-R : nouvelle reprise, tout versement est suspendu', 'false|payouts_suspended', (read_partner_settings_v1('test', inf_bench.recovery())->>'payouts_open') || '|' || inf_bench.payout(gen_random_uuid(), p, array[b, c], 4284, 'JAD-2'));
  perform inf_bench.expect('INF-R : sans identifiant de reprise, versement suspendu aussi', 'payouts_suspended', record_partner_payout_v1('test', inf_bench.actor(), gen_random_uuid(), p, array[inf_bench.sale_id(b)], 2142, '2026-12-31', 'JAD-3')->>'reason');
  perform inf_bench.settings();
  perform inf_bench.expect('INF-R : ressaisie d''un montant impossible refusée, avec le maximum, sans rien écrire', 'amount_changed|6426|4284', inf_bench.payout(gen_random_uuid(), p, array[a, b, c], 9999, 'JAD-1', true) || '|' || (inf_bench.totals(p)->>'balance_cents'));
  perform inf_bench.expect('INF-R : virement ressaisi depuis le relevé, pendant la suspension', 'recorded|false', inf_bench.payout(gen_random_uuid(), p, array[a, b, c], 6426, 'JAD-1', true));
  perform inf_bench.expect('INF-R : compte identique à celui d''avant la restauration, remboursement ultérieur compris', before, inf_bench.totals(p)::text);
  perform inf_bench.expect('INF-R : même virement ressaisi deux fois refusé', 'reference_already_recorded', inf_bench.payout(gen_random_uuid(), p, array[a, b, c], 6426, 'jad-1', true));
  perform inf_bench.expect('INF-R : rapprochement attesté, versements rouverts, rien à payer une seconde fois', 'opened|unchanged|true|selection_changed', concat_ws('|',
    open_partner_payouts_v1('test', inf_bench.actor(), inf_bench.recovery(), 'Relevé bancaire contrôlé')->>'outcome', open_partner_payouts_v1('test', inf_bench.actor(), inf_bench.recovery(), 'Encore')->>'outcome',
    inf_bench.q('select read_partner_settings_v1(''test'', inf_bench.recovery())->>''payouts_open'''), inf_bench.payout(gen_random_uuid(), p, array[b, c], 4284, 'JAD-2')));
  perform inf_bench.expect('INF-R : attestation refusée si une vente reste à recalculer', 'sales_to_reconcile', (select public.open_partner_payouts_v1('test', inf_bench.actor(), md5('autre'), 'Contrôle')->>'reason' from (select inf_bench.q('insert into partner_sync_failures (order_id, error_code) values (%L, ''XX000'') returning 1::text', a::text)) x(y) where y is not null));
  delete from partner_sync_failures where order_id = a;
  perform inf_bench.expect('INF-R : aucun droit Premium touché', 'granted|complet', (select o.grant_state || '|' || m.access_level from commerce_orders o join memorials m on m.id = o.memorial_id where o.id = b));
end $$;

\echo '-- INF-19 : un code ne change QUE le prix (contrat Premium, chanson, identité de l''hommage)'
select inf_bench.partner('Kim Test', 'KIM'), inf_bench.verify(inf_bench.partner_of('KIM')), inf_bench.activate(inf_bench.partner_of('KIM'));
-- Tout l'hommage et son droit, sauf ce qui est propre à chaque hommage ; les dates deviennent des durées.
create function inf_bench.contract(p_memorial uuid) returns jsonb language plpgsql volatile as $$
begin
  return (select (select jsonb_object_agg(k, case when v ~ '^\d{4}-\d{2}-\d{2}T' then to_jsonb(date_trunc('day', v::timestamptz - m.created_at + interval '1 minute')) else to_jsonb(v) end)
        from jsonb_each_text(to_jsonb(m) - array['id', 'owner_id', 'entitlement_id', 'slug']) x(k, v))
      || jsonb_build_object('droit', (select to_jsonb(e) - array['id', 'owner_id', 'external_order_id', 'created_at', 'updated_at', 'redeemed_at', 'activation_key_hash', 'consumption_operation_id', 'consumption_operation', 'consumption_result'] from entitlements e where e.id = m.entitlement_id),
        'journal', (select jsonb_agg(jsonb_build_object('event', a.event, 'from', a.from_level, 'to', a.to_level, 'source', a.source, 'window', a.window_length) order by a.created_at, a.id) from memorial_access_events a where a.memorial_id = m.id))
    from memorials m where m.id = p_memorial);
end $$;
create function inf_bench.song(p_memorial uuid, p_hash text) returns text language plpgsql volatile as $$
declare r jsonb; v_owner uuid := (select owner_id from memorials where id = p_memorial);
begin
  r := begin_memorial_music_v1(p_memorial, v_owner, p_hash, 2900000, 180000, 'Sa chanson');
  return (r->>'outcome') || '|' || complete_memorial_music_v1((r->>'id')::uuid, p_memorial, v_owner, (select auth_user_id from owners where id = v_owner), 'v1', 'fr')::text
    || '|' || (read_memorial_music_v1(p_memorial, v_owner)->>'suspended');
end $$;
do $$
declare plain uuid; coded uuid; a uuid; b uuid; was jsonb; published boolean; label text;
  kept text[] := array['owner_id', 'slug', 'status', 'first_published_at', 'created_at', 'memorial_type', 'skin_id', 'skin_variant', 'artistic_universe', 'editorial_context', 'language', 'enabled_sections'];
begin
  foreach published in array array[false, true] loop
    label := case when published then ' (hommage déjà publié)' else ' (brouillon)' end;
    plain := inf_bench.draft(); coded := inf_bench.draft();
    if published then
      set local session_replication_role = replica;
      update memorials set status = 'published', slug = 'banc-' || replace(id::text, '-', ''), first_published_at = created_at where id in (plain, coded);
      set local session_replication_role = origin;
    end if;
    was := (select to_jsonb(m) from memorials m where m.id = coded);
    a := inf_bench.opened((inf_bench.begin_order(plain, null)->>'order_id')::uuid);
    b := inf_bench.opened((inf_bench.begin_order(coded, 'KIM')->>'order_id')::uuid);
    perform inf_bench.expect('INF-T20 : 119,00 € sans code, 107,10 € avec le code' || label, 'paid|granted|paid|granted|11900|10710', concat_ws('|', inf_bench.pay(a), inf_bench.pay(b),
      inf_bench.q('select (select amount_collected from commerce_orders where id = %L) || ''|'' || (select amount_collected from commerce_orders where id = %L)', a::text, b::text)));
    perform inf_bench.expect('INF-T20 : hommage, droit, durées et journal d''accès identiques avec ou sans code' || label, inf_bench.contract(plain)::text, inf_bench.contract(coded)::text);
    perform inf_bench.expect('INF-T20 : dix ans dans les deux cas' || label, case when published then 'complet:10 ans,complet:10 ans' else 'complet:à la publication,complet:à la publication' end,
      (select string_agg(access_level || ':' || case when complete_until = complete_started_at + interval '10 years' then '10 ans' when complete_pending_publication then 'à la publication' else '?' end, ',') from memorials where id in (plain, coded)));
    perform inf_bench.expect('INF-T20 : identité, adresse, univers, langue et publication conservés par la conversion' || label,
      (select string_agg(k || '=' || coalesce(was->>k, ''), ',') from unnest(kept) k), (select string_agg(k || '=' || coalesce(to_jsonb(m)->>k, ''), ',') from memorials m, unnest(kept) k where m.id = coded));
  end loop;
  perform inf_bench.expect('INF-T20 : la chanson s''importe de la même façon dans les deux cas', 'reserved|true|false|reserved|true|false', inf_bench.song(plain, repeat('a', 64)) || '|' || inf_bench.song(coded, repeat('b', 64)));
  perform inf_bench.expect('INF-T20 : aucune fonction du programme n''écrit un hommage, un droit, un accès ou une chanson', '0', (select count(*)::text from pg_proc p
    where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3')
      and p.prosrc ~* '(insert\s+into|update|delete\s+from)\s+(public\.)?(memorials|entitlements|memorial_access_events|memorial_drafts|memorial_published_snapshots|memorial_music\w*|heritage_hh1\.\w+)\M'));
end $$;

\echo '-- INF-20 : commande postérieure à la sauvegarde — la commission ne revient que si la COMMANDE revient'
do $$
declare p uuid := inf_bench.partner_of('KIM'); a uuid; b uuid; proof jsonb; r jsonb; n int; kept jsonb;
begin
  a := inf_bench.sale('KIM');
  b := inf_bench.opened((inf_bench.begin_order(inf_bench.draft(), 'KIM')->>'order_id')::uuid);
  proof := inf_bench.session(b, 'complete', 'paid');
  kept := (select to_jsonb(o) from commerce_orders o where o.id = b);
  n := (select count(*) from partner_sales where partner_id = p);
  -- Restauration : la vente « a » est dans la sauvegarde, la commande « b » n'y est pas.
  set local session_replication_role = replica;
  delete from partner_commission_entries where sale_id = inf_bench.sale_id(a); delete from partner_sales where order_id = a; delete from commerce_orders where id = b;
  set local session_replication_role = origin;
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-R : commande présente dans la sauvegarde, commission recalculée seule', '2142|pending|1', inf_bench.commission(a));
  r := apply_checkout_session_v1('test', proof, 'restauration');
  perform reconcile_partner_sales_v1('test');
  perform inf_bench.expect('INF-R : commande absente, paiement orphelin signalé, aucune commission inventée', 'unknown_order|1|' || n, (r->>'outcome') || '|'
    || (select count(*) from commerce_incidents i where i.incident_type = 'orphan_session' and i.state = 'open' and i.created_at >= now()) || '|' || (select count(*) from partner_sales where partner_id = p));
  -- Si la reprise commerciale rend la commande telle qu'elle était, tout le reste suit seul.
  set local session_replication_role = replica;
  insert into commerce_orders select (jsonb_populate_record(null::commerce_orders, kept)).*;
  set local session_replication_role = origin;
  perform inf_bench.expect('INF-R : commande rendue, paiement relu chez Stripe, commission revenue seule', 'paid|granted|2142|pending|1', inf_bench.pay(b) || '|' || inf_bench.commission(b));
end $$;
\echo 'INFLUENCE-01 SQL CONTRACT PASSED'
