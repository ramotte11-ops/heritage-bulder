// S2 — Résolution des modules TypeScript du dépôt pour l'outil opérateur
// (Node 24, types effacés nativement) : `@/…` → racine du dépôt, et
// extension `.ts` ajoutée aux imports relatifs sans extension. Aucune
// dépendance : seulement node:module.
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = new URL("../../", import.meta.url);

function withExtension(url) {
  if (!url.startsWith("file:")) return url;
  const path = fileURLToPath(url);
  if (/\.[cm]?[jt]s$/.test(path) && existsSync(path)) return url;
  for (const candidate of [`${path}.ts`, `${path}/index.ts`]) {
    if (existsSync(candidate)) return pathToFileURL(candidate).href;
  }
  return url;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) return nextResolve(withExtension(new URL(specifier.slice(2), root).href), context);
    if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")
      && context.parentURL.endsWith(".ts")) {
      return nextResolve(withExtension(new URL(specifier, context.parentURL).href), context);
    }
    return nextResolve(specifier, context);
  },
});
