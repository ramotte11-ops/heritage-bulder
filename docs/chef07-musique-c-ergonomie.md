# 07-MUSIQUE-C — Perfectionnement ergonomique après recette PO

Rapport unique à Chef 07. Mission du 1er janvier 2027, autorisation Chef 14.
**Version définitive**, après les arbitrages de la PO du 1er janvier 2027.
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
code de la recette et les deux arbitrages de la PO qui en demandaient (signature
pour tous les hommages, préférences sonores indépendantes) sont faits et prouvés.

- **Aucune migration, aucune dépendance, aucune variable, aucune tâche planifiée.** Le retour arrière est une simple republication.
- **Aucune action serveur modifiée** : publication, Premium, plafonds, signalement et modération sont ceux de la PR #207.
- **Aucun Master, aucun HERO modifié.**

**Ce que ce verdict ne dit pas** : WebKit pour Linux n'est pas Safari, et aucun
téléphone réel n'a été utilisé. L'œil et l'oreille de la PO restent juges.

### Arbitrages de la PO : décidé, développé, qualifié

Une décision acquise n'est pas une correction faite. Les deux colonnes sont
séparées.

| N° | Décision acquise | Réalisation |
| --- | --- | --- |
| R29 | Badge Netlify désactivé par la PO elle-même | **Rien à développer.** Non vérifié d'ici : contrôle en visiteur anonyme à la prochaine recette |
| R31 | Haut à droite, « Écouter sa chanson », graphisme et repli validés définitivement | **Déjà développé et qualifié.** Place, dessin et repli de la commande inchangés depuis |
| R32 | Signature « HERITAGE Hommage » au bas de **tous** les hommages ; signalement seulement là où une musique publique est concernée | **Développé et qualifié** sur navigateurs (§ 3) |
| R33 | Préférences sonores indépendantes entre l'aperçu privé et l'hommage public, dans les deux sens | **Développé et qualifié** sur navigateurs (§ 3) |
| LAME | Mention conservée dans le Builder | **Rien à développer** : mention, licence et sources inchangées |

## 2. État distant constaté

Lectures seules, le 1er janvier 2027, refaites avant la finalisation. Rien n'a
bougé pendant la mission.

| Élément | Constat |
| --- | --- |
| GitHub, `main` | `91459bf775ad174ab5c0cf4bec65463100347a82`, PR #207 fusionnée |
| PR #208 avant finalisation | `460601153f67a713f24b996179a4989042977aff`, brouillon, sans commentaire |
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

**Arbitrage acquis : la PO l'a désactivé elle-même** dans Netlify. Aucun code ni
réglage n'a été touché par cette mission. Le réglage vaut dès la visite suivante,
sans nouvelle publication. Reste à constater, en visiteur anonyme, que le badge a
disparu (R29, recette au § 10).

Sources : [documentation du badge](https://docs.netlify.com/manage/projects/powered-by-netlify-badge/),
[annonce du 19 août 2026](https://www.netlify.com/changelog/2026-08-19-pre-launch-toolbar-and-powered-by-netlify-badge/).
La documentation a été lue par l'intermédiaire d'un moteur de recherche : ce site
n'est pas accessible depuis cet environnement.

### COR-MUS-05 — La fin de l'hommage

**Cause.** Le lien était posé sur une bande neutre, colorée selon « clair » ou
« sombre » seulement : elle tranchait avec le dernier papier de chaque univers.

**Correction.** Une fin de composition : un filet qui s'estompe, la signature
« HERITAGE Hommage » déjà employée par la marque, puis « Signaler la musique » en
italique souligné. Zone tactile de 44 px, atteignable au clavier, même formulaire
qu'avant. Ni logo nouveau, ni menu, ni police supplémentaire à charger.

### R32 — La même signature au bas de tous les hommages

Gratuits et Premium, avec ou sans musique, Intemporel et Épure, clair et sombre,
tous les univers. **Même dessin, mêmes tailles, mêmes mots** que le traitement
présenté à la PO.

- **« Signaler la musique » n'apparaît que si une musique publique est concernée.** Sans musique, ou chanson suspendue ou retirée : la signature seule, sans aucun lien.
- **Le papier suit la dernière rubrique réellement affichée.** Une famille peut masquer des rubriques, et l'hommage peut finir par n'importe laquelle. Le premier rendu ne s'accordait qu'aux Contributions : après des vidéos, une galerie ou une histoire sombre, la signature tranchait. Après les Contributions, **rien ne change** de ce que la PO a validé.
- **La prévisualisation privée se termine de la même façon**, sans lien de signalement : la famille voit son hommage tel qu'il sera. C'est la seule extension faite de ma propre initiative.
- Si l'avis de décès et la cérémonie sont rangés derrière un lien, ce lien garde sa place, après la signature.

### R33 — Deux préférences sonores indépendantes

**Cause.** Un seul réglage était gardé sur l'appareil : la famille qui coupait le
son pour relire son aperçu rendait aussi muet l'hommage public.

**Correction.** Deux réglages séparés. Un silence dans l'aperçu ne touche pas
l'hommage public ; un silence en public ne touche pas l'aperçu ; chacun est gardé
à sa place, et levé à sa place seulement. Un silence déjà choisi en public avant
cette version reste respecté. Un refus du navigateur n'est toujours jamais gardé
comme un silence.

## 4. Captures

Dans `docs/validation/07-musique-c/`. Personnes, sons et film d'essai : aucune
œuvre de tiers.

| Fichier | Contenu |
| --- | --- |
| [arrivee-mobile.jpg](validation/07-musique-c/arrivee-mobile.jpg) | avant, puis après : invitation et lecture ; Intemporel clair, sombre, Épure |
| [arrivee-desktop.jpg](validation/07-musique-c/arrivee-desktop.jpg) | les mêmes, sur ordinateur |
| [etats.jpg](validation/07-musique-c/etats.jpg) | les cinq visages de la commande |
| [univers-mobile.jpg](validation/07-musique-c/univers-mobile.jpg), [univers-desktop.jpg](validation/07-musique-c/univers-desktop.jpg) | les quinze apparences culturelles |
| [signature-mobile.jpg](validation/07-musique-c/signature-mobile.jpg), [signature-desktop.jpg](validation/07-musique-c/signature-desktop.jpg) | **captures finales** : avec musique, sans musique, hommage gratuit ; Intemporel clair, sombre, Épure |
| [signature-univers-mobile.jpg](validation/07-musique-c/signature-univers-mobile.jpg), [signature-univers-desktop.jpg](validation/07-musique-c/signature-univers-desktop.jpg) | la signature dans les univers culturels, sur papier clair et sur papier sombre |
| [signature-dernieres-rubriques.jpg](validation/07-musique-c/signature-dernieres-rubriques.jpg) | le papier qui suit la dernière rubrique affichée |
| [apercu-prive-mobile.jpg](validation/07-musique-c/apercu-prive-mobile.jpg) | prévisualisation gratuite : arrivée, invitation à publier, signature ; Premium ; Album |

## 5. Qualifications

Supabase local réel, 106 migrations, vrai stockage, vrais navigateurs.

| Parcours | Chromium | Firefox | WebKit |
| --- | --- | --- | --- |
| **Signature et préférences indépendantes** (nouveau) | 30 sur 30 | 30 sur 30 | 30 sur 30 |
| Prévisualisation privée | 29 sur 29 | 29 sur 29 | 29 sur 29 |
| Visiteur | 39 sur 39 | 38 sur 38 | 39 sur 39 |
| Famille, publication, signalement, administration | 57 sur 57 | 57 sur 57 | 57 sur 57 |
| Recouvrements et portrait | 546 sur 546 | 546 sur 546 | 546 sur 546 |

Les quatre premières lignes ont été rejouées sur le code définitif. La dernière
vient du candidat intermédiaire : la place et le dessin de la commande n'ont pas
changé depuis.

| Exigence du brief | Preuve |
| --- | --- |
| Aperçu gratuit et Premium | la chanson du brouillon, à sa durée exacte, dans les deux |
| Chanson du brouillon différente de la publiée | la famille entend la nouvelle ; au même moment, le visiteur reçoit toujours l'ancienne |
| Accès privé non autorisé | autre famille, visiteur anonyme, session terminée : « introuvable », aucune adresse |
| Compteurs publics | écoutes privées : zéro comptée, aucun appel public |
| Lecture automatique acceptée, refusée | les deux ; Firefox refuse toujours, aucun démarrage seul n'y est observable |
| Silence volontaire | gardé à la visite suivante et à la réouverture de l'aperçu, sans invitation |
| Préférences indépendantes (R33) | silence dans l'aperçu : l'hommage public démarre normalement ; silence en public : l'aperçu aussi ; lecture automatique acceptée, puis refusée |
| Continuité | rubriques et Album traversés sans coupure, en public et en aperçu |
| Vidéos | silence immédiat, commande effacée, reprise à la même seconde |
| Signalement, retrait, suspension | formulaire, suspension immédiate, republication sans effet, remise, retrait |
| Accessibilité | clavier, noms et états annoncés, axe sans violation, mouvement réduit |
| Trafic | aucun octet avant un geste ; trois boucles : 2,88 Mo servis une seule fois (Chromium) |
| Signature (R32) | 84 vues par moteur : 21 hommages sans musique dont 3 gratuits, 21 avec, sur téléphone et ordinateur ; une seule, centrée, tout en bas, sans débordement |
| Hommages sans musique | signature seule : ni signalement, ni commande, ni demande de chanson. **Rien d'autre n'a bougé** : sur les 84 vues, avec et sans la signature, chaque élément garde sa place et sa taille (43 778 mesurés dans Chromium, autant de vues dans les deux autres) |
| Chanson suspendue, puis remise | le lien de signalement disparaît, la signature reste ; puis il revient |

**À savoir.** La lecture automatique acceptée n'est observable que dans Chromium
et WebKit.

**WebKit pour Linux reste irrégulier (R15).** Pendant la finalisation, le film
d'essai s'y est figé à 0,18 s dans trois parcours ; les mêmes parcours, rejoués
après redémarrage de ce navigateur, sont complets. Pour écarter une régression,
l'ancien code et le nouveau ont été comparés en alternance : **une fois sur quatre
chacun, au même endroit**. Sans musique, aucun blocage en trois essais. Seul un
vrai iPhone dira si cela existe chez un visiteur.

**Ce que la mesure a corrigé en route** : l'invitation frôlait le nom dans
l'univers juif sur petit ordinateur ; le voile de l'invitation à publier empêchait
de couper la musique dans l'aperçu. Un contrôle d'administration hérité de 07-B
lisait la page avant la fin de son affichage : l'essai attend désormais l'alerte.

**Les six validations du dépôt**, sur l'arbre remis : `npm ci`, `lint`, `test`,
`next typegen`, `tsc`, `build`, toutes à 0. 10 418 tests réussis, 0 échec, 32
ignorés (les mêmes qu'avant, ils demandent une base).

## 6. PR, SHA et CI

| | |
| --- | --- |
| PR | brouillon, vers `main`, titre avec `[skip netlify]` : aucun aperçu Netlify construit |
| Branche | `claude/blissful-albattani-s0zlaq`, repartie de `main` `91459bf7…` : le commit intermédiaire `46060115…`, puis celui de la finalisation |
| SHA, numéro et CI | dans la description de la PR et dans la remise : un fichier ne peut pas contenir le SHA du commit qui le porte |

## 7. Compatibilité avec les candidats

Fusions à blanc, sans toucher aux branches.

| Fusion | Conflit de texte |
| --- | --- |
| `main` + COR-02/07, sans 07-C | `scripts/db/test-local.sh` : **existait déjà** |
| 07-C + COR-02/07 | le même, et **aucun autre** |
| 07-C + INFLUENCE-01 | aucun |

- **Les derniers ajustements n'ajoutent aucun recoupement.** La page publique, l'aperçu, le lecteur et la signature ne sont touchés par aucun fichier de COR-02/07. Quatre fichiers sont communs aux deux missions, à des endroits différents ; Git les réunit seul : la page de l'atelier et les trois dictionnaires de langue.
- **Le conflit à résoudre** porte sur un contrôle historique que les deux missions ont adapté. Garder **les deux** adaptations : la ligne attendue de la musique (`audio/mpeg`) et la limite de 15 Mio rétablie le temps de la lecture. Essayé sur une base de 106 migrations, puis celles de COR-02/07 : une seule ligne, celle attendue.

**À surveiller par Chef 15 au raccordement**

| Point | Ce qu'il faut garder ou vérifier |
| --- | --- |
| Taille des fichiers | COR-02/07 abaisse de 15 à 5 Mio la limite du stockage partagé. Une chanson préparée pèse 2,9 Mo au plus : elle passe. **Ne pas descendre sous 3 Mo**, et garder `audio/mpeg` parmi les types acceptés |
| Nouveau bas de page | Tout hommage finit désormais par la signature, aperçu compris. Une rubrique ajoutée à la fin doit dire si elle finit en clair ou en sombre (`MemorialEnding`) |
| Chansons et plafonds | Les plafonds de photographies et de brouillons ne comptent pas les chansons, et n'ont pas à le faire |
| Numérotation | 07-C n'a aucune migration. `20270102090000` et `20270102100000` restent à COR-02/07 |
| Qualification combinée (R28) | À faire sur l'arbre réuni : envoi d'une chanson et de photographies, publication, aperçu, retrait, contrôles SQL complets des deux missions |

- **INFLUENCE-01.** Les deux missions modifient la prévisualisation, à des endroits différents. Son contrôle SQL demande toujours le correctif remis en 07-B (R17).

**Les trois missions réunies**, dans une copie jetable : types sans erreur,
construction réussie, 10 560 tests réussis, 0 échec. Leurs contrôles SQL complets
restent à rejouer par la CI de la seconde mission intégrée.

## 8. Carnet cumulatif des réserves

Aucune réserve n'est retirée. La première recette sur Samsung n'est pas
considérée comme exhaustive.

### Anomalies corrigées par 07-C

| Observation PO | État |
| --- | --- |
| COR-MUS-01, 02, 03, 05 | développées et qualifiées sur navigateurs ; vues par la PO en captures, à confirmer sur ses appareils |

### Arbitrages acquis

| N° | Décision | Réalisation |
| --- | --- | --- |
| R31 | Position, invitation, graphisme et repli validés | développée et qualifiée ; **close**, sauf jugement sur appareil réel (R6) |
| R32 | Signature sur tous les hommages, signalement conditionnel | développée et qualifiée sur navigateurs ; à voir en recette |
| R33 | Préférences sonores indépendantes | développée et qualifiée sur navigateurs ; à vérifier en recette |
| R29 | Badge Netlify désactivé par la PO | aucun développement ; **à constater** en visiteur anonyme |

### Encore ouvertes

| N° | Réserve | À qui |
| --- | --- | --- |
| R17 | Contrôle SQL d'INFLUENCE-01 : correctif prêt ; **bloquant pour la PR #206 seule** | QG |
| **R28** | Qualification **combinée** de la musique et de COR-02/07 : à faire **après** leur réunion, sur l'arbre réuni. Non commencée ; les essais à blanc du § 7 n'en tiennent pas lieu | Chef 07, avec Chef 15 |

### À qualifier sur de vrais appareils

| N° | Réserve |
| --- | --- |
| R3 | iPhone, iPad, Android, Safari sur Mac, VoiceOver, TalkBack, NVDA. Un premier Samsung vu par la PO ne suffit pas |
| R4 | Import M4A sur Safari |
| R6 | Commande validée en captures, à revoir sur un vrai écran ; niveau et fondus à l'oreille |
| R7 | iPhone : reprise après une vidéo sans montée progressive, limite d'Apple |
| R8 | La Visionneuse et les fenêtres natives passent au-dessus de la commande |
| R9 | Une vidéo en pause sous les yeux du visiteur garde le silence |
| R12 | Une étape facultative de plus pour les hommages en cours |
| R13 | Envoi d'un fichier de 2,88 Mo sur la vraie plateforme. La chanson de 36 s de la recette est passée ; un fichier de trois minutes reste à essayer |
| R14 | Écran verrouillé, appel, casque débranché |
| R15 | WebKit pour Linux irrégulier : film parfois figé à 0,18 s quand une musique vient de jouer (une fois sur quatre en comparaison directe), avant comme après cette finalisation. **À essayer en premier sur un iPhone** |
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
intactes. Un silence choisi en public reste valable dans les deux versions.

## 10. Seconde recette de la PO

Quinze minutes, sur le Samsung puis sur un iPhone. Même hommage d'essai, même
enregistrement personnel.

**Dans l'atelier**

1. Ouvrir l'aperçu d'un hommage **gratuit** qui a une chanson : la musique joue, ou « Écouter sa chanson » l'attend. Un appui suffit.
2. Parcourir toutes les rubriques et l'Album : elle continue. Lancer une vidéo : elle se tait, puis reprend. **Sur l'iPhone, le refaire trois fois** (R15).
3. Couper le son, fermer l'aperçu, le rouvrir : silence. **Le laisser coupé**, puis ouvrir l'hommage public sur le même téléphone : la musique s'y comporte comme à une première visite (R33).
4. Sur l'hommage **Premium**, changer de chanson sans publier : l'aperçu joue la nouvelle, l'hommage public l'ancienne.

**Comme un visiteur, en fenêtre privée**

5. Arriver : le HERO est immédiat ; la commande est en haut à droite ; visage, nom et dates sont dégagés.
6. Si « Écouter sa chanson » apparaît, faire défiler sans appuyer : les mots se replient et ne reviennent pas.
7. Appuyer, puis couper, puis recharger : le silence tient, sans invitation.
8. Regarder Intemporel clair, Intemporel sombre, Épure et un univers culturel.
9. Descendre tout en bas : la signature clôt l'hommage, « Signaler la musique » se lit et s'ouvre (R32).
10. Ouvrir un hommage **sans musique**, et un hommage gratuit : même signature, aucun lien de signalement (R32).
11. Sur l'hommage public, en bas à droite : **plus de badge Netlify** (R29).
12. Écran verrouillé puis rouvert ; téléphone couché.

Aucune question de goût n'est plus en attente : les réponses attendues sont des
constats.

## 11. Empreintes

`docs/validation/07-musique-c/SHA256SUMS` couvre tous les fichiers changés par
cette mission et les captures. Le SHA de la tête de la PR et les empreintes du
rapport et du bundle sont donnés dans la remise.
