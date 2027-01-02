"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CONTRIBUTIONS_CHROME, CONTRIBUTIONS_FRAMES, CONTRIBUTIONS_TYPOGRAPHY, type ContributionsTheme } from "@/config/contributions-master-measurements";
import {
  bodyLineCapacity,
  CONTRIBUTIONS_CARD_INK,
  CONTRIBUTIONS_PALETTE,
  CONTRIBUTIONS_RENDER_ASSETS as ASSETS,
} from "@/config/contributions-render-v1";
import type { Rect } from "@/lib/memorial/gallery/dynamic-polaroid-layout";
import type { ContributionScenePlacement } from "@/lib/memorial/contributions/contributions-scene";
import type { CardLayout } from "@/lib/memorial/contributions/contribution-shapes";
import { useContributionsLabels } from "./contributions-labels-context";
import { LeaveMessageAction } from "./LeaveMessageAction";
import { useContributionsPhotoRecovery } from "./contributions-photo-recovery";
import { ContributionPhotoViewer } from "./ContributionPhotoViewer";
import { CONTRIBUTIONS_EPURE_BODY_MIN_SCALE, CONTRIBUTIONS_EPURE_CHROME, CONTRIBUTIONS_EPURE_FILES } from "@/config/contributions-epure-v1";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import { contributionsDress, type ContributionsDress } from "./contributions-dress";
import { EpureCondolenceFrame } from "./ContributionCards";
import { EpureActions, EpureHeader } from "./ContributionsEpureChrome";
import { CulturalSeparator } from "./CulturalSeparator";
import { culturalGround, culturalInk, useContributionsComposition } from "./contributions-composition";
import styles from "./ContributionsSceneDesktop.module.css";

/**
 * M5-A — PREMIER RENDU Desktop de la scène des Contributions des proches.
 *
 * Pure présentation d'une scène déjà résolue par le moteur M4.2
 * (`solveContributionsScene`) : chaque carte est posée à SON centre, avec SON
 * inclinaison et SA profondeur ; rien n'est recalculé ici. La scène vit dans
 * le repère des Masters (1671 × 941 px source) et suit la largeur de son
 * conteneur (`--u` = 1 px source). Le corps du texte n'est jamais réduit : un
 * texte trop long est coupé à la dernière ligne entière et « Lire plus »
 * ouvre la lecture complète.
 */

export interface ContributionContent {
  author: string;
  text: string | null;
  caption: string | null;
  photo: { src: string; width: number; height: number } | null;
}

export interface ContributionsSceneDesktopProps {
  theme: ContributionsTheme;
  placements: readonly ContributionScenePlacement[];
  contents: Readonly<Record<string, ContributionContent>>;
  viewAll: boolean;
  title: string;
  subtitle: string;
  closing: string;
  labels?: { leaveMessage: string; viewAll: string; readMore: string; close: string; condolenceOverline: string };
  /** M6 — « Voir tous les messages » ouvre l'Album complet (l'hôte) ; absent = bouton inerte, comme en M5-A. */
  onViewAll?: (trigger: HTMLElement) => void;
}

/** Libellés de la scène (FR des Masters par défaut, fournis par l'hôte en M8-E3). */
type SceneLabels = { leaveMessage: string; viewAll: string; readMore: string; close: string; condolenceOverline: string };

const W = CONTRIBUTIONS_FRAMES.desktop.width;
const H = CONTRIBUTIONS_FRAMES.desktop.height;
/** 13-B.12 — sous-titre d'une ligne, comme sur les maquettes ; deux au besoin, entre les ornements. */
const CULTURAL_SUBTITLE_X = { x0: 236, x1: 1436 };
const TYPE = CONTRIBUTIONS_TYPOGRAPHY.sizesSourcePx.desktop;

/** Longueur en px source → CSS (suit la largeur de la scène). */
const u = (v: number) => `calc(var(--u) * ${Math.round(v * 100) / 100})`;
const box = (r: Rect): CSSProperties => ({ left: u(r.x), top: u(r.y), width: u(r.width), height: u(r.height) });

export function ContributionsSceneDesktop({ theme, placements, contents, viewAll, title, subtitle, closing, labels: labelsProp, onViewAll }: ContributionsSceneDesktopProps) {
  const i18n = useContributionsLabels();
  const labels = labelsProp ?? { leaveMessage: i18n.leaveMessage, viewAll: i18n.viewAll, readMore: i18n.readMore, close: i18n.close, condolenceOverline: i18n.condolenceOverline };
  // 13-L5 : Épure, même scène et mêmes cartes ; en-tête, actions et habit Épure.
  const epure = theme === "epure";
  const chrome = CONTRIBUTIONS_CHROME["with-contributions"].desktop[epure ? "light" : theme];
  const palette = CONTRIBUTIONS_PALETTE[theme];
  const dress = contributionsDress(theme, "desktop");
  const epureChrome = CONTRIBUTIONS_EPURE_CHROME.desktop;
  // 13-B.12 — le décor et les encres d'une identité culturelle ; les cartes ne changent pas.
  const composition = useContributionsComposition();
  const [reading, setReading] = useState<{ author: string; text: string } | null>(null);
  // A15 — photographie ouverte en grand (visionneuse commune) ; le focus revient au Polaroid à la fermeture.
  const [viewing, setViewing] = useState<{ itemId: string; trigger: HTMLElement } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const openPhoto = useCallback((itemId: string, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    setViewing({ itemId, trigger });
  }, []);
  const closePhoto = useCallback(() => setViewing(null), []);
  const recoverPhoto = useContributionsPhotoRecovery();
  const viewed = viewing ? contents[viewing.itemId] : undefined;
  // Ouverte tant que la photographie existe (retirée entre-temps : la visionneuse se referme).
  const viewerOpen = viewing !== null && Boolean(viewed?.photo);
  useEffect(() => {
    if (viewerOpen || !triggerRef.current) return;
    triggerRef.current.focus({ preventScroll: true });
    triggerRef.current = null;
  }, [viewerOpen]);
  const sorted = [...placements].sort((a, b) => a.zIndex - b.zIndex);
  const vars = {
    "--title": palette.title,
    "--text": palette.text,
    "--rule": palette.rule,
    "--gold": palette.gold,
    "--button-fill": palette.buttonFill,
    "--button-border": palette.buttonBorder,
    "--button-text": palette.buttonText,
    "--outline-border": palette.outlineBorder,
    "--outline-text": palette.outlineText,
    "--card-shadow": palette.cardShadow,
    ...(composition ? culturalInk(composition, "desktop") : {}),
  } as CSSProperties;

  const fromBox = (b: { x0: number; y0: number; x1: number; y1: number }): CSSProperties => box({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 });
  // 13-B.13 — sans « Voir tous les messages », « Laisser un message » se tient seul au centre, sous la même phrase.
  const viewAllBox = viewAll ? chrome.viewAllButton : null;
  const leaveHalf = (chrome.leaveMessageButton.x1 - chrome.leaveMessageButton.x0) / 2;
  const leaveBox = viewAllBox ? chrome.leaveMessageButton : { ...chrome.leaveMessageButton, x0: W / 2 - leaveHalf, x1: W / 2 + leaveHalf };
  const dividerCenterX = (chrome.leafDivider.x0 + chrome.leafDivider.x1) / 2;
  const dividerCenterY = (chrome.leafDivider.y0 + chrome.leafDivider.y1) / 2;

  return (
    <div className={styles.frame} data-contributions-scene="desktop" data-theme-variant={theme} data-composition={composition?.id}>
      <section
        className={`${styles.stage}${composition ? ` ${styles.cultural} ${epure ? styles.culturalEpure : ""}` : ""}`}
        style={
          composition
            ? { ...vars, ...culturalGround(composition.desktop), "--u": `calc(100cqw / ${epure ? epureChrome.width : W})`, "--scene-height": epure ? epureChrome.height : H } as CSSProperties
            : epure
            ? { ...vars, "--u": `calc(100cqw / ${epureChrome.width})`, aspectRatio: `${epureChrome.width} / ${epureChrome.height}`, ...decorLayers({ backgroundImage: `url(${CONTRIBUTIONS_EPURE_FILES.backgroundDesktop})` }) } as CSSProperties
            : { ...vars, aspectRatio: `${W} / ${H}`, ...decorLayers({ backgroundImage: `url(${ASSETS.background[epure ? "light" : theme]})` }) }
        }
        aria-label={title}
      >
        {epure ? <EpureHeader chrome={epureChrome} title={title} subtitle={subtitle} /> : null}
        {/* En-tête */}
        {epure ? null : (
        <>
        {composition ? null : (
          // eslint-disable-next-line @next/next/no-img-element -- ornement statique de la scène, dimensionné en unités de scène
          <img className={styles.ornament} src={ASSETS.emblem[epure ? "light" : theme]} alt="" style={fromBox(chrome.emblem)} />
        )}
        <h2 className={styles.title} style={{ ...fromBox(chrome.title), fontSize: u(TYPE.title) }}>
          {title}
        </h2>
        <p className={styles.subtitle} style={{ ...fromBox(composition ? { ...chrome.subtitle, ...CULTURAL_SUBTITLE_X } : chrome.subtitle), fontSize: u(TYPE.subtitle) }}>
          {subtitle}
        </p>
        {composition ? <CulturalSeparator place="intemporel-desktop" sprig={composition.desktop.sprig} /> : (
        <>
        <span className={styles.rule} style={{ left: u(dividerCenterX - 175), top: u(dividerCenterY), width: u(125) }} aria-hidden="true" />
        <span className={styles.rule} style={{ left: u(dividerCenterX + 50), top: u(dividerCenterY), width: u(125) }} aria-hidden="true" />
        {/* eslint-disable-next-line @next/next/no-img-element -- ornement statique */}
        <img className={styles.ornament} src={ASSETS.dividerSprig[epure ? "light" : theme]} alt="" style={fromBox(chrome.leafDivider)} />
        </>
        )}
        </>
        )}

        {/* Contributions : profondeur du moteur */}
        <ul className={styles.cards}>
          {sorted.map((p) => (
            <li key={p.itemId} className={styles.cardSlot} style={{ zIndex: p.zIndex }} data-contribution={p.kind} data-format={p.format} data-anchor={p.anchorId}>
              {p.layout.kind === "card" ? (
                <TextCard placement={p} card={p.layout.card} content={contents[p.itemId]} labels={labels} onRead={setReading} dress={dress} />
              ) : (
                <PolaroidCard placement={p} content={contents[p.itemId]} onOpen={openPhoto} dress={dress} />
              )}
            </li>
          ))}
        </ul>

        {/* Actions et pied */}
        {epure ? <EpureActions chrome={epureChrome} viewAll={viewAll} labels={labels} onViewAll={onViewAll} /> : null}
        {epure ? null : (
        <>
        <LeaveMessageAction className={styles.primaryAction} style={{ ...fromBox(leaveBox), fontSize: u(TYPE.button) }}>
          <QuillIcon />
          <span>{labels.leaveMessage}</span>
        </LeaveMessageAction>
        {viewAllBox ? (
          <button type="button" className={styles.secondaryAction} style={{ ...fromBox(viewAllBox), fontSize: u(TYPE.viewAll) }} onClick={onViewAll ? (e) => onViewAll(e.currentTarget) : undefined}>
            <span>{labels.viewAll}</span>
            <span aria-hidden="true">→</span>
          </button>
        ) : null}
        <HeartRule y={chrome.heartDividerY} />
        <p className={styles.closing} style={{ ...fromBox(chrome.closingPhrase), fontSize: u(TYPE.closing) }}>
          {closing}
        </p>
        </>
        )}
      </section>
      {/*
        13-L5-E — bande de sécurité basse (C09 §5) : en Épure, 81 px source sous
        les boutons ne font pas 64 px CSS sous 1321 px de large ; la bande, dans
        la matière du fond, comble l'écart pour que la carte suivante de
        l'empilement ne recouvre jamais les boutons. L'Intemporel n'est pas concerné.
      */}
      {epure && !composition ? <div className={styles.epureBand} aria-hidden="true" data-contributions-band="" /> : null}
      <ReadingDialog reading={reading} onClose={() => setReading(null)} closeLabel={labels.close} messageFrom={i18n.messageFrom} epure={epure} />
      {viewerOpen && viewing && viewed?.photo ? (
        <ContributionPhotoViewer
          photo={viewed.photo}
          author={viewed.author}
          caption={viewed.caption}
          trigger={viewing.trigger}
          onClose={closePhoto}
          onPhotoError={() => recoverPhoto(viewing.itemId)}
        />
      ) : null}
    </div>
  );
}

/** Rectangle local du slot (origine = centre du slot) → boîte de la scène, pivot au centre du slot. */
function placedBox(p: ContributionScenePlacement, local: Rect): CSSProperties {
  return {
    left: u(p.center.x + local.x),
    top: u(p.center.y + local.y),
    width: u(local.width),
    height: u(local.height),
    transformOrigin: `${u(-local.x)} ${u(-local.y)}`,
    transform: `rotate(${p.rotationDeg}deg)`,
  };
}

function TextCard({
  placement,
  card,
  content,
  labels,
  onRead,
  dress,
}: {
  placement: ContributionScenePlacement;
  card: CardLayout;
  content: ContributionContent | undefined;
  labels: SceneLabels;
  onRead: (r: { author: string; text: string }) => void;
  dress: ContributionsDress;
}) {
  const i18n = useContributionsLabels();
  const condolence = card.format === "condolence";
  const w = card.paper.width;
  const h = card.paper.height;
  const spec = dress.cards?.[card.format] ?? null;
  const paper = dress.paper[card.format];
  const sprig = dress.sprig[card.format];
  // Épure : corps proportionnels au papier (jetons C09) ; Intemporel : relevé M0.
  const bodySize = spec ? spec.bodySizeOfH * h : condolence ? TYPE.condolenceBody : TYPE.storyBody;
  const signatureSize = spec ? spec.signatureSizeOfH.desktop * h : TYPE.signature;
  const overlineSize = spec?.overline ? spec.overline.sizeOfH * h : TYPE.overline;
  const ornament = card.ornaments[condolence ? 1 : 0];
  const rule = dress.rule[card.format];
  const glyph = dress.glyph?.card(card.format) ?? null;
  return (
    <div className={styles.cardShadow} style={placedBox(placement, card.paper)}>
      <article
        className={`${styles.card} ${condolence ? styles.condolence : styles.story}`}
        style={{ ...decorLayers({ backgroundImage: `url(${paper})` }), ...(condolence || !dress.deckle ? {} : { clipPath: deckledEdge(placement.itemId, w, h) }) }}
        aria-label={content ? (condolence ? i18n.condolenceOf(content.author) : i18n.storyOf(content.author)) : undefined}
      >
        {condolence ? dress.condolenceFrame ? <EpureCondolenceFrame color={dress.ink.condolenceFrame} frame={dress.condolenceFrame} className={styles.frameSvg} /> : <CondolenceFrame /> : null}
        {condolence && card.ornaments[0] ? <HeartIcon rect={card.ornaments[0]} color={dress.ink.condolenceSignature} /> : null}
        {ornament ? (
          // eslint-disable-next-line @next/next/no-img-element -- ornement statique de la carte
          <img className={styles.cardOrnament} src={sprig.src} alt="" style={box(fitOrnament(ornament, sprig.ratio))} />
        ) : null}
        {glyph ? <ExpandMark rect={{ x: glyph[0] * w, y: glyph[1] * h, width: (glyph[2] - glyph[0]) * w, height: (glyph[3] - glyph[1]) * h }} color={dress.glyph!.color(card.format)} /> : null}
        {condolence && card.overline ? (
          <p className={styles.overline} style={{ ...box(card.overline), fontSize: u(overlineSize), color: dress.ink.condolenceOverline, ...(spec?.overline ? { letterSpacing: `${spec.overline.tracking}em` } : {}) }}>
            {labels.condolenceOverline}
          </p>
        ) : null}
        {content?.text ? (
          <ClampedBody rect={card.body} fontSize={bodySize} minFontSize={spec ? bodySize * CONTRIBUTIONS_EPURE_BODY_MIN_SCALE : bodySize} lineHeight={dress.lineHeight[card.format]} color={condolence ? dress.ink.condolence : dress.ink.story} text={content.text} author={content.author} labels={labels} onRead={onRead} inlineReadMore={!spec} />
        ) : null}
        {spec && content?.text ? (
          // Épure (Master C09) : pas de lien « Lire plus » dans la carte ; le texte
          // se tronque (« … ») et la carte entière ouvre la lecture (repère flèche).
          <ReadCardButton label={`${labels.readMore} — ${content.author}`} author={content.author} text={content.text} onRead={onRead} />
        ) : null}
        {rule !== null ? <span className={styles.signatureRule} style={{ left: u(w * rule.x[0]), width: u(w * (rule.x[1] - rule.x[0])), top: u(h * rule.y), background: dress.ink.storyRule }} aria-hidden="true" /> : null}
        {content ? (
          <p className={`${styles.signature} ${condolence ? styles.signatureGold : ""}`} style={{ ...box(card.signature), fontSize: u(signatureSize), color: condolence ? dress.ink.condolenceSignature : dress.ink.storySignature }}>
            <SignatureLine name={content.author} size={signatureSize} width={card.signature.width} />
          </p>
        ) : null}
      </article>
    </div>
  );
}

/** 13-B.13 — plancher du corps d'une signature longue, avant points de suspension. */
export const SIGNATURE_MIN_SCALE = 0.7;

/**
 * 13-B.13 — le nom d'un proche tient dans sa ligne : au corps du Master dès
 * qu'il suffit (rien ne change), sinon réduit jusqu'au plancher lisible, puis
 * coupé par des points de suspension. Le nom entier reste dans le nom
 * accessible de la carte, dans l'infobulle et dans la lecture.
 */
function SignatureLine({ name, size, width }: { name: string; size: number; width: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState({ scale: 1, cut: false });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      // Largeur de mise en page (ni l'inclinaison ni le recul d'une carte n'y entrent), au corps du Master.
      el.style.fontSize = u(size);
      el.style.maxWidth = "none";
      const natural = parseFloat(getComputedStyle(el).width);
      const room = el.parentElement ? parseFloat(getComputedStyle(el.parentElement).width) : NaN;
      const wanted = natural > 0 && room > 0 ? (room / natural) * 0.995 : 1;
      const scale = wanted >= 0.995 ? 1 : Math.max(SIGNATURE_MIN_SCALE, Math.floor(wanted * 1000) / 1000);
      el.style.fontSize = u(size * scale);
      el.style.maxWidth = "";
      setFit((prev) => (prev.scale === scale && prev.cut === wanted < SIGNATURE_MIN_SCALE ? prev : { scale, cut: wanted < SIGNATURE_MIN_SCALE }));
    };
    measure();
    let alive = true;
    document.fonts?.ready.then(() => alive && measure());
    return () => {
      alive = false;
    };
  }, [name, size, width]);
  return (
    <span ref={ref} className={styles.signatureLine} style={{ fontSize: u(size * fit.scale) }} data-signature-scale={fit.scale === 1 ? undefined : fit.scale} title={fit.cut ? name : undefined}>
      {name}
    </span>
  );
}

/** Épure : la carte entière ouvre la lecture (bouton transparent, focus visible). */
function ReadCardButton({ label, author, text, onRead }: { label: string; author: string; text: string; onRead: (r: { author: string; text: string }) => void }) {
  return <button type="button" className={styles.readCard} aria-label={label} onClick={() => onRead({ author, text })} />;
}

/** Repère « agrandir » (Épure, Desktop) : décoratif, la carte entière ouvre la lecture. */
function ExpandMark({ rect, color }: { rect: Rect; color: string }) {
  return (
    <svg className={styles.cardOrnament} viewBox="0 0 24 24" aria-hidden="true" style={box(rect)}>
      <circle cx="12" cy="12" r="10.2" fill="none" stroke={color} strokeWidth="1.3" />
      <path d="M8.4 15.6 15.6 8.4M11 8.4h4.6V13" fill="none" stroke={color} strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Bord déchiré d'un papier de récit : contour irrégulier, toujours VERS
 * L'INTÉRIEUR (jamais au-delà de la géométrie du moteur) et d'au plus
 * `DECKLE_PX` px source — bien moins que la marge hors texte de la carte.
 * Déterministe : tiré de l'identifiant de la contribution (même contenu, même
 * bord).
 */
const DECKLE_PX = 5;
export function deckledEdge(seed: string, w: number, h: number): string {
  let s = 2166136261;
  for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 16777619);
  const rnd = () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909);
    return ((s ^= s >>> 16) >>> 0) / 4294967296;
  };
  const pts: string[] = [];
  const pct = (x: number, y: number) => pts.push(`${((x / w) * 100).toFixed(3)}% ${((y / h) * 100).toFixed(3)}%`);
  const edge = (len: number, at: (t: number, d: number) => [number, number]) => {
    const n = Math.max(8, Math.round(len / 7));
    for (let i = 0; i < n; i++) {
      const d = DECKLE_PX * (0.15 + 0.85 * rnd()) * (rnd() < 0.18 ? 1 : 0.55);
      const [x, y] = at(i / n, d);
      pct(x, y);
    }
  };
  edge(w, (t, d) => [t * w, d]);
  edge(h, (t, d) => [w - d, t * h]);
  edge(w, (t, d) => [w - t * w, h - d]);
  edge(h, (t, d) => [d, h - t * h]);
  return `polygon(${pts.join(", ")})`;
}

/** Ornement inscrit dans sa zone, ratio de l'image conservé, collé au bas de la zone. */
function fitOrnament(zone: Rect, ratio: number): Rect {
  const width = Math.min(zone.width, zone.height * ratio);
  const height = width / ratio;
  return { x: zone.x + (zone.width - width) / 2, y: zone.y + zone.height - height, width, height };
}

function ClampedBody({
  rect,
  fontSize: nominalSize,
  minFontSize,
  lineHeight,
  color,
  text,
  author,
  labels,
  onRead,
  inlineReadMore = true,
}: {
  rect: Rect;
  fontSize: number;
  /** 13-L6 R07 — Épure : plancher du corps avant troncature (par défaut : le corps nominal, aucune réduction). */
  minFontSize?: number;
  lineHeight: number;
  color: string;
  text: string;
  author: string;
  labels: SceneLabels;
  onRead: (r: { author: string; text: string }) => void;
  /** Épure : faux — la lecture passe par la carte entière (voir TextCard). */
  inlineReadMore?: boolean;
}) {
  const floor = Math.min(nominalSize, minFontSize ?? nominalSize);
  const measureRef = useRef<HTMLParagraphElement>(null);
  const [fit, setFit] = useState<{ size: number; overflowing: boolean }>({ size: nominalSize, overflowing: false });
  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el) return;
    // Copie invisible, non bornée : à quel corps (du nominal au plancher) le texte entier
    // tient-il dans la capacité ? Le corps du Master est gardé dès qu'il suffit.
    const linesAt = (size: number) => {
      el.style.fontSize = u(size);
      const lh = parseFloat(getComputedStyle(el).lineHeight);
      return lh > 0 ? Math.round(el.scrollHeight / lh) : 0;
    };
    const measure = () => {
      let size = nominalSize;
      let overflowing = linesAt(size) > bodyLineCapacity(rect.height, size, lineHeight);
      while (overflowing && size > floor) {
        size = Math.max(floor, Math.round((size - nominalSize * 0.02) * 100) / 100);
        overflowing = linesAt(size) > bodyLineCapacity(rect.height, size, lineHeight);
      }
      el.style.fontSize = "";
      setFit((prev) => (prev.size === size && prev.overflowing === overflowing ? prev : { size, overflowing }));
    };
    measure();
    let alive = true;
    document.fonts?.ready.then(() => alive && measure());
    return () => {
      alive = false;
    };
  }, [nominalSize, floor, rect.height, lineHeight, text]);
  const { size: fontSize, overflowing } = fit;
  const capacity = bodyLineCapacity(rect.height, fontSize, lineHeight);
  // Trop long : dernière ligne réservée à « Lire plus » ; le corps garde sa taille.
  const lines = overflowing && inlineReadMore ? Math.max(1, capacity - 1) : capacity;
  return (
    <div className={styles.body} style={{ ...box(rect), fontSize: u(fontSize), lineHeight, color }} data-overflowing={overflowing ? "" : undefined} data-body-scale={fontSize === nominalSize ? undefined : (fontSize / nominalSize).toFixed(2)}>
      <p ref={measureRef} className={styles.bodyMeasure} aria-hidden="true">
        {text}
      </p>
      <p className={styles.bodyText} style={{ WebkitLineClamp: lines }}>
        {text}
      </p>
      {overflowing && inlineReadMore ? (
        <button type="button" className={styles.readMore} onClick={() => onRead({ author, text })}>
          {labels.readMore}
        </button>
      ) : null}
    </div>
  );
}

function PolaroidCard({
  placement,
  content,
  onOpen,
  dress,
}: {
  placement: ContributionScenePlacement;
  content: ContributionContent | undefined;
  /** A15 — ouvre la photographie en grand ; le Polaroid lui-même n'est pas modifié. */
  onOpen?: (itemId: string, trigger: HTMLElement) => void;
  dress: ContributionsDress;
}) {
  const LABELS = useContributionsLabels();
  const recoverPhoto = useContributionsPhotoRecovery();
  if (placement.layout.kind !== "polaroid") return null;
  const l = placement.layout.polaroid;
  const photo = content?.photo;
  return (
    <div className={styles.cardShadow} style={placedBox(placement, l.outer)}>
      <figure className={styles.polaroid} style={{ ...decorLayers({ backgroundImage: `url(${dress.paper.polaroid})` }) }}>
        <div className={styles.polaroidWindow} style={box(l.window)}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- photo de démonstration, cadre calculé par le moteur A13
            <img className={styles.polaroidPhoto} src={photo.src} alt={content?.caption ?? ""} style={box(l.photo)} onError={() => recoverPhoto(placement.itemId)} />
          ) : null}
        </div>
        {dress.tape ? <span className={styles.tape} aria-hidden="true" /> : null}
        {content ? (
          <figcaption className={styles.caption} style={{ ...box(l.band), fontSize: u(dress.captionSizeOfH ? dress.captionSizeOfH * l.outer.height : TYPE.caption), color: dress.ink.polaroidCaption }}>
            {content.caption ? <span>{content.caption}</span> : null}
            <span>{content.author}</span>
          </figcaption>
        ) : null}
      </figure>
      {content && photo && onOpen ? (
        // Bouton transparent posé sur la carte (même boîte, même inclinaison) : aucun changement visuel.
        <button
          type="button"
          className={styles.photoButton}
          aria-label={`${LABELS.openPhoto(content.author)}${content.caption ? ` : ${content.caption}` : ""}`}
          aria-haspopup="dialog"
          onClick={(e) => onOpen(placement.itemId, e.currentTarget)}
          data-open-photo=""
        />
      ) : null}
    </div>
  );
}

function CondolenceFrame() {
  const c = CONTRIBUTIONS_CARD_INK.condolenceFrame;
  // Double filet doré et petits retours d'angle (relevés sur les Masters).
  const corner = (x: number, y: number, sx: number, sy: number) => `M${x + sx * 4.2} ${y}h${-sx * 4.2}v${sy * 6.5}`;
  return (
    <svg className={styles.frameSvg} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <rect x="2.4" y="3.9" width="95.2" height="92.2" fill="none" stroke={c} strokeWidth="1.3" vectorEffect="non-scaling-stroke" />
      <rect x="3.5" y="5.7" width="93" height="88.6" fill="none" stroke={c} strokeWidth="0.7" vectorEffect="non-scaling-stroke" opacity="0.85" />
      <path d={[corner(5, 8.5, 1, 1), corner(95, 8.5, -1, 1), corner(5, 91.5, 1, -1), corner(95, 91.5, -1, -1)].join(" ")} fill="none" stroke={c} strokeWidth="0.9" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function HeartIcon({ rect, color }: { rect: Rect; color: string }) {
  const side = Math.min(rect.width, rect.height) * 0.7;
  return (
    <svg className={styles.cardOrnament} viewBox="0 0 24 22" aria-hidden="true" style={box({ x: rect.x + (rect.width - side) / 2, y: rect.y + (rect.height - side) / 2, width: side, height: side })}>
      <path d="M12 20.3 3.6 12.2A5.2 5.2 0 0 1 11 4.9l1 1 1-1a5.2 5.2 0 0 1 7.4 7.3Z" fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function HeartRule({ y }: { y: number }) {
  const cx = W / 2;
  return (
    <>
      <span className={styles.rule} style={{ left: u(cx - 170), top: u(y), width: u(140) }} aria-hidden="true" />
      <span className={styles.rule} style={{ left: u(cx + 30), top: u(y), width: u(140) }} aria-hidden="true" />
      <svg className={styles.ornament} viewBox="0 0 24 22" aria-hidden="true" style={{ left: u(cx - 11), top: u(y - 10), width: u(22), height: u(20) }}>
        <path d="M12 20.3 3.6 12.2A5.2 5.2 0 0 1 11 4.9l1 1 1-1a5.2 5.2 0 0 1 7.4 7.3Z" fill="none" stroke="var(--title)" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </>
  );
}

function QuillIcon() {
  return (
    <svg className={styles.quill} viewBox="0 0 48 48" aria-hidden="true">
      <path d="M40 6c-9 2-19 9-25 20-2 4-3 8-4 12m29-32c-1 9-7 19-17 25-3 2-7 3-12 3m29-28L11 38m2 3c6 1 14 1 22-1" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ReadingDialog({ reading, onClose, closeLabel, messageFrom, epure = false }: { reading: { author: string; text: string } | null; onClose: () => void; closeLabel: string; messageFrom: (name: string) => string; epure?: boolean }): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (reading && !d.open) d.showModal?.();
    if (!reading && d.open) d.close();
  }, [reading]);
  return (
    <dialog ref={ref} className={styles.reading} data-theme-variant={epure ? "epure" : undefined} onClose={onClose} aria-label={reading ? messageFrom(reading.author) : undefined}>
      {reading ? (
        <>
          <p className={styles.readingText}>{reading.text}</p>
          <p className={styles.readingAuthor}>{reading.author}</p>
          <button type="button" className={styles.readingClose} onClick={onClose}>
            {closeLabel}
          </button>
        </>
      ) : null}
    </dialog>
  );
}
