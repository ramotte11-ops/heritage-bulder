// « @/… » et extensions .ts pour exécuter les modules du dépôt avec Node seul (≥ 22.15).
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";

const root = pathToFileURL(`${process.cwd()}/`).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,", shortCircuit: true };
    const local = specifier.startsWith("@/") ? new URL(specifier.slice(2), root)
      : specifier.startsWith(".") && context.parentURL?.startsWith(root) && !context.parentURL.includes("/node_modules/") ? new URL(specifier, context.parentURL) : null;
    if (local === null) return next(specifier, context);
    const found = ["", ".ts", ".tsx", "/index.ts"].map((end) => new URL(local.href + end)).find((url) => /\.\w+$/.test(url.pathname) && existsSync(url));
    return next(found?.href ?? specifier, context);
  },
});
