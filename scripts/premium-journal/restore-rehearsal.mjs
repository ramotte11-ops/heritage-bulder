// QG-QUAL-01 — Répétition d'une restauration sur une COPIE de la base (poste opérateur, Node 24) :
//   node --import ./scripts/premium-journal/register.mjs scripts/premium-journal/restore-rehearsal.mjs
// Une seule commande : elle lit la production sans jamais y écrire, prépare un texte à coller dans
// le SQL Editor de la copie, attend, puis rend à la copie les droits du journal et affiche un bilan.
// Procédure et variables : docs/s2-journal-premium.md §8.4. N'imprime aucun secret.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { copyOrigin, rehearse } from "../../lib/premium-journal/restore-rehearsal.ts";

const say = (text) => process.stdout.write(`${text}\n`);

async function confirmPasted(sql, origin) {
  const folder = mkdtempSync(join(tmpdir(), "heritage-repetition-"));
  const file = join(folder, "a-coller-dans-la-copie.sql");
  writeFileSync(file, sql, { mode: 0o600 });
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    say(`\nTexte à coller dans le SQL Editor de la COPIE (${origin}) :\n  ${file}\nRésultat attendu : une ligne « OK ».`);
    if ((await terminal.question("Une fois la ligne OK affichée, taper oui : ")).trim().toLowerCase() !== "oui") {
      throw new Error("répétition : interrompue. Rien n'a été écrit en production.");
    }
  } finally {
    terminal.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

async function main() {
  const origin = copyOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL);
  say(`Copie visée : ${origin}\nLecture du journal et du registre de production (lecture seule)…`);
  const { summary, refusals } = await rehearse(process.env, origin, confirmPasted);
  say(`\n${JSON.stringify(summary, null, 2)}`);
  if (refusals.length > 0) say(`Accès refusés par la copie :\n${refusals.map((r) => `  - ${r}`).join("\n")}`);
  say(summary.reussie ? "\nRÉPÉTITION RÉUSSIE. La production n'a reçu aucune écriture." : "\nRÉPÉTITION NON CONCLUANTE : copier ce bilan et prévenir le QG. La production n'a reçu aucune écriture.");
  return summary.reussie ? 0 : 1;
}

main().then((code) => { process.exitCode = code; }, (error) => {
  process.stderr.write(`${error instanceof Error ? error.message : "répétition : échec"}\n`);
  process.exitCode = 2;
});
