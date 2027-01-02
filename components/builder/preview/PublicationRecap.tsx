import type { ReactNode } from "react";
import type { Language } from "@/config/languages";
import type { SectionId } from "@/config/sections";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { FREE_PUBLIC_DAYS, type PublicationRecap as Recap } from "@/lib/memorial/publication-recap";
import { LockGlyph, OpenGlyph, StageIntro, sectionLabel } from "./publication/publication-parts";
import styles from "./publication/publication.module.css";

/**
 * 05-R1 / 05-R2-B — le récapitulatif de la scène de publication, en deux
 * variantes (hommage gratuit C, hommage complet D), fidèle aux compositions
 * validées : le sommaire de ce qui sera visible, la durée, ce qui reste
 * privé, le partage et les verrous. Affichage seulement : chaque fait vient
 * de `describePublicationRecap` (l'aperçu que le serveur a assemblé) et de
 * la description de publication déjà reçue.
 *
 * Offre complète : les durées 06-F (dix ans, trois mois, douze mois) ne sont
 * présentées que si le serveur a constaté leur mise en service
 * (`premiumTerm === "active"`) ; sinon, une phrase neutre, sans durée.
 */

export interface PublicationRecapProps {
  language: Language;
  recap: Recap;
  /** 06-F en service dans cette base (complet seulement). */
  premiumTerm?: "active" | "inactive";
  /** Hommage gratuit de plus de six photographies : le choix, et ses nombres. */
  picker?: { node: ReactNode; selected: number; total: number };
  /** Avertissement de compte (autre brouillon gratuit actif), tel quel. */
  accountWarning?: ReactNode;
  titleId: string;
}

function count(language: Language, n: number, one: TranslationKey, many: TranslationKey): string {
  return n === 1 ? translate(language, one) : translateWith(language, many, { count: n });
}

function Entry({ section, title, detail, children }: { section: SectionId; title: string; detail?: ReactNode; children?: ReactNode }) {
  return (
    <li className={styles.entry} data-section={section}>
      <div className={styles.entryLine}>
        <span className={styles.entryTitle}>{title}</span>
        <span className={styles.entryLeader} aria-hidden="true" />
        {detail !== undefined && detail !== null ? <span className={styles.entryDetail}>{detail}</span> : null}
      </div>
      {children}
    </li>
  );
}

function PrivateItem({ title, detail }: { title: string; detail: string }) {
  return (
    <li className={styles.privateItem}>
      <span className={styles.privateTitle}>{title}</span>
      <span className={styles.privateDetail}>{detail}</span>
    </li>
  );
}

export function PublicationRecap({ language, recap, premiumTerm, picker, accountWarning, titleId }: PublicationRecapProps) {
  const free = recap.offer === "free";
  const t = (key: TranslationKey) => translate(language, key);
  const termActive = !free && premiumTerm === "active";

  const contributionLines: TranslationKey[] = [];
  if (recap.contributions !== null) {
    const { condolences, stories, photos } = recap.contributions;
    if (condolences) contributionLines.push("publish.recapCondolences");
    if (stories && photos) contributionLines.push("publish.recapStoriesPhotos");
    else if (stories) contributionLines.push("publish.recapStories");
    else if (photos) contributionLines.push("publish.recapPhotos");
  }

  const galleryShown = picker !== undefined ? picker.selected : recap.galleryCount;
  const unselected = picker !== undefined ? Math.max(0, picker.total - picker.selected) : 0;

  function entry(sectionId: SectionId, archived: boolean) {
    const label = sectionLabel(language, sectionId);
    if (label === null) return null;
    const key = `${sectionId}-${archived ? "archived" : "flow"}`;
    if (archived) return <Entry key={key} section={sectionId} title={label} detail={t("publish.archivedDetail")} />;
    if (sectionId === "gallery" && galleryShown !== null) {
      return (
        <Entry key={key} section={sectionId} title={label} detail={<em>{count(language, galleryShown, "publish.photoCountOne", "publish.photoCount")}</em>}>
          {free ? (
            <p className={styles.entryAside}>{t(picker !== undefined ? "publish.freeGalleryChoose" : "publish.freeGalleryLimit")}</p>
          ) : null}
        </Entry>
      );
    }
    if (sectionId === "video" && !free && recap.videoCount !== null) {
      return (
        <Entry key={key} section={sectionId} title={label} detail={<em>{count(language, recap.videoCount, "publish.videoCountOne", "publish.videoCount")}</em>}>
          <p className={styles.entryAside}>{t("publish.completeVideos")}</p>
        </Entry>
      );
    }
    if (sectionId === "testimonials" && contributionLines.length > 0) {
      return (
        <Entry key={key} section={sectionId} title={label}>
          <p className={styles.entryAside}>{contributionLines.map((line) => t(line)).join(" ")}</p>
        </Entry>
      );
    }
    return <Entry key={key} section={sectionId} title={label} />;
  }

  const visible = recap.visible.filter(({ sectionId }) => sectionLabel(language, sectionId) !== null);

  const privateItems: ReactNode[] = [];
  if (free && recap.previewOnlyVideoCount > 0) {
    privateItems.push(
      <PrivateItem key="videos" title={t("publish.privateVideos")} detail={t("publish.privateVideosDetail")} />,
    );
  }
  if (recap.music === "reserved") {
    privateItems.push(<PrivateItem key="music" title={t("journey.section.music")} detail={t("publish.privateMusicDetail")} />);
  }
  if (unselected > 0) {
    privateItems.push(
      <PrivateItem
        key="photos"
        title={count(language, unselected, "publish.privatePhotosOne", "publish.privatePhotos")}
        detail={t(unselected === 1 ? "publish.privatePhotosDetailOne" : "publish.privatePhotosDetail")}
      />,
    );
  }
  for (const sectionId of recap.hiddenSections) {
    const label = sectionLabel(language, sectionId);
    if (label !== null) {
      privateItems.push(<PrivateItem key={`hidden-${sectionId}`} title={label} detail={t("publish.privateHiddenDetail")} />);
    }
  }
  const showPrivate = free || privateItems.length > 0;

  const duration = free ? (
    <section className={styles.durationCard} aria-labelledby="publication-duration-title" data-publication-recap-duration="">
      <h3 id="publication-duration-title" className={styles.durationLabel}>
        {t("publish.durationLabel")}
      </h3>
      <p className={styles.durationFigure}>
        <span className={styles.durationNumber}>{FREE_PUBLIC_DAYS}</span>
        <span className={styles.durationUnit}>{t("publish.durationDays")}</span>
      </p>
      <p className={styles.durationText}>{t("publish.freeDurationText")}</p>
      <p className={styles.fine}>
        {t("publish.freeDurationAfter")} {t("publish.freeQuota")}
      </p>
    </section>
  ) : termActive ? (
    <section
      className={`${styles.durationCard} ${styles.durationPremium}`}
      aria-labelledby="publication-duration-title"
      data-publication-recap-duration="premium"
    >
      <h3 id="publication-duration-title" className={styles.durationLabel}>
        {t("publish.durationLabel")}
      </h3>
      <p className={styles.durationFigure}>
        <span className={styles.durationWords}>{t("publish.completeYears")}</span>
      </p>
      <p className={styles.durationText}>{t("publish.completeYearsText")}</p>
      <ol className={styles.timeline} aria-label={t("publish.termsLabel")}>
        <li data-kind="start">
          <span className={styles.timelineTitle}>{t("publish.termStart")}</span>
        </li>
        <li data-kind="public">
          <span className={styles.timelineTitle}>
            {t("publish.termPublic")} <em>{t("publish.termPublicLength")}</em>
          </span>
          <span className={styles.timelineText}>{t("publish.termPublicText")}</span>
        </li>
        <li data-kind="private">
          <span className={styles.timelineTitle}>
            {t("publish.termRecovery")} <em>{t("publish.termRecoveryLength")}</em>
          </span>
          <span className={styles.timelineText}>{t("publish.termRecoveryText")}</span>
        </li>
        <li data-kind="archive">
          <span className={styles.timelineTitle}>
            {t("publish.termArchive")} <em>{t("publish.termArchiveLength")}</em>
          </span>
          <span className={styles.timelineText}>{t("publish.termArchiveText")}</span>
        </li>
      </ol>
    </section>
  ) : (
    <section className={styles.durationCard} aria-labelledby="publication-duration-title" data-publication-recap-duration="pending">
      <h3 id="publication-duration-title" className={styles.durationLabel}>
        {t("publish.durationLabel")}
      </h3>
      <p className={styles.durationText}>{t("publish.completeTermPending")}</p>
    </section>
  );

  return (
    <div className={styles.recap} data-publication-recap={recap.offer}>
      <StageIntro
        titleId={titleId}
        eyebrow={t(free ? "publish.freeEyebrow" : "publish.completeEyebrow")}
        title={t("publish.recapTitle")}
        lede={t(free ? "publish.freeLede" : "publish.completeLede")}
      />
      <div className={styles.columns}>
        <section className={styles.publicCard} aria-labelledby="publication-public-title">
          <header className={styles.cardHead}>
            <h3 id="publication-public-title" className={styles.tagPublic}>
              <OpenGlyph /> {t("publish.tagPublic")}
            </h3>
            <span className={styles.cardCount}>{count(language, visible.length, "publish.sectionCountOne", "publish.sectionCount")}</span>
          </header>
          <ol className={styles.contents} data-publication-recap-visible="">
            {visible.map(({ sectionId, archived }) => entry(sectionId, archived))}
            {recap.music === "published" ? (
              <li className={styles.entry} data-publication-recap-music="">
                <div className={styles.entryLine}>
                  <span className={styles.entryTitle}>{t("journey.section.music")}</span>
                  <span className={styles.entryLeader} aria-hidden="true" />
                  <span className={styles.entryDetail}>{t("publish.recapMusicDetail")}</span>
                </div>
              </li>
            ) : null}
          </ol>
        </section>

        <div className={styles.side}>
          <div className={styles.sideInner}>
          {duration}
          {showPrivate ? (
            <section className={styles.privateCard} aria-labelledby="publication-private-title" data-publication-recap-private="">
              <header className={styles.cardHead}>
                <h3 id="publication-private-title" className={styles.tagPrivate}>
                  <LockGlyph /> {t("publish.tagPrivate")}
                </h3>
              </header>
              {privateItems.length > 0 ? <ul className={styles.privateList}>{privateItems}</ul> : null}
              {free && recap.previewOnlyVideoCount > 0 ? <p className={styles.privateNote}>{t("publish.privateNote")}</p> : null}
              {free ? <p className={`${styles.fine} ${styles.privateFine}`}>{t("publish.freeReserved")}</p> : null}
            </section>
          ) : null}
          </div>
        </div>

        {picker?.node}
      </div>

      {accountWarning}

      <div className={styles.notes}>
        <section className={styles.note} aria-labelledby="publication-share-title" data-publication-recap-share="">
          <h3 id="publication-share-title" className={styles.noteTitle}>
            {t("publish.shareTitle")}
          </h3>
          {/* T2-UX (UX-13) — the link only: no QR code exists yet, so none is announced. */}
          <p>{t("publish.shareLink")}</p>
          <p className={styles.fine}>{t(free ? "publish.shareFreeAccess" : "publish.shareCompleteAccess")}</p>
        </section>
        <section className={styles.note} aria-labelledby="publication-after-title" data-publication-recap-locks="">
          <h3 id="publication-after-title" className={styles.noteTitle}>
            {t("publish.recapAfter")}
          </h3>
          <p>{t("publish.recapLocked")}</p>
        </section>
      </div>
    </div>
  );
}
