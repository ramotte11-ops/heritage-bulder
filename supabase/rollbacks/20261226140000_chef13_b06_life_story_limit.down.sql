-- HERITAGE HOMMAGE — 13-B.06 : RETOUR ARRIÈRE de la longueur des chapitres.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement,
-- uniquement sur décision explicite du QG. Aucune donnée n'est touchée.
-- L'application garde sa propre limite tant que son code est en service.
begin;
drop trigger memorial_drafts_zz_guard_life_story_length on public.memorial_drafts;
drop function public.guard_life_story_length_v1();
commit;
