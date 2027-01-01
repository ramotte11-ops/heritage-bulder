"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import type { MemorialContent } from "@/types/memorial";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { useRevisionedDraftPersist, type DraftSaveTransport } from "@/lib/builder/draft-revision";
import { commitA17, musicStepProgress, postponeA17 } from "@/lib/builder/guided-flow/music-step";
import { prepareSong, SongPreparationError, type PreparedSong, type SongPreparationFailure } from "@/lib/memorial/music/prepare-song";
import { CURRENT_RIGHTS_DECLARATION, rightsDeclarationText } from "@/lib/memorial/music/rights-declaration";
import { readSongReference, writeSongReference } from "@/lib/memorial/music/song-content";
import { SONG_ENCODER_NOTICE_URL, songTitleFrom, spokenSongDuration } from "@/lib/memorial/music/song-rules";
import { songTransferAt, type SongTransfer, type SongUploadResult } from "@/lib/memorial/music/song-transfer";
import { BuilderScreen } from "./BuilderScreen";
import { PendingActionLabel } from "./PendingActionLabel";
import { PrimaryButton } from "./PrimaryButton";
import { SkipOrErase } from "./SkipOrErase";
import { SongListener } from "./SongListener";
import { usePendingInput } from "./journey/pending-input";
import { useStepDone } from "./journey/journey-context";
import screenStyles from "./BuilderScreen.module.css";
import styles from "./MusicStep.module.css";

/** La chanson du brouillon, telle que le serveur la connaît à l'ouverture. */
export interface MusicStepSong {
  id: string;
  title: string | null;
  durationMs: number;
  usable: boolean;
  withdrawn: boolean;
}

export interface MusicStepProps {
  language: Language;
  content: MemorialContent;
  persist: DraftSaveTransport;
  progress?: number;
  /** Adresse de la chanson de cet hommage. Absente (invité) : l'étape explique comment la retrouver, sans rien demander. */
  address?: string;
  /** `unreachable` : la lecture a échoué ; l'étape reste ouverte, sans rien affirmer. */
  song?: MusicStepSong | "unreachable" | null;
  /** La copie publiée porte une musique : elle ne change qu'à la prochaine publication. */
  published?: boolean;
  /** Musique de cet hommage suspendue par HERITAGE. */
  suspended?: boolean;
  /** Pour les tests : l'envoi, et la préparation réelle qui a besoin d'un navigateur. */
  transfer?: SongTransfer;
  prepare?: typeof prepareSong;
}

const ACCEPTED = "audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.aif,.aiff,.caf";

type Refusal = Extract<SongUploadResult, { status: "refused" }>["reason"];
type Problem = SongPreparationFailure | "saveFailed" | "removeFailed" | "refusedWithdrawn" | "refusedTooMany" | "declaration";

const REFUSALS: Readonly<Record<Refusal, Problem>> = {
  not_song: "failed", too_large: "failed", withdrawn: "refusedWithdrawn", too_many: "refusedTooMany", declaration: "saveFailed",
};

interface Candidate extends PreparedSong {
  fileName: string;
  url: string;
}

/**
 * 07-MUSIQUE — A17 « La chanson de sa vie ».
 *
 * La famille choisit un fichier, l'écoute tel que ses proches l'entendront,
 * confirme avec sa déclaration, puis peut le remplacer ou le supprimer à tout
 * moment. Le fichier est préparé dans le navigateur ; seul le résultat est
 * envoyé, à la confirmation. Rien n'est écrit avant : l'ancienne chanson reste
 * en place jusque-là, et l'hommage publié ne change qu'en republiant.
 */
export function MusicStep({ language, content: initialContent, persist, progress, address, song: loadedSong = null, published = false, suspended = false, transfer: injected, prepare = prepareSong }: MusicStepProps) {
  const t = (key: TranslationKey) => translate(language, key);
  const transfer = useMemo(() => injected ?? (address === undefined ? undefined : songTransferAt(address)), [address, injected]);
  const saveDraft = useRevisionedDraftPersist(persist);
  const stepDone = useStepDone();
  const [content, setContent] = useState(initialContent);
  const [song, setSong] = useState(loadedSong === "unreachable" ? null : loadedSong);
  const unreachable = loadedSong === "unreachable" && song === null;
  const [preparing, setPreparing] = useState<number | null>(null);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [declared, setDeclared] = useState(false);
  const [saved, setSaved] = useState<"kept" | "removed" | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState<"confirm" | "remove" | "continue" | "skip" | null>(null);
  const [askRemove, setAskRemove] = useState(false);
  const running = useRef<AbortController | null>(null);
  const declarationRef = useRef<HTMLInputElement | null>(null);
  const candidateRef = useRef<HTMLElement | null>(null);
  const songRef = useRef<HTMLElement | null>(null);
  const addRef = useRef<HTMLInputElement | null>(null);
  const focusAdd = useRef(false);
  /** Une chanson déjà envoyée dont le brouillon n'a pas pu être enregistré : rien à renvoyer. */
  const sent = useRef<{ candidate: Candidate; result: Extract<SongUploadResult, { status: "saved" }> } | null>(null);
  usePendingInput(preparing !== null || candidate !== null);

  useEffect(() => () => running.current?.abort(), []);
  const candidateUrl = candidate?.url;
  useEffect(() => {
    if (candidateUrl === undefined) return;
    candidateRef.current?.focus();
    return () => URL.revokeObjectURL(candidateUrl);
  }, [candidateUrl]);
  useEffect(() => {
    if (saved === "kept") songRef.current?.focus();
  }, [saved]);
  // Après une suppression ou un renoncement, le clavier revient là où l'on choisit.
  useEffect(() => {
    if (!focusAdd.current || addRef.current === null || addRef.current.disabled) return;
    focusAdd.current = false;
    addRef.current.focus();
  });

  const waiting = busy !== null || preparing !== null;

  async function choose(file: File | undefined) {
    if (file === undefined || waiting) return;
    const controller = new AbortController();
    running.current = controller;
    setProblem(null);
    setSaved(null);
    setAskRemove(false);
    setPreparing(0);
    try {
      const prepared = await prepare(file, { signal: controller.signal, onProgress: setPreparing });
      setDeclared(false);
      setCandidate({ ...prepared, fileName: file.name, url: URL.createObjectURL(prepared.mp3) });
    } catch (error) {
      if (!controller.signal.aborted) setProblem(error instanceof SongPreparationError ? error.reason : "failed");
    }
    setPreparing(null);
  }

  async function confirm() {
    if (candidate === null || transfer === undefined || waiting) return;
    if (!declared) {
      setProblem("declaration");
      declarationRef.current?.focus();
      return;
    }
    setProblem(null);
    setBusy("confirm");
    try {
      const result = sent.current?.candidate === candidate
        ? sent.current.result
        : await transfer.upload({ mp3: candidate.mp3, fileName: candidate.fileName, declaration: CURRENT_RIGHTS_DECLARATION, language });
      if (result.status !== "saved") {
        setProblem(result.status === "refused" ? REFUSALS[result.reason] : "saveFailed");
        return;
      }
      sent.current = { candidate, result };
      const next = writeSongReference(content, result.id);
      await saveDraft(next);
      setContent(next);
      setSong({ id: result.id, title: result.title, durationMs: result.durationMs, usable: true, withdrawn: false });
      setCandidate(null);
      setSaved("kept");
      void transfer.tidy();
    } catch {
      setProblem("saveFailed");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (waiting) return;
    setProblem(null);
    setBusy("remove");
    try {
      const next = writeSongReference(content, null);
      await saveDraft(next);
      setContent(next);
      setSong(null);
      setSaved("removed");
      focusAdd.current = true;
      void transfer?.tidy();
    } catch {
      setProblem("removeFailed");
    } finally {
      setAskRemove(false);
      setBusy(null);
    }
  }

  async function leave(action: "continue" | "skip") {
    if (waiting) return;
    setProblem(null);
    setBusy(action);
    try {
      await saveDraft(transfer === undefined && action === "continue" ? postponeA17(content) : commitA17(content));
    } catch {
      setProblem("saveFailed");
      setBusy(null);
      return;
    }
    stepDone();
  }

  const input = (label: TranslationKey, className: string, hint?: TranslationKey) => (
    <label className={className} aria-disabled={waiting || undefined} data-music-add="">
      <input
        ref={addRef}
        type="file"
        accept={ACCEPTED}
        className={styles.hiddenInput}
        disabled={waiting}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void choose(file);
        }}
      />
      {hint === undefined ? t(label) : (
        <span className={styles.addText}>
          <span className={styles.addLabel}>{t(label)}</span>
          <span className={styles.hint}>{t(hint)}</span>
        </span>
      )}
    </label>
  );

  const kept = readSongReference(content) !== null;

  return (
    <BuilderScreen progress={progress ?? musicStepProgress(content)}>
      <div className={styles.copy}>
        <h1 className={styles.title}>{t("musicStep.title")}</h1>
        <p className={styles.subtitle}>{t("musicStep.subtitle")}</p>
      </div>

      <div className={styles.form}>
        {suspended && <p className={styles.notice} data-music-suspended="">{t("musicStep.suspended")}</p>}

        {transfer === undefined ? (
          <p className={styles.notice} data-music-guest="">{t("musicStep.guest")}</p>
        ) : (
          <>
            {kept && preparing === null && candidate === null && (
              <section ref={songRef} tabIndex={-1} className={styles.song} aria-label={t("musicStep.title")} data-music-song="">
                <SongHeading language={language} title={song?.title ?? null} durationMs={song?.durationMs ?? null} />
                {song?.usable ? (
                  <SongListener key={song.id} language={language} src={transfer.listenUrl} />
                ) : (
                  <p className={styles.state}>{t(unreachable ? "musicStep.unreachable" : song?.withdrawn ? "musicStep.withdrawn" : "musicStep.unavailable")}</p>
                )}
                <div className={styles.links}>
                  {input("musicStep.replace", styles.textAction)}
                  <button type="button" className={styles.textActionQuiet} disabled={waiting} aria-expanded={askRemove} onClick={() => setAskRemove(true)}>
                    {t("musicStep.remove")}
                  </button>
                </div>
                {askRemove && (
                  <div className={styles.confirm} role="group" aria-label={t("musicStep.removeConfirm")}>
                    <p className={styles.state}>{t("musicStep.removeConfirm")}</p>
                    <div className={styles.links}>
                      <button type="button" className={styles.button} disabled={waiting} aria-busy={busy === "remove" || undefined} onClick={() => void remove()}>
                        <PendingActionLabel pending={busy === "remove"} pendingLabel={t("common.pleaseWait")}>{t("musicStep.removeYes")}</PendingActionLabel>
                      </button>
                      <button type="button" className={styles.button} disabled={waiting} onClick={() => setAskRemove(false)}>{t("musicStep.removeNo")}</button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {!kept && preparing === null && candidate === null && input("musicStep.add", styles.dropzone, "musicStep.addHint")}

            {preparing !== null && (
              <div className={styles.song} data-music-preparing="">
                <PendingActionLabel pending pendingLabel={t("musicStep.preparing")}>{null}</PendingActionLabel>
                <progress className={styles.progress} max={1} value={preparing} aria-label={t("musicStep.preparing")} />
                <button type="button" className={styles.textActionQuiet} onClick={() => running.current?.abort()}>{t("musicStep.cancel")}</button>
              </div>
            )}

            {candidate !== null && (
              <form
                className={styles.song}
                data-music-candidate=""
                onSubmit={(event) => {
                  event.preventDefault();
                  void confirm();
                }}
              >
                <section ref={candidateRef} tabIndex={-1} className={styles.listen} aria-label={t("musicStep.candidate")}>
                  <SongHeading language={language} title={songTitleFrom(candidate.fileName)} durationMs={candidate.durationMs} />
                  {candidate.truncated && <p className={styles.hint} data-music-truncated="">{t("musicStep.truncated")}</p>}
                  <SongListener key={candidate.url} language={language} src={candidate.url} />
                </section>
                {kept && <p className={styles.hint}>{t("musicStep.replaceNote")}</p>}
                <label className={styles.declaration}>
                  <input
                    ref={declarationRef}
                    type="checkbox"
                    checked={declared}
                    disabled={busy !== null}
                    aria-invalid={problem === "declaration" || undefined}
                    aria-describedby={problem === "declaration" ? "music-problem" : undefined}
                    onChange={(event) => {
                      setDeclared(event.currentTarget.checked);
                      if (problem === "declaration") setProblem(null);
                    }}
                  />
                  <span>{rightsDeclarationText(CURRENT_RIGHTS_DECLARATION, language)}</span>
                </label>
                <div className={styles.stepActions}>
                  <div className={screenStyles.ctaWrap}>
                    <PrimaryButton type="submit" disabled={waiting} pending={busy === "confirm"} pendingLabel={t("musicStep.confirming")}>{t("musicStep.confirm")}</PrimaryButton>
                  </div>
                  <button type="button" className={styles.textActionQuiet} disabled={waiting} onClick={() => { focusAdd.current = true; setCandidate(null); setProblem(null); }}>
                    {t("musicStep.discard")}
                  </button>
                </div>
              </form>
            )}

            <p className={styles.hint} data-music-premium="">{t("musicStep.premiumNote")}</p>
            {published && <p className={styles.hint} data-music-published="">{t("musicStep.publishedNote")}</p>}
          </>
        )}

        <p role="status" className={saved === null ? styles.quiet : styles.state} data-music-saved={saved ?? undefined}>
          {saved === null ? "" : t(saved === "kept" ? "musicStep.saved" : "musicStep.removed")}
        </p>
        {problem !== null && (
          <p role="alert" id="music-problem" className={styles.error} data-music-problem={problem}>{t(`musicStep.problem.${problem}`)}</p>
        )}

        {candidate === null && (
          <form
            className={styles.stepActions}
            onSubmit={(event) => {
              event.preventDefault();
              void leave("continue");
            }}
          >
            <div className={screenStyles.ctaWrap}>
              <PrimaryButton type="submit" disabled={waiting} pending={busy === "continue"} pendingLabel={t("common.pleaseWait")}>{t("common.continue")}</PrimaryButton>
            </div>
            <SkipOrErase
              language={language}
              filled={kept}
              disabled={waiting}
              pending={busy === "skip"}
              skipKey="musicStep.skip"
              pendingKey="common.pleaseWait"
              className={styles.textActionQuiet}
              onSkip={() => void leave("skip")}
            />
          </form>
        )}
        <a href={SONG_ENCODER_NOTICE_URL} target="_blank" rel="noopener" className={styles.encoder}>{t("musicStep.encoderNotice")}</a>
      </div>
    </BuilderScreen>
  );
}

function SongHeading({ language, title, durationMs }: { language: Language; title: string | null; durationMs: number | null }) {
  return (
    <div>
      <h2 className={styles.songTitle}>{title ?? translate(language, "musicStep.untitled")}</h2>
      {durationMs !== null && <p className={styles.hint}>{translateWith(language, "musicStep.duration", { duration: spokenSongDuration(durationMs) })}</p>}
    </div>
  );
}
