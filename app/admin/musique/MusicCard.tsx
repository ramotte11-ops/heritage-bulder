import Link from "next/link";
import { hearing, listensCount, type AdminMusicItem, type AdminMusicTrack, type MusicListens } from "@/lib/admin/memorial-music";
import { rightsDeclarationText } from "@/lib/memorial/music/rights-declaration";
import { spokenSongDuration } from "@/lib/memorial/music/song-rules";
import { isLanguage } from "@/config/languages";
import { formatDate } from "../_components/format-date";
import { MusicIntervention } from "./MusicIntervention";
import styles from "./page.module.css";

const REASONS = {
  rights: "Droits revendiqués",
  inappropriate: "Musique jugée déplacée",
  other: "Autre raison",
} as const;

const ACTIONS: Record<string, string> = {
  "music.suspended": "Musique suspendue",
  "music.resumed": "Musique remise",
  "music.withdrawn": "Fichier retiré",
  "music.reports_closed": "Signalements clos",
};

const TRACK_STATES: Record<AdminMusicTrack["status"], string> = {
  ready: "Fichier conservé", retired: "Remplacé, fichier en cours d’effacement", deleted: "Fichier effacé",
};

function Declaration({ declaration }: Pick<AdminMusicTrack, "declaration">) {
  if (declaration === null) return <p className={styles.muted}>Aucune déclaration enregistrée.</p>;
  const text = isLanguage(declaration.language) ? rightsDeclarationText(declaration.textVersion, declaration.language) : null;
  return (
    <dl className={styles.fields} data-music-declaration="">
      <div><dt>Déclaration acceptée le</dt><dd>{formatDate(declaration.declaredAt)}</dd></div>
      <div><dt>Version du texte</dt><dd>{declaration.textVersion} ({declaration.language})</dd></div>
      <div><dt>Compte déclarant</dt><dd className={styles.mono}>{declaration.authUserId}</dd></div>
      <div className={styles.wide}><dt>Texte accepté</dt><dd>{text ?? "Version inconnue de cette application."}</dd></div>
    </dl>
  );
}

function Track({ item, track }: { item: AdminMusicItem; track: AdminMusicTrack }) {
  const places = [track.id === item.publishedMusicId ? "publiée" : null, track.id === item.draftMusicId ? "dans le brouillon" : null].filter(Boolean);
  return (
    <li className={styles.track} data-music-track={track.status}>
      <h3>{track.title ?? "Chanson sans titre"}</h3>
      <p className={styles.muted}>
        {[spokenSongDuration(track.durationMs), `${(track.sizeBytes / 1_000_000).toFixed(1).replace(".", ",")} Mo`, ...places,
          track.withdrawnAt === null ? TRACK_STATES[track.status] : `Retirée par HERITAGE le ${formatDate(track.withdrawnAt)}`].join(" · ")}
      </p>
      {track.status === "deleted" ? null : (
        // Rien n'est demandé au stockage avant l'écoute.
        <audio controls preload="none" src={`/admin/musique/${item.memorialId}/${track.id}`} aria-label={`Écouter ${track.title ?? "cette chanson"}`} />
      )}
      <Declaration declaration={track.declaration} />
      <details className={styles.technical}>
        <summary>Référence du fichier</summary>
        <p className={styles.mono}>{track.id}</p>
        <p className={styles.mono}>SHA-256 {track.sha256}</p>
      </details>
      {track.withdrawnAt === null ? (
        <MusicIntervention
          memorialId={item.memorialId} musicId={track.id} action="withdraw" danger
          summary="Retirer ce fichier" confirm="Retirer définitivement"
          explanation="Le fichier cesse d’être diffusé, puis est effacé. La famille pourra choisir une autre chanson, pas celle-ci. L’hommage reste en ligne. Cette décision est définitive."
        />
      ) : null}
    </li>
  );
}

export function MusicCard({ item, listens }: { item: AdminMusicItem; listens: MusicListens }) {
  const heard = hearing(item, listens);
  const unusual = item.listensToday >= listens.dailyWatch;
  const open = item.reports.filter(({ closedAt }) => closedAt === null);
  const closed = item.reports.filter(({ closedAt }) => closedAt !== null);
  const report = (entry: AdminMusicItem["reports"][number]) => (
    <li key={entry.id}>
      <p><strong>{REASONS[entry.reason]}</strong> · {formatDate(entry.createdAt)}{entry.closedAt === null ? "" : ` · clos le ${formatDate(entry.closedAt)}`}</p>
      {entry.message === null ? null : <p className={styles.quote}>{entry.message}</p>}
      {entry.contact === null ? null : <p>Répondre à : {entry.contact}</p>}
    </li>
  );
  return (
    <article className={styles.card} data-music-memorial={item.memorialId} aria-labelledby={`musique-${item.memorialId}`}>
      <header>
        <h2 id={`musique-${item.memorialId}`}>{item.name ?? "Hommage sans nom"}</h2>
        <ul className={styles.badges}>
          <li data-heard={heard.heard ? "" : undefined}>{heard.label}</li>
          <li>{item.accessLevel === "complet" ? "Premium" : "Gratuit"}</li>
          {item.openReports > 0 ? <li data-open-reports="">{item.openReports} signalement{item.openReports > 1 ? "s" : ""} à traiter</li> : null}
          {unusual ? <li data-open-reports="">Écoutes inhabituelles</li> : null}
        </ul>
        <p className={styles.muted} data-music-listens="">
          {listensCount(item.listensToday)} aujourd’hui, {listensCount(item.listensThisMonth)} ce mois-ci.
        </p>
        <p className={styles.links}>
          <Link href={`/admin?kind=memorialId&q=${item.memorialId}#resultats`} prefetch={false}>Voir le dossier</Link>
          {item.visible && item.slug !== null ? <a href={`/hommage/${item.slug}`} target="_blank" rel="noreferrer">Ouvrir l’hommage</a> : null}
        </p>
      </header>

      {open.length === 0 ? null : (
        <section aria-label="Signalements à traiter">
          <h3>Signalements à traiter</h3>
          <ul className={styles.reports}>{open.map(report)}</ul>
        </section>
      )}

      <div className={styles.interventions}>
        {item.suspendedAt === null ? (
          <MusicIntervention memorialId={item.memorialId} action="suspend" summary="Suspendre la musique" confirm="Suspendre maintenant"
            explanation="La musique n’est plus diffusée, dès la prochaine lecture. L’hommage reste en ligne. Une nouvelle publication de la famille ne la remet pas." />
        ) : (
          <MusicIntervention memorialId={item.memorialId} action="resume" summary="Remettre la musique" confirm="Remettre maintenant"
            explanation={`Suspendue le ${formatDate(item.suspendedAt)}. La chanson publiée sera de nouveau entendue, si elle n’a pas été retirée.`} />
        )}
        {open.length === 0 ? null : (
          <MusicIntervention memorialId={item.memorialId} action="close_reports" summary="Clore les signalements" confirm="Clore"
            explanation="Les signalements ouverts sont marqués comme traités. Leur message et leur adresse seront effacés dans douze mois." />
        )}
      </div>

      <section aria-label="Chansons de cet hommage">
        <ul className={styles.tracks}>{item.tracks.map((track) => <Track key={track.id} item={item} track={track} />)}</ul>
      </section>

      {item.interventions.length + closed.length === 0 ? null : (
        <details className={styles.technical}>
          <summary>Historique</summary>
          <ul className={styles.reports}>
            {item.interventions.map((entry) => (
              <li key={`${entry.action}-${entry.at}`}>
                <p><strong>{ACTIONS[entry.action] ?? entry.action}</strong> · {formatDate(entry.at)}</p>
                {entry.note === null ? null : <p className={styles.quote}>{entry.note}</p>}
                <p className={styles.mono}>par {entry.adminAuthUserId}</p>
              </li>
            ))}
            {closed.map(report)}
          </ul>
        </details>
      )}
    </article>
  );
}
