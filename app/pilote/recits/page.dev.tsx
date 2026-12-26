import { notFound } from "next/navigation";
import { artisticAmbiance, artisticIdentity, isArtisticIdentityId } from "@/config/artistic-catalogue";
import { isLanguage } from "@/config/languages";
import { LIFE_STORY_COMPOSITIONS } from "@/config/life-story-compositions";
import type { MemorialContent } from "@/types/memorial";
import { RecitDeVieEpure } from "@/components/memorial/life-story/epure/RecitDeVieEpure";
import { RecitDeVieV2 } from "@/components/memorial/life-story/v2/RecitDeVieV2";

/**
 * 13-B.06 — bench of the Récits de vie (development only: `page.dev.tsx` is
 * not a page in a build). Texts come from the address, nothing is stored.
 * Compositions awaiting a format are shown here, and nowhere else.
 */
export default async function PiloteRecits({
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
  /** `a10=…`, or `n10=240` for a text of exactly that many characters. */
  const text = (key: string) => {
    const length = Number(one(`n${key}`));
    if (!Number.isInteger(length) || length < 1) return { text: one(`a${key}`) };
    const phrase = "L’été, Zoë chantait près du poêle ; à Noël, c’était « déjà demain ». Où qu’elle aille, elle emportait un livre, une pomme et son sourire. ";
    const points = Array.from(phrase.repeat(Math.ceil(length / phrase.length) + 1)).slice(0, length);
    points[length - 1] = ".";
    return { text: points.join("") };
  };

  const props = {
    content: { hero: { displayName: one("name") }, personWords: text("10"), lovedThings: text("11"), legacy: text("12") } as unknown as MemorialContent,
    language: lang !== null && isLanguage(lang) ? lang : ("fr" as const),
    skinVariant: artisticAmbiance(identity, one("variant") === "dark" ? "dark" : "light") ?? ("light" as const),
    composition: identity.heroComposition === null ? null : LIFE_STORY_COMPOSITIONS[identity.heroComposition],
  };
  return identity.collection === "epure" ? <RecitDeVieEpure {...props} /> : <RecitDeVieV2 {...props} />;
}
