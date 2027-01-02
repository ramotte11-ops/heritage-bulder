-- =====================================================================
-- HERITAGE HOMMAGE — « La chanson de sa vie » : ARRÊTER toute la musique
-- Projet B uniquement, SOUS GO PO NOMMÉ.
-- =====================================================================
-- Coller tel quel dans l'éditeur SQL de Supabase, exécuter, lire le résultat.
-- Rien à redéployer. Plus aucune chanson n'est délivrée ; tous les hommages
-- restent en ligne, en silence. Rien n'est effacé, aucune famille n'a rien à
-- refaire. Rejouable sans effet. Une écoute déjà commencée peut finir : son
-- adresse vit cinq minutes.
-- Pour un seul hommage : /admin/musique, « Suspendre la musique ».

update public.memorial_music_limits set monthly_max = 0;

select case when monthly_max = 0 then 'ARRÊTÉE' else 'ÉCHEC : prévenir le QG' end as "Musique de tous les hommages"
  from public.memorial_music_limits;
