// 10-C.1-B — chargeur de la recette de bout en bout (TypeScript natif de
// Node, sans compilation) : résout les spécificateurs sans extension et
// l'alias « @/ » du dépôt, exactement comme tsconfig.json et vitest.
import { existsSync, statSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { registerHooks } from "node:module";

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function candidate(base) {
  for (const suffix of ["", ".ts", ".tsx", "/index.ts"]) {
    const file = base + suffix;
    if (existsSync(file) && statSync(file).isFile()) return pathToFileURL(file).href;
  }
  return null;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const found = candidate(resolvePath(ROOT, specifier.slice(2)));
      if (found) return { url: found, shortCircuit: true };
    }
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) {
      const found = candidate(resolvePath(dirname(fileURLToPath(context.parentURL)), specifier));
      if (found) return { url: found, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
