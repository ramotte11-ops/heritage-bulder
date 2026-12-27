# QG-QUAL-01 — Finalisation technique avant recette (Chef 14, 27 décembre 2026)

Travaux locaux sur la branche 13-B. Rien n'a été fusionné, migré, publié ni ouvert.

## 1. Ce qui est corrigé

| Sujet | Cause | Correction | Preuve |
|---|---|---|---|
| Surveillance technique en échec à chaque passage | `next/navigation` n'existe pas dans une fonction planifiée | Lecteur de session isolé ; lectures menées de front | `lib/scheduled-functions.test.ts` charge chaque fonction construite dans un Node nu ; en échec sur l'ancien code |
| `commerce-reconcile` coupée à 15 s | 36 jours de journal lus un par un, échéances réécrites chaque jour | Lectures de front, budget de 9,5 s, reprise exacte, tour complet en 55 minutes au plus | `lib/premium-journal/journal-pass.test.ts` ; `docs/s2-journal-premium.md` § 4.1 |
| Fausse anomalie bloquante du journal | Paiement antérieur à la première publication | Comparaison corrigée | même fichier |
| `wiring.test.ts` instable | Le test dépendait de la charge de la machine | Horloge du test maîtrisée | suite complète |
| Dépendances vulnérables (`vite`, `parse5`, `semver`) | Versions anciennes | Mises à jour dans les plages déjà autorisées ; seuls `semver` et `source-map-js` touchent le produit | `npm audit` : 0 |
| Installation des quatre migrations en une douzaine de collages | Outil prévu pour un lot à la fois | Un seul collage, tout ou rien, encadré de deux lectures | `scripts/db/test-c13-sql-editor-installation.sh` |
| Restauration impossible à répéter sans fermer le site ni geler la base | `cut` et `recover` écrivent en production | Une commande, production en lecture seule | `docs/s2-journal-premium.md` § 8.4 |

## 2. Ordre d'intégration

1. Décisions du § 5. Univers acceptés ouverts sur la branche (§ 3), validations, puis une seule demande de fusion.
2. Supabase : sauvegarde du jour visible, puis `00`, `01`, `99` du dossier `c13-sql-editor`.
3. Netlify : **une seule publication**, qui réunit UX-G, 13-A et 13-B. La base d'abord, le code ensuite : l'ancien code
   fonctionne sur la base migrée, l'inverse est faux.
4. Recette. Restauration répétée sur une copie, dans cet ordre : copie, droits rejoués, identités comparées, retours
   arrière si souhaités, **puis seulement** suppression de la copie et du jeton.

Retour arrière : republier le déploiement précédent. La base reste migrée.

## 3. Ouvrir un univers

Condition : inscription relue et acceptée (`docs/chef13-b13-consolidation.md` § 6). Aucun autre développement.

Pour l'univers accepté, trois fichiers :

1. `config/hero-compositions/<univers>.ts` : `validated: true` ;
2. `config/artistic-catalogue.ts` : `stage: "qualified"` sur ses deux identités, `intemporel-<univers>` et `epure-<univers>` ;
3. `config/artistic-catalogue.test.ts` : son nom dans `OPEN_UNIVERSES`.

Le test refuse un état intermédiaire. Essayé hors de la branche : avec les douze identités ouvertes, 420 fichiers de
tests joués, seuls échouaient 13 tests qui affirmaient la fermeture ; ils ne dépendent plus de ce choix. Rejoués avec
douze identités ouvertes, puis avec chrétien et africain seuls : tous passent. Fermer un univers, c'est l'inverse : les hommages déjà publiés avec lui
restent modifiables et s'affichent toujours.

## 4. Contrôler la recette avec un minimum de gestes

| Besoin | Moyen |
|---|---|
| Base, hommages, paiements, clés, journal | Un collage : `supabase/installation/c13-sql-editor/02_lecture_recette.sql`. Même requête sur la copie |
| Page publique avant et après, identité affichée, images, débord, vingt visites | `scripts/perf/public-page.mjs` (`scripts/perf/README.md`) |
| Tâches planifiées | Mesures et journaux Netlify. `commerce-reconcile` écrit une ligne `premium_journal` : attendu `status` à `done`, 36 jours sur 36, moins de 10 000 ms |
| Alertes | État de la surveillance dans l'administration. Variables : `HERITAGE_ALERT_EMAIL`, `HERITAGE_ALERT_EMAIL_FROM`, `HERITAGE_ALERT_EMAIL_TO`, `BREVO_API_KEY` |
| Droits après restauration | `scripts/premium-journal/restore-rehearsal.mjs` |

## 5. Décisions attendues

| Décision | Qui | Effet |
|---|---|---|
| Accepter chaque inscription | Relecteurs arabe, hébreu et sanskrit ; PO pour « Pax tecum » et « Ubuntu » | Ouvre l'univers, un par un |
| Textes d'exemple anglais et espagnol de l'aperçu Contributions | PO | Aujourd'hui, l'aperçu n'est dessiné qu'en français ; un message le dit ailleurs |
| Seconde copie des photographies | PO | Aucune n'existe (`docs/11e-3-b-5-restauration.md`). Demande un mécanisme, un coût et une règle d'effacement |
| Mise à niveau de Supabase, si PostgREST est antérieur à 16 | PO | Évite un rejeu sans fin (`docs/chef13-b13-consolidation.md`, réserves transférées) |

## 6. Différé, sans effet sur la recette

- Tâches de 300 à 450 ms au premier affichage : les réduire demanderait d'envoyer d'abord des rubriques vides.
- Réserves de composition mineures : `docs/chef13-b13-consolidation.md` § 3.
- Au-delà de 40 ventes par jour, le passage du journal se déclare incomplet au lieu d'être coupé, et reprend : à revoir
  avant ce volume.
