// COR-03 — Code source, migrations et Masters artistiques : une archive git
// autonome (« bundle »), puis seulement les ajouts. Relue par git seul.
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const git = async (folder: string, ...args: string[]) => (await run("git", ["-C", folder, ...args], { maxBuffer: 64 * 1024 * 1024 })).stdout.trim();

/** Écrit dans `file` ce qui manque depuis `since` (tout, si absent ou si l'historique a été réécrit). */
export async function bundle(folder: string, file: string, since: string | null, ref = "main"): Promise<{ commit: string; whole: boolean } | null> {
  // Un clone partiel (celui d'une CI, par exemple) donne une archive que git accepte d'écrire mais refuse de relire.
  if (await git(folder, "rev-parse", "--is-shallow-repository") !== "false") throw new Error("code : clone partiel, historique complet exigé");
  const commit = await git(folder, "rev-parse", "--verify", `${ref}^{commit}`);
  if (commit === since) return null;
  const known = since !== null && await git(folder, "merge-base", "--is-ancestor", since, commit).then(() => true, () => false);
  // `+ref:refs/…` est inutile : un bundle nomme la branche telle quelle.
  await git(folder, "bundle", "create", "--quiet", file, ref, ...(known ? [`^${since}`] : []));
  await git(folder, "bundle", "verify", "--quiet", file);
  if (!known) {
    // L'archive complète est réellement restaurée une fois avant d'être acceptée.
    const trial = await mkdtemp(join(dirname(file), "depot-"));
    try {
      await unbundle(join(trial, "essai"), [file], commit, false);
    } finally {
      await rm(trial, { recursive: true, force: true });
    }
  }
  return { commit, whole: !known };
}

/** Reconstruit le dépôt dans un dossier neuf et vérifie le commit attendu, objet par objet. */
export async function unbundle(folder: string, files: readonly string[], commit: string, checkout = true): Promise<void> {
  await run("git", ["init", "--quiet", "--initial-branch=reprise", folder]);
  for (const file of files) await git(folder, "fetch", "--quiet", file, "+refs/*:refs/sauvegarde/*");
  await git(folder, "fsck", "--connectivity-only", "--no-dangling", commit);
  if (checkout) await git(folder, "checkout", "--quiet", "-B", "main", commit);
}
