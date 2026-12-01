-- =====================================================================
-- HERITAGE HOMMAGE — Chef 10, lot 10-B2 : durées et cycle de vie
-- =====================================================================
--
-- Décisions définitives de la PO (1er décembre 2026) :
--   fenêtre de publication gratuite      10 j -> 15 j   (360 h)
--   préparation du brouillon             45 j, inchangée
--   récupération d'un brouillon jamais
--   publié                               7 j, inchangée (168 h)
--   publication gratuite                 45 j, inchangée
--   conservation privée après la fin
--   de la publication gratuite           7 j -> 45 j    (1 080 h)
--   publication Premium                  dix ans, inchangée (06-F)
--
-- A. Dissociation : `free_private_extension` déterminait à la fois la
--    conservation privée d'un hommage publié (free_private_until) et la
--    récupération d'un brouillon jamais publié (free_draft_recovery_until).
--    Un réglage distinct, `free_draft_recovery_extension`, reprend la
--    seconde ; le déclencheur de dérivation le lit désormais.
-- B. Nouvelles valeurs des réglages. Toutes les fonctions qui recalculent
--    l'éligibilité (free_window_status_v1, owner_free_publication_status_v1,
--    preview_free_draft_save_v1, anchor_free_memorial_v1,
--    guard_free_first_publication_v1) lisent ces réglages : aucune n'est
--    modifiée.
-- C. Rattrapage sécurisé des échéances déjà ENREGISTRÉES, pour qu'elles
--    concordent avec ces fonctions (fonction rejouable, sans effet au
--    second passage — chef10_b2_backfill_durations_v1).
--
-- Garanties : aucun quota remis à zéro, aucune date de première
-- publication ni d'ancrage modifiée, aucun droit Premium touché, aucune
-- republication, aucune suppression, aucune réouverture d'une échéance
-- déjà dépassée selon la NOUVELLE règle. Seules deux colonnes d'échéance
-- peuvent changer : free_publish_until (brouillons jamais publiés) et
-- free_private_until (hommages gratuits publiés).
--
-- Simulation préalable, en lecture seule :
--   supabase/verifications/chef10_b2_rattrapage_simulation.sql
-- Contrôles : supabase/verifications/chef10_b2_preflight.sql,
--             supabase/verifications/chef10_b2_postflight.sql
-- Retour arrière (jamais automatique) :
--   supabase/rollbacks/20261201090000_chef10_b2_durations_lifecycle.down.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. Réglage distinct pour la récupération des brouillons
-- ---------------------------------------------------------------------
alter table public.memorial_access_settings
  add column free_draft_recovery_extension interval;

-- La valeur qui s'applique AUJOURD'HUI aux brouillons (168 h) est reprise
-- telle quelle : la récupération des brouillons ne change pas.
update public.memorial_access_settings
   set free_draft_recovery_extension = free_private_extension
 where id;

alter table public.memorial_access_settings
  alter column free_draft_recovery_extension set not null,
  add constraint memorial_access_settings_draft_recovery_positive
    check (free_draft_recovery_extension > interval '0');

comment on column public.memorial_access_settings.free_draft_recovery_extension is
  'Chef 10, 10-B2. Récupération d''un brouillon gratuit jamais publié, après la fin de sa préparation : free_draft_recovery_until = free_draft_until + cette durée (168 h). Distincte de free_private_extension (conservation privée d''un hommage publié).';

comment on column public.memorial_access_settings.free_private_extension is
  'Chef 10, 10-B2. Conservation privée d''un hommage gratuit PUBLIÉ après la fin de sa visibilité publique : free_private_until = free_public_until + cette durée (1 080 h). Ne gouverne plus la récupération des brouillons (free_draft_recovery_extension).';

comment on column public.memorials.free_draft_recovery_until is
  'Fin de la période de récupération d''un brouillon gratuit jamais publié : free_draft_until + memorial_access_settings.free_draft_recovery_extension (168 h ; Chef 10, 10-B2). Dérivée par trigger à chaque pose ou déplacement de free_draft_until ; jamais écrite directement.';

-- Même corps qu'en QG 008, sauf le réglage lu. Les droits de la fonction
-- (révoqués pour tous) sont conservés par `create or replace`.
create or replace function public.memorials_derive_free_recovery_v1()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_recovery interval;
begin
  if new.free_draft_until is null then
    new.free_draft_recovery_until := null;
    return new;
  end if;
  if tg_op = 'UPDATE'
     and new.free_draft_until is not distinct from old.free_draft_until
     and old.free_draft_recovery_until is not null then
    new.free_draft_recovery_until := old.free_draft_recovery_until;
    return new;
  end if;
  select s.free_draft_recovery_extension into v_recovery from public.memorial_access_settings s where s.id;
  if v_recovery is null then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  new.free_draft_recovery_until := new.free_draft_until + v_recovery;
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- B. Nouvelles durées
-- ---------------------------------------------------------------------
-- 360 h <= free_draft_retention (1 080 h) : la contrainte
-- memorial_access_settings_v8_coherent reste satisfaite.
update public.memorial_access_settings
   set free_publish_window = interval '360 hours',
       free_private_extension = interval '1080 hours',
       updated_at = now()
 where id;

comment on table public.memorial_access_settings is
  'HERITAGE Direct M1-A, aligné V8 par QG 008, durées 10-B2 (Chef 10). Une seule ligne. Durées réelles : publication gratuite 360 h (15 j) après l''ancre ; préparation 1080 h (45 j) après l''ancre ; visibilité 1080 h (45 j) après la première publication ; conservation privée d''un hommage publié 1080 h (45 j) après la fin de sa visibilité ; récupération d''un brouillon jamais publié 168 h (7 j) après la fin de sa préparation. Quota : 1 publication gratuite par adresse sur 12 mois glissants. Lue par les triggers et fonctions ; ligne absente = refus. Modifiée uniquement par SQL relu.';

comment on column public.memorial_access_settings.free_publish_window is
  'Chef 10, 10-B2. Fenêtre de publication gratuite d''une adresse, à compter de son ancre : 360 h (15 jours).';

-- ---------------------------------------------------------------------
-- C. Rattrapage sécurisé (rejouable)
-- ---------------------------------------------------------------------
-- Brouillons jamais publiés : une fenêtre V8 se reconnaît à sa forme
-- exacte, ancre + 240 h, l'ancre étant l'un des instants qui ont pu
-- l'ouvrir (premier ancrage, ouverture de fenêtre journalisée de
-- l'adresse, dérogation). Elle devient ancre + 360 h — jamais à compter de
-- la migration — si cette nouvelle échéance n'est pas déjà dépassée.
-- Ne sont jamais touchés : les fenêtres nulles (ancrage sans droit
-- gratuit), les fenêtres d'une autre forme (M1-A), les brouillons
-- archivés, les hommages publiés ou Premium.
--
-- Hommages gratuits publiés : une conservation V8 se reconnaît à sa forme
-- exacte, fin de visibilité publique + 168 h. Elle devient fin de
-- visibilité publique + 1 080 h — la date HISTORIQUE, jamais la date de la
-- migration — si cette nouvelle échéance n'est pas déjà dépassée. Les
-- hommages archivés et Premium ne sont jamais touchés.
--
-- Une ligne rattrapée n'a plus la forme V8 : un second passage ne change
-- rien. `updated_at` n'est pas modifié (rattrapage, pas édition).
create function public.chef10_b2_backfill_durations_v1()
returns table (drafts_extended integer, publications_extended integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_drafts integer;
  v_publications integer;
begin
  perform 1 from public.memorial_access_settings s
   where s.id
     and s.free_publish_window = interval '360 hours'
     and s.free_private_extension = interval '1080 hours'
     and s.free_draft_recovery_extension = interval '168 hours';
  if not found then
    raise exception '10-B2 durations are not in force; backfill refused, nothing changed'
      using errcode = 'HD500';
  end if;

  alter table public.memorials disable trigger memorials_set_updated_at;

  update public.memorials m
     set free_publish_until = m.free_publish_until - interval '240 hours' + interval '360 hours'
   where m.access_level = 'avis'
     and m.first_published_at is null
     and m.status <> 'archived'
     and m.free_anchor_at is not null
     and m.free_publish_until > m.free_anchor_at
     and m.free_publish_until - interval '240 hours' + interval '360 hours' > v_now
     and (
       m.free_publish_until - interval '240 hours' = m.free_anchor_at
       or exists (
         select 1 from public.memorial_access_events ev
          where ev.owner_id = m.owner_id
            and ev.event = 'free.window_opened'
            and ev.created_at = m.free_publish_until - interval '240 hours')
       or exists (
         select 1 from public.free_publication_waivers w
          where w.owner_id = m.owner_id
            and w.window_opened_at = m.free_publish_until - interval '240 hours')
     );
  get diagnostics v_drafts = row_count;

  update public.memorials m
     set free_private_until = m.free_public_until + interval '1080 hours'
   where m.access_level = 'avis'
     and m.first_published_at is not null
     and m.status <> 'archived'
     and m.free_public_until is not null
     and m.free_private_until = m.free_public_until + interval '168 hours'
     and m.free_public_until + interval '1080 hours' > v_now;
  get diagnostics v_publications = row_count;

  alter table public.memorials enable trigger memorials_set_updated_at;

  return query select v_drafts, v_publications;
end;
$$;

revoke all on function public.chef10_b2_backfill_durations_v1() from public, anon, authenticated, service_role;

comment on function public.chef10_b2_backfill_durations_v1() is
  'Chef 10, 10-B2. Rattrapage des échéances enregistrées sur les durées 10-B2 (brouillons : fenêtre 15 j depuis l''ancre historique ; hommages gratuits publiés : conservation privée 45 j depuis la fin historique de la visibilité publique). Rejouable : ne touche que les échéances encore au format V8. Réservé au propriétaire du schéma.';

do $$
declare
  v record;
begin
  select * into v from public.chef10_b2_backfill_durations_v1();
  raise notice '10-B2 backfill: % draft window(s) extended to 15 days, % free publication(s) given 45 days of private keeping',
    v.drafts_extended, v.publications_extended;
end;
$$;
