# Banc des Contributions (13-B.14)

La vraie page `/hommage/[slug]`, construite en mode production, dans Chromium. Supabase et
Netlify Blobs sont remplacés par des doubles **locaux** : c'est une simulation, pas une
qualification sur Netlify ni sur un téléphone. Données fictives, aucun appel sortant.

## Préparer

Écrire la copie publiée du banc, à partir des fixtures des tests :

```bash
PERF_CONTRIBUTIONS_OUT=/tmp/banc/copie.json npx vitest run --config scripts/perf/vitest.perf.config.mts scripts/perf/contributions
```

Construire l'application devant le faux Supabase :

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54398 NEXT_PUBLIC_SUPABASE_ANON_KEY=banc SUPABASE_SERVICE_ROLE_KEY=banc npm run build
```

Pour comparer, faire de même dans un second dossier (`git worktree`) placé sur la version de
référence, puis servir les deux :

```bash
node scripts/perf/contributions/serve.mjs /tmp/banc/copie.json 3201=$PWD 3203=$PWD:sans-depot 3202=/chemin/reference
```

⚠️ Ensuite, `.next` reste construit pour le faux Supabase : relancer `npm run build`.

## Mesurer

| Script | Ce qu'il dit |
|---|---|
| `measure.mjs <plan.json> <résultats.jsonl>` | Premier affichage, scène, cartes, plus longue tâche, réponse au toucher, décalage |
| `identity.mjs <url avant> <url après> [0/3]` | Le document affiché et la position de chaque élément sont-ils les mêmes ? |
| `behaviour.mjs <url> [cpu] [situation…]` | Albums, défilement, changement de format, liens renouvelés, retrait, visites simultanées, réserve en panne |

- Le ralentissement `cpu` porte sur le fil de la page, pas sur celui du Worker.
- Un serveur garde en mémoire les compositions déjà vues : le redémarrer pour mesurer une
  vraie première visite. Une cible dont le nom contient « connu » est visitée une fois avant.
- `serve.mjs` crée, pour ce lancement seul, une clé qui atteste la reprise de l'adresse locale
  (`lib/owner/deletion-recovery-gate.ts`). Elle n'est écrite nulle part.
