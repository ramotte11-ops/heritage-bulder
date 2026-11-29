"use client";

import { useState, type ReactNode } from "react";
import {
  cormorantGaramond,
  ebGaramond,
  ebGaramondItalic,
  inter,
  laBelleAurore,
  offeringsMediumSerif,
} from "@/components/builder/fonts";
import { OfferingsPreviewProvider } from "@/components/memorial/symbolic-offerings/v1/offerings-preview";
import { SymbolicOfferingsV1Section } from "@/components/memorial/symbolic-offerings/v1/SymbolicOfferingsV1Section";
import styles from "./bench.module.css";

/**
 * 05-R2-A — maquettes du parcours de publication (conception seulement).
 * Textes en français ; données fictives (« Éléonore Vasseur », adresse
 * d'exemple). Les durées de l'offre complète illustrent le contrat transmis
 * par le Chef 06 : leur intégration dépend de la mise en service de 06-F.
 */

export type BenchScreen = "a" | "b" | "c" | "d";
export type BenchVerifyState = "start" | "code" | "error" | "change" | "sending" | "verified";

const DEMO = "/assets/contributions/v1/demo";
const PORTRAIT = `${DEMO}/photo-demo-jardin-portrait.webp`;
const NAME = "Éléonore Vasseur";
const DATES = "1938 – 2026";
const EMAIL = "claire.vasseur@exemple.fr";

/** Huit photographies de démonstration (trois prises de vue, recadrées). */
const PHOTOS = [
  { src: `${DEMO}/photo-demo-jardin.webp`, pos: "50% 40%", tone: "none" },
  { src: `${DEMO}/photo-demo-jardin-paysage.webp`, pos: "30% 50%", tone: "sepia" },
  { src: `${DEMO}/photo-demo-jardin-portrait.webp`, pos: "50% 30%", tone: "none" },
  { src: `${DEMO}/photo-demo-jardin-paysage.webp`, pos: "80% 60%", tone: "none" },
  { src: `${DEMO}/photo-demo-jardin.webp`, pos: "20% 90%", tone: "mono" },
  { src: `${DEMO}/photo-demo-jardin-portrait.webp`, pos: "50% 95%", tone: "sepia" },
  { src: `${DEMO}/photo-demo-jardin-paysage.webp`, pos: "55% 20%", tone: "mono" },
  { src: `${DEMO}/photo-demo-jardin.webp`, pos: "85% 30%", tone: "sepia" },
  { src: `${DEMO}/photo-demo-jardin-portrait.webp`, pos: "40% 60%", tone: "none" },
  { src: `${DEMO}/photo-demo-jardin-paysage.webp`, pos: "10% 40%", tone: "sepia" },
] as const;

const FONT_VARS = [cormorantGaramond, ebGaramond, ebGaramondItalic, inter, laBelleAurore, offeringsMediumSerif]
  .map((font) => font.variable)
  .join(" ");

export function PublicationDesignBench({
  screen,
  theme,
  verifyState,
  photoCount,
  accountWarning,
}: {
  screen: BenchScreen;
  theme: "light" | "dark";
  verifyState: BenchVerifyState;
  photoCount: number;
  accountWarning: boolean;
}) {
  return (
    <div className={`${styles.bench} ${FONT_VARS}`} data-theme={theme} data-screen={screen}>
      <div className={styles.memorialTail} aria-hidden={screen !== "a" || undefined}>
        <OfferingsPreviewProvider>
          <SymbolicOfferingsV1Section skinVariant={theme} language="fr" />
        </OfferingsPreviewProvider>
      </div>
      {screen === "a" ? (
        <Invitation />
      ) : (
        <>
          <div className={styles.scrim} />
          <Stage
            step={screen === "b" ? "verify" : "recap"}
            footer={screen === "b" ? <VerifyFooter /> : <RecapFooter offer={screen === "c" ? "free" : "complete"} />}
          >
            {screen === "b" && <Verification state={verifyState} />}
            {screen === "c" && <FreeRecap photoCount={photoCount} accountWarning={accountWarning} />}
            {screen === "d" && <CompleteRecap />}
          </Stage>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ornements                                                           */
/* ------------------------------------------------------------------ */

function Fleuron({ className }: { className?: string }) {
  return (
    <span className={`${styles.fleuron} ${className ?? ""}`} aria-hidden="true">
      <span className={styles.fleuronLine} />
      <svg viewBox="0 0 40 12" width="40" height="12">
        <path d="M20 1.5 L23.5 6 L20 10.5 L16.5 6 Z" fill="currentColor" opacity="0.9" />
        <circle cx="9" cy="6" r="1.3" fill="currentColor" opacity="0.7" />
        <circle cx="31" cy="6" r="1.3" fill="currentColor" opacity="0.7" />
      </svg>
      <span className={styles.fleuronLine} />
    </span>
  );
}

function LockGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={styles.glyph}>
      <rect x="3.25" y="7" width="9.5" height="7" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function OpenGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={styles.glyph}>
      <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="8" cy="8" r="2" fill="currentColor" />
    </svg>
  );
}

function MailGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" className={styles.glyph}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.8 7l8.2 6 8.2-6" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function Seal() {
  return (
    <span className={styles.seal} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="30" height="30">
        <path d="M6.5 12.5l3.6 3.4 7.4-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* A — Invitation à publier                                            */
/* ------------------------------------------------------------------ */

function Invitation() {
  return (
    <section className={styles.invite} aria-labelledby="invite-title" data-design="invitation">
      <div className={styles.inviteInner}>
        <figure className={styles.inviteFrame}>
          {/* eslint-disable-next-line @next/next/no-img-element -- maquette */}
          <img src={PORTRAIT} alt="" />
        </figure>
        <div className={styles.inviteText}>
          <p className={styles.eyebrow}>Hommage à {NAME}</p>
          <h2 id="invite-title" className={styles.inviteTitle}>
            Votre hommage est prêt.
          </h2>
          <Fleuron className={styles.inviteFleuron} />
          <p className={styles.inviteLede}>Un espace de mémoire à partager avec ceux qui vous sont chers.</p>
          <div className={styles.inviteActions}>
            <button type="button" className={styles.primary}>
              Publier mon hommage
            </button>
          </div>
          <p className={styles.inviteNote}>Rien n&apos;est publié avant votre confirmation : un récapitulatif vous attend.</p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Scène de publication (B, C, D)                                      */
/* ------------------------------------------------------------------ */

function Stage({ step, children, footer }: { step: "recap" | "verify"; children: ReactNode; footer: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="stage-title" className={styles.stage} data-step={step}>
      <header className={styles.stageHeader}>
        <div className={styles.identity}>
          {/* eslint-disable-next-line @next/next/no-img-element -- maquette */}
          <img src={PORTRAIT} alt="" className={styles.identityPhoto} />
          <div>
            <p className={styles.identityName}>{NAME}</p>
            <p className={styles.identityDates}>{DATES}</p>
          </div>
        </div>
        <p className={styles.lockup} aria-hidden="true">
          <span>HERITAGE</span>
          <small>Hommage intemporel</small>
        </p>
      </header>
      <div className={styles.stageBody}>{children}</div>
      <footer className={styles.actionBar}>{footer}</footer>
    </div>
  );
}

function RecapFooter({ offer }: { offer: "free" | "complete" }) {
  return (
    <>
      <p className={styles.actionNote}>
        {offer === "free" ? "Hommage gratuit · visible 45 jours" : "Hommage complet · visible dix ans"}
        <span> — rien n&apos;est publié avant votre confirmation.</span>
      </p>
      <div className={styles.actionButtons}>
        <button type="button" className={styles.ghost}>
          Revenir à l&apos;aperçu
        </button>
        <button type="button" className={styles.primary}>
          Confirmer la publication
        </button>
      </div>
    </>
  );
}

function VerifyFooter() {
  return (
    <>
      <p className={styles.actionNote}>
        Votre hommage n&apos;est pas encore publié<span> — il le sera après votre confirmation.</span>
      </p>
      <div className={styles.actionButtons}>
        <button type="button" className={styles.ghost}>
          Revenir à l&apos;aperçu
        </button>
      </div>
    </>
  );
}

function StageIntro({ eyebrow, title, lede }: { eyebrow: string; title: string; lede: string }) {
  return (
    <div className={styles.stageIntro}>
      <p className={styles.eyebrow}>{eyebrow}</p>
      <h2 id="stage-title" className={styles.stageTitle}>
        {title}
      </h2>
      <p className={styles.stageLede}>{lede}</p>
    </div>
  );
}

/** Une ligne du « sommaire » de l'hommage : rubrique, filet pointillé, précision. */
function Entry({ title, detail, children, accent }: { title: string; detail?: ReactNode; children?: ReactNode; accent?: boolean }) {
  return (
    <li className={styles.entry} data-accent={accent || undefined}>
      <div className={styles.entryLine}>
        <span className={styles.entryTitle}>{title}</span>
        <span className={styles.entryLeader} aria-hidden="true" />
        {detail !== undefined && <span className={styles.entryDetail}>{detail}</span>}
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

function Notes({ offer }: { offer: "free" | "complete" }) {
  return (
    <div className={styles.notes}>
      <section className={styles.note} aria-labelledby="note-share">
        <h3 id="note-share" className={styles.noteTitle}>
          Partager et transmettre
        </h3>
        <p>
          Après publication, vous pourrez partager cet hommage grâce à son lien. HERITAGE proposera également un QR code, à
          reproduire sur une plaque commémorative, une carte souvenir ou un support adapté à un lieu de recueillement.
        </p>
        <p className={styles.fine}>
          {offer === "free"
            ? "Le lien et le QR code ne prolongent pas l'accès : ils suivent les 45 jours de visibilité."
            : "Le lien et le QR code n'ouvrent aucun accès supplémentaire : ils suivent la durée de visibilité."}{" "}
          Avant toute pose sur une sépulture, renseignez-vous auprès du cimetière ou de la mairie.
        </p>
      </section>
      <section className={styles.note} aria-labelledby="note-after">
        <h3 id="note-after" className={styles.noteTitle}>
          Après la publication
        </h3>
        <p>
          À ce jour, le portrait de votre proche (nom, dates, phrase, photo principale et cadrage), l&apos;ambiance, le choix
          de l&apos;annonce et les informations de la cérémonie ne peuvent plus être modifiés en ligne.
        </p>
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* C — Hommage gratuit                                                 */
/* ------------------------------------------------------------------ */

function FreeRecap({ photoCount, accountWarning }: { photoCount: number; accountWarning: boolean }) {
  const photos = PHOTOS.slice(0, photoCount);
  const choosing = photos.length > 6;
  const [selected, setSelected] = useState<Set<number>>(() => new Set(photos.map((_, i) => i).slice(0, 6)));
  const kept = choosing ? selected.size : photos.length;
  const left = photos.length - kept;

  return (
    <>
      <StageIntro
        eyebrow="Publication · Hommage gratuit"
        title="Ce que vos proches découvriront"
        lede="L'aperçu vous montre tout ce que vous avez préparé. Voici ce qui sera réellement publié, ce qui restera privé, et pour combien de temps."
      />
      <div className={styles.columns}>
        <section className={styles.publicCard} aria-labelledby="public-title">
          <header className={styles.cardHead}>
            <h3 id="public-title" className={styles.tagPublic}>
              <OpenGlyph /> Visible publiquement
            </h3>
            <span className={styles.cardCount}>7 rubriques</span>
          </header>
          <ol className={styles.contents}>
            <Entry title="Le portrait de votre proche" />
            <Entry title="L'annonce de décès" />
            <Entry title="Le récit de vie" />
            {photos.length > 0 && (
              <Entry
                title="La galerie de souvenirs"
                detail={<em>{kept} photographies</em>}
                accent
              >
                <p className={styles.entryAside}>
                  {choosing ? "Choisissez-les ci-dessous ; " : ""}la galerie de l&apos;hommage gratuit présente six photographies au plus.
                </p>
              </Entry>
            )}
            <Entry title="Les contributions des proches">
              <p className={styles.entryAside}>
                Les condoléances paraissent aussitôt ; les récits et les photographies, seulement avec votre accord.
              </p>
            </Entry>
            <Entry title="Les offrandes symboliques" />
            <Entry title="La cérémonie" detail="par un lien discret" />
          </ol>
        </section>

        <div className={styles.side}>
          <section className={styles.durationCard} aria-labelledby="duration-title">
            <h3 id="duration-title" className={styles.durationLabel}>
              Durée de visibilité
            </h3>
            <p className={styles.durationFigure}>
              <span className={styles.durationNumber}>45</span>
              <span className={styles.durationUnit}>jours</span>
            </p>
            <p className={styles.durationText}>de visibilité publique, à compter de la publication.</p>
            <p className={styles.fine}>
              Ensuite, l&apos;hommage n&apos;est plus accessible au public. Chaque compte dispose d&apos;une publication gratuite
              par période de 12 mois.
            </p>
          </section>
          <section className={styles.privateCard} aria-labelledby="private-title">
            <header className={styles.cardHead}>
              <h3 id="private-title" className={styles.tagPrivate}>
                <LockGlyph /> Reste privé
              </h3>
            </header>
            <ul className={styles.privateList}>
              <PrivateItem title="Vos deux vidéos" detail="Réservées à l'hommage complet." />
              {left > 0 && (
                <PrivateItem
                  title={left === 1 ? "Une photographie" : `${left} photographies`}
                  detail="Conservées dans votre brouillon."
                />
              )}
              <PrivateItem title="Traditions & repères" detail="Rubrique que vous avez masquée." />
            </ul>
            <p className={styles.privateNote}>L&apos;aperçu vous les montre ; vos proches ne les verront pas.</p>
            <p className={`${styles.fine} ${styles.privateFine}`}>
              D&apos;autres possibilités, comme la vidéo, sont réservées à l&apos;hommage complet.
            </p>
          </section>

        </div>
        {choosing && (
          <section className={styles.pickerCard} aria-labelledby="picker-title">
            <header className={styles.cardHead}>
              <h3 id="picker-title" className={styles.tagPublic}>
                <OpenGlyph /> La galerie publique
              </h3>
              <span className={styles.pickerCount}>
                <strong>{selected.size}</strong> / 6 photographies
              </span>
            </header>
            <fieldset className={styles.picker}>
              <legend className={styles.srOnly}>Choisissez jusqu&apos;à six photographies</legend>
              <div className={styles.pickerGrid}>
                {photos.map((photo, index) => {
                  const on = selected.has(index);
                  const full = selected.size >= 6;
                  return (
                    <label key={index} className={styles.tile} data-on={on || undefined} data-tone={photo.tone}>
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={!on && full}
                        onChange={() =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (next.has(index)) {
                              if (next.size > 1) next.delete(index);
                            } else if (next.size < 6) next.add(index);
                            return next;
                          })
                        }
                      />
                      {/* eslint-disable-next-line @next/next/no-img-element -- maquette */}
                      <img src={photo.src} alt="" style={{ objectPosition: photo.pos }} />
                      <span className={styles.tileMark} aria-hidden="true" />
                      <span className={styles.srOnly}>Photo {index + 1}</span>
                    </label>
                  );
                })}
              </div>
              <p className={styles.pickerHint}>
                Les photographies retenues paraîtront dans la galerie ; les autres restent dans votre brouillon, intactes.
              </p>
            </fieldset>
          </section>
        )}
      </div>
      {accountWarning && (
        <p className={styles.warning}>
          En publiant cet hommage gratuitement, vous utilisez la publication gratuite de votre compte pour douze mois.
        </p>
      )}
      <Notes offer="free" />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* D — Hommage complet                                                 */
/* ------------------------------------------------------------------ */

function CompleteRecap() {
  return (
    <>
      <StageIntro
        eyebrow="Publication · Hommage complet"
        title="Ce que vos proches découvriront"
        lede="Votre hommage sera publié tel que vous le voyez dans l'aperçu, avec ses photographies et les vidéos déjà prêtes."
      />
      <div className={styles.columns}>
        <section className={styles.publicCard} aria-labelledby="public-title">
          <header className={styles.cardHead}>
            <h3 id="public-title" className={styles.tagPublic}>
              <OpenGlyph /> Visible publiquement
            </h3>
            <span className={styles.cardCount}>8 rubriques</span>
          </header>
          <ol className={styles.contents}>
            <Entry title="Le portrait de votre proche" />
            <Entry title="L'annonce de décès" />
            <Entry title="Le récit de vie" />
            <Entry title="La galerie de souvenirs" detail={<em>24 photographies</em>} accent />
            <Entry title="Des instants pour se souvenir" detail={<em>2 vidéos prêtes</em>} accent />
            <Entry title="Les contributions des proches">
              <p className={styles.entryAside}>
                Les condoléances paraissent aussitôt ; les récits et les photographies, seulement avec votre accord.
              </p>
            </Entry>
            <Entry title="Les offrandes symboliques" />
            <Entry title="La cérémonie" detail="par un lien discret" />
          </ol>
        </section>

        <div className={styles.side}>
          <section className={`${styles.durationCard} ${styles.durationPremium}`} aria-labelledby="duration-title">
            <h3 id="duration-title" className={styles.durationLabel}>
              Durée de visibilité
            </h3>
            <p className={styles.durationFigure}>
              <span className={styles.durationWords}>Dix ans</span>
            </p>
            <p className={styles.durationText}>de visibilité publique, à compter de la première publication.</p>
            <ol className={styles.timeline} aria-label="Les durées de l'hommage complet">
              <li data-kind="start">
                <span className={styles.timelineTitle}>Première publication</span>
              </li>
              <li data-kind="public">
                <span className={styles.timelineTitle}>
                  Visibilité publique <em>dix ans</em>
                </span>
                <span className={styles.timelineText}>L&apos;hommage est visible par tous ceux qui en ont le lien.</span>
              </li>
              <li data-kind="private">
                <span className={styles.timelineTitle}>
                  Accès privé de la famille <em>trois mois</em>
                </span>
                <span className={styles.timelineText}>Pour récupérer vos souvenirs ou demander un renouvellement.</span>
              </li>
              <li data-kind="archive">
                <span className={styles.timelineTitle}>
                  Archivage technique <em>douze mois</em>
                </span>
                <span className={styles.timelineText}>Sans accès familial automatique.</span>
              </li>
            </ol>
          </section>
          <section className={styles.privateCard} aria-labelledby="private-title">
            <header className={styles.cardHead}>
              <h3 id="private-title" className={styles.tagPrivate}>
                <LockGlyph /> Reste privé
              </h3>
            </header>
            <ul className={styles.privateList}>
              <PrivateItem title="Traditions & repères" detail="Rubrique que vous avez masquée." />
              <PrivateItem title="Une vidéo en préparation" detail="Elle ne figurera pas dans cette publication." />
            </ul>
          </section>
        </div>
      </div>
      <Notes offer="complete" />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* B — Vérification de l'adresse                                       */
/* ------------------------------------------------------------------ */

function Verification({ state }: { state: BenchVerifyState }) {
  const verified = state === "verified";
  return (
    <div className={styles.verify}>
      <aside className={styles.steps} aria-label="Étapes de la publication">
        <ol>
          <li data-done="">
            <span className={styles.stepMark} aria-hidden="true" />
            <span className={styles.stepTitle}>Récapitulatif</span>
            <span className={styles.stepText}>Vérifié par vous</span>
          </li>
          <li data-current={!verified || undefined} data-done={verified || undefined}>
            <span className={styles.stepMark} aria-hidden="true" />
            <span className={styles.stepTitle}>Votre adresse e-mail</span>
            <span className={styles.stepText}>Une seule fois, avant la première publication</span>
          </li>
          <li data-current={verified || undefined}>
            <span className={styles.stepMark} aria-hidden="true" />
            <span className={styles.stepTitle}>Publication</span>
            <span className={styles.stepText}>Après votre confirmation</span>
          </li>
        </ol>
      </aside>

      <div className={styles.verifyMain}>
        {verified ? (
          <div className={styles.verified}>
            <Seal />
            <p className={styles.eyebrow}>Adresse confirmée</p>
            <h2 id="stage-title" className={styles.stageTitle}>
              Tout est prêt.
            </h2>
            <p className={styles.stageLede}>
              Votre adresse e-mail est confirmée. Il ne reste qu&apos;à publier l&apos;hommage d&apos;{NAME}.
            </p>
            <div className={styles.formActions}>
              <button type="button" className={styles.primary}>
                Confirmer la publication
              </button>
            </div>
          </div>
        ) : (
          <>
            <StageIntro
              eyebrow="Une dernière vérification"
              title={state === "change" ? "Indiquez la bonne adresse" : "Confirmons votre adresse"}
              lede={
                state === "change"
                  ? "Saisissez la bonne adresse et votre mot de passe actuel. Un code sera envoyé à la nouvelle adresse."
                  : "Avant votre première publication, nous vérifions une seule fois que cette adresse est bien la vôtre."
              }
            />
            {state === "change" ? (
              <form className={styles.form} onSubmit={(event) => event.preventDefault()}>
                <label className={styles.field}>
                  <span>Nouvelle adresse e-mail</span>
                  <input type="email" defaultValue="claire.vasseur@exemple.com" />
                </label>
                <label className={styles.field}>
                  <span>Mot de passe actuel</span>
                  <input type="password" defaultValue="motdepasse" />
                </label>
                <div className={styles.formActions}>
                  <button type="submit" className={styles.primary}>
                    Recevoir un code à cette adresse
                  </button>
                  <button type="button" className={styles.link}>
                    Retour
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className={styles.address}>
                  <MailGlyph />
                  <div>
                    <p className={styles.addressLabel}>Adresse de votre compte</p>
                    <p className={styles.addressValue}>{EMAIL}</p>
                  </div>
                  <button type="button" className={styles.link}>
                    Ce n&apos;est pas la bonne adresse ?
                  </button>
                </div>

                {state === "start" || state === "sending" ? (
                  <div className={styles.formActions}>
                    <button type="button" className={styles.primary} aria-busy={state === "sending" || undefined} disabled={state === "sending"}>
                      {state === "sending" ? (
                        <>
                          <span className={styles.spinner} aria-hidden="true" /> Un instant…
                        </>
                      ) : (
                        "Recevoir un code"
                      )}
                    </button>
                  </div>
                ) : (
                  <form className={styles.form} onSubmit={(event) => event.preventDefault()}>
                    <p className={styles.status} role="status">
                      Un code à 6 chiffres a été envoyé à <strong>{EMAIL}</strong>. Saisissez-le ici.
                    </p>
                    <CodeField value={state === "error" ? "482913" : "482"} error={state === "error"} />
                    {state === "error" && (
                      <p className={styles.alert} role="alert">
                        Ce code est incorrect, expiré ou déjà utilisé. Vérifiez-le ou demandez un nouveau code.
                      </p>
                    )}
                    <div className={styles.formActions}>
                      <button type="submit" className={styles.primary}>
                        Valider le code
                      </button>
                      <button type="button" className={styles.link} disabled>
                        Nouveau code possible dans 42 s
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Le champ reste UNIQUE (6 chiffres, `one-time-code`, comme aujourd'hui) ;
 * six cases gravées en donnent la lecture, sans rien changer au mécanisme. */
function CodeField({ value: initial, error }: { value: string; error: boolean }) {
  const [value, setValue] = useState(initial);
  const [focused, setFocused] = useState(false);
  return (
    <label className={styles.codeField} data-error={error || undefined} data-focused={focused || undefined}>
      <span>Code reçu par e-mail</span>
      <span className={styles.codeBox}>
        <input
          type="text"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          value={value}
          onChange={(event) => setValue(event.target.value.replace(/\D/g, "").slice(0, 6))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-invalid={error || undefined}
        />
        <span className={styles.codeCells} aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} className={styles.codeCell} data-active={index === Math.min(value.length, 5) || undefined}>
              {value[index] ?? ""}
            </span>
          ))}
        </span>
      </span>
    </label>
  );
}
