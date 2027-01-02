# Tâches automatiques en pause

Netlify ne publie que le dossier `netlify/functions`. Une tâche rangée ici n'est ni déployée, ni appelée, ni
facturée. Son code reste complet et continue d'être vérifié par les tests (`lib/scheduled-functions.test.ts`).

| Tâche | Service | Rythme quand elle est active |
|---|---|---|
| `family-mail.mts` | courriels aux familles : confirmations à reprendre, récapitulatifs | 144 passages par jour |
| `technical-watch.mts` | veille technique et ses alertes | 144 passages par jour |
| `backup-registers.mts` | lecture chiffrée des registres par la machine de sauvegarde (COR-03) | sur demande, sans horaire |

Éteindre les deux premiers par leur variable ou dans la base ne suffisait pas : Netlify appelait quand même ces
tâches 288 fois par jour pour qu'elles répondent « rien à faire ».

## Réactiver une tâche (sur GO de la PO)

1. `git mv netlify/functions-en-pause/<tâche>.mts netlify/functions/`
2. Dans `lib/scheduled-functions.test.ts`, déplacer son nom de la liste « en pause » vers la liste « active ».
3. Passer les contrôles habituels, puis publier le site. La tâche part à l'heure prévue par son fichier.
4. Allumer le service lui-même :
   - veille technique : `HERITAGE_TECHNICAL_WATCH=enabled` dans Netlify, avant la publication de l'étape 3 ;
   - courriels aux familles : suivre `docs/chef09-q-apres-publication.md`, §§ 2 et 3. Le démarrage dans la base vient
     **après** l'étape 3 : sans la tâche, aucune reprise ni aucun récapitulatif ne partirait ;
   - lecture des registres : suivre `docs/cor03-sauvegardes-restauration.md`, §§ 7 et 8.

Ne jamais copier un fichier : il existerait alors dans les deux dossiers.

## Remettre en pause

Arrêter d'abord le service (variable ou base), puis faire le déplacement inverse et publier.
