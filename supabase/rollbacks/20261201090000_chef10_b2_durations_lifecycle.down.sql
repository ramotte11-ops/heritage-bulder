-- HERITAGE HOMMAGE — Chef 10, lot 10-B2 : RETOUR ARRIÈRE de
-- supabase/migrations/20261201090000_chef10_b2_durations_lifecycle.sql.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : ce fichier n'est jamais appliqué
-- automatiquement. Il n'est exécuté que sur décision explicite du QG.
--
-- Rétablit les réglages V8 (fenêtre gratuite 240 h, conservation privée
-- 168 h), le déclencheur de récupération des brouillons tel qu'en QG 008,
-- et retire le réglage distinct et la fonction de rattrapage.
--
-- PRÉSERVE LES DROITS DÉJÀ ACCORDÉS : les échéances enregistrées pendant
-- que 10-B2 était en vigueur (fenêtres de 15 jours, conservations privées
-- de 45 jours, rattrapées ou posées par de nouvelles publications) ne
-- sont PAS raccourcies. Ce sont des faits enregistrés et des promesses
-- faites aux familles ; elles restent opposables jusqu'à leur terme.

begin;

-- Le déclencheur relit free_private_extension, comme en QG 008.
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
  select s.free_private_extension into v_recovery from public.memorial_access_settings s where s.id;
  if v_recovery is null then
    raise exception 'memorial access settings missing' using errcode = 'HD500';
  end if;
  new.free_draft_recovery_until := new.free_draft_until + v_recovery;
  return new;
end;
$$;

-- La récupération des brouillons (168 h) redevient la valeur commune.
update public.memorial_access_settings
   set free_publish_window = interval '240 hours',
       free_private_extension = free_draft_recovery_extension,
       updated_at = now()
 where id;

drop function public.chef10_b2_backfill_durations_v1();

alter table public.memorial_access_settings
  drop constraint memorial_access_settings_draft_recovery_positive,
  drop column free_draft_recovery_extension;

comment on table public.memorial_access_settings is
  'HERITAGE Direct M1-A, aligné V8 par QG 008. Une seule ligne. Durées réelles : publication gratuite 240 h (10 j) après l''ancre ; préparation 1080 h (45 j) après l''ancre ; visibilité 1080 h (45 j) après la première publication ; récupération 168 h (7 j) après chaque expiration. Quota : 1 publication gratuite par adresse sur 12 mois glissants. Lue par les triggers et fonctions ; ligne absente = refus. Modifiée uniquement par SQL relu.';
comment on column public.memorial_access_settings.free_private_extension is
  'QG 008. Période de récupération après expiration (V8 §4.3 : 7 jours), appliquée à la fin de visibilité d''un avis publié ET à la fin de préparation d''un brouillon gratuit. Ne porte aucune règle d''affichage ni de modification.';
comment on column public.memorial_access_settings.free_publish_window is null;
comment on column public.memorials.free_draft_recovery_until is
  'QG 008. Fin de la période de récupération d''un brouillon gratuit : free_draft_until + 7 jours (V8 §4.3). Dérivée par trigger à chaque pose ou déplacement de free_draft_until ; jamais écrite directement.';

commit;
