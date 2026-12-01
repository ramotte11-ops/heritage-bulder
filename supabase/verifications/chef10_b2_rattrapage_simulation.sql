-- =====================================================================
-- HERITAGE HOMMAGE — Chef 10, 10-B2 — SIMULATION DU RATTRAPAGE
-- (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter AVANT supabase/migrations/20261201090000_chef10_b2_durations_lifecycle.sql
-- pour connaître, cas par cas, ce que le rattrapage changerait ; et APRÈS,
-- pour prouver qu'un second passage ne changerait plus rien (toutes les
-- lignes « prolongé » à 0).
--
-- Ne modifie RIEN. Ne lit aucune donnée personnelle : uniquement des
-- nombres de lignes par cas. Mêmes prédicats que
-- public.chef10_b2_backfill_durations_v1() ; l'instant de référence est
-- now(), comme pour le rattrapage. La durée d'une fenêtre est celle
-- enregistrée (après migration) ou celle que la migration établira (avant),
-- par la même preuve unique ; sinon « non établie ».
-- =====================================================================

with drafts as (
  select m.*,
         m.free_publish_until - interval '240 hours' as v8_start,
         (m.free_publish_until - interval '240 hours' = m.free_anchor_at
          or exists (select 1 from public.memorial_access_events ev
                      where ev.owner_id = m.owner_id and ev.event = 'free.window_opened'
                        and ev.created_at = m.free_publish_until - interval '240 hours')
          or exists (select 1 from public.free_publication_waivers w
                      where w.owner_id = m.owner_id
                        and w.window_opened_at = m.free_publish_until - interval '240 hours')) as v8_shape,
         (m.free_publish_until - interval '360 hours' = m.free_anchor_at
          or exists (select 1 from public.memorial_access_events ev
                      where ev.owner_id = m.owner_id and ev.event = 'free.window_opened'
                        and ev.created_at = m.free_publish_until - interval '360 hours')
          or exists (select 1 from public.free_publication_waivers w
                      where w.owner_id = m.owner_id
                        and w.window_opened_at = m.free_publish_until - interval '360 hours')) as b2_shape
    from public.memorials m
   where m.access_level = 'avis' and m.first_published_at is null and m.free_anchor_at is not null
),
draft_cases as (
  select case
           when status = 'archived' then 'B7 brouillon archivé'
           when free_publish_until = free_anchor_at then 'B4 brouillon sans droit gratuit (fenêtre nulle)'
           when v8_shape and v8_start + interval '240 hours' > now() then 'B1 brouillon, fenêtre de 10 j encore ouverte'
           when v8_shape and v8_start + interval '360 hours' > now() then 'B2 brouillon, 10 j dépassés mais pas 15'
           when v8_shape then 'B3 brouillon, 15 j dépassés'
           when b2_shape then 'B6 brouillon déjà au format 10-B2 (15 j)'
           else 'B5 brouillon, fenêtre d''une autre forme (M1-A)'
         end as cas,
         case
           when status <> 'archived' and free_publish_until > free_anchor_at
                and v8_shape and v8_start + interval '360 hours' > now() then 'prolongé : ancre historique + 15 j'
           else 'inchangé'
         end as action
    from drafts
),
publications as (
  select m.*
    from public.memorials m
   where m.access_level = 'avis' and m.first_published_at is not null and m.free_public_until is not null
),
publication_cases as (
  select case
           when status = 'archived' then 'P6 hommage gratuit archivé'
           when free_private_until = free_public_until + interval '1080 hours' then 'P5 hommage déjà au format 10-B2 (45 j)'
           when free_private_until <> free_public_until + interval '168 hours' then 'P7 conservation d''une autre forme'
           when free_public_until + interval '1080 hours' <= now() then 'P4 nouvelle échéance (fin publique + 45 j) déjà dépassée'
           when now() < free_public_until then 'P1 hommage gratuit encore public'
           when now() < free_private_until then 'P2 conservation privée de 7 j en cours'
           else 'P3 7 j terminés, nouvelle échéance non dépassée'
         end as cas,
         case
           when status <> 'archived'
                and free_private_until = free_public_until + interval '168 hours'
                and free_public_until + interval '1080 hours' > now() then 'prolongé : fin publique historique + 45 j'
           else 'inchangé'
         end as action
    from publications
),
windows as (
  select '' as genre, e.created_at as opened, true as active,
         coalesce((to_jsonb(e) ->> 'window_length')::interval,
                  (select case when count(distinct m.free_publish_until - e.created_at) = 1
                               then min(m.free_publish_until - e.created_at) end
                     from public.memorials m
                    where m.owner_id = e.owner_id and m.free_anchor_at <= e.created_at
                      and m.free_publish_until > e.created_at
                      and m.free_publish_until - e.created_at in (interval '168 hours', interval '240 hours', interval '360 hours'))) as length
    from public.memorial_access_events e
   where e.event = 'free.window_opened'
  union all
  select ' (dérogation)', w.window_opened_at, (w.consumed_at is null and w.revoked_at is null),
         coalesce((to_jsonb(w) ->> 'window_length')::interval,
                  (select case when count(distinct m.free_publish_until - w.window_opened_at) = 1
                               then min(m.free_publish_until - w.window_opened_at) end
                     from public.memorials m
                    where m.owner_id = w.owner_id and m.free_anchor_at <= w.window_opened_at
                      and m.free_publish_until > w.window_opened_at
                      and m.free_publish_until - w.window_opened_at in (interval '168 hours', interval '240 hours', interval '360 hours')))
    from public.free_publication_waivers w
   where w.window_opened_at is not null
),
window_cases as (
  select case
           when not active then 'F6 fenêtre consommée ou révoquée'
           when length is null then 'F5 fenêtre de durée non établie (jamais attribuée)'
           when length = interval '240 hours' and opened + interval '360 hours' > now() then 'F1 fenêtre de 10 j encore dans ses 15 j'
           when length = interval '240 hours' then 'F2 fenêtre de 10 j au-delà de 15 j'
           when length = interval '360 hours' then 'F4 fenêtre déjà de 15 j'
           else 'F3 fenêtre d''une autre durée (M1-A)'
         end || genre as cas,
         case
           when active and length = interval '240 hours' and opened + interval '360 hours' > now()
             then 'prolongée : ouverture historique + 15 j'
           else 'inchangé'
         end as action
    from windows
),
all_cases as (
  select cas, action from window_cases
  union all
  select cas, action from draft_cases
  union all
  select cas, action from publication_cases
  union all
  select 'C1 hommage Premium (jamais touché)', 'inchangé' from public.memorials where access_level = 'complet'
)
select cas, action, count(*) as nombre
  from all_cases
 group by cas, action

union all

select 'TOTAL à prolonger', '', count(*) from all_cases where action <> 'inchangé'

order by 1, 2;
