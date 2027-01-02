import Link from "next/link";
import { notFound } from "next/navigation";
import { listensCount, musicPageNumber, musicSearchFrom } from "@/lib/admin/memorial-music";
import { loadMemorialMusic } from "@/lib/admin/memorial-music-session";
import { AdminShell } from "../_components/AdminShell";
import { ReadingNotice } from "../_components/ReadingNotice";
import { MusicCard } from "./MusicCard";
import styles from "./page.module.css";

/** 07-MUSIQUE — même contrôle et même 404 que le reste de l'administration. */
export const dynamic = "force-dynamic";

export default async function AdminMusicPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { q, page } = await searchParams;
  const search = musicSearchFrom(q);
  const outcome = await loadMemorialMusic(search, musicPageNumber(page));
  if (outcome.status === "denied") notFound();
  const music = outcome.status === "ready" ? outcome.value : null;
  const pageHref = (number: number) => `/admin/musique?${new URLSearchParams({ ...(search === null ? {} : { q: search }), page: String(number) })}`;

  return (
    <AdminShell current="/admin/musique" title="Musique des hommages">
      <div className={styles.flow}>
        <form className={styles.form} method="get" action="/admin/musique">
          <label className={styles.field}>
            <span>Adresse ou identifiant de l’hommage</span>
            <input name="q" type="text" defaultValue={typeof q === "string" ? q : ""} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
          <button type="submit">Afficher</button>
          {search === null ? null : <Link href="/admin/musique" prefetch={false}>Tout afficher</Link>}
        </form>
        <p className={styles.muted}>
          La déclaration est celle de la famille. Elle n’est pas une licence acquise par HERITAGE. Suspendre ou retirer une musique ne retire jamais l’hommage.
        </p>
        {music === null ? <ReadingNotice status={outcome.status as "unavailable" | "error"} /> : (
          <>
            <p className={styles.muted} role="status">
              {music.total === 0 ? (search === null ? "Aucun hommage n’a de musique." : "Aucune musique pour cet hommage.")
                : `${music.total} hommage${music.total > 1 ? "s" : ""} avec musique. Les signalements à traiter d’abord.`}
            </p>
            <p className={styles.muted} data-music-month="">
              {listensCount(music.listens.month)} ce mois-ci pour tous les hommages, sur {music.listens.monthlyMax.toLocaleString("fr-FR")} au plus.
              Un hommage est limité à {listensCount(music.listens.dailyMax)} par jour. Au-delà, la musique se tait et l’hommage reste en ligne.
            </p>
            {music.items.map((item) => <MusicCard key={item.memorialId} item={item} listens={music.listens} />)}
            {music.pageCount < 2 ? null : (
              <nav className={styles.pagination} aria-label="Pages">
                <span>{music.page > 1 ? <Link href={pageHref(music.page - 1)} prefetch={false}>Page précédente</Link> : null}</span>
                <span>Page {music.page} sur {music.pageCount}</span>
                <span>{music.page < music.pageCount ? <Link href={pageHref(music.page + 1)} prefetch={false}>Page suivante</Link> : null}</span>
              </nav>
            )}
          </>
        )}
      </div>
    </AdminShell>
  );
}
