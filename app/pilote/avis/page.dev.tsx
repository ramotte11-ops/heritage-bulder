import { notFound } from "next/navigation";
import { artisticIdentity, artisticAmbiance, deathNoticeCompositionOf, isArtisticIdentityId } from "@/config/artistic-catalogue";
import { isLanguage } from "@/config/languages";
import { DeathNoticeEpure } from "@/components/memorial/death-notice/epure/DeathNoticeEpure";
import { DeathNoticeV2 } from "@/components/memorial/death-notice/v2/DeathNoticeV2";
import { DEATH_NOTICE_V2_PILOT_CASES } from "@/components/memorial/death-notice/v2/pilot-fixtures";
import type { DeathNoticePrecisionField } from "@/lib/memorial/death-notice";
import { EMPTY_DEATH_NOTICE_PRECISIONS } from "@/types/death-notice";

/**
 * 13-B.04 — banc d'essai des Avis de décès. Page de DÉVELOPPEMENT
 * (`page.dev.tsx` : absente de tout build de production). Aucune écriture,
 * aucun mémorial réel.
 *
 *   /pilote/avis?identity=epure-juif&case=long          (cas de validation)
 *   /pilote/avis?identity=epure-juif&name=…&text=…&generalLocation=…
 */
export default async function NoticesPilotPage({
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
  const pilot = DEATH_NOTICE_V2_PILOT_CASES.find((entry) => entry.id === one("case"));
  const precisions = { ...EMPTY_DEATH_NOTICE_PRECISIONS };
  for (const field of Object.keys(precisions) as DeathNoticePrecisionField[]) precisions[field] = one(field);

  const notice = {
    hero: pilot?.hero ?? {
      displayName: one("name") ?? "Prénom Nom",
      birth: { precision: "year" as const, year: 1948 },
      death: { precision: "year" as const, year: 2023 },
      shortPhrase: null,
      photo: null,
    },
    deathNotice: pilot?.deathNotice ?? { announcementText: one("text"), precisions },
    language: lang !== null && isLanguage(lang) ? lang : ("fr" as const),
    skinVariant: artisticAmbiance(identity, one("variant") === "dark" ? "dark" : "light") ?? "light",
    composition: deathNoticeCompositionOf(identity),
  };
  return identity.collection === "epure" ? <DeathNoticeEpure {...notice} /> : <DeathNoticeV2 {...notice} />;
}
