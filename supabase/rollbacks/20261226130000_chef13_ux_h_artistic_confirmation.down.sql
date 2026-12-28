-- HERITAGE HOMMAGE — UX-H : RETOUR ARRIÈRE de la confirmation atomique.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement,
-- uniquement sur décision explicite du QG. ORDRE : d'abord le retour du code,
-- ensuite ce fichier, et TOUJOURS AVANT un éventuel retour de 13-B.02, qui
-- supprime une fonction que celle-ci appelle.
-- Aucune donnée n'est touchée : rien à protéger, aucune garde nécessaire.
begin;
drop function public.commit_memorial_artistic_confirmation_v1(
  uuid, uuid, text, timestamptz, text, text, text, text, text, text, bigint, jsonb, text[]);
commit;
