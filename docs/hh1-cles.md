# HH1 — Spécification des clés : certificats, révocation, trousseau (lot B2.5)

**Préparation vague 4 :** procédure d'installation unique et de gestion automatique des secrets : `docs/hh1-v4-ceremonie.md` (prévaut sur ce document pour la cérémonie).

**Vague 2 :** implémentée en isolé ; écarts et précisions dans `docs/hh1-t5b2-vague2.md` §2 (ils prévalent sur ce document).
**Statut :** spécification de vague 1. Le code de vérification est prévu en **vague 2**, dans
`lib/entitlement/hh1-keys*.ts`. La cérémonie, c'est-à-dire la génération réelle des clés et le séquestre, attend
l'**arbitrage 4** (vague 4). **Aucun secret n'est créé à ce stade.**
**Contrats préservés :** `Hh1Durability` reçoit une seule `keyId`, une seule `authorityKey` et une seule
`encryptionKey` par instance, et `readDecision` exige `header.keyId === options.keyId`. Ce contrat est
**conservé tel quel**, grâce à la règle structurante ci-dessous.

---

## 1. Règle structurante : une clé de signature par époque

**Toute rotation de `K_sig` ouvre une nouvelle époque.** Une époque a donc exactement une `keyId`, une clé
publique Ed25519 et une `K_enc`. Conséquences :

- `Hh1Durability` reste inchangé. On l'instancie par époque, avec la clé de cette époque.
- Une époque close reste gelée (I4, `docs/hh1-adaptateur-blobs.md`) et vérifiable indéfiniment avec sa clé publique.
- La continuité des droits entre époques est portée par la projection en base, qui n'est pas réécrite par la
  rotation. L'ancienne chaîne prouve l'historique, la nouvelle chaîne prouve la suite.

## 2. Rôles

| Clé | Type | Rôle | Emplacement (après l'arbitrage 4) |
|---|---|---|---|
| Racine | Ed25519, hors ligne | Signe les certificats et les révocations ; ouvre le séquestre `K_enc` | Deux copies hors ligne détenues par la PO, usage exceptionnel |
| `K_sig` | Ed25519 | Signe décisions et têtes d'**une** époque | Variable secrète du seul projet dédié |
| `K_enc` | AES-256-GCM | Scelle et ouvre les candidats d'**une** époque | Même emplacement, plus un séquestre chiffré pour la racine |

## 3. Formats

Même convention que `hh1-proof.ts` : `canonical()`, signature Ed25519 de
`heritage-hh1-v1:<domaine>:\n<canonical(value)>`, 128 caractères hexadécimaux, enveloppe `Signed<T>`.

```ts
/** Domaine "key-certificate", signé par la racine. */
type KeyCertificate = {
  version: 1;
  environment: string;
  epoch: string;          // une époque ↔ une clé (§1)
  keyId: string;          // = Header.keyId des décisions de l'époque
  publicKey: string;      // Ed25519, SPKI DER en hexadécimal
  validFrom: string;      // instant UTC ISO (dateMillis)
  encryptionKeyDigest: string; // digest SHA-256 de K_enc : lie le séquestre à l'époque sans la révéler
};
/** Domaine "key-revocation", signé par la racine. */
type KeyRevocation = { version: 1; environment: string; keyId: string; revokedAt: string; reason: "compromise" | "retired" };
```

Les certificats et révocations sont **publics** (aucun secret) et versionnés dans le dépôt, sous
`config/hh1-keys/<environment>/`. Le chemin est réservé, pas encore créé. La clé publique racine y figure aussi.

## 4. Règle de vérification

Une décision ou une tête signée par `keyId` est **valide** si et seulement si :

1. un `KeyCertificate` pour `keyId` est signé par la racine, pour le même `environment` ;
2. son `epoch` est celle de la décision ;
3. `decidedAt ≥ validFrom` (pour une tête, l'instant du défi) ;
4. aucune `KeyRevocation` signée par la racine ne vise `keyId` avec `revokedAt ≤ decidedAt` ;
5. la signature Ed25519 est correcte (`verifySigned` existant).

Le résultat est une `KeyObject` à passer comme `authorityKey` à `Hh1Durability` pour l'époque. Le code existant
reste le seul vérificateur de signature.

**Réserve de sécurité, assumée.** `decidedAt` est déclaré par le signataire. Une clé compromise pourrait antidater
une décision avant `revokedAt`. La parade est la continuité (`docs/hh1-continuite.md`) : une décision antidatée
doit s'insérer dans une chaîne déjà copiée en S2 et S3 et ancrée chez Stripe, ce qui donne `divergent`. La
révocation pour compromission **gèle** aussi l'époque.

## 5. Rotation (sur événement uniquement, A8)

1. La racine signe le `KeyCertificate` de la nouvelle clé, pour une **nouvelle époque**.
2. L'ancienne époque est gelée (tête `frozen: true`).
3. En cas de compromission seulement, la racine signe la `KeyRevocation` de l'ancienne `keyId`.
4. Le projet dédié reçoit la nouvelle `K_sig` et la nouvelle `K_enc`, avec le séquestre de cette dernière.

**Aucune rotation au calendrier, aucune tâche récurrente.** La procédure détaillée sera rédigée après
l'arbitrage 4 (CR-5.4).

## 6. Critères de réception (vague 2, clés de test générées à la volée)

| N° | Critère |
|---|---|
| CR-5.1 | Rotation simulée (époque 1 → époque 2) : les deux chaînes restent vérifiables, `Hh1Durability` inchangé |
| CR-5.2 | Clé révoquée : rejetée pour `decidedAt ≥ revokedAt`, acceptée avant |
| CR-5.3 | Clé non certifiée, certificat signé par une autre racine, ou époque différente : rejet |
| CR-5.4 | Procédure de cérémonie sans étape récurrente (vague 4, après l'arbitrage 4) |
| CR-5.5 | Aucune clé privée dans le dépôt ni dans les journaux (test statique et clés de test éphémères) |
