import { notFound } from "next/navigation";
import { artisticIdentity, artisticAmbiance, ceremonyCompositionOf, isArtisticIdentityId } from "@/config/artistic-catalogue";
import { isLanguage } from "@/config/languages";
import { CeremonyEpure } from "@/components/memorial/ceremony/epure/CeremonyEpure";
import { CeremonyV2 } from "@/components/memorial/ceremony/v2/CeremonyV2";
import { CEREMONY_V2_PILOT_CASES } from "@/components/memorial/ceremony/v2/pilot-fixtures";
import type { CeremonyContent } from "@/types/ceremony";

/**
 * 13-B.05 — banc d'essai des Cérémonies. Page de DÉVELOPPEMENT
 * (`page.dev.tsx` : absente de tout build de production). Aucune écriture,
 * aucun mémorial réel.
 *
 *   /pilote/ceremonies?identity=epure-juif&case=long          (cas de validation)
 *   /pilote/ceremonies?identity=epure-juif&date=…&time=…&venueName=…&programme=18:00|Accueil;…
 */
export default async function CeremoniesPilotPage({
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
  const own: CeremonyContent = { date: one("date"), time: one("time"), venueName: one("venueName"), address: one("address"), access: one("access"), note: one("note") };
  const moments = (one("programme") ?? "")
    .split(";")
    .filter(Boolean)
    .map((line, index) => {
      const [time, label, detail] = line.split("|");
      return { id: `pilote-${index}`, time: time || null, label, detail: detail || null };
    });

  const props = {
    ceremony:
      CEREMONY_V2_PILOT_CASES.find((entry) => entry.id === one("case"))?.ceremony ??
      (moments.length > 0 ? { ...own, programme: moments } : own),
    language: lang !== null && isLanguage(lang) ? lang : ("fr" as const),
    skinVariant: artisticAmbiance(identity, one("variant") === "dark" ? "dark" : "light") ?? ("light" as const),
    composition: ceremonyCompositionOf(identity),
  };
  return identity.collection === "epure" ? <CeremonyEpure {...props} /> : <CeremonyV2 {...props} />;
}
