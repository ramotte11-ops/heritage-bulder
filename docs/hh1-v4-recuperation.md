# HH1 — Contrat de récupération des clés de secours (arbitrage PO vague 4 n° 5)

Statut : **contrat finalisé en travail isolé**. Rien n'est créé, aucun secret réel n'existe, aucune infrastructure
n'est touchée. Code : `lib/entitlement/hh1-recovery.ts` (+ tests). Aucun runtime ne l'importe.

## 1. Exigence de la PO

La conservation des moyens de récupération doit être **institutionnelle, sécurisée, autonome, durable et
transmissible**. Le fonctionnement courant ne dépend ni de la PO, ni de son ordinateur personnel, ni d'une personne
de confiance, ni d'un renouvellement manuel récurrent, ni d'une IA. Aucun dépositaire humain n'est désigné. Les deux
parts de secours ne doivent **jamais** être réunies dans un même domaine de compromission pour satisfaire
artificiellement l'exigence d'autonomie.

## 2. Ce qu'il faut récupérer, et quand

| Secret | Usage courant | Usage de secours | Fréquence du secours |
|---|---|---|---|
| `K_sig` / `K_enc` de l'époque | Signer les décisions, sceller les candidats (variables secrètes du projet Netlify dédié) | — | — |
| Séquestre de `K_enc` | Aucun | Ouvrir les candidats scellés d'une époque dont la variable `K_enc` est perdue | Sinistre |
| Racine (Ed25519) | **Aucun**, avec la certification de relais du §4 | Signer une révocation pour compromission, ou un certificat si la chaîne de relais est rompue | Sinistre |

Point clé : la récupération n'est **jamais** sur le chemin courant. Une famille n'attend jamais une clé de secours.

## 3. Ce que les fournisseurs existants offrent (constats, sources fournisseurs relues)

| Besoin | Netlify | Supabase | Conclusion |
|---|---|---|---|
| Service de clés **non exportable** (KMS) | Aucun | Aucun (Vault chiffre en AEAD, mais la clé est détenue par Supabase et le secret est **déchiffrable** par la base ; la racine de Vault est récupérable par l'API de gestion) | **Aucun KMS natif chez les fournisseurs existants.** La voie « racine dans un service de clés » (`docs/hh1-v4-ceremonie.md` §2, D-V4-5) n'est pas disponible sans nouveau fournisseur |
| Secret lisible par une fonction, illisible par l'interface | Variables secrètes (Secrets Controller) : valeur en écriture seule, drapeau irréversible, portées obligatoires | Vault, rôle dédié | Utilisables comme **emplacements** d'une part, pas comme coffre unique |
| Durabilité | Variables sans sauvegarde ni versionnement documentés | Sauvegardes quotidiennes de la base selon l'offre (Pro : 7 jours) ; PITR payant, donc exclu | Une part en base survit à une erreur d'écriture récente ; une part chez Netlify dépend de la persistance des variables |

## 4. Rotation courante sans racine : certification de relais (spécification)

Pour qu'aucune rotation d'époque n'exige la racine (A08, règle c), la clé **sortante** certifie la clé entrante :

- domaine de signature distinct `key-handover`, signé par `K_sig` de l'époque `e`, désignant la clé de `e + 1`
  (`keyId`, clé publique, `encryptionKeyDigest`, `validFrom`) ;
- un relais signé par une clé **révoquée pour compromission** est ignoré ; un certificat racine prévaut toujours ;
- **deux relais émis par une même époque** : refus et alerte P1 (une fourche est la preuve d'une compromission) ;
- retrait implicite pour les décisions : une décision de l'époque `e` datée après `validFrom` de `e + 1` est rejetée ;
- les relais sont des données publiques, copiés avec la chaîne (S1 et S3) ; aucune PR n'est nécessaire.

**Statut : spécifié, non implémenté.** L'implémentation modifie `hh1-keys.ts` (vérification de confiance) : elle
doit passer par la relecture indépendante avant écriture. Sans elle, la contrainte de vague 1 demeure : chaque
rotation demande une signature racine, donc l'accès aux deux parts — ce qui est **incompatible** avec A08 et avec
la séparation. La certification de relais est donc **prérequise** au raccordement.

## 5. Partage en deux parts, domaines disjoints

Forme (code `splitSecret` / `combineParts`) : masque jetable. Part 1 = aléa uniforme de la longueur du secret ;
part 2 = secret XOR aléa. Une part seule ne révèle rien. La reconstitution vérifie l'identifiant de partage, les deux
emplacements, les partenaires déclarés et l'empreinte publique du secret (pour le séquestre :
`encryptionKeyDigest` du certificat d'époque), en temps constant.

**Placements proposés** (vérifiés par `assertSeparated` avant tout partage) :

| Part | Emplacement | Domaines de compromission |
|---|---|---|
| 1 | Supabase B, table dédiée lisible par un rôle `hh1_recovery` sans connexion courante (aucun `GRANT` à `service_role`, `anon`, `authenticated`) | organisation Supabase, projet B, rôle `hh1_recovery` |
| 2 | Projet Netlify **dédié** HH1, variable secrète en écriture seule, portée « fonctions » | équipe Netlify, projet dédié |

**Placements refusés :**

- part 2 dans le projet Netlify **applicatif** `hommages` : il détient la clé `service_role` de Supabase B, il partage
  donc le domaine « projet B » avec la part 1 (refus testé) ;
- les deux parts chez un même fournisseur, même dans deux projets : un compte d'organisation compromis lit les deux ;
- une part dans le dépôt, sur un poste personnel ou chez une personne.

**Conditions de séparation** (contrôles à la mise en place, mission dédiée) :

1. le projet Netlify dédié n'a **aucun** identifiant Supabase capable de lire la part 1 : ses écritures S2 et S3
   passent par un rôle limité à l'exécution des fonctions HH1 et au dépôt dans le bucket ;
2. aucune fonction courante ne lit la part 2 ; la variable n'est lue que par la fonction de récupération, désactivée
   hors sinistre ;
3. authentification forte et distincte sur les comptes d'administration Netlify et Supabase.

## 6. Reconstitution (sinistre seulement)

Aucun exécutant courant n'accède aux deux parts : sinon les domaines seraient fusionnés. La reconstitution est donc
un geste **exceptionnel** :

1. alerte P1 (compromission ou perte de `K_enc`) ;
2. mission QG nommée : octroi **temporaire** au seul exécutant de récupération du droit de lecture de la part 1
   (migration dédiée, retirée ensuite) ;
3. la fonction de récupération du projet dédié combine les parts en mémoire, vérifie l'empreinte, signe la
   révocation ou ouvre les candidats, puis efface la combinaison ;
4. **nouveau partage** immédiat (les deux anciennes parts sont considérées exposées), nouvelle époque.

Aucune personne ne détient ni ne manipule de part. L'intervention humaine se limite à autoriser le geste
exceptionnel. Ce n'est pas une maintenance récurrente (A08 : l'autonomie n'exclut pas une intervention en sinistre).

## 7. Limites (exposées, non masquées)

| Limite | Effet | Traitement |
|---|---|---|
| Deux fournisseurs seulement : partage **2 sur 2** | La perte d'**une** part rend la racine ou le séquestre irrécupérable | Mécanisme exceptionnel ci-dessous ; aucune part supplémentaire chez un même fournisseur |
| Durabilité de la part Netlify non documentée | Une suppression de la variable ou du projet perd la part 2 | Détection automatique (empreinte de présence vérifiée par le contrôle planifié, sans lire la valeur) ; nouveau partage tant que la racine est disponible |
| Identité d'administration commune possible (même personne admin des deux comptes) | Un compte humain compromis sur les deux fournisseurs réunit les domaines | Authentification forte distincte ; comptes d'administration séparés recommandés ; risque résiduel déclaré |
| Fournisseur compromis à la racine (Supabase ou Netlify) | Lecture de sa part uniquement | Sans effet seule (masque jetable) |
| Pas de KMS non exportable | La racine existe en mémoire pendant la reconstitution | Durée minimale, fonction dédiée, nouveau partage aussitôt |

**Mécanisme exceptionnel le plus simple (perte d'une part) :** nouvelle racine générée par la fonction
d'installation, clé publique publiée sous `config/hh1-keys/<environnement>/` par une **PR relue**. Les décisions
passées restent vérifiables par les certificats déjà publiés (données publiques). La liste des clés compromises,
s'il y en a, est publiée dans la même PR. C'est un geste de gouvernance rare, sans dépositaire humain et sans secret
manipulé par une personne.

**Aucune proposition de nouveau fournisseur** n'est faite : un KMS externe améliorerait la non-exportabilité, mais
sa nécessité n'est pas démontrée tant que la racine n'est pas sur le chemin courant (§4).

## 8. Critères de recette (qualification)

| Critère | Preuve |
|---|---|
| CR-R1 Une part seule ne révèle rien | Test « les parts sont indépendantes » |
| CR-R2 Deux placements partageant un domaine sont refusés avant tout partage | Test « même domaine refusé » (dont projet applicatif) |
| CR-R3 Parts altérées, échangées ou de deux partages : refus | Test « altération » |
| CR-R4 Empreinte du séquestre = `encryptionKeyDigest` du certificat | Test « partage et reconstitution » |
| CR-R5 Le projet dédié ne peut pas lire la part 1 | Qualification réelle : tentative de lecture avec ses identifiants, refus attendu |
| CR-R6 Aucune rotation courante ne lit une part | Revue de code et test au raccordement (après §4) |
