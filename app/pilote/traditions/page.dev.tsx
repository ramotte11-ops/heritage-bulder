import { notFound } from "next/navigation";
import { artisticAmbiance, artisticIdentity, isArtisticIdentityId, traditionsCompositionOf } from "@/config/artistic-catalogue";
import { isLanguage } from "@/config/languages";
import { TraditionsEpure } from "@/components/memorial/traditions/epure/TraditionsEpure";
import { TraditionsV2 } from "@/components/memorial/traditions/v2/TraditionsV2";
import { TRADITIONS_V2_PILOT_CASES } from "@/components/memorial/traditions/v2/pilot-fixtures";
import type { TraditionsContent } from "@/types/traditions";

/**
 * 13-B.07 — banc d'essai de Traditions & repères. Page de DÉVELOPPEMENT
 * (`page.dev.tsx` : absente de tout build de production). Aucune écriture,
 * aucun mémorial réel.
 *
 *   /pilote/traditions?identity=epure-juif&case=long
 *   /pilote/traditions?identity=epure-juif&entries=[["Titre","Texte"],[null,"Texte"]]
 */
export default async function TraditionsPilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const one = (key: string): string | null => (typeof params[key] === "string" && params[key] !== "" ? (params[key] as string) : null);

  const id = one("identity") ?? "intemporel-universel";
  if (!isArtisticIdentityId(id)) notFound();
  const identity = artisticIdentity(id);
  const lang = one("lang");
  const own = JSON.parse(one("entries") ?? "[]") as [title: string | null, text: string][];
  const written: TraditionsContent = {
    entries: own.map(([title, text], index) => ({ id: `pilote-${index}`, origin: "custom", suggestionId: null, title, text })),
  };

  const props = {
    traditions: TRADITIONS_V2_PILOT_CASES.find((entry) => entry.id === one("case"))?.traditions ?? written,
    language: lang !== null && isLanguage(lang) ? lang : ("fr" as const),
    skinVariant: artisticAmbiance(identity, one("variant") === "dark" ? "dark" : "light") ?? ("light" as const),
    headingLevel: "section" as const,
    composition: traditionsCompositionOf(identity),
  };
  return identity.collection === "epure" ? <TraditionsEpure {...props} /> : <TraditionsV2 {...props} />;
}
