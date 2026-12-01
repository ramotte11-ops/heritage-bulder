-- HERITAGE HOMMAGE — Chef 10, lot 10-B2 : RETOUR ARRIÈRE DES PARAMÈTRES
-- COMMERCIAUX.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement ;
-- uniquement sur décision explicite du QG.
--
-- Rétablit les durées V8 pour l'AVENIR : une fenêtre gratuite ouverte
-- après ce retour arrière dure 10 jours (240 h) ; un hommage gratuit publié
-- après ce retour arrière est conservé 7 jours (168 h) après la fin de sa
-- visibilité publique. La récupération des brouillons reste de 7 jours.
--
-- NE TOUCHE PAS LA STRUCTURE, qui conserve les droits déjà accordés :
--   - chaque fenêtre déjà ouverte garde la durée enregistrée à son
--     ouverture (15 jours pour celles ouvertes ou rattrapées sous 10-B2) :
--     statut officiel, publication et brouillons de remplacement restent
--     alignés sur elle ;
--   - les échéances enregistrées (fenêtres, conservations privées) ne
--     sont jamais raccourcies ;
--   - free_window_length_v1, les déclencheurs, les colonnes window_length
--     et free_draft_recovery_extension restent en place.
-- La migration 10-B2 peut être réappliquée ensuite (elle est idempotente).
-- Le retour arrière STRUCTUREL est un autre fichier :
--   supabase/rollbacks/20261201090000_chef10_b2_structure.down.sql

begin;

do $$
begin
  if to_regprocedure('public.free_window_length_v1(uuid,timestamptz)') is null then
    raise exception '10-B2 structure is absent; parameters rollback refused, nothing changed'
      using errcode = 'HD500';
  end if;
end;
$$;

update public.memorial_access_settings
   set free_publish_window = interval '240 hours',
       free_private_extension = interval '168 hours',
       updated_at = now()
 where id;

comment on table public.memorial_access_settings is
  'HERITAGE Direct M1-A, aligné V8 par QG 008 ; structure 10-B2 (Chef 10) conservée, paramètres V8 rétablis. Une seule ligne. Durées des NOUVELLES fenêtres et publications : publication gratuite 240 h (10 j) après l''ancre (chaque fenêtre garde la durée enregistrée à son ouverture) ; préparation 1080 h (45 j) ; visibilité 1080 h (45 j) après la première publication ; conservation privée d''un hommage publié 168 h (7 j) ; récupération d''un brouillon 168 h (7 j). Quota : 1 publication gratuite par adresse sur 12 mois glissants. Modifiée uniquement par SQL relu.';

commit;
