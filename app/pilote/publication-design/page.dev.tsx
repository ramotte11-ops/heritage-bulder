import { notFound } from "next/navigation";
import { PublicationDesignBench, type BenchScreen, type BenchVerifyState } from "./PublicationDesignBench";

/**
 * 05-R2-A — banc de conception visuelle du parcours de publication
 * (développement seulement, inaccessible en production).
 *
 * Quatre interfaces, en ambiance Light et Dark, Desktop et Mobile :
 *   ?screen=a  invitation à publier, en fin d'hommage
 *   ?screen=b  vérification de l'adresse (&state=start|code|error|change|sending|verified)
 *   ?screen=c  confirmation — hommage gratuit (&photos=8 pour le choix des six)
 *   ?screen=d  confirmation — hommage complet
 *   &theme=light|dark
 *
 * Maquettes statiques : aucune Server Action, aucune lecture, aucune écriture.
 * Rien ici n'est branché au parcours de production.
 */
export default async function PublicationDesignPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const pick = (name: string) => (typeof params[name] === "string" ? (params[name] as string) : undefined);
  const screen: BenchScreen = (["a", "b", "c", "d"] as const).find((s) => s === pick("screen")) ?? "a";
  const state: BenchVerifyState =
    (["start", "code", "error", "change", "sending", "verified"] as const).find((s) => s === pick("state")) ?? "code";
  const theme = pick("theme") === "dark" ? "dark" : "light";
  const photos = Number(pick("photos") ?? "8");
  return (
    <PublicationDesignBench
      screen={screen}
      theme={theme}
      verifyState={state}
      photoCount={Number.isFinite(photos) ? Math.min(Math.max(photos, 0), 12) : 8}
      accountWarning={pick("warn") === "1"}
    />
  );
}
