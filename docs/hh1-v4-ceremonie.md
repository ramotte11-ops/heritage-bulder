# HH1 — Installation cryptographique unique et gestion automatique des secrets (préparation vague 4)

**Statut :** procédure **préparée**, non exécutée. Elle répond à l'arbitrage 4 (autonomie cryptographique) et au
critère CR-5.4 (`docs/hh1-cles.md` §6) : aucune étape récurrente, aucune manipulation cryptographique quotidienne,
aucun script ni dépendance aux compétences ou à l'ordinateur personnel de la PO. **Aucun secret n'est créé ici.**
L'exécution réelle demande une mission QG nommée et l'infrastructure dédiée.

## 1. Principes

| Principe | Conséquence |
|---|---|
| Une clé de signature par époque (`docs/hh1-cles.md` §1) | Changer de clé = ouvrir une époque ; aucune réécriture de l'historique |
| La racine signe peu et rarement | Certificats d'époque et révocations seulement ; jamais une décision |
| Rien ne transite par un poste personnel | Génération dans une fonction du projet dédié ; secrets écrits directement dans le stockage de secrets du fournisseur, jamais affichés ni journalisés (I11) |
| Rotation sur événement seulement | Pas de calendrier ; les événements sont automatisés et listés (§3) |
| Récupération sans la PO pour le quotidien | La PO n'intervient qu'en cas de perte totale (§4), par un geste guidé, sans manipuler de clé |

## 2. Installation unique, guidée

La PO ou le Chef 14 ne fait que **déclencher** et **confirmer**. Les étapes techniques sont exécutées par une
fonction d'installation à usage unique du projet dédié. Elle se désactive d'elle-même une fois l'installation
faite.

1. **Préconditions vérifiées automatiquement :**
   - projet dédié isolé de `hommages` (arbitrage 1) ;
   - store Blobs de l'époque vide ;
   - copies S2 et S3 joignables ;
   - aucune clé existante.
2. **Racine.** Création d'une paire Ed25519 racine, dans un service de gestion de clés (KMS) **non exportable** si
   le fournisseur retenu en offre un. À défaut, la clé est chiffrée et scellée en deux parts de séquestre (§4). La
   clé privée racine n'est jamais écrite en clair.
3. **Époque 1.** Génération de `K_sig` (Ed25519) et `K_enc` (AES-256-GCM).
   - La racine signe le `KeyCertificate`, avec `encryptionKeyDigest`.
   - `K_sig` et `K_enc` sont écrites dans les variables secrètes du seul projet dédié.
   - Le séquestre chiffré de `K_enc` est déposé à l'emplacement de séquestre.
4. **Publication.** Le certificat et la clé publique racine sont publiés sous `config/hh1-keys/<environnement>/`.
   Ce sont des données publiques, par une PR relue.
5. **Contrôle automatique, sans secret affiché :**
   - signature d'une décision de test **hors chaîne** de production ;
   - vérification par `Hh1KeyRing` ;
   - scellement et ouverture d'un candidat de test ;
   - test statique « aucune clé privée dans le dépôt ni dans les journaux » (CR-5.5).
6. **Clôture.** La fonction d'installation se désactive. Un rapport est remis : empreintes publiques, horodatage,
   identifiants de clé. La PO reçoit une confirmation en langage simple : « Le coffre-fort Premium est installé.
   Vous n'avez rien à conserver ni à refaire. »

## 3. Gestion automatique, récupération et rotation sur événement

| Événement | Détection | Action automatique | Intervention humaine |
|---|---|---|---|
| Chaîne à 50 % puis 80 % du plafond | `planEpoch`, `capacityAlerts` | Préparation puis rotation d'époque : nouvelles clés, certificat, drainage, scellement, gel (`docs/hh1-v4-preparation.md` §4) | Aucune |
| Suspicion de compromission (signature inattendue, anomalie de continuité, fuite signalée) | Continuité, alerte de sécurité P1 | Scellement immédiat de l'époque ; révocation signée par la racine ; nouvelle époque | Confirmation de la révocation par le Chef 14 ou la PO, par un bouton, sans manipuler de clé |
| Départ d'une personne ayant eu accès au projet dédié | Déclaration administrative | Rotation des secrets d'accès du projet (jetons, clé d'ancrage Stripe) ; rotation d'époque si elle avait accès aux secrets | Déclaration seulement |
| Incident fournisseur (fuite de variables, avis de sécurité) | Avis fournisseur, alerte | Rotation d'époque et de la clé d'ancrage | Aucune |
| Perte d'une variable secrète `K_sig` / `K_enc` | Échec de signature, alerte | Époque scellée puis gelée ; nouvelle époque. Les anciennes décisions restent vérifiables par la clé **publique** ; les candidats scellés de l'époque sont ouverts par le séquestre si nécessaire (§4) | Aucune pour reprendre l'activité |
| Clé d'ancrage Stripe compromise | Alerte P1, ancrage divergent | Révocation de la clé chez Stripe, nouvelle clé restreinte (PaymentIntents : écriture seulement) | Selon la politique d'accès Stripe : geste guidé du titulaire du compte |

**Ce qui n'existe pas :** rotation au calendrier, tâche quotidienne, script à lancer par la PO, sauvegarde manuelle
de clé.

## 4. Perte totale et séquestre

- **Ce que protège le séquestre :** l'ouverture des candidats scellés (`K_enc`) et la signature d'une révocation ou
  d'un nouveau certificat (racine), si le service de clés devenait inaccessible.
- **Forme proposée :** deux parts chiffrées, détenues par deux personnes désignées par la PO, dans deux
  coffres-forts de mots de passe ou de documents distincts. Aucun fichier sur un ordinateur personnel, aucun support
  amovible à garder. Les deux parts sont nécessaires.
- **Usage :** exceptionnel, guidé, assisté : « Ouvrez le coffre, collez la part dans la page de récupération. » Le
  reste est automatique.
- **Point à arbitrer (D-V4-5) :** qui détient les deux parts, et faut-il un service de clés du fournisseur
  (engagement éventuel, arbitrage 5) ?

## 5. Critères de réception de la cérémonie réelle (futur)

| N° | Critère |
|---|---|
| CR-C1 | Aucune clé privée affichée, journalisée, ni présente dans le dépôt (test statique et revue des journaux) |
| CR-C2 | Contrôle automatique de l'étape 5 réussi ; empreintes publiques publiées par PR |
| CR-C3 | Rotation d'époque simulée en préproduction de bout en bout, sans geste humain |
| CR-C4 | Récupération simulée à partir des deux parts, sur un environnement isolé |
| CR-C5 | Aucune étape récurrente dans la procédure (CR-5.4) |
