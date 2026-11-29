# Contributions des proches — photos abandonnées et fichiers bruts (M8-E3)

Statut A15 : point d'entrée Netlify préparé, mode `off` par défaut.

## 1. Le mécanisme existant

Le balayage des réservations abandonnées existe depuis la Mission 030 :
`sweepAbandonedUploads` (`lib/media/orphan-sweep.ts`), avec
`cleanupPendingMedia` (`lib/media/cleanup-pending-media.ts`).

À chaque passage, il :

1. lit au plus 100 médias `pending` créés il y a plus de **3 h**
   (`MEDIA_PENDING_TTL_MS`). Ce délai est volontairement plus long que la
   permission d'envoi de Supabase (2 h), pour qu'un envoi tardif ne puisse pas
   recréer un objet que plus rien ne référence ;
2. vérifie que le chemin est bien sous son hommage ;
3. pose une réclamation (`reserve_pending_media_cleanup_v1`) ;
4. supprime les octets (`removeByPrefix`) ;
5. clôt la réclamation (`finish_pending_media_cleanup_v1`), ce qui supprime la
   ligne.

Il ne voit jamais un média `ready`.

La fonction planifiée A15 réutilise cette primitive. Sa sélection est limitée
aux réservations de photos des proches (`purpose = 'contribution'`).

## 2. Portée exacte pour les photos des proches

| Situation | Ce qui se passe aujourd'hui (E2/E3) | Avec le balayage raccordé |
|---|---|---|
| Fichier refusé à la finalisation (pas une image, corrompu, plus de 15 Mo, plus de 50 Mpx) | Octets **supprimés tout de suite**. La réclamation reste ouverte si la réservation a moins de 3 h | Ligne éligible au balayage après 3 h 15 |
| Catégorie désactivée ou hommage fermé entre la réservation et la finalisation | Idem : octets supprimés tout de suite | Idem |
| Photo retirée par la famille | Message supprimé ; octets supprimés tout de suite ; réclamation close tout de suite si la réservation a plus de 3 h | Ligne supprimée au passage suivant |
| Réservation jamais envoyée, ou envoyée mais jamais finalisée (visiteur parti) | La ligne `pending` reste, avec les octets bruts s'ils ont été envoyés. Elle compte dans R3 pendant **1 h** seulement (`photo_reservation_window`), puis ne bloque plus personne | Octets et ligne éligibles au balayage après 3 h 15 |
| Hommage archivé avant le nettoyage | `reserve_pending_media_cleanup_v1` refuse pour un hommage archivé : rien n'est nettoyé | Même refus : dette à arbitrer (voir § 5) |

La compatibilité est vérifiée par les tests :

- le balayage reprend une réclamation ouverte par E2 (`remove_contribution_v1`
  ou le refus d'un fichier) : `reserve_pending_media_cleanup_v1` rend la
  réclamation existante pour le même propriétaire ;
- `finish_pending_media_cleanup_v1` supprime le média, qui n'est plus
  référencé par aucun message.

## 3. Le fichier brut d'un visiteur : durée de présence et protections

**Durée de présence :**

- **Envoi puis finalisation normale.** Le fichier brut existe de la fin de
  l'envoi jusqu'à la finalisation, soit quelques secondes. Le serveur le
  remplace au même chemin par la version nettoyée (Sharp, WebP, sans
  métadonnée) **avant** que le média passe `ready`. Cet ordre est vérifié
  par un test.
- **Fichier refusé.** Il est supprimé dans la même requête.
- **Visiteur parti entre l'envoi et la finalisation.** Le brut reste stocké :
  - sans échéance automatisée tant que le mode est `off` ou `dry-run` ;
  - seuil de **3 h 15** en `apply`. Le passage horaire donne une cible de **4 h 15** en régime normal. L'arriéré, les erreurs ou un état de cycle de vie bloqué peuvent allonger ce délai.

**Pourquoi il ne peut jamais être lu**, ni par la famille ni par le public :

1. Le bucket `memorial-media` est **privé**. Aucune URL publique n'existe ;
   seules des URL signées de 5 min sont émises.
2. Une URL signée n'est émise que pour un média **`ready`**, donc déjà traité :
   - `read_public_contributions_v1` ne rend que les photos `ready` des
     catégories en vigueur ;
   - la liste familiale (`listFamilyContributions`) ne signe qu'un média
     `ready`, de nature `contribution`, sous l'hommage ;
   - `read_public_memorial_v1` ne rend jamais un média `contribution`.
3. Aucun message ne référence un média `pending` : le message photo n'est
   créé qu'à la finalisation réussie.
4. La permission d'envoi remise au visiteur n'autorise qu'**une écriture**,
   sur **un chemin**, sans écrasement et sans lecture.

## 4. Dossier de mise en service (autorité : QG)

### 4.1 Ce qui est prêt, et inactif

- `lib/media/scheduled-media-sweep.ts`, testé (`scheduled-media-sweep.test.ts`). Trois modes :
  - **`off`** (défaut, variable absente) : rien n'est lu ;
  - **`dry-run`** : lit, classe et compte, sans rien supprimer ;
  - **`apply`** : nettoie les seules lignes classées récupérables, avec la primitive existante (`cleanupPendingMedia`, celle du balayage).
- `netlify/functions/media-sweep.mts` planifie un passage horaire (UTC) sur la version de production publiée. En mode `off` ou sur un autre déploiement, la fonction s'arrête avant la construction du client privilégié.

### 4.2 Revue de sécurité (M8-E4)

| Risque | Protection | Preuve |
|---|---|---|
| Supprimer une photo publiée ou en cours d'examen | Seules les lignes `pending` sont lues. Une photo de proche est `ready` dès sa finalisation, avant même d'exister pour la famille | test « un média prêt n'est jamais vu » |
| Supprimer une réservation en cours d'envoi | Plus de 3 h seulement (la permission d'envoi dure 2 h), avec une **marge d'horloge de 15 min** entre le serveur applicatif et la base | test « au-delà de 3 h + 15 min seulement » |
| Course avec une finalisation | La réclamation et la finalisation s'excluent côté base (`40001`) : une ligne réclamée ne peut plus devenir `ready` | migrations Security V1 et M8-E1 |
| Hommage archivé | **Jamais** nettoyé, même en `apply` : la ligne est comptée dans `blocked`, pour décision QG | test « hommage archivé » |
| Hero d'un hommage publié, état incohérent | Même règle que la base (`reserve_pending_media_cleanup_v1`) : compté dans `blocked`, rien n'est soumis | test « règle du cycle de vie » |
| Chemin corrompu, hors de son hommage | Ignoré, compté dans `skipped`, jamais supprimé | test « chemin hors de son hommage » |
| Photo retirée par la famille (réclamation déjà ouverte par E2) | La réclamation existante est reprise et close ; les octets sont déjà supprimés | `remove_contribution_v1`, réservation idempotente |
| Charge | Au plus 25 lignes par passage Netlify, une ligne à la fois | `limit` |
| Fuite dans les journaux | Une ligne de nombres : `examined`, `reclaimable`, `blocked`, `skipped`, `reclaimed` | test « journal » |

### 4.3 Procédure proposée (chaque étape sur GO QG)

1. **Préalables** : migrations M8 appliquées (E6) et migrations Security V1 présentes. Ce sont elles qui fournissent les réclamations et la règle du cycle de vie.
2. Vérifier le bundle et la découverte de la tâche Netlify, puis la présence des variables Supabase nécessaires dans la portée Functions, sans afficher leurs valeurs. Lors du GO correspondant, déployer avec `HERITAGE_MEDIA_SWEEP_MODE=dry-run`.
3. Observer les compteurs et la durée pendant la simulation. `skipped` doit rester à zéro et la durée rester sous la limite Netlify de 30 s. Un lot saturé par des lignes bloquées peut retenir les plus récentes et doit être examiné avant la mise en service.
4. Lors du GO d'activation, déployer le mode `apply`. Un écart persistant entre `reclaimable` et `reclaimed` ou des lots saturés demandent une investigation.
5. Pour arrêter le nettoyage, republier une version en mode `off`. Vérifier que cette version est la version publiée.

Contrôle en lecture seule, à exécuter avant puis après (aucune donnée personnelle) :

```sql
select count(*) filter (where m.status <> 'archived') as nettoyables_ou_hero,
       count(*) filter (where m.status = 'archived')  as bloques_archives
  from public.media md join public.memorials m on m.id = md.memorial_id
 where md.status = 'pending' and md.purpose = 'contribution'
   and md.created_at < now() - interval '3 hours 15 minutes';
```

## 5. Points réservés au QG

- **GO de la mise en service du balayage (§ 4).** Recommandé avant l'ouverture
  des photos des proches, car c'est la seule limite de durée d'un fichier
  brut abandonné.
- **Hommage archivé :** décider si un média `pending` d'un hommage archivé
  doit être nettoyé. Cela demanderait une nouvelle migration qui assouplisse
  ce seul cas dans `reserve_pending_media_cleanup_v1`.
- **Surveillance :** suivre le nombre de photos de contribution `pending` de plus de 3 h 15,
  qui doit tendre vers zéro une fois le balayage actif.
