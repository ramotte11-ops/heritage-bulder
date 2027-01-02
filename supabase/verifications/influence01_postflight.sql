-- INFLUENCE-01 — POSTFLIGHT, juste après la migration 20270103100000 (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes et empreintes seulement.
-- Le bloc « programme vide » ne vaut qu'avant la création du premier partenaire.
select 'définitions' as bloc, 'tables du programme' as controle, '13' as attendu, v as constate, case when v = '13' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner')::text as v) t
union all
select 'définitions' as bloc, 'fonctions du programme : nombre et empreinte' as controle, '47 995b7662e2024f375e60402e523b9d73' as attendu, v as constate, case when v = '47 995b7662e2024f375e60402e523b9d73' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) || ' ' || md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C")) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3'))::text as v) t
union all
select 'définitions' as bloc, 'déclencheurs de raccordement actifs' as controle, '3' as attendu, v as constate, case when v = '3' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_trigger where not tgisinternal and tgname in ('commerce_orders_partner_discount', 'commerce_orders_partner_sync', 'commerce_financial_objects_partner_sync') and tgenabled = 'O')::text as v) t
union all
select 'existant' as bloc, 'moteur commercial, Premium et journal inchangés' as controle, '116 6c61f1860f78add6832a47a0ce4342e8' as attendu, v as constate, case when v = '116 6c61f1860f78add6832a47a0ce4342e8' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) || ' ' || md5(string_agg(n.nspname || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc), ',' order by n.nspname, p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C"))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prokind = 'f' and p.proname !~ 'partner' and p.proname <> 'begin_checkout_order_v3'
      and (n.nspname = 'heritage_hh1' or (n.nspname = 'public' and p.proname ~ '(commerce|checkout|premium|entitlement|activation_key|upgrade_memorial|memorial_complete|stripe|gift)')))::text as v) t
union all
select 'droits' as bloc, 'fonctions ouvertes à un visiteur ou à un compte' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3') and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')))::text as v) t
union all
select 'droits' as bloc, 'fonctions ouvertes au serveur' as controle, '29' as attendu, v as constate, case when v = '29' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3') and has_function_privilege('service_role', p.oid, 'EXECUTE'))::text as v) t
union all
select 'droits' as bloc, 'tables lisibles ou modifiables par un rôle client ou serveur' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_class c, unnest(array['anon', 'authenticated', 'service_role']) r where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner' and has_table_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))::text as v) t
union all
select 'sécurité' as bloc, 'tables sous RLS, sans aucune politique' as controle, '13 | 0' as attendu, v as constate, case when v = '13 | 0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) filter (where c.relrowsecurity) || ' | ' || (select count(*) from pg_policies where schemaname = 'public' and tablename ~ '^partner') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner')::text as v) t
union all
select 'réglages' as bloc, 'remise | commission | délai | seuil | régime préparé | conservation' as controle, '1000 | 2000 | 30 | 5000 | 0 | 90' as attendu, v as constate, case when v = '1000 | 2000 | 30 | 5000 | 0 | 90' then 'OK' else 'ECHEC' end as verdict
  from (select (select default_discount_basis_points || ' | ' || default_commission_basis_points || ' | ' || validation_delay_days || ' | ' || payout_threshold_cents || ' | ' || planned_vat_basis_points || ' | ' || referral_days from public.partner_settings)::text as v) t
union all
select 'programme vide' as bloc, 'partenaires | ventes | versements' as controle, '0 | 0 | 0' as attendu, v as constate, case when v = '0 | 0 | 0' then 'OK' else 'ECHEC' end as verdict
  from (select (select (select count(*) from public.partners) || ' | ' || (select count(*) from public.partner_sales) || ' | ' || (select count(*) from public.partner_payouts))::text as v) t
union all
select 'programme vide' as bloc, 'confirmations fiscales | réouvertures de versements (verrous fermés)' as controle, '0 | 0' as attendu, v as constate, case when v = '0 | 0' then 'OK' else 'ECHEC' end as verdict
  from (select (select (select count(*) from public.partner_vat_regimes) || ' | ' || (select count(*) from public.partner_payout_clearances))::text as v) t;
