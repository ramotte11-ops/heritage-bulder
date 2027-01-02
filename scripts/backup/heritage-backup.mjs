// COR-03 — Sauvegarde et restauration HERITAGE (poste opérateur ou machine de sauvegarde, Node 24) :
//   node --import ./scripts/premium-journal/register.mjs scripts/backup/heritage-backup.mjs <commande>
// Sans commande : la liste. Procédures : docs/cor03-sauvegardes-restauration.md. Refuse la production par défaut.
import { main } from "../../lib/backup/command.ts";

// Fin explicite, une fois tout imprimé : une commande planifiée ne doit jamais rester ouverte.
const end = (code) => process.stdout.write("", () => process.stderr.write("", () => process.exit(code)));
main(process.argv.slice(2), { env: process.env, say: (text) => process.stdout.write(`${text}\n`) }).then(end, (error) => {
  process.stderr.write(`${error instanceof Error ? error.message : "échec"}\n`);
  end(2);
});
