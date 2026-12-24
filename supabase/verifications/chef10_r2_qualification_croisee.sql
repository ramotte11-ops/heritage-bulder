-- =====================================================================
-- HERITAGE HOMMAGE — R-2 qualification croisée Stripe TEST / clés HH1
-- LECTURE SEULE — projet B uniquement (nudqzbdfnjzlnyffllgs). STOP absolu
-- projet A.
-- =====================================================================
--
-- Ne modifie RIEN. Aucune donnée familiale : identifiants techniques, états,
-- dates et comptages seulement (jamais une empreinte de clé). Une seule
-- requête, à exécuter AVANT la recette (état des portes, bloc B), puis après
-- chaque scénario. Complète chef14_s2_qualification.sql, qui ne compare pas
-- les circuits entre eux (activation, conversion par clé, paiement).
-- Bloc A : verdicts OK/ECHEC. Blocs B et C : relevés.
-- Déroulé : docs/r2-qualification-stripe-hh1.md.
-- =====================================================================

with c(bloc, controle, attendu, constate) as (
  select 'A. unicité', 'A1 hommages ayant plus d''une attribution (access.upgraded)', '0',
         (select count(*)::text from (select memorial_id from public.memorial_access_events
           where event = 'access.upgraded' group by memorial_id having count(*) > 1) d)
  union all
  select 'A. unicité', 'A2 hommages créés Premium par un droit ET attribués une seconde fois', '0',
         (select count(*)::text from public.memorials m join public.entitlements e on e.id = m.entitlement_id
           where e.access_level = 'complet' and exists (select 1 from public.memorial_access_events ev
             where ev.memorial_id = m.id and ev.event = 'access.upgraded'))
  union all
  select 'A. unicité', 'A3 droits ayant servi à la fois à créer et à convertir un hommage', '0',
         (select count(*)::text from heritage_hh1.consumptions k join public.memorials m on m.entitlement_id = k.entitlement_id)
  union all
  select 'A. unicité', 'A4 hommages ayant plus d''une commande attribuée', '0',
         (select count(*)::text from (select memorial_id from public.commerce_orders
           where grant_state = 'granted' group by memorial_id having count(*) > 1) d)
  union all
  select 'A. cohérence', 'A5 commandes attribuées sans événement Stripe correspondant sur le même hommage', '0',
         (select count(*)::text from public.commerce_orders o where o.grant_state = 'granted'
           and not exists (select 1 from public.memorial_access_events ev where ev.event = 'access.upgraded'
             and ev.source = 'direct_payment' and ev.external_reference = 'stripe:' || o.checkout_session_id
             and ev.memorial_id = o.memorial_id))
  union all
  select 'A. cohérence', 'A6 attributions Stripe sans commande attribuée correspondante', '0',
         (select count(*)::text from public.memorial_access_events ev where ev.event = 'access.upgraded'
           and ev.source = 'direct_payment' and ev.external_reference like 'stripe:%'
           and not exists (select 1 from public.commerce_orders o where o.grant_state = 'granted'
             and 'stripe:' || o.checkout_session_id = ev.external_reference and o.memorial_id = ev.memorial_id))
  union all
  select 'A. cohérence', 'A7 clés converties sans événement correspondant sur le même hommage', '0',
         (select count(*)::text from heritage_hh1.consumptions k where k.outcome = 'converted'
           and not exists (select 1 from public.memorial_access_events ev where ev.event = 'access.upgraded'
             and ev.source = 'activation_key' and ev.external_reference = 'key:' || k.entitlement_id
             and ev.memorial_id = k.memorial_id))
  union all
  select 'A. cohérence', 'A8 clés consommées dont le droit n''est pas redeemed', '0',
         (select count(*)::text from heritage_hh1.consumptions k join public.entitlements e on e.id = k.entitlement_id
           where e.status <> 'redeemed')
  union all
  select 'A. cohérence', 'A9 paiements en doublon refusés sans incident', '0',
         (select count(*)::text from public.commerce_orders o where o.grant_state = 'refused_duplicate'
           and not exists (select 1 from public.commerce_incidents i
             where i.order_id = o.id and i.incident_type = 'duplicate_payment'))
  union all
  select 'A. cohérence', 'A10 hommages Premium sans aucune origine (ni droit, ni attribution)', '0',
         (select count(*)::text from public.memorials m where m.access_level = 'complet' and m.entitlement_id is null
           and m.permanently_deleted_at is null and not exists (select 1 from public.memorial_access_events ev
             where ev.memorial_id = m.id and ev.event = 'access.upgraded'))
  union all
  select 'B. portes', 'environnement commerce de la base', 'information',
         coalesce((select environment from public.commerce_settings), 'non configuré')
  union all
  select 'B. portes', 'tarif actif', 'information',
         coalesce((select string_agg(v.environment || ' ' || v.amount_cents || ' centimes', ', ' order by v.environment)
           from public.commerce_price_versions v where v.state = 'active'), 'aucun')
  union all
  select 'B. portes', 'porte HH1 / droits gérés', 'information',
         (select case when enabled then 'OUVERTE' else 'fermée' end from heritage_hh1.gate)
           || ' / ' || (select count(*)::text from heritage_hh1.rights)
  union all
  select 'B. portes', 'droits disponibles : avec clé / sans clé', 'information',
         (select count(*) filter (where activation_key_hash is not null) || ' / ' ||
                 count(*) filter (where activation_key_hash is null) from public.entitlements where status = 'available')
  union all
  select 'B. portes', 'incidents commerce ouverts', 'information',
         coalesce((select string_agg(incident_type || ' x' || n, ', ' order by incident_type) from
           (select incident_type, count(*) as n from public.commerce_incidents
             where state in ('open', 'awaiting_po') group by incident_type) i), 'aucun')
  union all
  select 'C. relevé', 'commande ' || o.id::text, 'information',
         'hommage ' || o.memorial_id::text || ' | ' || o.payment_state || ' / ' || o.grant_state || ' / ' || o.financial_state
           || ' | ' || coalesce(o.checkout_session_id, '-')
    from (select * from public.commerce_orders order by create_started_at desc limit 10) o
  union all
  select 'C. relevé', 'clé ' || e.id::text, 'information',
         e.status || ' | ' || case when k.entitlement_id is not null
             then 'conversion ' || k.outcome || case when k.managed then ' (gérée HH1)' else '' end
           when m.id is not null then 'activation' else 'non consommée' end
           || ' | hommage ' || coalesce(k.memorial_id, m.id)::text || ' | le '
           || to_char(coalesce(k.consumed_at, e.redeemed_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
           || ' | journal ' || case when coalesce(e.consumption_operation_id::text, k.journal_operation::text) is null
             then 'non' else 'oui' end
    from (select * from public.entitlements where redeemed_at is not null order by redeemed_at desc limit 10) e
    left join heritage_hh1.consumptions k on k.entitlement_id = e.id
    left join public.memorials m on m.entitlement_id = e.id
  union all
  select 'C. relevé', 'attribution ' || ev.source || ' ' || ev.external_reference, 'information',
         'hommage ' || ev.memorial_id::text || ' | le ' || to_char(ev.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    from (select * from public.memorial_access_events where event = 'access.upgraded' order by created_at desc limit 10) ev
)
select bloc, controle, attendu, coalesce(constate, '-') as constate,
       case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
  from c
 order by bloc, controle;
