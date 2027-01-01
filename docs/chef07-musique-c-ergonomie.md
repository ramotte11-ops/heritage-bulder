# 07-MUSIQUE-C — Perfectionnement ergonomique après recette PO

Rapport unique à Chef 07. Mission du 1er janvier 2027, autorisation Chef 14.
La fonctionnalité est décrite dans
[chef07-musique-chanson-de-sa-vie.md](chef07-musique-chanson-de-sa-vie.md).

```text
Référentiel QG-BASE-001 lu : oui
Production officielle : nudqzbdfnjzlnyffllgs (non consultée, non modifiée)
Cible de la mission : environnement local isolé et PR candidate
Écriture Supabase autorisée : non
```

## 1. Verdict

**Candidat intégrable, sans condition technique.** Les quatre corrections de
code sont faites et prouvées ; la cinquième (badge Netlify) est une décision de
réglage, documentée, qui n'attend aucun développement.

- **Aucune migration, aucune dépendance, aucune variable, aucune tâche planifiée.** Le retour arrière est une simple republication.
- **Aucune action serveur modifiée** : publication, Premium, plafonds, signalement et modération sont ceux de la PR #207.
- **Aucun Master, aucun HERO modifié.**

**Ce que ce verdict ne dit pas** : WebKit pour Linux n'est pas Safari, et aucun
téléphone réel n'a été utilisé. L'œil et l'oreille de la PO restent juges.

**Trois choix de goût attendent la PO** : l'invitation posée neuf secondes sur un
coin de la photographie, en Épure et dans l'univers juif (R31), la signature HERITAGE à la fin des seuls
hommages avec musique (R32), et le badge Netlify (R29).

## 2. État distant constaté

Lectures seules, le 1er janvier 2027. Rien n'a bougé pendant la mission.

| Élément | Constat |
| --- | --- |
| GitHub, `main` | `91459bf775ad174ab5c0cf4bec65463100347a82`, PR #207 fusionnée |
| Netlify, site public | publication `6b3784939a203a6fa36525bd`, 10 h 51 UTC, publication automatique verrouillée ; aucune erreur serveur depuis |
| Supabase B | **non lisible d'ici** ; 106 migrations selon le brief |
| COR-02/07 | `15383ab1a88cdf0b216a44cbc4c73b6514a067db`, inchangé, non touché |
| INFLUENCE-01, PR #206 | `0c407e8433332da36ab0ef6a2cce105384226f0c`, brouillon, inchangée, non touchée |

## 3. Causes et corrections

### COR-MUS-01 — Entendre la chanson dans la prévisualisation privée

**Cause.** Le lecteur n'avait été posé que sur la page publique. La
prévisualisation savait qu'une chanson existait, mais ne la faisait pas entendre.

**Correction.** Le **même** lecteur, avec la même commande, est posé dans la
prévisualisation. Il joue la chanson enregistrée dans le brouillon, par l'adresse
privée qui servait déjà à l'atelier : session et propriété de l'hommage
revérifiées par le serveur à chaque demande, lien signé de cinq minutes, jamais
gardé en cache. L'adresse publique n'est jamais appelée.

- Famille gratuite et Premium. **La diffusion publique reste réservée au Premium.**
- Ouvrir l'aperçu fait taire l'écoute commencée dans l'atelier : jamais deux sons. Le fermer arrête la musique.
- Chanson suspendue ou retirée : ni musique ni commande, comme en public.
- **Rien n'est publié, rien n'est compté** dans les écoutes publiques.

### COR-MUS-02 — La musique éteinte à l'arrivée

**Le navigateur n'était pas seul responsable.** Trois causes ont été cherchées
dans les journaux et dans le code :

| Cause possible | Constat |
| --- | --- |
| Refus natif du navigateur | **Oui.** Lors de la visite publique de la recette, aucune demande de musique n'est partie à l'arrivée ; la première est venue 13,5 s plus tard. Ce navigateur refuse toujours le son sans geste |
| Silence gardé d'une visite précédente | **Non** pour cette arrivée : la musique venait d'être publiée |
| Affichage d'HERITAGE | **Oui.** Un refus et un silence choisi se ressemblaient : même note barrée, en bas à droite, là où se pose aussi le badge Netlify |
| Interaction d'HERITAGE | **Un piège trouvé** : la commande disait « en lecture » environ deux secondes avant le son. Un second appui, d'impatience, était gardé comme un silence définitif |

**Correction.** Quatre états distincts, à l'œil et pour les lecteurs d'écran :

| État | Ce que l'on voit | Ce qui est annoncé |
| --- | --- | --- |
| En lecture | haut-parleur et ondes | Couper la musique |
| Démarrage | ondes qui cherchent | Couper la musique, occupé |
| En attente d'un geste | haut-parleur seul, couleurs inversées, et une fois « Écouter sa chanson » | Écouter sa chanson |
| Silence choisi | haut-parleur et croix | Remettre la musique |

- La lecture sonore est tentée à chaque arrivée. Un refus n'est **jamais** gardé comme un silence.
- L'invitation apparaît **une seule fois** par visite, à côté de la commande. Elle se replie dès que le visiteur avance, ou après neuf secondes sous 1 024 px de large. Ni écran, ni fenêtre, ni attente avant le HERO.
- Après un silence choisi : ni démarrage, ni invitation, ni à la navigation, ni au rechargement, ni après une vidéo.
- Un double appui ne coupe plus la musique.
- **Écarté volontairement** : lancer la musique au premier toucher n'importe où sur la page. Ce serait un contournement, et un démarrage non demandé.

La plupart des téléphones continueront de refuser le son à la toute première
arrivée : c'est leur règle
([Chrome](https://developer.chrome.com/blog/autoplay),
[MDN](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)).

### COR-MUS-03 — La commande en haut à droite

Un haut-parleur, pictogramme universel, à la place de la note. 36 px visibles
dans une zone tactile de 48 px ; marges de sécurité des téléphones respectées ;
clair et sombre. Elle suit toute la visite, passe devant l'Album et derrière la
Visionneuse et la fenêtre de publication.

Dans la prévisualisation, elle se place sous la barre d'outils. Dans l'univers
juif Intemporel, l'étoile sculptée occupe ce coin : **la commande se pose
dessous**, à une distance qui suit la taille de l'œuvre.

**Les anciennes mesures ont été refaites** : 21 apparences × 13 écrans, de
320 × 568 à 1920 × 1080, invitation ouverte puis repliée.

| Mesure, 273 vues par moteur | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| Vues où un texte ou une commande est recouvert | 0 | 0 | 0 |
| Portrait touché hors Épure, commande repliée | 0 | 0 | 0 |
| Portrait touché en Épure, commande repliée, au plus | 1,2 % | 1,2 % | 1,2 % |
| Portrait touché, invitation ouverte, au plus | 5,1 % | 4,7 % | 4,0 % |

En Épure sur téléphone, la photographie occupe toute la largeur : la commande est
posée sur son fond, loin du visage. L'invitation ouverte couvre un coin de la
photographie en Épure et, sur téléphone, dans l'univers juif (R31).

### COR-MUS-04 — Le badge Netlify

**Origine.** Ce n'est pas HERITAGE. Netlify ajoute lui-même « Powered by
Netlify » aux pages, par `/.netlify/scripts/hud?variant=public`.

| Question | Réponse |
| --- | --- |
| Qui le voit ? | **Tous les visiteurs**, même anonymes ; il a été servi pendant la visite publique de la recette |
| Où ? | En bas à droite, dans un cadre isolé ; un appui ouvre une carte invitant à créer un site chez Netlify |
| Depuis quand ? | Cinq appels relevés depuis la publication de 10 h 51 UTC |
| Gêne-t-il la musique ? | **Plus maintenant** : la commande est partie en haut à droite. Il peut encore couvrir le bas des rubriques |
| Est-ce une protection ? | **Non.** C'est une mention publicitaire ; la retirer n'enlève aucune sécurité |
| Pourquoi est-il actif ? | **Non établi** : la documentation le dit désactivé par défaut sur les offres payantes et les sites créés avant le 19 août 2026 |

**Décision demandée à Chef 14** : dans Netlify, *Project configuration > General >
Powered by Netlify badge*, désactiver. Effet à la visite suivante, **sans nouvelle
publication**, réversible de la même façon, possible avec l'offre Personal. Le
masquer par une règle d'affichage est déconseillé : fragile, et contraire à
l'usage prévu. **Aucun réglage n'a été modifié.**

Sources : [documentation du badge](https://docs.netlify.com/manage/projects/powered-by-netlify-badge/),
[annonce du 19 août 2026](https://www.netlify.com/changelog/2026-08-19-pre-launch-toolbar-and-powered-by-netlify-badge/).
La documentation a été lue par l'intermédiaire d'un moteur de recherche : ce site
n'est pas accessible depuis cet environnement.

### COR-MUS-05 — La fin de l'hommage

**Cause.** Le lien était posé sur une bande neutre, colorée selon « clair » ou
« sombre » seulement : elle tranchait avec le dernier papier de chaque univers.

**Correction.** Une fin de composition, dans la teinte du dernier papier de
chaque apparence : un filet qui s'estompe, la signature « HERITAGE Hommage » déjà
employée par la marque, puis « Signaler la musique » en italique souligné. Zone
tactile de 44 px, atteignable au clavier, même formulaire qu'avant. Ni logo
nouveau, ni menu, ni police supplémentaire à charger.

Elle n'apparaît que sur un hommage avec musique, puisqu'elle porte le lien de
signalement. La généraliser, ou retirer la signature, tient en une ligne (R32).

## 4. Captures

Dans `docs/validation/07-musique-c/`. Personnes, sons et film d'essai : aucune
œuvre de tiers.

| Fichier | Contenu |
| --- | --- |
| [arrivee-mobile.jpg](validation/07-musique-c/arrivee-mobile.jpg) | avant, puis après : invitation et lecture ; Intemporel clair, sombre, Épure |
| [arrivee-desktop.jpg](validation/07-musique-c/arrivee-desktop.jpg) | les mêmes, sur ordinateur |
| [etats.jpg](validation/07-musique-c/etats.jpg) | les cinq visages de la commande |
| [univers-mobile.jpg](validation/07-musique-c/univers-mobile.jpg), [univers-desktop.jpg](validation/07-musique-c/univers-desktop.jpg) | les quinze apparences culturelles |
| [fin-mobile.jpg](validation/07-musique-c/fin-mobile.jpg), [fin-desktop.jpg](validation/07-musique-c/fin-desktop.jpg) | fin de l'hommage, avant et après |
| [fin-univers-mobile.jpg](validation/07-musique-c/fin-univers-mobile.jpg) | fin de l'hommage dans les univers culturels |
| [apercu-prive-mobile.jpg](validation/07-musique-c/apercu-prive-mobile.jpg) | prévisualisation gratuite, fin avec l'invitation à publier, Premium, Album |

## 5. Qualifications

Supabase local réel, 106 migrations, vrai stockage, vrais navigateurs.

| Parcours | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| Prévisualisation privée | 29 sur 29 | 29 sur 29 | 29 sur 29 |
| Visiteur | 39 sur 39 | 38 sur 38 | 39 sur 39 |
| Famille, publication, signalement, administration | 57 sur 57 | 57 sur 57 | 57 sur 57 |
| Recouvrements et portrait | 546 sur 546 | 546 sur 546 | 546 sur 546 |

| Exigence du brief | Preuve |
| --- | --- |
| Aperçu gratuit et Premium | la chanson du brouillon, à sa durée exacte, dans les deux |
| Chanson du brouillon différente de la publiée | la famille entend la nouvelle ; au même moment, le visiteur reçoit toujours l'ancienne |
| Accès privé non autorisé | autre famille, visiteur anonyme, session terminée : « introuvable », aucune adresse |
| Compteurs publics | écoutes privées : zéro comptée, aucun appel public |
| Lecture automatique acceptée, refusée | les deux ; Firefox refuse toujours, aucun démarrage seul n'y est observable |
| Silence volontaire | gardé à la visite suivante et à la réouverture de l'aperçu, sans invitation |
| Continuité | rubriques et Album traversés sans coupure, en public et en aperçu |
| Vidéos | silence immédiat, commande effacée, reprise à la même seconde |
| Signalement, retrait, suspension | formulaire, suspension immédiate, republication sans effet, remise, retrait |
| Accessibilité | clavier, noms et états annoncés, axe sans violation, mouvement réduit |
| Trafic | aucun octet avant un geste ; trois boucles : 2,88 Mo servis une seule fois (Chromium) |
| Hommages sans musique | aucune commande, aucune fin ajoutée |

**À savoir.** La lecture automatique acceptée n'est observable que dans Chromium
et WebKit. WebKit pour Linux a échoué deux fois sur sept au parcours visiteur
pendant la mise au point : vidéo interrompue, puis restée inachevée. L'essai
lançait le film avant que le navigateur l'ait attaché ; corrigé, il a réussi
quatre fois sur quatre. Ce moteur reste irrégulier (R15) : seul un vrai iPhone
tranchera.

**Ce que la mesure a corrigé en route** : l'invitation frôlait le nom dans
l'univers juif sur petit ordinateur ; le voile de l'invitation à publier empêchait
de couper la musique dans l'aperçu. Un contrôle d'administration hérité de 07-B
lisait la page avant la fin de son affichage : l'essai attend désormais l'alerte.

**Les six validations du dépôt**, sur l'arbre remis : `npm ci`, `lint`, `test`,
`next typegen`, `tsc`, `build`, toutes à 0. 10 412 tests réussis, 0 échec, 32
ignorés (les mêmes qu'avant, ils demandent une base).

## 6. PR, SHA et CI

| | |
| --- | --- |
| PR | brouillon, vers `main`, titre avec `[skip netlify]` : aucun aperçu Netlify construit |
| Branche | `claude/blissful-albattani-s0zlaq`, repartie de `main` `91459bf7…`, **un seul commit** |
| SHA, numéro et CI | dans la description de la PR et dans la remise : un fichier ne peut pas contenir le SHA du commit qui le porte |

## 7. Compatibilité avec les candidats

Fusions à blanc, sans toucher aux branches.

| Fusion | Conflit de texte |
| --- | --- |
| `main` + COR-02/07, sans 07-C | `scripts/db/test-local.sh` : **existait déjà** |
| 07-C + COR-02/07 | le même, et **aucun autre** |
| 07-C + INFLUENCE-01 | aucun |

- **COR-02/07, sur le fond.** Il borne les photographies, les brouillons et les demandes de connexion ; il ne touche ni au lecteur ni à l'aperçu. Aucune de ses protections n'a été reproduite ici. **Un seul point commun** : il abaisse la taille d'un fichier de 15 à 5 Mio dans le stockage partagé. Une chanson préparée pèse 2,9 Mo au plus : elle passe.
- **COR-02/07, le conflit.** Il porte sur un contrôle historique que les deux missions ont adapté. Il faut garder **les deux** adaptations : la ligne attendue de la musique (`audio/mpeg`) et la limite de 15 Mio rétablie le temps de la lecture. Essayé sur une base de 106 migrations, puis celles de COR-02/07 : une seule ligne, celle attendue.
- **INFLUENCE-01.** Les deux missions modifient la prévisualisation, à des endroits différents. Son contrôle SQL demande toujours le correctif remis en 07-B (R17).
- **Numérotation** : 07-C n'a aucune migration. `20270102090000` et `20270102100000` restent à COR-02/07.

**Les trois missions réunies**, dans une copie jetable : types sans erreur,
construction réussie, 10 554 tests réussis, 0 échec. Leurs contrôles SQL complets
restent à rejouer par la CI de la seconde mission intégrée.

## 8. Carnet cumulatif des réserves

Aucune réserve n'est retirée. La première recette sur Samsung n'est pas
considérée comme exhaustive.

### Anomalies corrigées par 07-C

| Observation PO | État |
| --- | --- |
| COR-MUS-01, 02, 03, 05 | corrigées et prouvées ici ; à confirmer par la PO |

### Encore ouvertes

| N° | Réserve | À qui |
| --- | --- | --- |
| R17 | Contrôle SQL d'INFLUENCE-01 : correctif prêt ; **bloquant pour la PR #206 seule** | QG |
| R28 | Numéro cité par le brief ; **son contenu ne m'a pas été transmis**. Mon carnet s'arrêtait à R27 | Chef 07 |
| **R29** | Badge Netlify visible des visiteurs : désactivation à décider (COR-MUS-04) | Chef 14 |
| **R31** | Épure sur téléphone : commande sur le fond du portrait. Invitation ouverte sur un coin de la photographie, 5,1 % au plus et neuf secondes au plus, en Épure et dans l'univers juif | PO |
| **R32** | Signature HERITAGE sur les seuls hommages avec musique : garder, généraliser ou retirer | PO |

### À qualifier sur de vrais appareils

| N° | Réserve |
| --- | --- |
| R3 | iPhone, iPad, Android, Safari sur Mac, VoiceOver, TalkBack, NVDA. Un premier Samsung vu par la PO ne suffit pas |
| R4 | Import M4A sur Safari |
| R6 | Beauté de la commande, **à rejuger dans sa nouvelle position** ; niveau et fondus à l'oreille |
| R7 | iPhone : reprise après une vidéo sans montée progressive, limite d'Apple |
| R8 | La Visionneuse et les fenêtres natives passent au-dessus de la commande |
| R9 | Une vidéo en pause sous les yeux du visiteur garde le silence |
| R12 | Une étape facultative de plus pour les hommages en cours |
| R13 | Envoi d'un fichier de 2,88 Mo sur la vraie plateforme. La chanson de 36 s de la recette est passée ; un fichier de trois minutes reste à essayer |
| R14 | Écran verrouillé, appel, casque débranché |
| R15 | WebKit pour Linux irrégulier pour les sons et les vidéos |
| R26 | Une page laissée ouverte sur iPhone peut compter plusieurs centaines d'écoutes |

### Juridiques

| N° | Réserve |
| --- | --- |
| R1 | La déclaration de la famille n'est pas une licence ; aucun verrou ajouté |
| R2 | Déclarations effacées avec l'hommage : deux options, rapport 07-B § 10.1 |
| R25 | Les conditions générales ne doivent pas interdire d'étudier ou de modifier LAME |

### Opérationnelles

| N° | Réserve |
| --- | --- |
| R10 | Un fichier retiré puis modifié n'est plus reconnu ; suspendre suffit |
| R11 | `030_postflight.sql` signale une ligne attendue : `audio/mpeg` |
| R16 | Aucun plafond par visiteur ; plafonds par hommage et pour le site en place |
| R18 | État de Supabase B non lisible d'ici : installé selon le brief, **à clore par Chef 14** |
| R19 | Une adresse se rejoue cinq à dix minutes sans être comptée |
| R20 | L'empreinte d'un fichier retiré disparaît avec l'hommage |
| R21 | Les plafonds peuvent faire taire la musique ; seuils à confirmer |
| R22 | Quota Supabase dépassé : tout le site refusé ; lecture hebdomadaire |
| R27 | Après un retour à l'ancien site, sa page « Notifications » échoue s'il existe un signalement musical |
| **R30** | Les écoutes privées ne sont ni comptées ni plafonnées, et l'aperçu en lance une à chaque ouverture acceptée : 2,88 Mo au plus, pour une famille connectée et pour son seul hommage |
| **R33** | Le silence vaut pour tout l'appareil : couper le son dans l'aperçu laisse aussi l'hommage public silencieux sur ce téléphone, jusqu'à « Remettre la musique ». C'est voulu |

### Optimisations ultérieures, et résolu

| N° | Réserve |
| --- | --- |
| R23 | Limite de demandes par visiteur chez Netlify |
| R24 | Le contrôle SQL de la CI approche sa limite de 15 minutes |
| R5 | LAME sous LGPL : **résolu avec preuve** en 07-B, distribution inchangée |

## 9. Intégration et retour arrière

**Ordre proposé, à arbitrer par Chef 14 : 07-C d'abord.** Il n'a ni migration ni
condition ; COR-02/07 et INFLUENCE-01 n'en sont ni gênés ni retardés. L'ordre
inverse fonctionne aussi.

1. CI verte sur la tête de la PR ; `main` et Netlify inchangés.
2. Fusion, titre avec `[skip netlify]` : rien ne se construit.
3. Une construction Netlify, puis publication manuelle.
4. Recette ci-dessous.

**Retour arrière** : republier dans Netlify `6b3784939a203a6fa36525bd`. Immédiat.
Aucune donnée n'est concernée : chansons, déclarations et publications restent
intactes. Un silence choisi sur un appareil reste valable dans les deux versions.

## 10. Seconde recette de la PO

Quinze minutes, sur le Samsung puis sur un iPhone. Même hommage d'essai, même
enregistrement personnel.

**Dans l'atelier**

1. Ouvrir l'aperçu d'un hommage **gratuit** qui a une chanson : la musique joue, ou « Écouter sa chanson » l'attend. Un appui suffit.
2. Parcourir toutes les rubriques et l'Album : elle continue. Lancer une vidéo : elle se tait, puis reprend.
3. Couper le son, fermer l'aperçu, le rouvrir : silence. **Remettre la musique** avant de continuer (R33).
4. Sur l'hommage **Premium**, changer de chanson sans publier : l'aperçu joue la nouvelle, l'hommage public l'ancienne.

**Comme un visiteur, en fenêtre privée**

5. Arriver : le HERO est immédiat ; la commande est en haut à droite ; visage, nom et dates sont dégagés.
6. Si « Écouter sa chanson » apparaît, faire défiler sans appuyer : les mots se replient et ne reviennent pas.
7. Appuyer, puis couper, puis recharger : le silence tient, sans invitation.
8. Regarder Intemporel clair, Intemporel sombre, Épure et un univers culturel.
9. Descendre tout en bas : la fin est belle, « Signaler la musique » se lit et s'ouvre.
10. Écran verrouillé puis rouvert ; téléphone couché.

Trois réponses attendues : l'invitation en Épure (R31), la signature (R32), le
badge Netlify (R29).

## 11. Empreintes

`docs/validation/07-musique-c/SHA256SUMS` couvre tous les fichiers changés par
cette mission et les captures. Le SHA de la tête de la PR et les empreintes du
rapport et du bundle sont donnés dans la remise.
