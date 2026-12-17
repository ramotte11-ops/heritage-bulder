"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CONTRIBUTIONS_LINE_HEIGHT } from "@/config/contributions-render-v1";
import { CONTRIBUTIONS_EPURE_BODY_MIN_SCALE } from "@/config/contributions-epure-v1";
import type { Rect } from "@/lib/memorial/gallery/dynamic-polaroid-layout";
import type { ContributionScenePlacement } from "@/lib/memorial/contributions/contributions-scene";
import type { CardLayout } from "@/lib/memorial/contributions/contribution-shapes";
import { deckledEdge, type ContributionContent } from "./ContributionsSceneDesktop";
import base from "./ContributionsSceneMobile.module.css";
import { useContributionsLabels } from "./contributions-labels-context";
import { ContributionPhotoViewer } from "./ContributionPhotoViewer";
import { useContributionsPhotoRecovery } from "./contributions-photo-recovery";
import styles from "./ContributionsSceneMobileP1.module.css";
import { useContributionsDress, type ContributionsDress } from "./contributions-dress";

/**
 * M6 — cartes CONSULTABLES des Contributions des proches, partagées par la
 * scène Mobile P1 (M5-C, extraites sans aucun changement de rendu) et par
 * l'Album complet (Desktop et Mobile) :
 *  - `PreviewCard` / `PreviewPolaroid` : aperçu contenu dans le papier,
 *    toute la carte est un bouton, repère discret « agrandir » ;
 *  - `ReadingSheet` : la lecture agrandie (fenêtre modale native, portail
 *    hors du stacking, habillage de la carte, contenu complet).
 *
 * Repère : `--u` (1 px source), posé par le conteneur ; textes en px CSS.
 */

/** Bornes des aperçus (px CSS) : jamais en dessous du minimum lisible. */
export const P1_PREVIEW_TYPE = {
  body: 14,
  overline: { max: 11, min: 9.5 },
  signature: { max: 22, min: 17 },
  caption: { max: 16, min: 14 },
} as const;

export interface ContributionPreviewType {
  body: number;
  overline: { max: number; min: number };
  signature: { max: number; min: number };
  caption: { max: number; min: number };
}


const u = (v: number) => `calc(var(--u) * ${Math.round(v * 100) / 100})`;
const box = (r: Rect): CSSProperties => ({ left: u(r.x), top: u(r.y), width: u(r.width), height: u(r.height) });
const px = (v: number) => `${v}px`;

export type OpenedContribution = { placement: ContributionScenePlacement; content: ContributionContent; trigger: HTMLElement };
type Opened = OpenedContribution;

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

function fitOrnament(zone: Rect, ratio: number): Rect {
  const width = Math.min(zone.width, zone.height * ratio);
  const height = width / ratio;
  return { x: zone.x + (zone.width - width) / 2, y: zone.y + zone.height - height, width, height };
}

/**
 * Texte d'une ligne ajusté à sa zone : du corps nominal au minimum lisible,
 * par demi-pixel ; s'il ne tient toujours pas, il est coupé (points de
 * suspension) — il ne sort jamais du papier. `data-truncated` le signale.
 */
function FitLine({ children, max, min, className, style, title }: { children: string; max: number; min: number; className?: string; style?: CSSProperties; title?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(max);
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Largeur NATURELLE du texte, au sous-pixel (getComputedStyle ignore la rotation de la
    // carte ; scrollWidth, arrondi à l'entier, laisse passer l'ellipse d'un interlettrage).
    const overflows = () => {
      const zone = el.parentElement;
      if (!zone) return false;
      el.style.maxWidth = "none";
      const natural = parseFloat(getComputedStyle(el).width);
      el.style.maxWidth = "";
      return natural > parseFloat(getComputedStyle(zone).width) - 0.5;
    };
    const fit = () => {
      let s = max;
      el.style.fontSize = px(s);
      while (overflows() && s > min) {
        s = Math.max(min, s - 0.5);
        el.style.fontSize = px(s);
      }
      setSize(s);
      setTruncated(overflows());
    };
    fit();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    // La zone (et non la ligne, que l'ajustement redimensionne) : pas de boucle d'observation.
    if (el.parentElement) ro?.observe(el.parentElement);
    let alive = true;
    document.fonts?.ready.then(() => alive && fit());
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [children, max, min]);
  return (
    <span ref={ref} className={`${styles.fitLine} ${className ?? ""}`} style={{ ...style, fontSize: px(size) }} data-fit-line="" data-truncated={truncated ? "" : undefined} title={truncated ? title ?? children : undefined}>
      {children}
    </span>
  );
}

/**
 * Corps d'aperçu : lignes entières seulement (mesurées), points de suspension.
 * 13-L6 R07 — `minSize` (Épure) : un message qui ne tient pas fait d'abord
 * réduire le corps jusqu'à ce plancher ; la troncature ne vient qu'après.
 */
function PreviewBody({ rect, text, color, size: nominalSize, minSize, lineHeight = CONTRIBUTIONS_LINE_HEIGHT }: { rect: Rect; text: string; color: string; size: number; minSize?: number; lineHeight?: number }) {
  const zoneRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [lines, setLines] = useState(0);
  const [size, setSize] = useState(nominalSize);
  const floor = Math.min(nominalSize, minSize ?? nominalSize);
  useLayoutEffect(() => {
    const zone = zoneRef.current;
    const t = textRef.current;
    if (!zone || !t) return;
    const capacityAt = (s: number) => {
      zone.style.fontSize = px(s);
      const lh = parseFloat(getComputedStyle(t).lineHeight);
      return lh > 0 ? { lines: Math.max(0, Math.floor(zone.clientHeight / lh + 1e-6)), lh } : { lines: 0, lh: 0 };
    };
    const needed = (lh: number) => {
      t.style.setProperty("-webkit-line-clamp", "unset");
      const n = lh > 0 ? Math.round(t.scrollHeight / lh) : 0;
      t.style.removeProperty("-webkit-line-clamp");
      return n;
    };
    const measure = () => {
      let s = nominalSize;
      let cap = capacityAt(s);
      while (s > floor && needed(cap.lh) > cap.lines) {
        s = Math.max(floor, Math.round((s - nominalSize * 0.02) * 100) / 100);
        cap = capacityAt(s);
      }
      // Le style laissé en place est celui que React rendra (même valeur) : rien ne saute.
      zone.style.fontSize = px(s);
      setSize(s);
      setLines(cap.lines);
    };
    measure();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(zone);
    let alive = true;
    document.fonts?.ready.then(() => alive && measure());
    return () => {
      alive = false;
      ro?.disconnect();
    };
  }, [text, nominalSize, floor]);
  return (
    <div ref={zoneRef} className={base.body} style={{ ...box(rect), fontSize: px(size), lineHeight, color }} data-capacity={lines} data-fit-check="" data-body-scale={size === nominalSize ? undefined : (size / nominalSize).toFixed(2)}>
      <p ref={textRef} className={base.bodyText} style={{ WebkitLineClamp: Math.max(1, lines), visibility: lines > 0 ? "visible" : "hidden" }}>
        {text}
      </p>
    </div>
  );
}

function CardButton({ label, onOpen }: { label: string; onOpen: (trigger: HTMLElement) => void }) {
  return <button type="button" className={styles.cardButton} aria-label={label} aria-haspopup="dialog" onClick={(e) => onOpen(e.currentTarget)} data-open-card="" />;
}

function ExpandGlyph({ rect, dark, color }: { rect: Rect; dark: boolean; color?: string }) {
  return (
    <svg className={styles.expandGlyph} viewBox="0 0 24 24" aria-hidden="true" style={{ ...box(rect), ...(color ? { stroke: color, opacity: 0.9 } : {}) }} data-dark={dark ? "" : undefined}>
      <circle cx="12" cy="12" r="10.2" fill="none" strokeWidth="1.3" />
      <path d="M8.4 15.6 15.6 8.4M11 8.4h4.6V13" fill="none" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PreviewCard({
  placement,
  card,
  content,
  onOpen,
  type = P1_PREVIEW_TYPE,
}: {
  placement: ContributionScenePlacement;
  card: CardLayout;
  content: ContributionContent | undefined;
  onOpen: (trigger: HTMLElement) => void;
  type?: ContributionPreviewType;
}) {
  const LABELS = useContributionsLabels();
  const dress = useContributionsDress();
  const condolence = card.format === "condolence";
  const paper = dress.paper[card.format];
  const sprig = dress.sprig[card.format];
  const ornament = card.ornaments[condolence ? 1 : 0];
  const rule = dress.rule[card.format];
  const w = card.paper.width;
  const h = card.paper.height;
  const glyph = Math.min(w, h) * 0.1;
  const glyphBox = dress.glyph ? dress.glyph.card(card.format) : null;
  const glyphRect: Rect | null = dress.glyph
    ? glyphBox
      ? { x: glyphBox[0] * w, y: glyphBox[1] * h, width: (glyphBox[2] - glyphBox[0]) * w, height: (glyphBox[3] - glyphBox[1]) * h }
      : null
    : { x: w - glyph * 1.55, y: condolence ? h * 0.1 : glyph * 0.6, width: glyph, height: glyph };
  // En-tête et signature occupent toute la largeur de la zone de texte déjà
  // PROTÉGÉE par le moteur (enveloppe corps + signature + en-tête) : plus de
  // place pour les noms, sans rien changer à la géométrie.
  const hull = card.protectedText;
  const wide = (r: Rect): Rect => ({ x: hull.x, y: r.y, width: hull.width, height: r.height });
  return (
    <div className={base.cardShadow} style={placedBox(placement, card.paper)}>
      <article className={`${base.card} ${condolence ? base.condolence : ""}`} style={{ backgroundImage: `url(${paper})`, ...(condolence || !dress.deckle ? {} : { clipPath: deckledEdge(placement.itemId, w, h) }) }} data-card-paper="">
        {condolence ? <CondolenceFrame dress={dress} /> : null}
        {condolence && card.ornaments[0] ? <HeartIcon rect={card.ornaments[0]} color={dress.ink.condolenceSignature} /> : null}
        {ornament ? (
          // eslint-disable-next-line @next/next/no-img-element -- ornement statique de la carte
          <img className={base.cardOrnament} src={sprig.src} alt="" style={box(fitOrnament(ornament, sprig.ratio))} />
        ) : null}
        {condolence && card.overline ? (
          <p className={styles.lineZone} style={box(wide(card.overline))}>
            <FitLine className={styles.overline} style={{ color: dress.ink.condolenceOverline }} max={type.overline.max} min={type.overline.min}>
              {LABELS.condolenceOverline}
            </FitLine>
          </p>
        ) : null}
        {content?.text ? <PreviewBody rect={card.body} text={content.text} color={condolence ? dress.ink.condolence : dress.ink.story} size={type.body} minSize={dress.collection === "epure" ? type.body * CONTRIBUTIONS_EPURE_BODY_MIN_SCALE : undefined} lineHeight={dress.lineHeight[card.format]} /> : null}
        {rule !== null ? <span className={base.signatureRule} style={{ left: u(w * rule.x[0]), width: u(w * (rule.x[1] - rule.x[0])), top: u(h * rule.y), background: dress.ink.storyRule }} aria-hidden="true" /> : null}
        {content ? (
          <p className={styles.lineZone} style={box(wide(card.signature))}>
            <FitLine className={`${styles.signature} ${condolence ? styles.signatureGold : ""}`} style={{ color: condolence ? dress.ink.condolenceSignature : dress.ink.storySignature }} max={type.signature.max} min={type.signature.min}>
              {content.author}
            </FitLine>
          </p>
        ) : null}
        {glyphRect ? <ExpandGlyph rect={glyphRect} dark={!condolence} color={dress.glyph?.color(card.format)} /> : null}
      </article>
      {content ? <CardButton label={condolence ? LABELS.openCondolence(content.author) : LABELS.openStory(content.author)} onOpen={onOpen} /> : null}
    </div>
  );
}

export function PreviewPolaroid({
  placement,
  content,
  onOpen,
  type = P1_PREVIEW_TYPE,
  lazy = false,
}: {
  placement: ContributionScenePlacement;
  content: ContributionContent | undefined;
  onOpen: (trigger: HTMLElement) => void;
  type?: ContributionPreviewType;
  /** Album : la photographie se charge à l'approche de l'écran, décodée hors du fil principal. */
  lazy?: boolean;
}) {
  const LABELS = useContributionsLabels();
  const dress = useContributionsDress();
  const recoverPhoto = useContributionsPhotoRecovery();
  if (placement.layout.kind !== "polaroid") return null;
  const l = placement.layout.polaroid;
  const photo = content?.photo;
  const glyph = Math.min(l.outer.width, l.outer.height) * 0.09;
  const g = dress.glyph?.polaroid;
  const glyphRect: Rect | null = dress.glyph
    ? g
      ? { x: g[0] * l.outer.width, y: g[1] * l.outer.height, width: (g[2] - g[0]) * l.outer.width, height: (g[3] - g[1]) * l.outer.height }
      : null
    : { x: l.window.x + l.window.width - glyph * 1.35, y: l.window.y + glyph * 0.35, width: glyph, height: glyph };
  return (
    <div className={base.cardShadow} style={placedBox(placement, l.outer)}>
      <figure className={base.polaroid} style={{ backgroundImage: `url(${dress.paper.polaroid})` }} data-card-paper="">
        <div className={base.polaroidWindow} style={box(l.window)}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- photo de démonstration, cadre calculé par le moteur A13
            <img className={base.polaroidPhoto} src={photo.src} alt="" style={box(l.photo)} onError={() => recoverPhoto(placement.itemId)} {...(lazy ? { loading: "lazy" as const, decoding: "async" as const } : {})} />
          ) : null}
        </div>
        {dress.tape ? <span className={base.tape} aria-hidden="true" /> : null}
        {content ? (
          // Aperçu : UNE ligne (la légende, sinon l'auteur) ; légende et auteur
          // sont entiers dans la lecture agrandie.
          <figcaption className={styles.captionZone} style={box({ x: l.band.x + l.margin, y: l.band.y + l.band.height * 0.03, width: l.band.width - 2 * l.margin, height: l.band.height * 0.94 })}>
            <FitLine className={styles.caption} style={{ color: dress.ink.polaroidCaption }} max={type.caption.max} min={type.caption.min}>
              {content.caption ?? content.author}
            </FitLine>
          </figcaption>
        ) : null}
        {glyphRect ? <ExpandGlyph rect={glyphRect} dark={false} color={dress.glyph?.color("polaroid")} /> : null}
      </figure>
      {content ? <CardButton label={`${LABELS.openPhoto(content.author)}${content.caption ? ` : ${content.caption}` : ""}`} onOpen={onOpen} /> : null}
    </div>
  );
}

/**
 * Lecture agrandie : fenêtre modale native (`showModal` : fond inerte, Échap,
 * piège de focus), rendue hors de la pile des cartes mémorielles. Habillage
 * de la carte d'origine, texte à taille confortable, contenu complet.
 */
/** Variables héritées de la scène, recopiées sur la fenêtre de lecture (rendue hors de l'arbre). */
const INHERITED_VARS = ["--font-heritage-ceremony-serif", "--font-heritage-contributions-signature", "--font-heritage-hero-script", "--gold"] as const;

/**
 * A15 — une photographie s'ouvre dans la visionneuse commune (option A :
 * la photo seule, en grand, sans cadre) ; condoléances et récits gardent
 * leur lecture agrandie, inchangée.
 */
export function ReadingSheet({ opened, onClose }: { opened: Opened; onClose: () => void }) {
  const photo = opened.placement.layout.kind === "polaroid" ? opened.content?.photo : null;
  if (photo) return <PhotoReading opened={opened} photo={photo} onClose={onClose} />;
  return <CardReadingSheet opened={opened} onClose={onClose} />;
}

function PhotoReading({ opened, photo, onClose }: { opened: Opened; photo: NonNullable<ContributionContent["photo"]>; onClose: () => void }) {
  const recoverPhoto = useContributionsPhotoRecovery();
  return (
    <ContributionPhotoViewer
      photo={photo}
      author={opened.content.author}
      caption={opened.content.caption}
      trigger={opened.trigger}
      onClose={onClose}
      onPhotoError={() => recoverPhoto(opened.placement.itemId)}
    />
  );
}

function CardReadingSheet({ opened, onClose }: { opened: Opened; onClose: () => void }) {
  const LABELS = useContributionsLabels();
  const dress = useContributionsDress();
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const trigger = opened.trigger;
  // Montée seulement après un toucher (jamais au rendu serveur) ; fermée en se démontant.
  useEffect(() => {
    const d = ref.current;
    // Le portail sort la fenêtre de l'arbre qui définit les polices (next/font) :
    // elle reprend leurs variables depuis la carte touchée — même typographie que la scène.
    if (d) {
      const cs = getComputedStyle(trigger);
      for (const v of INHERITED_VARS) {
        const value = cs.getPropertyValue(v);
        if (value) d.style.setProperty(v, value);
      }
    }
    if (d && !d.open) d.showModal?.();
    closeRef.current?.focus({ preventScroll: true });
  }, [trigger]);
  const p = opened.placement;
  const c = opened.content;
  let sheet: ReactNode = null;
  if (p && c) {
    const kind = p.kind;
    const heading = kind === "condolence" ? LABELS.condolenceOf(c.author) : kind === "story" ? LABELS.storyOf(c.author) : LABELS.photoBy(c.author);
    if (p.layout.kind === "card") {
      const condolence = p.layout.card.format === "condolence";
      const paper = dress.paper[p.layout.card.format];
      const sprig = dress.sprig[p.layout.card.format];
      sheet = (
        <article
          className={`${styles.sheet} ${condolence ? styles.sheetCondolence : styles.sheetStory}`}
          style={{ backgroundImage: `url(${paper})`, ...(condolence || !dress.deckle ? {} : { clipPath: deckledEdge(`${p.itemId}-lecture`, 440, 560) }) }}
          aria-labelledby={titleId}
        >
          {condolence ? <CondolenceFrame dress={dress} /> : null}
          <h3 id={titleId} className={condolence ? styles.sheetOverline : styles.visuallyHidden}>
            {condolence ? LABELS.condolenceOverline : heading}
          </h3>
          {condolence ? <span className={styles.visuallyHidden}>{heading}</span> : null}
          <div className={styles.sheetText}>
            <p>{c.text}</p>
          </div>
          <span className={styles.sheetRule} aria-hidden="true" />
          <p className={`${styles.sheetSignature} ${condolence ? styles.signatureGold : ""}`}>{c.author}</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- ornement statique */}
          <img className={styles.sheetSprig} src={sprig.src} alt="" />
        </article>
      );
    }
  }
  return createPortal(
    <dialog
      ref={ref}
      className={styles.reading}
      aria-labelledby={titleId}
      data-theme-variant={dress.collection === "epure" ? "epure" : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // Toucher le fond (hors de la carte agrandie) ferme la lecture.
        if (e.target === e.currentTarget) onClose();
      }}
      data-contribution-reading={p.kind}
    >
      {sheet}
      <button ref={closeRef} type="button" className={styles.close} onClick={onClose} data-reading-close="">
        <span aria-hidden="true">×</span>
        <span>{LABELS.close}</span>
      </button>
    </dialog>,
    document.body,
  );
}

function CondolenceFrame({ dress }: { dress: ContributionsDress }) {
  const c = dress.ink.condolenceFrame;
  const f = dress.condolenceFrame;
  if (f) return <EpureCondolenceFrame color={c} frame={f} className={base.frameSvg} />;
  const corner = (x: number, y: number, sx: number, sy: number) => `M${x + sx * 4.2} ${y}h${-sx * 4.2}v${sy * 6.5}`;
  return (
    <svg className={base.frameSvg} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <rect x="2.4" y="3.9" width="95.2" height="92.2" fill="none" stroke={c} strokeWidth="1.1" vectorEffect="non-scaling-stroke" />
      <rect x="3.5" y="5.7" width="93" height="88.6" fill="none" stroke={c} strokeWidth="0.6" vectorEffect="non-scaling-stroke" opacity="0.85" />
      <path d={[corner(5, 8.5, 1, 1), corner(95, 8.5, -1, 1), corner(5, 91.5, 1, -1), corner(95, 91.5, -1, -1)].join(" ")} fill="none" stroke={c} strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function HeartIcon({ rect, color }: { rect: Rect; color: string }) {
  const side = Math.min(rect.width, rect.height) * 0.7;
  return (
    <svg className={base.cardOrnament} viewBox="0 0 24 22" aria-hidden="true" style={box({ x: rect.x + (rect.width - side) / 2, y: rect.y + (rect.height - side) / 2, width: side, height: side })}>
      <path d="M12 20.3 3.6 12.2A5.2 5.2 0 0 1 11 4.9l1 1 1-1a5.2 5.2 0 0 1 7.4 7.3Z" fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * 13-L5 — cadre de la carte « Pour la famille » Épure : double filet aux
 * fractions du Master, retours d'angle sur le Master Desktop seulement.
 */
export function EpureCondolenceFrame({ color, frame, className }: { color: string; frame: NonNullable<ContributionsDress["condolenceFrame"]>; className: string }) {
  const [o, i] = [frame.outer, frame.inner].map(([x0, y0, x1, y1]) => ({ x: x0 * 100, y: y0 * 100, w: (x1 - x0) * 100, h: (y1 - y0) * 100 }));
  const corner = (x: number, y: number, sx: number, sy: number) => `M${x + sx * 6} ${y}h${-sx * 6}v${sy * 6.8}`;
  return (
    <svg className={className} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" data-epure-frame="">
      <rect x={o.x} y={o.y} width={o.w} height={o.h} fill="none" stroke={color} strokeWidth="1.3" vectorEffect="non-scaling-stroke" />
      <rect x={i.x} y={i.y} width={i.w} height={i.h} fill="none" stroke={color} strokeWidth="0.9" vectorEffect="non-scaling-stroke" />
      {frame.cornerReturns ? (
        <path d={[corner(7.5, 10, 1, 1), corner(92.5, 10, -1, 1), corner(7.5, 90, 1, -1), corner(92.5, 90, -1, -1)].join(" ")} fill="none" stroke={color} strokeWidth="0.9" vectorEffect="non-scaling-stroke" />
      ) : null}
    </svg>
  );
}
