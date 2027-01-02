-- INFLUENCE-01 — PRÉFLIGHT, avant la migration 20270103090000 (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes et empreintes seulement.
-- Empreintes : md5 des corps (pg_proc.prosrc) du dépôt à 108 migrations.
select 'définitions' as bloc, 'aucune table partenaire' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner')::text as v) t
union all
select 'définitions' as bloc, 'aucune fonction partenaire' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3'))::text as v) t
union all
select 'définitions' as bloc, 'aucun déclencheur partenaire sur le commerce' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_trigger where not tgisinternal and tgname in ('commerce_orders_partner_discount', 'commerce_orders_partner_sync', 'commerce_financial_objects_partner_sync') and tgenabled = 'O')::text as v) t
union all
select 'existant' as bloc, 'moteur commercial, Premium et journal : nombre et empreinte des fonctions' as controle, '116 6c61f1860f78add6832a47a0ce4342e8' as attendu, v as constate, case when v = '116 6c61f1860f78add6832a47a0ce4342e8' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) || ' ' || md5(string_agg(n.nspname || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc), ',' order by n.nspname, p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C"))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prokind = 'f' and p.proname !~ 'partner' and p.proname <> 'begin_checkout_order_v3'
      and (n.nspname = 'heritage_hh1' or (n.nspname = 'public' and p.proname ~ '(commerce|checkout|premium|entitlement|activation_key|upgrade_memorial|memorial_complete|stripe|gift)')))::text as v) t
union all
select 'existant' as bloc, 'tables commerciales attendues' as controle, '6' as attendu, v as constate, case when v = '6' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['commerce_orders', 'commerce_settings', 'commerce_authorized_promotions', 'commerce_financial_objects', 'commerce_payments', 'commerce_ledger_entries']) t where to_regclass('public.' || t) is not null)::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t;
