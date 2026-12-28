import { notFound } from "next/navigation";
import { isLanguage, type Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { UNIVERSAL_OFFERING_KINDS, type UniversalOfferingKind } from "@/config/symbolic-offerings-v1-tokens";
import { SYMBOLIC_OFFERINGS_COMPOSITIONS } from "@/config/symbolic-offerings-compositions";
import { SymbolicOfferingsSceneV1 } from "@/components/memorial/symbolic-offerings/v1/SymbolicOfferingsSceneV1";
import { OfferingsPilot } from "./OfferingsPilot";

/**
 * Offrandes symboliques V1 — pilote. N'appartient à aucun parcours ni
 * registre ; le serveur y est SIMULÉ (aucune écriture).
 *
 * Page de DÉVELOPPEMENT : fichier `page.dev.tsx`, routé par `next dev`
 * seulement (`next.config.ts`, `pageExtensionsFor`) ; absent de tout build
 * de production. `notFound()` reste une seconde barrière.
 *
 *   /pilote/offrandes?variant=dark&w=390&srv=fail&delay=1500&rm=on&slow=1
 *       banc d'essai M2 : cartes, trois gestes animés, retour aux cartes
 *   /pilote/offrandes?g=bougie&variant=light&w=390
 *       M1 : scène finale immobile d'un geste (contrôle des maquettes)
 *
 *   /pilote/offrandes?c=epure-indien&nu=1&w=390
 *       13-B.10 : composition d'un univers (`c`), sans réglages (`nu`)
 *
 * `w` fixe la largeur du CONTENEUR, en px CSS (Desktop dès `w ≥ 1024`) ;
 * `lang=fr|en|es` choisit la langue des textes (FR par défaut).
 */
export default async function OfferingsV1PilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);

  const variant: SkinVariant = one("variant") === "dark" ? "dark" : "light";
  const width = Number(one("w")) || null;
  const requested = one("g") as UniversalOfferingKind | undefined;
  const lang = one("lang");
  const language: Language = lang !== undefined && isLanguage(lang) ? lang : "fr";

  if (requested !== undefined && UNIVERSAL_OFFERING_KINDS.includes(requested)) {
    return (
      <main style={{ background: variant === "dark" ? "#2a2119" : "#d9d2c7", minHeight: "100dvh" }}>
        <div style={{ width: width !== null ? `${width}px` : "100%", marginInline: "auto" }} data-pilot-offering={requested}>
          <SymbolicOfferingsSceneV1 offering={requested} skinVariant={variant} language={language} headingLevel="page" />
        </div>
      </main>
    );
  }

  const rm = one("rm");
  const id = one("c");
  const composition = id !== undefined && Object.hasOwn(SYMBOLIC_OFFERINGS_COMPOSITIONS, id) ? SYMBOLIC_OFFERINGS_COMPOSITIONS[id as keyof typeof SYMBOLIC_OFFERINGS_COMPOSITIONS] : undefined;
  return (
    <OfferingsPilot
      composition={composition}
      dress={one("epure") === "1" ? "epure" : undefined}
      bare={one("nu") === "1"}
      initial={{
        variant,
        language,
        width,
        outcome: one("srv") === "fail" ? "fail" : "ok",
        delay: Number(one("delay")) || 600,
        reduced: rm === "on" || rm === "off" ? rm : "system",
        slow: one("slow") === "1",
        captureScale: Number(one("ts")) || undefined,
      }}
    />
  );
}
