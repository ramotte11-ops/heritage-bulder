-- =====================================================================
-- HERITAGE HOMMAGE — Chef 10, 10-B2 — AMBIGUÏTÉS HISTORIQUES A1 à A5
-- (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter AVANT supabase/migrations/20261201090000_chef10_b2_durations_lifecycle.sql
-- (après chef10_b2_preflight.sql), puis APRÈS elle. Ne modifie RIEN ; ne
-- lit aucune donnée personnelle : des nombres de lignes par cas. L'instant
-- de référence est now(), comme pour la migration.
--
-- Même requête que public.chef10_b2_ambiguities_v1(), que la migration
-- crée et évalue EN PREMIER : tout « bloquant » non nul la fait refuser,
-- dans une transaction unique, sans rien changer. Ce fichier permet de le
-- savoir avant de lancer la migration.
--
--   A1  fenêtre sans aucune preuve de durée (aucun brouillon ne la prouve)
--   A2  fenêtre aux preuves contradictoires (plusieurs durées possibles)
--   A3  brouillon au format V8 sans ouverture de fenêtre journalisée
--   A4  brouillon au format V8 dont la fenêtre n'a pas 10 j établis
--   A5  fenêtre de 10 j à prolonger dont un brouillon ouvert garde une
--       autre échéance
--
-- Bloquant : la fenêtre concernée peut encore être ouverte (moins de 15 j
-- depuis son ouverture). Une fenêtre close du cycle de 12 mois sans durée
-- établie est signalée « sans effet » : elle est close quelle que soit sa
-- durée, et sa durée n'est jamais attribuée. Un cas bloquant se résout de
-- lui-même au plus 15 jours après l'ouverture de sa fenêtre, ou plus tôt
-- sur arbitrage du QG (jamais par une modification silencieuse).
-- Attendu pour migrer : TOTAL bloquant = 0.
-- =====================================================================

select cas, bloquant, nombre from (
  with settings as (
    select s.free_window_cycle as cycle from public.memorial_access_settings s where s.id
  ),
  openings as (
    -- toute ouverture de fenêtre : journal, et dérogations ouvertes (actives ou non)
    select e.owner_id, e.created_at as opened, true as active,
           (to_jsonb(e) ->> 'window_length')::interval as recorded
      from public.memorial_access_events e
     where e.event = 'free.window_opened'
    union all
    select w.owner_id, w.window_opened_at, (w.consumed_at is null and w.revoked_at is null),
           (to_jsonb(w) ->> 'window_length')::interval
      from public.free_publication_waivers w
     where w.window_opened_at is not null
  ),
  windows as (
    -- durée : celle enregistrée, sinon la preuve unique que la migration établit (B2)
    select o.owner_id, o.opened, o.active, p.proofs,
           coalesce(o.recorded, case when p.proofs = 1 then p.proven end) as length
      from openings o
      cross join lateral (
        select count(distinct m.free_publish_until - o.opened) as proofs,
               min(m.free_publish_until - o.opened) as proven
          from public.memorials m
         where m.owner_id = o.owner_id
           and m.free_anchor_at <= o.opened
           and m.free_publish_until > o.opened
           and m.free_publish_until - o.opened in (interval '168 hours', interval '240 hours', interval '360 hours')
      ) p
  ),
  drafts as (
    -- brouillons gratuits ouverts ou rattrapables, fenêtre non nulle
    select m.id, m.owner_id, m.free_anchor_at, m.free_publish_until,
           m.free_publish_until - interval '240 hours' as v8_opened
      from public.memorials m
     where m.access_level = 'avis' and m.first_published_at is null and m.status <> 'archived'
       and m.free_anchor_at is not null and m.free_publish_until > m.free_anchor_at
  ),
  v8_drafts as (
    -- forme V8 (ouverture + 240 h) dont la fin à 15 j n'est pas dépassée
    select d.* from drafts d
     where d.v8_opened + interval '360 hours' > now()
       and (d.v8_opened = d.free_anchor_at
            or exists (select 1 from openings o where o.owner_id = d.owner_id and o.opened = d.v8_opened))
  )
  select 'A1 fenêtre sans aucune preuve de durée, encore dans ses 15 j'::text as cas, true as bloquant,
         count(*) as nombre
    from windows w
   where w.length is null and w.proofs = 0 and w.active and w.opened + interval '360 hours' > now()
  union all
  select 'A1 fenêtre sans aucune preuve de durée, close, dans le cycle (sans effet)', false, count(*)
    from windows w, settings s
   where w.length is null and w.proofs = 0 and w.opened > now() - s.cycle
     and not (w.active and w.opened + interval '360 hours' > now())
  union all
  select 'A2 fenêtre aux preuves contradictoires, encore dans ses 15 j', true, count(*)
    from windows w
   where w.length is null and w.proofs > 1 and w.active and w.opened + interval '360 hours' > now()
  union all
  select 'A2 fenêtre aux preuves contradictoires, close, dans le cycle (sans effet)', false, count(*)
    from windows w, settings s
   where w.length is null and w.proofs > 1 and w.opened > now() - s.cycle
     and not (w.active and w.opened + interval '360 hours' > now())
  union all
  select 'A3 brouillon au format V8 sans ouverture journalisée à son instant', true, count(*)
    from v8_drafts d
   where not exists (select 1 from openings o where o.owner_id = d.owner_id and o.opened = d.v8_opened)
  union all
  select 'A4 brouillon au format V8 dont la fenêtre n''a pas une durée établie de 10 j', true, count(*)
    from v8_drafts d
   where exists (select 1 from windows w
                  where w.owner_id = d.owner_id and w.opened = d.v8_opened and w.active
                    and w.length is distinct from interval '240 hours')
  union all
  select 'A5 fenêtre de 10 j à prolonger dont un brouillon ouvert garde une autre échéance', true, count(*)
    from drafts d
   where exists (select 1 from windows w
                  where w.owner_id = d.owner_id and w.active
                    and w.length = interval '240 hours' and w.opened + interval '360 hours' > now()
                    and d.free_anchor_at <= w.opened and d.free_publish_until > w.opened
                    and d.free_publish_until <> w.opened + interval '240 hours')
) a
union all
select 'TOTAL bloquant', true, coalesce(sum(nombre), 0)::bigint from (
  with settings as (
    select s.free_window_cycle as cycle from public.memorial_access_settings s where s.id
  ),
  openings as (
    -- toute ouverture de fenêtre : journal, et dérogations ouvertes (actives ou non)
    select e.owner_id, e.created_at as opened, true as active,
           (to_jsonb(e) ->> 'window_length')::interval as recorded
      from public.memorial_access_events e
     where e.event = 'free.window_opened'
    union all
    select w.owner_id, w.window_opened_at, (w.consumed_at is null and w.revoked_at is null),
           (to_jsonb(w) ->> 'window_length')::interval
      from public.free_publication_waivers w
     where w.window_opened_at is not null
  ),
  windows as (
    -- durée : celle enregistrée, sinon la preuve unique que la migration établit (B2)
    select o.owner_id, o.opened, o.active, p.proofs,
           coalesce(o.recorded, case when p.proofs = 1 then p.proven end) as length
      from openings o
      cross join lateral (
        select count(distinct m.free_publish_until - o.opened) as proofs,
               min(m.free_publish_until - o.opened) as proven
          from public.memorials m
         where m.owner_id = o.owner_id
           and m.free_anchor_at <= o.opened
           and m.free_publish_until > o.opened
           and m.free_publish_until - o.opened in (interval '168 hours', interval '240 hours', interval '360 hours')
      ) p
  ),
  drafts as (
    -- brouillons gratuits ouverts ou rattrapables, fenêtre non nulle
    select m.id, m.owner_id, m.free_anchor_at, m.free_publish_until,
           m.free_publish_until - interval '240 hours' as v8_opened
      from public.memorials m
     where m.access_level = 'avis' and m.first_published_at is null and m.status <> 'archived'
       and m.free_anchor_at is not null and m.free_publish_until > m.free_anchor_at
  ),
  v8_drafts as (
    -- forme V8 (ouverture + 240 h) dont la fin à 15 j n'est pas dépassée
    select d.* from drafts d
     where d.v8_opened + interval '360 hours' > now()
       and (d.v8_opened = d.free_anchor_at
            or exists (select 1 from openings o where o.owner_id = d.owner_id and o.opened = d.v8_opened))
  )
  select 'A1 fenêtre sans aucune preuve de durée, encore dans ses 15 j'::text as cas, true as bloquant,
         count(*) as nombre
    from windows w
   where w.length is null and w.proofs = 0 and w.active and w.opened + interval '360 hours' > now()
  union all
  select 'A1 fenêtre sans aucune preuve de durée, close, dans le cycle (sans effet)', false, count(*)
    from windows w, settings s
   where w.length is null and w.proofs = 0 and w.opened > now() - s.cycle
     and not (w.active and w.opened + interval '360 hours' > now())
  union all
  select 'A2 fenêtre aux preuves contradictoires, encore dans ses 15 j', true, count(*)
    from windows w
   where w.length is null and w.proofs > 1 and w.active and w.opened + interval '360 hours' > now()
  union all
  select 'A2 fenêtre aux preuves contradictoires, close, dans le cycle (sans effet)', false, count(*)
    from windows w, settings s
   where w.length is null and w.proofs > 1 and w.opened > now() - s.cycle
     and not (w.active and w.opened + interval '360 hours' > now())
  union all
  select 'A3 brouillon au format V8 sans ouverture journalisée à son instant', true, count(*)
    from v8_drafts d
   where not exists (select 1 from openings o where o.owner_id = d.owner_id and o.opened = d.v8_opened)
  union all
  select 'A4 brouillon au format V8 dont la fenêtre n''a pas une durée établie de 10 j', true, count(*)
    from v8_drafts d
   where exists (select 1 from windows w
                  where w.owner_id = d.owner_id and w.opened = d.v8_opened and w.active
                    and w.length is distinct from interval '240 hours')
  union all
  select 'A5 fenêtre de 10 j à prolonger dont un brouillon ouvert garde une autre échéance', true, count(*)
    from drafts d
   where exists (select 1 from windows w
                  where w.owner_id = d.owner_id and w.active
                    and w.length = interval '240 hours' and w.opened + interval '360 hours' > now()
                    and d.free_anchor_at <= w.opened and d.free_publish_until > w.opened
                    and d.free_publish_until <> w.opened + interval '240 hours')
) b where bloquant
order by 1, 2;
