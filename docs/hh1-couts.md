# HH1 — Budgets d'exécution Netlify et coûts récurrents (lot B2.7)

**Vague 2 :** implémentée en isolé ; écarts et précisions dans `docs/hh1-t5b2-vague2.md` §2 (ils prévalent sur ce document).
**Vague 3 :** réserve R2 traitée au modèle (chemin utilisateur p99 ≈ 9,4 s, ≈ 7,0 s avec `trustAck`), coûts proportionnels et alertes de consommation ; voir `docs/hh1-t5b2-vague3.md` §5 (prévaut sur ce document).
**Statut :** modèle de vague 1, exécutable et testé : `lib/blobs/testing/latency-model.ts` et son test. Le
réconciliateur, le contrôle planifié et l'alerte sont prévus en **vague 2** (logique pure), puis raccordés aux
fonctions Netlify après un GO d'exécution (CR-7.4). **Aucun raccordement en vague 1.**
**Sources :** mesures réelles T5-B1 (2026-12-19) et comportement du SDK `@netlify/blobs` 11.1.12
(`src/retry.ts` : 5 réessais espacés de 5 s, non configurables, sur exception, 429 ou 5xx).

---

## 1. Constat : un appel nu ne tient pas dans les limites

| Grandeur | Valeur | Origine |
|---|---|---|
| Pire cas d'un appel SDK, délai de 3 s par tentative | 6 × 3 s + 5 × 5 s = **43 s** | C7 |
| Pire cas de `writeDecision` sans échéance (écriture + relecture) | **86 s** | 2 appels |
| Limite d'une fonction synchrone | 60 s | Documentation Netlify |
| Limite d'une fonction planifiée | 30 s | idem |
| Limite d'une fonction d'arrière-plan | 15 min | idem |

86 s dépasse 60 s. Pour qu'un seul appel nu tienne en 30 s, il faudrait moins de 0,84 s par tentative, alors que
le maximum mesuré d'une écriture réelle est de 1,31 s.

**Règle qui en découle : tout chemin passe une échéance à `writeDecision`**, et le `fetch` du store est lié à
cette échéance.

## 2. Mécanique de l'échéance

- `writeDecision` n'émet aucune requête nouvelle après l'échéance et rend `unresolved`/`deadline`.
- Le `fetch` du store est `AbortSignal.any([AbortSignal.timeout(3000), échéance])`. Après l'échéance, chaque
  tentative restante du SDK avorte immédiatement ; seules subsistent ses attentes de 5 s.
  La **traîne** maximale est donc 5 × 5 s = **25 s**.
- Un chemin qui n'attend pas sa traîne rend la main à l'échéance. Les requêtes abandonnées sont sans danger :
  toutes les écritures sont conditionnelles et rejouables (W7).

## 3. Chemins retenus

| Chemin | Limite | Échéance | Attend la traîne ? | Marge | **Pire cas** |
|---|---|---|---|---|---|
| Utilisateur (synchrone) | 60 s | 10 s, puis « confirmation en cours » | Oui (`waitUntil`) | 5 s | **40 s** |
| Contrôle planifié | 30 s | 20 s | **Non**, lecture seule | 5 s | **25 s** |
| Réconciliateur (arrière-plan) | 15 min | 13 min par lot, 60 s par décision | Oui | 30 s | **13 min 55 s** |

- Le contrôle planifié **ne doit jamais** attendre sa traîne : 20 + 25 + 5 = 50 s > 30 s. Le test le verrouille.
- Le réconciliateur garantit **13 décisions par exécution au pire cas**. En pratique, il en traite des centaines
  (0,5 à 0,7 s chacune). Les réessais de la plateforme à 1 et 2 min sont sans effet double, car tout est
  idempotent (C3, C4, CR-7.2).
- Durée typique d'une décision : 0,50 s (p50) à 0,68 s (p99), mesurée en T5-B1 (C9). Avec 4 écritures par
  confirmation (`docs/hh1-adaptateur-blobs.md` §5), elle tient largement dans l'échéance de 10 s.

## 4. Coûts récurrents

Le ratio est celui de la facture réelle du banc : 6,34 GB-h pour environ 63 crédits, soit environ
9,9 crédits par GB-h. Les fonctions ont 1 Go de mémoire.

| Poste | Hypothèse | Crédits par mois |
|---|---|---|
| Décisions | 1 000 par mois, environ 1 s facturée chacune | 2,76 |
| Contrôle quotidien | 10 s par jour, incrémental | 0,83 |
| Réconciliations | 20 par mois, 30 s chacune (hypothèse prudente) | 1,66 |
| **Total** | | **≈ 5,2 par mois** pour 1 000 décisions |
| Blobs (stockage, opérations) | Aucun poste de crédit dans la grille actuelle | 0, à surveiller |
| Déploiements du projet dédié | Ponctuels | Hors récurrent |

Le coût croît linéairement avec le nombre de décisions : environ 2,8 crédits par tranche de 1 000. Ce chiffre
est cohérent avec l'estimation du dossier d'arbitrage (« ≈ 5 par mois »).

## 5. Plafonds applicatifs et autonomie

- Plafond de décisions par heure côté HH1. Au-delà : mode sûr et alerte (protection des crédits de l'équipe,
  dont l'épuisement suspendrait tous les projets).
- Aucune tâche manuelle récurrente. Le contrôle planifié, le réconciliateur et l'alerte sont automatiques. La
  PO n'intervient qu'en cas exceptionnel : confirmation de réouverture après sinistre, ou rotation sur événement.

## 6. Critères de réception

| N° | Critère | Statut |
|---|---|---|
| CR-7.1 | Chaque chemin, simulé avec les retards du SDK, tient dans sa limite | ✔ modèle testé (vague 1) |
| CR-7.2 | Rejeu du réconciliateur sans effet double | Vague 2 |
| CR-7.3 | Aucune tâche manuelle récurrente (revue de la procédure d'exploitation) | Vague 2 et 4 |
| CR-7.4 | Raccordement aux fonctions Netlify différé à un GO d'exécution | ✔ respecté |
