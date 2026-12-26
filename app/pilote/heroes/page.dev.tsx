import { notFound } from "next/navigation";
import { isArtisticIdentityId } from "@/config/artistic-catalogue";
import { isLanguage } from "@/config/languages";
import { ArtisticHero } from "@/components/memorial/hero/ArtisticHero";
import type { HeroContent } from "@/types/hero";
import { ArtisticTrialBench } from "./ArtisticTrialBench";

/**
 * 13-B.01 — banc d'essai du socle artistique. Page de DÉVELOPPEMENT
 * (`page.dev.tsx` : absente de tout build de production). Aucune écriture,
 * aucun mémorial réel : textes de l'URL, photo de l'URL ou mire neutre.
 *
 *   /pilote/heroes?identity=epure-musulman&name=…&phrase=…&photo=<url>
 *   /pilote/heroes?essai=1        contrat d'essai (découvrir, essayer, annuler, confirmer)
 *
 * `x`, `y`, `zoom` : cadrage appliqué à la famille artistique de l'identité.
 */
const MIRE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 900 1200"><rect width="900" height="1200" fill="#8a9a8e"/><circle cx="450" cy="480" r="220" fill="#d9b79a"/><path d="M90 1200C120 860 280 760 450 760s330 100 360 440z" fill="#e8dfd0"/></svg>',
)}`;

export default async function HeroesPilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const one = (key: string) => (typeof params[key] === "string" ? (params[key] as string) : undefined);
  const number = (key: string, fallback: number) => (Number.isFinite(Number(one(key) ?? NaN)) ? Number(one(key)) : fallback);

  const identity = one("identity") ?? "intemporel-universel";
  if (!isArtisticIdentityId(identity)) notFound();
  const lang = one("lang");
  const language = lang !== undefined && isLanguage(lang) ? lang : "fr";
  const crop = { focalX: number("x", 0.5), focalY: number("y", identity.startsWith("epure") ? 0 : 0.5), zoom: number("zoom", 1) };
  const hero: HeroContent = {
    displayName: one("name") ?? "Prénom Nom",
    birth: { precision: "year", year: number("birth", 1948) },
    death: { precision: "year", year: number("death", 2023) },
    shortPhrase: one("phrase") ?? null,
    photo: { mediaId: "00000000-0000-4000-8000-000000000001", crop, cropsBySkin: { epure: crop } },
  };
  const photo = one("photo") === "aucune" ? null : { readUrl: one("photo") ?? MIRE };

  if (one("essai") === "1") return <ArtisticTrialBench hero={hero} photo={photo} language={language} />;
  return (
    <ArtisticHero
      identity={identity}
      skinVariant={one("variant") === "dark" ? "dark" : "light"}
      hero={hero}
      photo={photo}
      language={language}
    />
  );
}
