# 07-MUSIQUE — « La chanson de sa vie » : la fonctionnalité

Document de référence : ce que vivent la famille et le visiteur, l'architecture,
les preuves, les coûts. Première mission du 31 décembre 2026, mise à jour par la
consolidation 07-MUSIQUE-B du 1er janvier 2027.

État distant, sécurité, LGPL, réserves, ordre d'intégration, retour arrière et
recette : [chef07-musique-b-integration.md](chef07-musique-b-integration.md).

```text
Référentiel QG-BASE-001 lu : oui
Production officielle : nudqzbdfnjzlnyffllgs (non consultée, non modifiée)
Cible de la mission : environnement local isolé
Écriture Supabase autorisée : non
```

## 1. Architecture retenue, et pourquoi

```text
téléphone de la famille                      serveur HERITAGE             Supabase (existant)
fichier choisi ─► lu, coupé à 3 min,   ─►   session et propriété   ─►   fichier privé
                  fondu, mis en MP3         contrôle octet par octet     + déclaration
                                                                                │
visiteur ─► /hommage/<adresse>/musique ─► droits relus à chaque écoute ─► adresse signée, 5 min
```

- **Le son est préparé dans le navigateur de la famille.** Le fichier
  d'origine ne quitte jamais son appareil ; HERITAGE ne reçoit que le résultat,
  2,88 Mo au plus. Ni serveur de traitement, ni service payant, ni fichier
  temporaire à nettoyer chez nous. Coût de traitement : zéro.
- **Le serveur ne fait confiance à rien** : il relit chaque trame et n'accepte
  qu'un MP3 stéréo 44,1 kHz à 128 kbit/s, de trois minutes au plus, sans
  étiquette ni octet étranger.
- **Aucun second système de droits.** Le brouillon et la copie publiée ne
  portent qu'un identifiant, `music.trackId`. La règle existante qui interdit
  tout contenu Premium dans une copie gratuite s'applique donc telle quelle, et
  les moteurs de publication, de conversion, de paiement et d'effacement ne
  sont **pas réécrits** (empreintes vérifiées par le postflight).
- **Même rangement privé que les photos.** La purge de l'effacement définitif
  couvre ainsi la chanson sans nouveau mécanisme.
- **Aucune dépendance ajoutée.** L'encodeur LAME, logiciel libre, est servi à
  part dans `/lame/`, avec ses sources, et chargé seulement quand une famille
  prépare une chanson ; jamais par un visiteur.
- **Les écoutes sont comptées, pas les visiteurs** : combien d'adresses de
  lecture délivrées, par hommage et par jour. Un plafond fait taire la musique
  avant que le quota de Supabase ne mette tout le site en danger.

Rejetés : Spotify et Deezer (décision de la mission) ; un traitement par nos
serveurs (coût, limites de durée, fichiers d'origine à garder puis effacer) ;
le format AAC/M4A (les navigateurs ne savent pas tous l'encoder).

### Qualité du son

| Réglage | Valeur | Raison |
| --- | --- | --- |
| Format | MP3 stéréo, 44,1 kHz, 128 kbit/s constant | lu partout ; poids prévisible |
| Durée | réelle, 180 s au plus | 179,96 s mesurées pour un fichier de quatre minutes |
| Fondus | 2,5 s à l'entrée, 4 s à la fin | le bout à bout donne aussi la transition de boucle |
| Niveau | −20 LUFS, crête limitée à −1,5 dB | un accompagnement, plus doux qu'un service d'écoute |
| Import | 50 Mo au plus | une chanson en WAV passe |

## 2. Ce que vit la famille

Étape facultative A17, après la vidéo, dans les composants du Builder.

- **Importer** depuis le téléphone ou l'ordinateur : MP3, M4A, WAV, FLAC, OGG, Opus, selon ce que lit le navigateur.
- **Écouter avant de confirmer**, exactement ce que les proches entendront.
- **Déclarer** : case jamais cochée d'avance, texte exact de la mission.
- **Remplacer**, avec une nouvelle déclaration ; l'ancienne chanson reste tant que la nouvelle n'est pas confirmée.
- **Supprimer** à tout moment, même suspendue ou retirée.
- **Passer** sans aucun effet sur la publication, puis **retrouver** son choix à la reprise.
- Un refus s'explique en une phrase : fichier vide, trop lourd, muet, protégé, illisible…

La **prévisualisation privée** fait entendre la chanson enregistrée dans le
brouillon, avec la même commande que le public : famille gratuite et Premium.

Une famille gratuite prépare sa chanson ; l'hommage se publie sans elle, et le
récapitulatif le dit (« Reste privé »). Après passage au Premium, rien ne change
en public tant que la famille n'a pas confirmé sa publication.

**Preuve gardée** : compte déclarant, hommage, fichier et son empreinte
SHA-256, date, version du texte (`2027-01`) et langue. La base refuse de la
modifier. **Ce n'est pas une licence acquise par HERITAGE** (réserve R1).

## 3. Ce que vit le visiteur

Arrivée directe sur le HERO. Aucune fenêtre, aucun lecteur, aucune pochette,
aucune redirection.

- **Une seule commande**, en haut à droite, présente pendant toute la visite : un haut-parleur, 36 px visibles dans une zone tactile de 48 px.
- **Elle dit toujours la vérité** : en lecture (ondes), démarrage en cours (ondes qui cherchent), en attente d'un geste (haut-parleur seul, couleurs inversées), silence choisi (croix).
- **Si le navigateur l'autorise**, la musique accompagne dès l'arrivée. **S'il le refuse**, « Écouter sa chanson » s'affiche à côté du haut-parleur, une seule fois, et se replie dès que le visiteur avance. Aucun contournement ; aucun octet de musique n'est alors chargé.
- **Un silence choisi est gardé** sur cet appareil, pour toutes ses visites et tous les hommages publics, et n'est plus jamais suivi d'une invitation. Un refus du navigateur n'est jamais gardé comme un silence. La prévisualisation privée garde son propre choix, sans effet sur l'hommage public, et inversement.
- **Changer de rubrique** n'arrête ni ne recommence rien.
- **Vidéos** : la musique se tait dès qu'une vidéo démarre, garde sa position, et reprend à la fin ou en quittant la rubrique. Jamais deux sons.
- **Onglet caché** : elle se tait, puis reprend au même endroit.

La position, l'invitation, la fin de l'hommage et la prévisualisation privée ont
été reprises après la recette de la PO : voir
[chef07-musique-c-ergonomie.md](chef07-musique-c-ergonomie.md), qui remplace
les mesures et les captures de la première position, en bas à droite.

## 4. Signalements et administration

- **Signaler la musique** : lien discret tout en bas de l'hommage, sous la signature « HERITAGE Hommage » qui clôt tous les hommages. Le lien n'apparaît que si une musique publique est concernée. Un motif suffit ; message et adresse sont facultatifs, effacés douze mois après la clôture. Cinq signalements par hommage et 200 pour tout le site, par 24 heures.
- **`/admin/musique`**, dans l'administration existante : signalements d'abord, écoute du fichier, déclaration complète, historique, écoutes du jour et du mois. Un signalement ou des écoutes inhabituelles arrivent aussi dans les notifications.
- **Suspendre** (effet immédiat, hommage entier), **remettre**, **retirer un fichier** (définitif), **clore**. Chaque intervention est tracée dans le journal d'administration.
- L'hommage reste toujours en ligne. **Republier ne réactive rien** : seule l'administration lève une suspension, et un fichier retiré ne revient dans aucun hommage du même compte.

Une écoute déjà commencée peut finir : son adresse vit cinq minutes, et le
réseau de diffusion de Supabase peut garder le fichier cinq minutes de plus à
cette même adresse. Pour une coupure certaine, **retirer le fichier** : son
effacement vide ce cache en une minute environ
([documentation Supabase](https://supabase.com/docs/guides/storage/cdn/smart-cdn)).

## 5. Cycle de vie

- Protections et limites : document d'intégration, § 7.
- Nettoyage horaire, dans la tâche existante : import abandonné (1 h), chanson remplacée, retirée, ou jamais gardée (24 h).
- Effacement définitif : fichiers par la purge existante, puis les lignes musicales.

## 6. Résultats des essais

### Première mission

Code `80e0ad05b22af7fbf23a61ca709e8100f82ce8c5`. Les contrôles rejoués depuis sur
le code final sont dans le document d'intégration, § 4.

Environnement : vraie base, vraie connexion et vrai stockage Supabase, en
conteneurs locaux ; site construit comme pour la production ; trois moteurs de
navigateur sous Linux (Chromium, Firefox 155, WebKit 26.6).

| Essai | Résultat |
| --- | --- |
| `npm ci`, `lint`, `test`, `next typegen`, `tsc --noEmit`, `build` | les six à 0 ; 10 374 tests réussis, 0 échec, 32 ignorés par conception ; 0 erreur de lint |
| Tests unitaires propres à la musique | 117, inclus ci-dessus |
| Contrats SQL du dépôt, `npm run db:test` | 3 068 réussis, 0 échec, dont 68 pour la musique |
| Postflight sur l'image PostgreSQL 17 de Supabase | 26 OK, 0 ECHEC |
| Parcours famille et administration (53 contrôles) | Chromium 53, Firefox 53, WebKit 53 |
| Parcours visiteur (32 contrôles) | Chromium 32, Firefox 32, WebKit 32 |
| Commande ne couvrant rien (273 mesures) | Chromium 273, WebKit 273 |
| Octets servis, boucles comprises | trois moteurs (§ 8) |

| Exigence de la mission | Preuve |
| --- | --- |
| Imports valides | MP3, WAV, FLAC, OGG, Opus, M4A, mono 22 kHz : préparés dans les trois moteurs |
| Imports refusés | texte et photo renommés en MP3, vide, plus de 50 Mo, moins de 3 s, muet : message adapté à chacun |
| Moins et plus de 180 s | 12 s rendues à moins de 0,2 s près ; quatre minutes ramenées à trois |
| Remplacement, suppression, reprise, déclaration | parcours famille, avec contrôle de la base et des fichiers restants |
| Gratuit sans musique, Premium avec, conversion, republication | parcours famille, puis contrat SQL |
| Retrait par l'administration, isolation entre familles | idem ; lecture, envoi et suppression croisés : 404, 404, 404 |
| Lecture continue, boucle, vidéos, silence, lecture automatique | parcours visiteur, démarrage autorisé **et** refusé |
| Clavier et lecteurs d'écran | commande au clavier, nom et état annoncés, axe sans violation, 44 px, mouvement réduit. **Aucun lecteur d'écran réel** |
| Non-régression | suite complète du dépôt |

Préparer un WAV de quatre minutes prend ici 3 à 8 secondes selon le moteur. Un
téléphone modeste sera plus lent : à relever pendant la recette.

### Ce que les essais ont corrigé

- Un nom trop large sur téléphone et tablette : la commande y était devenue une note seule. Elle est aujourd'hui en haut à droite (§ 3).
- **Une page figée dans WebKit** quand la chanson était rechargée au moment même d'une erreur de lecture : 4 sessions sur 32. Le rechargement attend désormais un instant, dans l'atelier et chez le visiteur. Contrôle : 40 sessions, 560 écoutes, **aucune page figée**.
- Dans ces 560 écoutes, 17 n'ont pas démarré au premier appui. Le même défaut se produit dans WebKit pour Linux sur une page vide, sans HERITAGE ; la famille voit un message et peut appuyer de nouveau (réserve R15).

### Reste à qualifier sur de vrais appareils

iPhone et iPad (Safari), Android (Chrome), Safari sur Mac, VoiceOver, TalkBack,
NVDA ; appel entrant, verrouillage, casque débranché ; import depuis
l'application Fichiers ; niveau sonore à l'oreille ; envoi et nettoyage horaire
sur Netlify ; cache réel de Supabase.

## 7. Captures

Dans `docs/validation/07-musique/`. Hommages d'essai fictifs, photo de
démonstration du dépôt, sons et film synthétiques : aucune œuvre de tiers.
Celles où l'on voit la commande montrent sa première position ; les captures
actuelles sont dans `docs/validation/07-musique-c/`.

| Fichier | Contenu |
| --- | --- |
| [atelier-mobile.jpg](validation/07-musique/atelier-mobile.jpg) | étape, refus, écoute et déclaration, chanson gardée |
| [publication-mobile.jpg](validation/07-musique/publication-mobile.jpg) | récapitulatif gratuit, hommage gratuit sans musique, publication des modifications |
| [visiteur-mobile.jpg](validation/07-musique/visiteur-mobile.jpg) | arrivée, musique active, vidéo en lecture |
| [apparences-mobile.jpg](validation/07-musique/apparences-mobile.jpg) | Intemporel clair et sombre, Épure, cultures |
| [apparences-tablette.jpg](validation/07-musique/apparences-tablette.jpg) | les mêmes familles, tablette debout |
| [visiteur-desktop-intemporel.jpg](validation/07-musique/visiteur-desktop-intemporel.jpg), [visiteur-desktop-epure.jpg](validation/07-musique/visiteur-desktop-epure.jpg), [visiteur-desktop-culturel.jpg](validation/07-musique/visiteur-desktop-culturel.jpg) | ordinateur, 1440 × 900 |
| [telephone-couche-epure.jpg](validation/07-musique/telephone-couche-epure.jpg) | la limite signalée au § 3 |
| [signalement-et-moderation-mobile.jpg](validation/07-musique/signalement-et-moderation-mobile.jpg) | signalement, chanson suspendue, chanson retirée |
| [administration-desktop.jpg](validation/07-musique/administration-desktop.jpg), [administration-historique-desktop.jpg](validation/07-musique/administration-historique-desktop.jpg) | `/admin/musique` |

## 8. Estimation économique sur dix ans

### Ce qui coûte

| Poste | Calcul | Tarif public relevé le 1er janvier 2027 |
| --- | --- | --- |
| Écoutes | 2,88 Mo par lecture entière, servis par Supabase directement | 0,09 $ par Go ([Supabase, trafic](https://www.supabase.com/docs/guides/platform/manage-your-usage/egress)) |
| Fichiers gardés | 2,88 Mo par chanson | 0,0213 $ par Go et par mois ([Supabase, tarifs](https://supabase.com/pricing)) |
| Netlify | une petite redirection par écoute ; le fichier une fois, à l'import | 10 $ les 1 500 crédits ; 20 crédits par Go, 2 pour 10 000 requêtes, 10 par Go-heure ([Netlify, crédits](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/how-credits-work/)) |
| Traitement | navigateur de la famille | 0 $ |
| Base | environ 1 Ko par chanson | négligeable |

Choix prudents : **le quota inclus n'est pas déduit** (250 Go de trafic et
100 Go de fichiers par mois dans l'offre Pro de Supabase, partagés avec les
photos). Le tarif réduit du cache (0,03 $) n'est pas retenu non plus : chaque
visite a sa propre adresse signée, et une
[adresse nouvelle n'est jamais en cache](https://supabase.com/docs/guides/storage/cdn/smart-cdn).
Toutes les chansons sont comptées à trois minutes, et deux chansons préparées
jamais publiées sont gardées pour une publiée.

### Hypothèses de fréquentation, par hommage, sur dix ans

| Niveau | Visites | Visiteurs qui écoutent | Lectures entières par écoute |
| --- | ---: | ---: | ---: |
| faible | 200 | 40 % | 1,5 |
| moyenne | 1 000 | 50 % | 1,5 |
| forte | 5 000 | 60 % | 2 |
| extrême (personnalité connue) | 20 000 | 60 % | 5 |

Ce sont des hypothèses de travail, pas des mesures de HERITAGE.

### Résultats, en dollars hors taxes, cumulés sur dix ans

| Hommages | Fréquentation | Trafic total | Trafic par mois | Fichiers à dix ans | Écoutes | Stockage | Netlify | **Total** | Par hommage |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | faible | 35 Go | 0,3 Go | 0,9 Go | 3 $ | 1 $ | 0 $ | **4 $** | 0,04 $ |
| 100 | moyenne | 216 Go | 1,8 Go | 0,9 Go | 19 $ | 1 $ | 1 $ | **21 $** | 0,21 $ |
| 100 | forte | 1 728 Go | 14,4 Go | 0,9 Go | 156 $ | 1 $ | 4 $ | **161 $** | 1,61 $ |
| 100 | extrême | 17 280 Go | 144 Go | 0,9 Go | 1 555 $ | 1 $ | 43 $ | **1 599 $** | 15,99 $ |
| 1 000 | faible | 346 Go | 2,9 Go | 8,6 Go | 31 $ | 11 $ | 2 $ | **44 $** | 0,04 $ |
| 1 000 | moyenne | 2 160 Go | 18,0 Go | 8,6 Go | 194 $ | 11 $ | 7 $ | **212 $** | 0,21 $ |
| 1 000 | forte | 17 280 Go | 144 Go | 8,6 Go | 1 555 $ | 11 $ | 44 $ | **1 610 $** | 1,61 $ |
| 1 000 | extrême | 172 800 Go | 1 440 Go | 8,6 Go | 15 552 $ | 11 $ | 427 $ | **15 990 $** | 15,99 $ |
| 10 000 | faible | 3 456 Go | 28,8 Go | 86,4 Go | 311 $ | 110 $ | 22 $ | **443 $** | 0,04 $ |
| 10 000 | moyenne | 21 600 Go | 180 Go | 86,4 Go | 1 944 $ | 110 $ | 66 $ | **2 121 $** | 0,21 $ |
| 10 000 | forte | 172 800 Go | 1 440 Go | 86,4 Go | 15 552 $ | 110 $ | 439 $ | **16 101 $** | 1,61 $ |
| 10 000 | extrême | 1 728 000 Go | 14 400 Go | 86,4 Go | 155 520 $ | 110 $ | 4 267 $ | **159 897 $** | 15,99 $ |

« Extrême » suppose que **tous** les hommages sont très visités : c'est une
borne, pas une prévision. Pour un Premium à 119 € TTC, la musique coûte
environ 0,20 $ avec une fréquentation moyenne et 1,60 $ avec une forte, pour dix
ans.

### Effet de la boucle, mesuré

Octets réellement servis par le stockage pour une chanson de trois minutes :

| Navigateur d'essai | Première écoute | Après trois boucles |
| --- | ---: | ---: |
| Chromium | 1 fichier | 1 fichier |
| Firefox | 1 fichier | 1 fichier |
| WebKit pour Linux | 1 fichier | **environ 5 fichiers** |

WebKit relit le fichier à chaque tour. Si Safari fait de même, une visite de
vingt minutes coûte environ sept lectures : 0,002 $. À mesurer sur un iPhone.

### Abus et plafonds

Une écoute comptée pèse un fichier au plus. Au plafond du mois, 50 000 écoutes
pour tout le site, le trafic compté est de 144 Go, soit 13 $ hors quota. Ce qui
échappe au compte, les alertes et la conduite à tenir : document d'intégration,
§ 9. Une chanson jamais publiée coûte moins d'un centime en dix ans.

Aucun abonnement n'est nécessaire, aucun n'a été souscrit.
