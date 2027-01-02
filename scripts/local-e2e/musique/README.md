# 07-MUSIQUE — essais de bout en bout sur un Supabase LOCAL

Vraie base, vraie connexion, vrai stockage, vrais navigateurs. **Jamais contre
un projet Supabase réel** : chaque script refuse une adresse qui n'est pas
`127.0.0.1`. Aucune œuvre : tous les sons sont synthétisés par `audios.sh`.

## Pile locale

1. Quatre conteneurs sur la machine, avec des clés locales jetables :
   `supabase/postgres:17.6.1.054` (54322), `supabase/gotrue` (9999),
   `postgrest/postgrest` (3001), `supabase/storage-api` (5000) ; puis toutes les
   migrations du dépôt, dans l'ordre.
2. La passerelle, à la place de Kong :
   `STORAGE_LOG=<journal> node scripts/local-e2e/musique/passerelle.mjs` (54321).
   `POST /essai/coupure` interrompt la prochaine lecture et périme son adresse.
3. `npm run build`, puis `next start -p 3100` avec `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL=http://localhost:3100`,
   `SUPABASE_SERVICE_ROLE_KEY`, `CONTRIBUTIONS_FORM_TOKEN_SECRET`, des clés Mux
   factices, et une autorisation de trafic signée par une clé jetable (même
   procédé que `scripts/perf/contributions/serve.mjs`).

Firefox refuse tout fichier audio sur une machine sans sortie son : lui donner
une sortie virtuelle (`pulseaudio` et son module `module-null-sink`).

## Variables

`DB_URL`, `E2E_PW` (mot de passe d'essai, jamais écrit dans le dépôt),
`E2E_STATE` (fichier écrit par `seed.ts`, lu par les autres), `E2E_AUDIO`
(dossier de `audios.sh`), `E2E_SONG` (`court-128.mp3`), `E2E_SHOTS`
(captures), `E2E_BROWSER` (`chromium`, `firefox`, `webkit`), `E2E_WS`
(serveur de navigateurs Playwright, facultatif).

## Dans l'ordre

```bash
scripts/local-e2e/musique/audios.sh "$E2E_AUDIO"
node --experimental-transform-types --no-warnings \
  --import ./scripts/local-e2e/musique/alias.mjs scripts/local-e2e/musique/seed.ts
cd scripts/local-e2e/musique
node famille.cjs       # atelier, déclaration, publications, signalement, administration
node apercu.cjs        # prévisualisation privée : gratuit, Premium, accès refusés, compteurs (jamais en même temps qu'un autre script)
node signature.cjs     # signature de tout hommage, signalement conditionnel, silences indépendants
node visiteur.cjs      # lecture, silence, boucle, vidéos, adresse périmée, accessibilité
node apparences.cjs    # 21 apparences × 13 écrans : ce que la commande recouvre, captures
node trafic.cjs        # octets servis par le stockage, boucles comprises (STORAGE_LOG, SUPABASE_SERVICE_ROLE_KEY)
```

`E2E_PART=1/3 node apparences.cjs` ne mesure que le premier tiers des vues : trois
parties côte à côte tiennent en deux minutes.

`famille.cjs` change les données : relancer `seed.ts` sur une base vidée avant
chaque passage. Chaque script sort en erreur au premier bilan incomplet.
