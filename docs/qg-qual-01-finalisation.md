# QG-QUAL-01 — Finalisation technique avant recette (Chef 14, 27 décembre 2026)

Travaux du 27 décembre sur la branche 13-B, complétés le 28 : décision sur les inscriptions (§ 7), conflits d'écriture
(§ 8), installation et retour arrière (§ 9).

## 1. Ce qui est corrigé

| Sujet | Cause | Correction | Preuve |
|---|---|---|---|
| Surveillance technique en échec à chaque passage | `next/navigation` n'existe pas dans une fonction planifiée | Lecteur de session isolé ; lectures menées de front | `lib/scheduled-functions.test.ts` charge chaque fonction construite dans un Node nu ; en échec sur l'ancien code |
| `commerce-reconcile` coupée à 15 s | 36 jours de journal lus un par un, échéances réécrites chaque jour | Lectures de front, budget de 9,5 s, reprise exacte, tour complet en 55 minutes au plus | `lib/premium-journal/journal-pass.test.ts` ; `docs/s2-journal-premium.md` § 4.1 |
| Fausse anomalie bloquante du journal | Paiement antérieur à la première publication | Comparaison corrigée | même fichier |
| `wiring.test.ts` instable | Le test dépendait de la charge de la machine | Horloge du test maîtrisée | suite complète |
| Dépendances vulnérables (`vite`, `parse5`, `semver`) | Versions anciennes | Mises à jour dans les plages déjà autorisées ; seuls `semver` et `source-map-js` touchent le produit | `npm audit` : 0 |
| Installation des migrations en une douzaine de collages | Outil prévu pour un lot à la fois | Un seul collage, tout ou rien, encadré de deux lectures | `scripts/db/test-c13-sql-editor-installation.sh` |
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

Le test refuse un état intermédiaire. Suite complète jouée avec les douze identités ouvertes : 16 tests affirmaient la
fermeture (13 trouvés le 27 décembre sur 420 fichiers, 3 le 28 sur la suite entière). Ils ne dépendent plus de ce choix
et passent, univers ouverts ou fermés. Fermer un univers, c'est l'inverse : les hommages déjà publiés avec lui
restent modifiables et s'affichent toujours.

**28 décembre 2026 : les douze identités sont ouvertes** sur décision PO (§ 7).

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

## 6. Différé, sans effet sur la recette

- Tâches de 300 à 450 ms au premier affichage : les réduire demanderait d'envoyer d'abord des rubriques vides.
- Réserves de composition mineures : `docs/chef13-b13-consolidation.md` § 3.
- Au-delà de 40 ventes par jour, le passage du journal se déclare incomplet au lieu d'être coupé, et reprend : à revoir
  avant ce volume.

## 7. Inscriptions : décision et contre-lecture du 28 décembre 2026

La PO accepte les cinq formulations et retient les douze identités. Contre-lecture des tracés servis, faite par
l'exécutant et non par un lecteur natif : aucune erreur de lettre ni de signe relevée.

| Tracé | Confronté à | Résultat | Reste incertain |
|---|---|---|---|
| Musulman | Coran 36, 58 (source numérique indépendante) ; trois polices arabes | Mêmes mots, mêmes voyelles, signes à leur place | Orthographe courante, pas celle du moushaf (سَلَٰمٞ … مِّن رَّبّٖ) ; le point du ب touche la queue du ر dans رَبٍّ ; م finaux très stylisés ; dernier signe complété |
| Juif | Psaume 112, 6 (codex de Leningrad) ; police source | Identique, voyelles comprises | Aucun doute sur le tracé ; usage de la formule à confirmer par un lecteur |
| Indien | Police source composée du texte exact | Superposable | Aucun doute sur le tracé ; formule dite une fois, là où l'usage liturgique la répète trois fois |

Un avis de lecteur natif reste conseillé avant l'ouverture des ventes. Refermer un univers : § 3, en sens inverse.

## 8. Conflits d'écriture : annoncés une fois, jamais rejoués

La production utilise PostgREST 14.18 (relevé par la PO le 28 décembre). Avant sa version 16, PostgREST rejoue sans fin
une transaction refusée en `40001`. Vingt et une fonctions refusaient ainsi une écriture dépassée par une autre.

| Mesuré avec le vrai PostgREST 14.18 | Avant | Après `20261228090000_chef14_conflict_code` |
|---|---|---|
| Réponse à la famille | aucune | conflit annoncé en 12 ms |
| Transactions pour un conflit, en 3 s | environ 8 500, poursuivies après son départ | une |
| Quatre écritures simultanées | non mesurable | une enregistrée, trois conflits annoncés |

- **Choix.** Supabase recommande de changer le code d'erreur ; aucune mise à niveau du projet n'est nécessaire. Le code
  `HA409`, déjà employé par UX-H, est transmis aussitôt par toutes les versions de PostgREST essayées.
- **Migration.** Chaque fonction est réécrite depuis sa définition en base ; le code d'erreur est la seule différence
  (54 refus). Corps, signature, propriétaire, réglages et droits sont comparés, sinon tout s'annule.
- **Application.** `lib/adapters/supabase/conflict-code.ts` reconnaît le nouveau code et l'ancien.
- **Interdit durable.** `lib/adapters/supabase/conflict-code.test.ts` et `scripts/db/conflict-code-contract.sh` refusent
  toute fonction qui lèverait à nouveau `40001`.

**Compatibilité avec le site publié** (`3e99b5a5`), son propre code joué contre la base avant et après les cinq
migrations : lecture, sauvegarde, collection, variante, photographie, première publication, republication, page publique et
geste donnent la même réponse. Seule différence : un conflit, resté jusque-là sans réponse, est refusé aussitôt. L'ancien
code l'affiche comme un échec d'enregistrement jusqu'à la publication du nouveau.

## 9. Installer, publier, revenir en arrière

| Étape | Qui | Condition pour continuer |
|---|---|---|
| Sauvegarde du jour visible dans Supabase | PO | sa date |
| `00_etat_avant_installation.sql` | PO | aucun `ECHEC` |
| `01_installation_groupee.sql` | PO | cinq lignes `OK` ; une erreur `STOP` n'a rien modifié |
| `99_etat_apres_installation.sql` | PO | aucun `ECHEC` |
| Publication manuelle unique sur Netlify | PO | les étapes précédentes toutes favorables |
| `02_lecture_recette.sql` et contrôle du site | PO, exécutant | aucun `ECHEC` |

**Si le nouveau site pose problème** : republier dans Netlify le déploiement précédent, `6b2ea7dda17905159813fdc5`. Rien à
faire en base, d'après la compatibilité ci-dessus. Un hommage confirmé entre-temps dans un univers garde ce choix en
base ; l'ancien site l'affiche dans sa collection, sans l'univers, et son carnet passe sous silence les gestes culturels
reçus. Ils réapparaissent avec le nouveau site.

**Si la base elle-même devait revenir en arrière**, sur décision du QG seulement : `R5` puis `R4`, `R3`, `R2`, `R1` du même
dossier, après retour de l'ancien site. `R4` et `R1` refusent d'effacer un geste culturel ou un univers déjà enregistré.

## 10. Infrastructure Supabase au 30 décembre 2026 et réserves suivies

Constat du Chef 15, transmis par le Chef 14. L'ancien projet A est archivé et définitivement supprimé. Le projet B
`nudqzbdfnjzlnyffllgs` est le seul projet Supabase : forfait Pro, Spend Cap activé, sauvegarde physique du 30 décembre
2026 à 02 h 30 min 51 s UTC.

| Réserve maintenue | État |
|---|---|
| Restauration isolée d'une sauvegarde de B | Jamais répétée en réel. Procédure : `docs/s2-journal-premium.md` § 8.4. Décision et coût séparés |
| Copie indépendante des photographies et des vidéos | Aucune (`docs/11e-3-b-5-restauration.md`) |
| Copie indépendante des registres externes (journal Premium, registre des suppressions, sur Netlify Blobs) | Non en place |

**Surveillance technique : activation reportée** par arbitrage de la PO du 30 décembre 2026, afin de préserver les crédits
Netlify. `HERITAGE_TECHNICAL_WATCH` reste désactivé : la fonction planifiée est publiée, mais inerte. L'activer demandera un
accord distinct de la PO, puis une construction et une publication Netlify.
