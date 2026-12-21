-- =====================================================================
-- HERITAGE HOMMAGE — S2 journal Premium — QUALIFICATION (LECTURE SEULE)
-- =====================================================================
--
-- Projet B uniquement (nudqzbdfnjzlnyffllgs). STOP absolu projet A.
-- Ne modifie RIEN. Aucune donnée familiale : identifiants techniques, états,
-- dates et comptages seulement. À exécuter après chaque essai de recette
-- (activation par clé, paiement Stripe test, retour arrière) ; le tableau est
-- comparé par l'agent aux entrées du journal lues par
-- `journal-operator.mjs inspect` (dates exactes à la microseconde).
-- Bloc A : verdicts OK/ECHEC (aucune double attribution). Bloc B : relevés.
-- =====================================================================

with c(bloc, controle, attendu, constate) as (
  select 'A. unicité', 'hommages ayant plus d''une attribution Premium (access.upgraded)', '0',
         (select count(*)::text from (select memorial_id from public.memorial_access_events
           where event = 'access.upgraded' group by memorial_id having count(*) > 1) d)
  union all
  select 'A. unicité', 'clés consommées rattachées à plus d''un hommage (consommations HH1)', '0',
         (select count(*)::text from (select entitlement_id from heritage_hh1.consumptions
           group by entitlement_id having count(distinct memorial_id) > 1) d)
  union all
  select 'A. unicité', 'opérations de consommation par le journal réutilisées', '0',
         (select (count(consumption_operation_id) - count(distinct consumption_operation_id))::text from public.entitlements)
  union all
  select 'A. cohérence', 'clés consommées par le journal sans statut redeemed', '0',
         (select count(*)::text from public.entitlements where consumption_operation_id is not null and status <> 'redeemed')
  union all
  select 'A. cohérence', 'hommages supprimés définitivement redevenus complets après suppression', '0',
         (select count(*)::text from public.memorials where permanently_deleted_at is not null
            and complete_started_at is not null and complete_started_at > permanently_deleted_at)
  union all
  select 'B. relevé', 'clé ' || e.id::text, 'information',
         e.status || ' | consommée le ' || coalesce(to_char(e.redeemed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
           || ' | journal ' || case when e.consumption_operation_id is null then 'non' else 'oui' end
    from (select * from public.entitlements where redeemed_at is not null order by redeemed_at desc limit 10) e
  union all
  select 'B. relevé', 'attribution ' || ev.source || ' ' || ev.external_reference, 'information',
         'hommage ' || ev.memorial_id::text || ' | le ' || to_char(ev.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    from (select * from public.memorial_access_events where event = 'access.upgraded' order by created_at desc limit 10) ev
  union all
  select 'B. relevé', 'échéance hommage ' || m.id::text, 'information',
         m.access_level || ' | 1re publication ' || coalesce(to_char(m.first_published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
           || ' | complet du ' || coalesce(to_char(m.complete_started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
           || ' au ' || coalesce(to_char(m.complete_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
    from (select * from public.memorials where access_level = 'complet' and permanently_deleted_at is null
           order by coalesce(complete_started_at, created_at) desc limit 10) m
)
select bloc, controle, attendu, constate,
       case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
  from c
 order by bloc, controle;
