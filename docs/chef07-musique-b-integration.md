# 07-MUSIQUE-B — Consolidation et préparation à l'intégration

Rapport unique à Chef 07. Mission du 1er janvier 2027, autorisation Chef 14.
Ce que fait la fonctionnalité est décrit dans
[chef07-musique-chanson-de-sa-vie.md](chef07-musique-chanson-de-sa-vie.md).

```text
Référentiel QG-BASE-001 lu : oui
Production officielle : nudqzbdfnjzlnyffllgs (non consultée, non modifiée)
Cible de la mission : environnement local isolé et PR candidate
Écriture Supabase autorisée : non
```

## 1. Verdict

**Candidat intégrable, sous trois conditions.** Aucune ne demande de
développement :

1. le fichier `00` du lot d'installation ne montre **aucun ECHEC** sur la vraie base : elle n'a pas pu être lue d'ici (R18) ;
2. Chef 14 a lu les réserves juridiques R1, R2 et R25 ;
3. la PO donne un GO nommé pour la fusion, les deux migrations et l'unique publication.

Pourquoi ce verdict :

- le site n'a pas bougé depuis le candidat : aucun conflit, aucune adaptation forcée ;
- aucune fonction existante de publication, de Premium, de paiement ou de suppression n'est réécrite ; aucune dépendance n'est ajoutée ;
- les hommages sans musique, et les brouillons d'avant cette étape, se comportent comme avant ;
- si le nouveau site pose problème, l'ancien peut revenir seul, sans toucher à la base.

**Ce que ce verdict ne dit pas** : rien n'a été essayé sur un vrai téléphone, ni
sur les vrais services de Supabase et de Netlify. La beauté de la commande et le
rendu du son appartiennent à la PO.

## 2. État distant réellement constaté

Lectures seules, le 1er janvier 2027.

| Service | Constat |
| --- | --- |
| GitHub, `main` | `10513142027a087663ca244ba47abb443eb16dae`, inchangé |
| GitHub, PR #206 INFLUENCE-01 | ouverte, brouillon, tête `0c407e8433332da36ab0ef6a2cce105384226f0c`, inchangée, **non touchée** |
| Netlify, site `hommages` | en ligne : `main` `1051314`, publication `6b356bb054a26bb64680df2e` du 30 décembre 2026 à 20 h 54 UTC ; publication automatique **verrouillée** ; offre Personal |
| Netlify, tâches planifiées | commerce (5 min), courriels (10 min), nettoyage des médias (1 h), surveillance technique (inerte) : inchangées |
| Supabase B | **non lu** : aucun accès en lecture n'est branché sur cet environnement. Dernier état connu : 104 migrations, offre Pro, Spend Cap activé |

Le fichier `00_etat_avant_installation.sql` donnera l'état exact de Supabase B en
une lecture, sans rien modifier.

Empreintes reçues, toutes deux conformes : bundle `a6e6b396…c7c8`, rapport
`b0f9e34c…d2cd`.

## 3. PR et candidat

| | |
| --- | --- |
| PR | [#207](https://github.com/ramotte11-ops/heritage-bulder/pull/207), **brouillon**, vers `main`, sans conflit |
| Branche | `claude/blissful-albattani-s0zlaq` |
| Code qualifié | `1919bed42da6ac8b8ed72fc3d45358780fd0564b` |
| Tête de la PR | un commit de documentation de plus ; son SHA est dans la description de la PR et dans la remise |
| Origine | `main` `10513142…`, puis `80e0ad05…` et `793f59ef…`, conservés tels quels |

Le candidat ne supprime aucun fichier. Tous ses commits portent
`[skip netlify]` : aucun aperçu n'a été construit, la publication en ligne est
inchangée.

## 4. Contrôles et qualifications

### Rejoués sur le code final

| Contrôle | Résultat |
| --- | --- |
| `npm ci`, `lint`, `test`, `next typegen`, `tsc --noEmit`, `build` | les six à 0 ; 10 378 tests réussis, 0 échec, 32 ignorés par conception |
| Contrats SQL, `npm run db:test` | 3 084 réussis, 0 échec, dont 86 pour la musique |
| Journal Premium S2 et HH1 contre PostgreSQL | 34 réussis, 0 ignoré |
| Lot d'installation : refus, pose, usage, retours, remise | 26 réussis, 0 échec |
| Contrôle après installation, sur l'image PostgreSQL 17 de Supabase | 29 lignes, 0 ECHEC |
| Parcours famille et administration | Chromium 57 sur 57, plafond d'écoutes compris ; Firefox et WebKit 53 sur 53, avant l'ajout de ces quatre contrôles |
| Parcours visiteur | 32 sur 32 dans les trois moteurs |
| Octets servis, trois boucles | un fichier dans Chromium et Firefox, cinq dans WebKit ; une adresse comptée, sept dans WebKit |
| LAME reconstruit depuis l'archive publiée | identique à l'octet |
| CI de la PR, sur le code qualifié | quatre contrôles sur quatre réussis : assets, lint, tests et types, PostgreSQL, construction Node 24 |

### Preuves conservées, conditions inchangées

| Preuve de la première mission | Pourquoi elle reste valable |
| --- | --- |
| Commande ne couvrant rien : 273 mesures sur 273, Chromium et WebKit | ni la commande ni les pages publiques n'ont changé |
| 40 sessions et 560 écoutes WebKit sans page figée | lecteur inchangé |
| Préparation du son dans les trois moteurs | résultat **identique à l'octet** avec le nouveau chargeur, sur 16 sons d'essai |

### Ce que la consolidation a vérifié en plus

| Question du brief | Constat |
| --- | --- |
| Hommages sans musique | même page, aucune commande, republication normale |
| Brouillons d'avant l'étape A17 | s'ouvrent, se modifient et se publient ; l'étape leur apparaît, facultative |
| S2, HH1, Stripe, 09-Q, droits Premium | leurs contrôles passent ; empreintes de leurs fonctions identiques avant et après |
| Masters et HERO | aucun fichier modifié |
| INFLUENCE-01 | fusion à blanc complète, § 11 |

## 5. Corrections effectuées

1. **Le plafond d'écoutes manquait.** Chaque adresse de lecture délivrée est maintenant comptée, par hommage et par jour, sans rien retenir du visiteur. Au-delà d'un seuil, l'administration est prévenue ; au-delà d'un plafond, la musique se tait et l'hommage reste en ligne.
2. **La limite d'import se contournait** en multipliant les hommages : elle vaut aussi par compte, 40 par 24 heures.
3. **Un fichier retiré revenait** par un autre hommage du même compte : il est maintenant refusé dans tous ses hommages.
4. **LAME était caché dans le code de l'application** (§ 8). Il est servi à part, avec ses sources. La dépendance ajoutée à la première mission a disparu, et 780 Ko de code avec elle.
5. **Installation de la base** : un lot prêt à coller, avec refus automatique si la base n'est pas dans l'état attendu.
6. **Arrêt et remise de toute la musique** : deux fichiers à coller, sans publication.

## 6. Migrations et contrôles

Les deux migrations ne sont appliquées nulle part et ne sont pas sur `main` ;
elles ont été complétées sur place. Une fois fusionnées, elles ne changeront plus.

| Fichier | Rôle |
| --- | --- |
| `20270101090000_chef07_music.sql` | six tables fermées, leurs fonctions réservées au serveur, type `audio/mpeg` du rangement privé |
| `20270101100000_chef07_music_notifications.sql` | signalements et écoutes inhabituelles dans les notifications d'administration |

Lot à coller, dans `supabase/installation/musique-sql-editor/` :

| Fichier | Effet | Attendu |
| --- | --- | --- |
| `00_etat_avant_installation.sql` | lecture | aucun ECHEC |
| `01_installation_groupee.sql` | **écriture**, tout ou rien | deux lignes OK ; une erreur STOP n'a rien modifié |
| `99_etat_apres_installation.sql` | lecture | aucun ECHEC |
| `02_lecture_recette.sql` | lecture, après la publication | aucun ECHEC |
| `R2_retour_…`, `R2_remettre_…`, `R1_…` | retours, décision du QG seulement | § 12 |

Le lot refuse une base qui n'a pas exactement 104 migrations, une migration déjà
appliquée ou un enregistrement en cours. Si INFLUENCE-01 passe d'abord, une
commande le régénère pour 106 :
`python3 -I scripts/db/build-sql-editor-installation.py --lot mus`.

## 7. Sécurité

| Risque | Protection | Essayé |
| --- | --- | --- |
| Une famille atteint le fichier d'une autre | propriétaire revérifié par la base ; refus sans motif | lecture, envoi et suppression croisés : 404 |
| Diffuser sans Premium | la base refuse la musique dans une copie gratuite, quel que soit l'appelant | contrat SQL et parcours |
| Faux MP3 | chaque trame relue par le serveur : MP3 stéréo, 44,1 kHz, 128 kbit/s, trois minutes, aucun octet étranger | fichiers falsifiés refusés |
| Imports en série | 20 par hommage et 40 par compte, par 24 heures, même lancés ensemble | courses simultanées |
| Adresse de fichier copiée | cinq minutes de validité, jamais au-delà du terme Premium, droits relus avant et après la signature | parcours et contrat SQL |
| Renouveler les adresses, appels automatisés | 5 000 par hommage et par jour, 50 000 par mois pour le site ; un refus ne consomme rien | course de douze demandes, plafonds du jour et du mois |
| Multiplier les hommages | le plafond du mois vaut pour tout le site | contrat SQL |
| Fichiers abandonnés ou remplacés | nettoyage horaire existant : 1 h et 24 h | parcours et contrat SQL |
| Retrait contourné par une republication | seule l'administration lève une suspension ; un fichier retiré ne revient dans aucun hommage du compte | parcours et contrat SQL |
| Suppression définitive | purge existante des fichiers, puis des lignes musicales | contrat SQL |
| Preuve de la déclaration | compte, hommage, empreinte du fichier, date, version et langue du texte ; non modifiable | contrat SQL |

**Limites connues, sans détour**

- Une adresse délivrée peut être rejouée pendant cinq minutes, et jusqu'à cinq de plus par le réseau de diffusion. **Ces relectures ne sont ni comptées ni plafonnées** (R19). Les photos publiques ont déjà cette exposition.
- Les deux plafonds peuvent servir à faire taire une musique, ou toutes. C'est voulu : une musique silencieuse vaut mieux qu'un site bloqué (R21).
- Un fichier modifié, même légèrement, n'est plus reconnu comme retiré. Pour un arrêt durable, **suspendre** l'hommage (R10).
- Effacer définitivement l'hommage, ou changer de compte, fait oublier l'empreinte retirée (R20).

Aucune infrastructure de sécurité n'a été ajoutée.

## 8. LGPL

**Licence exacte.** LAME 3.100 : GNU *Library* General Public License, version 2
ou ultérieure. `wasm-media-encoders` 0.7.0 : MIT, mais il contient LAME compilé.

**Une mention légale n'aurait pas suffi.** La licence demande aussi de fournir les
sources correspondantes, de permettre de remplacer LAME par une version modifiée
et de ne pas l'interdire ailleurs. Le paquet n'y répondait pas : LAME y était
fondu dans le code de l'application, sans ses sources.

| Obligation | Réponse |
| --- | --- |
| Avis visible et licence jointe | lien discret dans l'atelier vers `/lame/LISEZ-MOI.txt`, puis `/lame/COPYING.txt` |
| Droits d'auteur | `/lame/NOTICES.txt` |
| Sources complètes et script de construction | `/lame/lame-3.100-source.tar.gz`, au même endroit que le module, modifications datées comprises |
| Modifier et remplacer | module séparé `/lame/lame-3.100.wasm`, chargé par son adresse, sans contrôle d'empreinte |
| Ne pas restreindre la rétro-ingénierie | permise en toutes lettres dans la notice |

**Preuves.** Le module publié se reconstruit depuis l'archive publiée, à l'octet
près. Un module modifié et recompilé se charge à sa place et donne un autre son.

**Conclusion** : distribution compatible, aucune alternative nécessaire. Reste un
point que le code ne peut pas régler : les conditions générales d'HERITAGE ne
doivent pas interdire l'étude ou la modification de LAME (R25, Chef 14). Ceci est
une analyse technique, pas un avis juridique.

## 9. Coûts et protections

Architecture, tarifs et hypothèses n'ont pas changé : l'estimation reste celle du
[§ 8 du document de référence](chef07-musique-chanson-de-sa-vie.md#8-estimation-économique-sur-dix-ans).
Aucun abonnement n'est nécessaire ; rien n'a été souscrit ni modifié.

| Cas, pour un hommage | Coût estimé |
| --- | --- |
| Fréquentation moyenne, 1 000 visites en dix ans | 0,21 $ |
| Forte fréquentation, 5 000 visites | 1,61 $ |
| Cas exceptionnel, 20 000 visites | 15,99 $ |
| Abus compté, plafond du jour atteint | 14,4 Go, 1,30 $ par jour |
| Abus compté, plafond du mois atteint, **tout le site** | 144 Go, 13 $ par mois |
| Abus non compté (R19) | 260 $ par million de relectures |

**1,61 $ est une estimation moyenne, pas un plafond garanti.** Ces montants
ignorent le quota inclus, 250 Go par mois, partagé avec les photos. L'archive
des sources de LAME, 1,5 Mo, n'est servie qu'à qui la demande.

### Le vrai risque n'est pas la facture

Spend Cap est activé : Supabase ne facture pas de dépassement. Mais au-delà du
quota, après un courriel et un délai de grâce,
[toutes les demandes de l'organisation sont refusées](https://supabase.com/kb/faqs/platform/exceed-egress-quota)
(erreur 402). **Le site entier s'arrêterait, pas seulement la musique.** D'où le
plafond du mois : 144 Go, sous les 250 Go inclus.

### Alertes

| Signal | Où | Que faire |
| --- | --- | --- |
| 500 écoutes d'un hommage en un jour | notification d'administration | regarder `/admin/musique` : obsèques, personnalité, ou abus ? |
| 5 000 écoutes, même hommage, même jour | notification | silence jusqu'au lendemain ; suspendre si rien ne l'explique |
| 25 000 écoutes du site en un mois | notification | vérifier la consommation Supabase |
| 50 000 écoutes du site en un mois | notification | musique au silence partout jusqu'au mois suivant ; si c'est expliqué, relever le plafond avec `chef07_musique_remettre.sql` |
| 125 Go puis 200 Go de trafic Supabase dans le mois | page *Usage* de Supabase, **à regarder une fois par semaine** | chercher l'origine, puis suspendre |
| 50, 75, 90 et 100 % des crédits Netlify | [courriels de Netlify](https://docs.netlify.com/manage/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/) | à 100 %, tous les sites de l'équipe s'arrêtent |

Supabase [n'envoie pas d'alerte avant le dépassement](https://supabase.com/docs/guides/platform/cost-control) :
la lecture hebdomadaire est nécessaire. Aucune tâche planifiée n'a été créée, la
surveillance technique reste désactivée.

Avec les hypothèses du document de référence, la première alerte du mois arrive
vers 500 hommages très visités, ou 4 000 moyennement visités. Les seuils se
relèvent d'une ligne SQL quand le parc grandit.

### Retrouver l'hommage en cause

1. `/admin/musique` montre les écoutes du jour et du mois de chaque hommage.
2. Si le trafic monte sans que ces écoutes montent, c'est une adresse rejouée : dans Supabase, *Logs*, le modèle [« Storage Egress Requests »](https://supabase.com/docs/guides/storage/serving/bandwidth) classe les fichiers les plus demandés. Le premier dossier du chemin est l'identifiant de l'hommage, à coller dans `/admin/musique`.

### Agir, du plus ciblé au plus large

1. **Suspendre la musique** de l'hommage dans `/admin/musique` : réversible, effet en dix minutes au plus.
2. **Retirer le fichier** : définitif ; une adresse déjà copiée cesse en une minute environ.
3. **Tout arrêter** : `supabase/operations/chef07_musique_arreter.sql` ; remettre : `chef07_musique_remettre.sql`. Tous les hommages restent en ligne.

Une protection de plus existe chez Netlify, sans abonnement : limiter les
demandes par visiteur. Elle n'est pas incluse, car elle ne peut pas être vérifiée
sans déploiement (R23).

## 10. Carnet cumulatif des réserves

Les dix-sept premières sont conservées ; dix sont ajoutées.

| N° | Réserve | Classement | Qui |
| --- | --- | --- | --- |
| R1 | La déclaration de la famille n'est pas une licence : HERITAGE n'a aucune autorisation de diffusion musicale. Aucun verrou ajouté, selon l'arbitrage | Réserve juridique | Chef 14 |
| R2 | Déclarations effacées avec l'hommage : deux options au § 10.1 | Réserve juridique, **ouverte** | Chef 14, PO |
| R3 | iPhone, iPad, Android, Safari sur Mac, VoiceOver, TalkBack, NVDA non essayés | Qualification après déploiement | PO |
| R4 | Import M4A non prouvé sur Safari | Qualification après déploiement | PO |
| R5 | LAME sous LGPL : sources, notice, licence et remplacement en place (§ 8) | Résolu avec preuve | — |
| R6 | Beauté de la commande, niveau et fondus à l'oreille | Qualification après déploiement | PO |
| R7 | iPhone : reprise après une vidéo sans montée progressive, limite d'Apple | Réserve opérationnelle | connu |
| R8 | La Visionneuse et les fenêtres natives passent au-dessus de la commande | Qualification après déploiement | PO |
| R9 | Une vidéo en pause sous les yeux du visiteur garde le silence | Qualification après déploiement | PO |
| R10 | Un fichier retiré mais modifié n'est plus reconnu ; suspendre suffit | Réserve opérationnelle | QG |
| R11 | `030_postflight.sql`, historique et non modifiable, signalera une ligne attendue : `audio/mpeg` | Réserve opérationnelle | QG |
| R12 | Une étape facultative de plus pour les hommages en cours ; progression recalculée | Qualification après déploiement | PO |
| R13 | Envoi de 2,88 Mo par une fonction Netlify non essayé sur la vraie plateforme | Qualification après déploiement | intégration |
| R14 | Écran verrouillé, appel, casque débranché : simulés seulement | Qualification après déploiement | PO |
| R15 | WebKit pour Linux échoue au hasard à lire un son, même hors d'HERITAGE | Qualification après déploiement, sur Safari | PO |
| R16 | Trafic : plafonds par hommage et pour le site posés ; toujours aucun plafond par visiteur | Réserve opérationnelle | QG |
| R17 | Contrôle SQL d'INFLUENCE-01 : correctif prêt, prouvé dans les deux ordres (§ 11). Une aide de `test-local.sh` peut, rarement, signaler un échec à tort : relancer | Bloquant avant intégration **de la seconde des deux missions** | QG |
| R18 | État réel de Supabase B non lu d'ici | **Bloquant avant intégration** : fichier `00` sans ECHEC, sauvegarde du jour visible | PO |
| R19 | Une adresse peut être rejouée cinq à dix minutes, sans être comptée ; seule borne : Spend Cap, donc R22 | Réserve opérationnelle | QG |
| R20 | L'empreinte d'un fichier retiré disparaît avec l'hommage, et ne suit pas un autre compte ; liée à R2 | Réserve opérationnelle | QG |
| R21 | Les plafonds peuvent faire taire la musique d'un hommage ou du site ; seuils à confirmer | Réserve opérationnelle | PO, QG |
| R22 | Quota Supabase dépassé : tout le site refusé, sans alerte préalable. Lecture hebdomadaire (§ 9) | Réserve opérationnelle | PO |
| R23 | Limite de demandes par visiteur chez Netlify : possible, non incluse | Optimisation ultérieure | QG |
| R24 | Le contrôle SQL de la CI se rapproche de sa limite de 15 minutes : de 9 min 37 s (cette PR) à 11 min 43 s (PR #206) selon les exécutions | Optimisation ultérieure, avant la prochaine mission SQL | QG |
| R25 | Les conditions générales ne doivent pas interdire d'étudier ou de modifier LAME | Réserve juridique | Chef 14 |
| R26 | WebKit redemande une adresse à chaque boucle : si Safari fait de même, une page laissée ouverte compte plusieurs centaines d'écoutes et peut déclencher l'alerte, pas le plafond | Qualification après déploiement, sur iPhone | PO |
| R27 | Après un retour de l'ancien site, sa page « Notifications » échoue s'il existe un signalement musical ; `R2_retour_…` seul la répare (§ 12) | Réserve opérationnelle | QG |

### 10.1 R2 — conserver ou non la preuve après l'effacement

Aujourd'hui : option A. **Rien n'est décidé ici** ; l'arbitrage appartient à
Chef 14 et à la PO.

| | A. Effacer avec l'hommage (actuel) | B. Garder une preuve minimale, pour une durée limitée |
| --- | --- | --- |
| Finalité | respecter entièrement la demande d'effacement | répondre à une réclamation d'auteur arrivée après l'effacement |
| Ce qui reste | rien | empreinte du fichier, date, version du texte, et de quoi identifier le déclarant. Ni titre, ni son, ni nom du défunt |
| Avantages | simple ; aucune donnée à protéger ni à justifier | HERITAGE peut montrer qui a déclaré quoi, et quand ; un fichier retiré resterait reconnu (R20) |
| Risques | aucune preuve si la réclamation arrive après | garder une donnée personnelle après une demande d'effacement : durée, motif et information des familles à justifier. **Un identifiant de compte ne prouve plus rien si le compte est effacé** |
| Technique | rien à faire | une table fermée, remplie au moment de l'effacement ; une date de fin sur chaque ligne ; suppression par le nettoyage horaire existant ; une migration et ses contrôles |
| À décider | — | la durée, l'élément d'identité gardé, la phrase ajoutée à la politique de confidentialité |

Passer de A à B plus tard ne rattrape pas les déclarations déjà effacées. Passer
de B à A les efface en une fois.

## 11. Ordre exact des opérations

### Musique ou INFLUENCE-01 d'abord ?

**La musique d'abord.** Elle n'attend aucun arbitrage fiscal et son lot est prêt
pour la base d'aujourd'hui. Les deux ordres ont été essayés : ils donnent
**exactement la même base, droits compris**.

| | Musique d'abord (recommandé) | INFLUENCE-01 d'abord |
| --- | --- | --- |
| Musique | rien à changer | régénérer le lot pour 106 ; reprendre le correctif ci-dessous |
| PR #206 | reprendre `main` et le correctif ; ses deux migrations portent une date antérieure : sa mission les appliquera nommément, ou les renumérotera | rien à changer |

**Le correctif** : le contrôle d'INFLUENCE-01 compare toutes les fonctions de la
base avant et après ses migrations, mais applique aussi celles des missions
suivantes. N'importe quelle mission postérieure le fait échouer. Il suffit de
l'arrêter après les siennes : trois lignes dans
[influence-01-controle-sql.patch](validation/07-musique/influence-01-controle-sql.patch).
Il ne touche qu'un essai, aucune règle commerciale. La PR #206 n'a pas été modifiée.

**Fusion à blanc complète**, correctif compris, dans une copie jetable : aucun
conflit ; 108 migrations ; lint, types et construction réussis ; 10 479 tests et
3 085 contrôles SQL réussis, 0 échec ; lot d'installation régénéré pour 106 et
rejoué, 26 sur 26.

### Séquence, chaque étape sur GO nommé

| N° | Opération | Qui | Condition pour continuer |
| --- | --- | --- | --- |
| 1 | Relire `main` et la tête de la PR ; CI verte sur cette tête | exécutant | identiques au § 3 |
| 2 | Sauvegarde du jour visible dans Supabase | PO | sa date |
| 3 | `00_etat_avant_installation.sql` | PO | aucun ECHEC ; sinon arrêt, rien n'est fusionné |
| 4 | Fusionner la PR, titre avec `[skip netlify]` : rien ne se construit | PO | `main` avance, le site ne change pas |
| 5 | `01_installation_groupee.sql` | PO | deux lignes OK |
| 6 | `99_etat_apres_installation.sql` | PO | aucun ECHEC |
| 7 | Une seule construction Netlify, puis publication manuelle | PO | construction réussie |
| 8 | `02_lecture_recette.sql` ; un hommage existant, la connexion et `/admin/musique` s'ouvrent | PO, exécutant | aucun ECHEC |
| 9 | Recette (§ 13) | PO | — |

**La base passe avant le site.** L'ancien site fonctionne sur la nouvelle base ;
l'inverse laisserait l'étape musicale en erreur. Aucune variable Netlify à
ajouter, aucune tâche à créer.

## 12. Retour arrière

**Deux retours différents.**

- **Le site** : republier dans Netlify `6b356bb054a26bb64680df2e`. Immédiat, toujours possible, rien à faire dans la base.
- **La base** : `R2_retour_…` puis `R1_…`, sur décision du QG. **Impossible dès qu'une chanson a été importée** : `R1` refuse et ne modifie rien. Ce n'est pas un obstacle à contourner, ce sont les chansons des familles.

| Situation | Retour du site | Retour de la base | Pour les familles | À refaire ensuite |
| --- | --- | --- | --- | --- |
| Migrations appliquées, aucun import | possible | possible | rien | réinstaller le lot |
| Premier import | possible | **refusé** | l'étape disparaît ; la chanson reste gardée dans le brouillon | rien |
| Première publication musicale | possible | **refusé** | hommage en ligne, silencieux | rien, si la famille n'a pas republié |
| Chanson remplacée | possible | **refusé** | silence ; les deux fichiers restent privés, l'ancien est effacé au retour du nouveau site | rien, ou publier le remplacement s'il ne l'était pas |
| Suspension par l'administration | possible | **refusé** | silence | rien : la suspension est gardée |
| Republication **pendant** le retour | possible | **refusé** | la copie publiée perd sa musique ; le brouillon la garde | **la famille republie** |

**Essayé avec le code actuellement en ligne sur la base migrée** : 22 hommages
musicaux sur 22 en ligne, silencieux, sans erreur ; une famille modifie son texte
et republie ; sa chanson et son fichier restent gardés.

**Une seule gêne trouvée, côté administration.** L'ancien site ne connaît pas les
signalements et les alertes de musique : s'il en existe, sa page « Notifications »
affiche « La lecture a échoué ». Les familles et les visiteurs ne voient rien. Si
le retour dure, jouer `R2_retour_…` **seul** : la page revient, aucune chanson n'est
touchée. Avant de remettre le nouveau site, jouer `R2_remettre_…`. Les deux ont été
essayés (R27).

Si seule la musique pose problème, ne pas revenir en arrière :
`chef07_musique_arreter.sql` la coupe partout en gardant le nouveau site.

## 13. Recette de la PO

Directement dans HERITAGE, après le déploiement autorisé. Environ trente minutes.

**Avant de commencer**

- Un compte famille réservé aux essais, et **un hommage créé pour l'occasion** : aucun hommage réel n'est ouvert.
- Le Premium sans paiement : dans l'administration, « Cadeaux Premium », « Offrir un hommage », puis la clé dans `/activate`. Ni commande, ni Stripe, ni vente comptée. Il faut la double authentification ; **vérifier la veille que l'écran permet de créer un cadeau**.
- Deux enregistrements dont elle détient les droits, l'un de plus de trois minutes : une voix, un instrument joué par elle. Pas de chanson du commerce.
- Une courte vidéo personnelle dans l'hommage.

**Sur son Samsung**

1. Dans l'hommage Premium d'essai, ouvrir « La chanson de sa vie » et importer l'enregistrement long. Noter le temps de préparation.
2. L'écouter **avant** de confirmer : début, fin, volume, fondus.
3. Confirmer sans cocher la case : refus clair. Cocher, confirmer.
4. Publier. Ouvrir l'hommage dans une fenêtre privée : l'arrivée est intacte, la note est discrète, le nom et le visage sont dégagés.
5. Lancer la musique, parcourir toutes les rubriques et l'Album : elle continue.
6. Lancer la vidéo : la musique se tait. La fermer : elle reprend.
7. Couper le son, quitter, revenir : le silence est respecté.
8. Verrouiller l'écran, puis le rouvrir.
9. Remplacer la chanson sans publier : le public entend toujours l'ancienne. Publier : la nouvelle.
10. Supprimer la chanson, publier : hommage silencieux, sans commande.

**Ensuite**

11. Refaire 4 à 8 sur un iPhone et un ordinateur ; laisser tourner trois boucles sur l'iPhone et relever les écoutes dans `/admin/musique` (R26).
12. Dans l'administration : signaler, suspendre, republier — toujours silencieux —, remettre, retirer.
13. Supprimer l'hommage d'essai par le parcours habituel.

Un seul point rouge en 4, 5, 6 ou 10 : arrêter la musique, garder le site.

## 14. Empreintes

Liste complète : [SHA256SUMS](validation/07-musique/SHA256SUMS). Principales :

| Fichier | SHA-256 |
| --- | --- |
| `supabase/migrations/20270101090000_chef07_music.sql` | `aa803b1bc9b0a023b12ee2c7ec5e1090203ac8e5a53acdeaa79e37895498ff42` |
| `supabase/migrations/20270101100000_chef07_music_notifications.sql` | `de207607085a673cb8979fe66feeaddf7b26b90087ac3b5de9206fbb9986fb11` |
| `supabase/installation/musique-sql-editor/00_etat_avant_installation.sql` | `88aaf10adeacc576f81db6f232ce82d0645ffc47a018e38c2a6aafb2c5cc3544` |
| `supabase/installation/musique-sql-editor/01_installation_groupee.sql` | `0b5cdc9e4790308c7d9f734c5c61a0476eec721ebcb34c214c5f3814eb2f1ea9` |
| `supabase/installation/musique-sql-editor/99_etat_apres_installation.sql` | `9d53d86499e49dc9dcb87d53906b28607f7677908407e6db4dddb0e32b65a4c4` |
| `supabase/installation/musique-sql-editor/02_lecture_recette.sql` | `aeccb12b5f32753da769c57928412ab32423137811505b67291edcf211e0be31` |
| `supabase/operations/chef07_musique_arreter.sql` | `f2ba53203393196e9ec8557444834232d12126ca57f90e7e01ef95b44a4fe0fc` |
| `supabase/operations/chef07_musique_remettre.sql` | `48c46d83f29131b81b024b9fbb28dbf0079313390369b795fd47539f843fee43` |
| `public/lame/lame-3.100.wasm` | `7ab4c8b78dbed85ae38c1ddaa9e61cb88ac53773595334d2486afaec20ad45eb` |
| `public/lame/lame-3.100-source.tar.gz` | `33a7b53a17f32092d498bf57907b10fb131ffc16d2712c269b5e194b8b621c6f` |
| `docs/validation/07-musique/influence-01-controle-sql.patch` | `ae0c255e287f9c2513c921e7271a787df4c51a8aeec42a385d7e137e707837c0` |

Les empreintes de ce rapport, en PDF, et du bundle Git accompagnent la remise.
