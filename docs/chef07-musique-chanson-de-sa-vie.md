# 07-MUSIQUE — « La chanson de sa vie » : rapport unique à Chef 07

Mission du 31 décembre 2026, GO développement complet en local. Rapport du 1er janvier 2027.

```text
Référentiel QG-BASE-001 lu : oui
Production officielle : nudqzbdfnjzlnyffllgs (non consultée, non modifiée)
Cible de la mission : environnement local isolé
Écriture Supabase autorisée : non
```

## 1. Conclusion

La fonctionnalité est complète et jouable en local, de l'import par la famille
jusqu'au retrait par l'administration. **Elle n'est pas en production** : aucun
push, aucune PR, aucune migration appliquée à Supabase, aucun déploiement,
aucune dépense, aucun contact extérieur.

Trois points attendent une décision ou un geste humain :

1. **la position et l'allure de la commande** : validation esthétique de la PO (§ 5) ;
2. **les essais sur de vrais appareils** : iPhone, Android, Safari sur Mac (§ 12).
   Rien n'a été exécuté sur un appareil physique ;
3. **la durée de conservation des déclarations** après l'effacement définitif
   d'un hommage : aujourd'hui, elles partent avec lui. À trancher par Chef 14
   (réserve R2).

## 2. Référentiel vérifié avant d'écrire

| Point | Constat |
| --- | --- |
| `origin/main` | `10513142027a087663ca244ba47abb443eb16dae`, identique à la mission ; relu le 1er janvier 2027, inchangé |
| Migrations du dépôt | 104 avant la mission, 106 après |
| PR #206 INFLUENCE-01 | ouverte, tête `0c407e8433332da36ab0ef6a2cce105384226f0c`, **non touchée** |
| Identifiants | INFLUENCE-01 : `20261231090000`, `20261231100000` ; musique : `20270101090000`, `20270101100000`, postérieurs et sans collision |
| Branche locale | `chef07/07-musique`, née de ce `main` |

Aucune divergence : aucun STOP. Supabase B n'a pas été interrogé ; les 104
migrations constatées sont celles du dépôt.

## 3. Architecture retenue, et pourquoi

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
- **Une dépendance ajoutée** : `wasm-media-encoders` 0.7.0, gratuite, figée,
  chargée seulement quand une famille prépare une chanson (87 Ko compressés) ;
  jamais par un visiteur. Elle contient l'encodeur LAME (réserve R5).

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

## 4. Ce que vit la famille

Étape facultative A17, après la vidéo, dans les composants du Builder.

- **Importer** depuis le téléphone ou l'ordinateur : MP3, M4A, WAV, FLAC, OGG, Opus, selon ce que lit le navigateur.
- **Écouter avant de confirmer**, exactement ce que les proches entendront.
- **Déclarer** : case jamais cochée d'avance, texte exact de la mission.
- **Remplacer**, avec une nouvelle déclaration ; l'ancienne chanson reste tant que la nouvelle n'est pas confirmée.
- **Supprimer** à tout moment, même suspendue ou retirée.
- **Passer** sans aucun effet sur la publication, puis **retrouver** son choix à la reprise.
- Un refus s'explique en une phrase : fichier vide, trop lourd, muet, protégé, illisible…

Une famille gratuite prépare sa chanson ; l'hommage se publie sans elle, et le
récapitulatif le dit (« Reste privé »). Après passage au Premium, rien ne change
en public tant que la famille n'a pas confirmé sa publication.

**Preuve gardée** : compte déclarant, hommage, fichier et son empreinte
SHA-256, date, version du texte (`2027-01`) et langue. La base refuse de la
modifier. **Ce n'est pas une licence acquise par HERITAGE** (réserve R1).

## 5. Ce que vit le visiteur

Arrivée directe sur le HERO. Aucune fenêtre, aucun lecteur, aucune pochette,
aucune redirection.

- **Une seule commande** : une note de musique, « Écouter sa chanson » ou « Couper la musique ».
- **Si le navigateur l'autorise**, la musique accompagne dès l'arrivée. **S'il le refuse**, la commande attend, sans contournement ; aucun octet de musique n'est alors chargé.
- **Son silence est gardé** sur cet appareil, pour toutes ses visites et tous les hommages.
- **Changer de rubrique** n'arrête ni ne recommence rien.
- **Vidéos** : la musique se tait dès qu'une vidéo démarre, garde sa position, et reprend à la fin ou en quittant la rubrique. Jamais deux sons.
- **Onglet caché** : elle se tait, puis reprend au même endroit.

### Position proposée, à valider par la PO

Coin inférieur droit, 44 × 44 px, dans la matière du lien de retour de la
famille. À partir de 1024 px de large, elle dit aussi son nom tant qu'elle
attend ; en dessous, un léger halo la signale deux fois.

Ma première version affichait son nom partout. **La mesure l'a refusée** : sur
téléphone et tablette, elle couvrait un nom ou une date. La version remise a été
mesurée sur 21 apparences (Intemporel clair et sombre, Épure, chacun en
universel, musulman, juif, chrétien, indien, africain, et avec un nom long) et
13 écrans, de 320 × 568 à 1920 × 1080 : **à l'arrivée, aucun texte ni aucune
commande recouverts, 273 mesures sur 273**, dans Chromium et dans WebKit.

Aucun Master ni HERO n'a été modifié. Deux limites à regarder : pendant le
défilement, la note passe au-dessus des rubriques, comme toute commande fixe ;
et sur un téléphone couché, en Épure, le portrait remplit tout l'écran : la note
est alors posée dans son coin, loin du visage.

## 6. Signalements et administration

- **Signaler la musique** : lien discret tout en bas de l'hommage. Un motif suffit ; message et adresse sont facultatifs, effacés douze mois après la clôture. Cinq signalements par hommage et 200 pour tout le site, par 24 heures.
- **`/admin/musique`**, dans l'administration existante : signalements d'abord, écoute du fichier, déclaration complète, historique. Un signalement arrive aussi dans les notifications.
- **Suspendre** (effet immédiat, hommage entier), **remettre**, **retirer un fichier** (définitif), **clore**. Chaque intervention est tracée dans le journal d'administration.
- L'hommage reste toujours en ligne. **Republier ne réactive rien** : seule l'administration lève une suspension, et un fichier retiré ne revient pas.

Une écoute déjà commencée peut finir : son adresse vit cinq minutes, et le
réseau de diffusion de Supabase peut garder le fichier cinq minutes de plus à
cette même adresse. Pour une coupure certaine, **retirer le fichier** : son
effacement vide ce cache en une minute environ
([documentation Supabase](https://supabase.com/docs/guides/storage/cdn/smart-cdn)).

## 7. Sécurité et cycle de vie

- Quatre tables fermées à tous les rôles ; neuf fonctions réservées au serveur, qui revérifient le propriétaire. Aucune clé ni adresse de fichier dans la page.
- Une famille n'atteint ni n'écoute la chanson d'une autre (réponse 404, sans motif).
- Lecture publique : publié, Premium en vigueur, visible, ni suspendu ni retiré ; relu avant **et** après la signature, jamais au-delà du terme Premium.
- Vingt imports par hommage et par 24 heures.
- Nettoyage horaire, dans la tâche existante : import abandonné (1 h), chanson remplacée, retirée, ou jamais gardée (24 h).
- Effacement définitif : fichiers par la purge existante, puis les lignes musicales.

## 8. Migrations

| Fichier | Rôle |
| --- | --- |
| `20270101090000_chef07_music.sql` | tables, fonctions, gardes, type `audio/mpeg` du rangement privé |
| `20270101100000_chef07_music_notifications.sql` | le signalement dans les notifications d'administration |

Additives. Chacune a son retour arrière, qui **refuse** de s'appliquer dès
qu'une chanson existe. Préflight et postflight en lecture seule :
`supabase/verifications/chef07_music_preflight.sql` et `chef07_music_postflight.sql`.

## 9. Résultats des essais

### Réellement exécutés, le 1er janvier 2027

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
| Octets servis, boucles comprises | trois moteurs (§ 11) |
| Fusion à blanc avec INFLUENCE-01 | voir ci-dessous |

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

- Un nom trop large sur téléphone et tablette : la commande y est devenue une note seule (§ 5).
- **Une page figée dans WebKit** quand la chanson était rechargée au moment même d'une erreur de lecture : 4 sessions sur 32. Le rechargement attend désormais un instant, dans l'atelier et chez le visiteur. Contrôle : 40 sessions, 560 écoutes, **aucune page figée**.
- Dans ces 560 écoutes, 17 n'ont pas démarré au premier appui. Le même défaut se produit dans WebKit pour Linux sur une page vide, sans HERITAGE ; la famille voit un message et peut appuyer de nouveau (réserve R15).

### Fusion à blanc avec INFLUENCE-01

Essayée dans une copie jetable, sans rien écrire sur la PR #206.

- Aucun conflit de texte ; 108 migrations ; lint, types, construction et 10 475 tests réussis.
- **Les contrats SQL échouent sans un ajustement.** Le contrôle d'INFLUENCE-01 compare toutes les fonctions de la base avant et après ses migrations, mais il applique d'abord toutes celles du dépôt : n'importe quelle migration postérieure le fait échouer, musicale ou non. Il suffit de l'arrêter juste après les siennes, dans `scripts/db/test-local.sh` :

```bash
    # à la fin de la boucle « for f in "$MIGRATIONS_DIR"/*.sql » d'INFLUENCE-01
    case "$f" in *_chef10_influence01_partner_functions.sql) break;; esac
```

- Avec ces lignes, essayées dans la copie : 3 069 contrôles réussis, 0 échec. C'est un contrôle de test ; aucune fonction commerciale n'est modifiée.

### Reste à qualifier sur de vrais appareils

iPhone et iPad (Safari), Android (Chrome), Safari sur Mac, VoiceOver, TalkBack,
NVDA ; appel entrant, verrouillage, casque débranché ; import depuis
l'application Fichiers ; niveau sonore à l'oreille ; envoi et nettoyage horaire
sur Netlify ; cache réel de Supabase.

## 10. Captures

Dans `docs/validation/07-musique/`. Hommages d'essai fictifs, photo de
démonstration du dépôt, sons et film synthétiques : aucune œuvre de tiers.

| Fichier | Contenu |
| --- | --- |
| [atelier-mobile.jpg](validation/07-musique/atelier-mobile.jpg) | étape, refus, écoute et déclaration, chanson gardée |
| [publication-mobile.jpg](validation/07-musique/publication-mobile.jpg) | récapitulatif gratuit, hommage gratuit sans musique, publication des modifications |
| [visiteur-mobile.jpg](validation/07-musique/visiteur-mobile.jpg) | arrivée, musique active, vidéo en lecture |
| [apparences-mobile.jpg](validation/07-musique/apparences-mobile.jpg) | Intemporel clair et sombre, Épure, cultures |
| [apparences-tablette.jpg](validation/07-musique/apparences-tablette.jpg) | les mêmes familles, tablette debout |
| [visiteur-desktop-intemporel.jpg](validation/07-musique/visiteur-desktop-intemporel.jpg), [visiteur-desktop-epure.jpg](validation/07-musique/visiteur-desktop-epure.jpg), [visiteur-desktop-culturel.jpg](validation/07-musique/visiteur-desktop-culturel.jpg) | ordinateur, 1440 × 900 |
| [telephone-couche-epure.jpg](validation/07-musique/telephone-couche-epure.jpg) | la limite signalée au § 5 |
| [signalement-et-moderation-mobile.jpg](validation/07-musique/signalement-et-moderation-mobile.jpg) | signalement, chanson suspendue, chanson retirée |
| [administration-desktop.jpg](validation/07-musique/administration-desktop.jpg), [administration-historique-desktop.jpg](validation/07-musique/administration-historique-desktop.jpg) | `/admin/musique` |

## 11. Estimation économique sur dix ans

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

### Abus

Un million de téléchargements malveillants représentent 2 880 Go, soit environ
260 $. Il n'y a pas de plafond par visiteur : la parade est une alerte de
consommation, puis la suspension de la musique concernée, effective en dix
minutes au plus (§ 6). Côté familles : 20 imports par jour et par hommage, 2,9 Mo
chacun, et les fichiers non gardés effacés sous 24 heures. Une chanson jamais
publiée coûte moins d'un centime en dix ans.

Aucun abonnement n'est nécessaire, aucun n'a été souscrit.

## 12. Carnet cumulatif des réserves

| N° | Réserve | Qui |
| --- | --- | --- |
| R1 | **La déclaration de la famille n'est pas une licence.** HERITAGE ne dispose d'aucune autorisation de diffusion musicale (auteurs, éditeurs, producteurs). Conformément à la rectification de Chef 14, aucun verrou juridique n'est ajouté | Chef 14 |
| R2 | À l'effacement définitif d'un hommage, la déclaration et les signalements partent avec lui, comme le reste. S'il faut garder cette preuve plus longtemps, c'est une décision de conservation de données | Chef 14 |
| R3 | **Appareils physiques non essayés** : iPhone, iPad, Android, Safari sur Mac, lecteurs d'écran VoiceOver, TalkBack et NVDA. Le moteur WebKit essayé ici est celui de Linux, pas Safari | PO |
| R4 | Import M4A, format courant sur iPhone : prouvé dans les trois moteurs d'essai, pas sur Safari | PO |
| R5 | L'encodeur LAME embarqué est sous licence LGPL (l'enveloppe est MIT). Une mention dans les informations légales est à prévoir | Chef 14 |
| R6 | Validation esthétique de la commande, et du niveau sonore à l'oreille, avec de vraies chansons autorisées | PO |
| R7 | Sur iPhone, une page ne peut pas régler le volume : la reprise après une vidéo y est directe, sans montée progressive | connu |
| R8 | La Visionneuse photo et les fenêtres natives passent au-dessus de la commande : il faut les fermer pour couper la musique | PO |
| R9 | Une vidéo en pause **sous les yeux du visiteur** garde le silence ; la musique reprend quand il s'éloigne | choix à confirmer, PO |
| R10 | Un fichier retiré ne peut pas revenir à l'identique dans le même hommage ; un fichier modifié, si. L'administration garde la suspension | QG |
| R11 | L'audit historique `030_postflight.sql`, non modifiable, signalera désormais une ligne attendue : le type `audio/mpeg`. Le contrat SQL n'accepte que celle-là | QG |
| R12 | Les hommages en cours verront une étape facultative de plus ; la barre de progression est recalculée (contributions 3, vidéo 3, musique 2) | PO |
| R13 | Envoi de 2,88 Mo à travers une fonction Netlify : sous la limite annoncée d'environ [4,5 Mo par envoi](https://www.netlify.com/knowledge-base/how-to-add-a-backend-api-endpoint-with-netlify-functions/), non essayé sur la vraie plateforme | intégration |
| R14 | Onglet caché : essayé par simulation, pas avec un vrai verrouillage d'écran | PO |
| R15 | Dans WebKit pour Linux, l'écoute d'un fichier local échoue au hasard, même hors de HERITAGE (§ 9). À observer sur Safari | PO |
| R16 | Trafic : aucun plafond par visiteur. Prévoir une alerte de consommation Supabase (§ 11) | QG |
| R17 | Deux essais internes préexistants à connaître : le contrôle SQL d'INFLUENCE-01 (§ 9) ; et une aide de `test-local.sh` qui, sur une machine très chargée, peut signaler à tort un échec (environ 1 cas sur 4 000, reproduit). Relancer suffit ; non modifiée, hors périmètre | QG |

## 13. Recette de la PO

Environ quarante minutes, sur la préproduction que Chef 07 désignera, avec des
fichiers dont l'utilisation est autorisée.

**Téléphone, atelier**

1. Ouvrir un hommage gratuit, aller à « La chanson de sa vie ». Le ton convient-il ?
2. Importer une chanson de plus de trois minutes. L'écouter jusqu'au bout : début, fin, niveau.
3. Confirmer sans cocher la case : refus clair. Cocher, confirmer.
4. Quitter, revenir : la chanson est là. La remplacer, puis la supprimer, puis en remettre une.
5. Publier l'hommage gratuit : la page publique est silencieuse et sans commande.

**Passage au Premium**

6. Passer l'hommage au Premium : toujours silencieux. Publier : la musique est là.
7. Remplacer la chanson sans publier : le public entend toujours l'ancienne.

**Visiteur, sur iPhone, Android et ordinateur**

8. Arriver sur l'hommage : HERO intact, commande discrète, nom, dates et portrait dégagés.
9. Lancer, parcourir toutes les rubriques, ouvrir l'Album : la musique continue.
10. Lancer une vidéo, puis une seconde, puis en fermer une en cours : jamais deux sons.
11. Couper, fermer, revenir : le silence est respecté.
12. Verrouiller le téléphone, recevoir un appel, débrancher le casque.
13. Refaire 8 à 11 avec VoiceOver ou TalkBack, et au clavier.

**Administration**

14. Signaler, suspendre, republier : toujours silencieux. Remettre. Retirer : l'hommage reste en ligne.

## 14. Conditions d'une future intégration

1. GO explicite de Chef 07, validation de la PO (§ 13), R1 et R2 lues par Chef 14.
2. Repartir du `main` du jour. Si INFLUENCE-01 est fusionnée avant, reprendre aussi l'ajustement de son contrôle SQL (§ 9) ; si c'est la musique qui passe d'abord, l'ajustement revient à la PR #206, et ses deux migrations, aux dates plus anciennes, seront à appliquer nommément.
3. PR et CI vertes. Aucun asset supprimé.
4. **La base avant le code** : préflight sans ECHEC, les deux migrations, postflight sans ECHEC, sur la cible nommée par le GO.
5. Déployer, puis refaire les points 2, 6, 8, 10 et 14 de la recette.
6. Poser l'alerte de consommation (R16) et la mention LAME (R5).

**Retour arrière** : retirer le code suffit à faire taire toute musique. Essayé
avec le site d'avant la mission sur la base migrée : 23 hommages musicaux sur 23
restent en ligne, silencieux ; une famille modifie son texte et republie ; sa
chanson reste dans son brouillon. Une republication faite pendant cette période
sort sans musique : il faudra republier ensuite. Les scripts SQL de retour ne
servent que si aucune chanson n'a été importée.

## 15. Fichiers, empreintes et candidat

Commit de code : `80e0ad05b22af7fbf23a61ca709e8100f82ce8c5`, né de `10513142027a087663ca244ba47abb443eb16dae`.
58 fichiers ajoutés, 56 modifiés, aucun supprimé. Ce rapport et les captures sont dans le commit suivant ; son SHA et celui du bundle accompagnent la remise.

**Base de données**

- ajoutés : `scripts/db/music-contract.sh`, `supabase/migrations/20270101090000_chef07_music.sql`, `supabase/migrations/20270101100000_chef07_music_notifications.sql`, `supabase/rollbacks/20270101090000_chef07_music.down.sql`, `supabase/rollbacks/20270101100000_chef07_music_notifications.down.sql`, `supabase/verifications/chef07_music_postflight.sql`, `supabase/verifications/chef07_music_preflight.sql`
- modifiés : `scripts/db/test-local.sh`

**Atelier de la famille**

- ajoutés : `app/builder/[memorialId]/musique/route.test.ts`, `app/builder/[memorialId]/musique/route.ts`, `components/builder/MusicStep.module.css`, `components/builder/MusicStep.test.tsx`, `components/builder/MusicStep.tsx`, `components/builder/SongListener.tsx`, `lib/builder/guided-flow/music-step.test.ts`, `lib/builder/guided-flow/music-step.ts`
- modifiés : `app/builder/[memorialId]/comparison-actions.test.ts`, `app/builder/[memorialId]/comparison-actions.ts`, `app/builder/[memorialId]/page.test.tsx`, `app/builder/[memorialId]/page.tsx`, `app/builder/[memorialId]/preview-actions.ts`, `app/builder/demo/page.tsx`, `components/builder/guest/GuestBuilderRuntime.test.tsx`, `components/builder/guest/GuestBuilderRuntime.tsx`, `components/builder/guest/guest-import-graph.test.ts`, `components/builder/journey/ResumeWelcome.test.tsx`, `components/builder/preview/PublicationRecap.tsx`, `lib/builder/guided-flow/contributions-step.test.ts`, `lib/builder/guided-flow/human-steps.test.ts`, `lib/builder/guided-flow/human-steps.ts`, `lib/builder/guided-flow/journey-locks.ts`, `lib/builder/guided-flow/journey.test.ts`, `lib/builder/guided-flow/journey.ts`, `lib/builder/guided-flow/navigation.test.ts`, `lib/builder/guided-flow/progress-weights.test.ts`, `lib/builder/guided-flow/progress-weights.ts`, `lib/builder/guided-flow/step-states.ts`, `lib/guest-draft/guest-journey.test.ts`, `lib/guest-draft/guest-transfer-plan.ts`

**Musique : préparation, contrôle, droits**

- ajoutés : `lib/memorial/music/load-song-step.ts`, `lib/memorial/music/loudness.ts`, `lib/memorial/music/mp3-frames.ts`, `lib/memorial/music/prepare-song.ts`, `lib/memorial/music/rights-declaration.ts`, `lib/memorial/music/server-songs.test.ts`, `lib/memorial/music/server-songs.ts`, `lib/memorial/music/song-audio.test.ts`, `lib/memorial/music/song-content.ts`, `lib/memorial/music/song-publication.test.ts`, `lib/memorial/music/song-reports.ts`, `lib/memorial/music/song-rules.ts`, `lib/memorial/music/song-source.ts`, `lib/memorial/music/song-transfer.ts`

**Page publique et signalement**

- ajoutés : `app/hommage/[slug]/musique/route.test.ts`, `app/hommage/[slug]/musique/route.ts`, `app/hommage/[slug]/musique/signaler/actions.ts`, `app/hommage/[slug]/musique/signaler/page.module.css`, `app/hommage/[slug]/musique/signaler/page.test.tsx`, `app/hommage/[slug]/musique/signaler/page.tsx`, `components/memorial/music/MemorialMusic.module.css`, `components/memorial/music/MemorialMusic.test.tsx`, `components/memorial/music/MemorialMusic.tsx`, `components/memorial/music/song-player.ts`
- modifiés : `app/hommage/[slug]/page.module.css`, `app/hommage/[slug]/page.test.tsx`, `app/hommage/[slug]/page.tsx`, `components/memorial/secondary-page/SecondaryPage.test.tsx`, `components/memorial/secondary-page/SecondaryPage.tsx`, `lib/memorial/public/load-public-memorial.ts`

**Administration**

- ajoutés : `app/admin/musique/MusicCard.tsx`, `app/admin/musique/MusicIntervention.tsx`, `app/admin/musique/[memorialId]/[musicId]/route.ts`, `app/admin/musique/actions.ts`, `app/admin/musique/page.module.css`, `app/admin/musique/page.test.tsx`, `app/admin/musique/page.tsx`, `lib/admin/memorial-music-session.ts`, `lib/admin/memorial-music.ts`
- modifiés : `app/admin/_components/AdminShell.tsx`, `app/admin/notifications/labels.ts`, `app/admin/notifications/page.test.tsx`, `lib/admin/notifications.test.ts`, `lib/admin/notifications.ts`

**Publication existante**

- modifiés : `lib/adapters/supabase/memorial-publication-repository.ts`, `lib/memorial/edit-authorization.ts`, `lib/memorial/edit-mutations-hero-photo.test.ts`, `lib/memorial/publication-policy.ts`, `lib/memorial/publication-preview-types.ts`, `lib/memorial/publication-preview.ts`, `lib/memorial/publication-recap.ts`, `lib/memorial/publish-from-preview.ts`, `lib/memorial/republication.ts`, `lib/memorial/server-publication.ts`, `lib/memorial/server-republication.ts`, `lib/memorial/unpublished-changes.ts`, `lib/owner/load-tribute-stages.test.ts`

**Nettoyage horaire**

- modifiés : `lib/media/netlify-media-sweep.test.ts`, `netlify/functions/media-sweep.mts`

**Langues**

- modifiés : `lib/i18n/dictionaries/en.ts`, `lib/i18n/dictionaries/es.ts`, `lib/i18n/dictionaries/fr.ts`, `lib/i18n/keys.ts`

**Essais locaux**

- ajoutés : `scripts/local-e2e/musique/README.md`, `scripts/local-e2e/musique/alias.mjs`, `scripts/local-e2e/musique/apparences.cjs`, `scripts/local-e2e/musique/audios.sh`, `scripts/local-e2e/musique/commun.cjs`, `scripts/local-e2e/musique/famille.cjs`, `scripts/local-e2e/musique/passerelle.mjs`, `scripts/local-e2e/musique/seed.ts`, `scripts/local-e2e/musique/trafic.cjs`, `scripts/local-e2e/musique/visiteur.cjs`

**Dépendance**

- modifiés : `package-lock.json`, `package.json`

### SHA-256

Liste complète, captures comprises : `docs/validation/07-musique/SHA256SUMS`.

| Fichier | SHA-256 |
| --- | --- |
| `supabase/migrations/20270101090000_chef07_music.sql` | `0686a28dbfe360892cd12fcd6e7244703a6eae1645e3ce7b47ddd66928515359` |
| `supabase/migrations/20270101100000_chef07_music_notifications.sql` | `6c7c2628273ec12a353e626ec5ae9d7578012626d017b3d5d515fe4432c5f99f` |
| `supabase/rollbacks/20270101090000_chef07_music.down.sql` | `4e4f6effb677776aeabc6f80633f4e9971b54a0160323eb73627da8ade5cd22e` |
| `supabase/rollbacks/20270101100000_chef07_music_notifications.down.sql` | `0f880b56827d3a379f85f87fccedaf95bed8b45600b0139124d6f2d28baf2f1b` |
| `supabase/verifications/chef07_music_postflight.sql` | `f008eee47603163256eb1c7d4e6e09f00efda4bfbdcd75fd885752a1c7b283f2` |
| `supabase/verifications/chef07_music_preflight.sql` | `0155660cce6754aa5967a49a4f2a0297f7863f492a69352e24c0b13012b8ba07` |
