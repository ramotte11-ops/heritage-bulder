-- =====================================================================
-- HERITAGE HOMMAGE — « La chanson de sa vie » : REMETTRE la musique
-- Projet B uniquement, SOUS GO PO NOMMÉ.
-- =====================================================================
-- Coller tel quel dans l'éditeur SQL de Supabase, exécuter, lire le résultat.
-- Après un arrêt, ou après le plafond du mois si son dépassement est
-- expliqué : dans ce second cas, remplacer d'abord 50000 par le nouveau
-- plafond. Une lecture entière pèse 2,88 Mo au plus : 50 000 écoutes font
-- 144 Go. Une musique suspendue ou retirée par l'administration le reste.

update public.memorial_music_limits set monthly_max = 50000;

select case when coalesce(t.issued, 0) < l.monthly_max then 'REMISE' else 'TOUJOURS AU SILENCE : plafond du mois atteint' end as "Musique de tous les hommages",
       coalesce(t.issued, 0) as "Écoutes ce mois-ci", l.monthly_max as "Plafond du mois"
  from public.memorial_music_limits l
  left join public.memorial_music_traffic t
    on t.memorial_id is null and t.day = date_trunc('month', now() at time zone 'utc')::date;
