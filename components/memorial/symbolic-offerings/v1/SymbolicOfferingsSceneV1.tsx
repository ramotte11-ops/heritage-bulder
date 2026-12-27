"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import {
  OFFERINGS_V1_INK,
  OFFERINGS_V1_TOKENS,
  type ImageBase,
  type ImageSources,
  type OfferingKind,
  type OfferingsV1Box,
  type OfferingsEngineComposition,
  type OfferingsV1Composition,
  type OfferingsV1Divider,
  type OfferingsV1Glow,
  type OfferingsV1Lines,
  type OfferingsV1Plate,
  type OfferingsV1Shadow,
  type OfferingsV1Text,
} from "@/config/symbolic-offerings-v1-tokens";
import {
  OFFERINGS_EPURE_INK,
  OFFERINGS_EPURE_ORNAMENT_INK,
  OFFERINGS_EPURE_SUBTITLE,
  OFFERINGS_EPURE_TOKENS,
} from "@/config/symbolic-offerings-epure-tokens";
import type { OfferingsCulturalComposition } from "@/config/symbolic-offerings-compositions/types";
import { SkinScope } from "@/components/memorial/SkinScope";
import { avisNameSerif, ebGaramond, ebGaramondItalic, epureMediumItalic, laBelleAurore, offeringsMediumSerif } from "@/components/builder/fonts";
import {
  MOTION_END,
  VEIL,
  gestureSteps,
  returnSteps,
  statusSteps,
  stepsEnd,
  transitionSteps,
  type AnimationStep,
} from "./choreography";
import { OFFERINGS_V1_TEXTS, type OfferingsV1Texts } from "./texts";
import styles from "./SymbolicOfferingsSceneV1.module.css";

/**
 * Offrandes symboliques V1 — pilote (M1 statique, M2 animé). Branché sur
 * le registre des rubriques en M3 par `SymbolicOfferingsV1Section`, qui ne
 * le dessine que dans la Preview du Builder ; hors parcours client.
 *
 * Trois états :
 *  - « cartes » : décor de sélection validé et trois cartes-boutons. Les
 *    textes posés sur ce décor sont validés (F1 : partie artistique des
 *    cartes close, 4 variantes) ;
 *  - « scène » : après le choix, transition A (fondu enchaîné voilé) vers le
 *    fond de recueillement, une seule offrande et son animation (bougie :
 *    allumage depuis la mèche ; lys : dépôt ; cœur : apparition douce).
 *    La confirmation validée n'apparaît qu'après la réponse favorable de
 *    `transmit` ET la fin du mouvement ; en cas d'échec, l'offrande reste,
 *    sans confirmation, avec « Réessayer ». La scène reste affichée jusqu'à
 *    l'action du visiteur ;
 *  - « retour » : « Poursuivre la visite » ramène aux trois cartes quand
 *    `continueAction` vaut `"returnToCards"` (pilote, future Preview du
 *    Builder : essais libres, rien n'est enregistré).
 *
 * `transmit` est fourni par l'hôte. Ce composant n'écrit jamais rien : le
 * pilote passe une réponse simulée.
 *
 * Réduction des animations (préférence du système, ou `reducedMotion`) :
 * l'état final s'affiche directement, sans fondu ni mouvement.
 *
 * Mobile et Desktop : deux compositions, une seule affichée selon la
 * largeur RÉELLE du conteneur (requête de conteneur à 1024 px) ; l'autre
 * est en `display: none`, ses images différées ne sont pas téléchargées.
 * Géométrie en px de canevas (`--px`), textes posés par leur ligne de base
 * avec un plancher de lecture. Textes FR / EN / ES : `./texts.ts` (mêmes
 * géométrie et lignes de base dans les trois langues).
 */


export type OfferingsV1State =
  | { phase: "cards" }
  | { phase: "scene"; offering: OfferingKind; status: "pending" | "confirmed" | "failed" }
  | { phase: "returning"; offering: OfferingKind };

export interface SymbolicOfferingsV1Props {
  skinVariant: SkinVariant;
  /** Langue des textes (`./texts.ts`) ; la géométrie ne change pas. */
  language?: Language;
  /** `"page"` → titre `<h1>` ; `"section"` → `<h2>`. */
  headingLevel?: "page" | "section";
  /** Scène affichée d'emblée, déjà confirmée et immobile (contrôle des
   * maquettes). Sans valeur : l'état « cartes ». */
  initialOffering?: OfferingKind | null;
  /** Transmission du geste par l'hôte ; `true` = enregistré. Sans valeur :
   * aperçu, confirmation simulée immédiate (aucune écriture). */
  transmit?: (offering: OfferingKind) => Promise<boolean>;
  /** « Poursuivre la visite » : retour aux cartes, action de l'hôte, ou
   * rien (bouton inerte, contrôle statique). */
  continueAction?: "returnToCards" | ((offering: OfferingKind) => void) | null;
  /** Lot 2 — signature facultative du geste DÉJÀ enregistré, envoyée par
   * « Poursuivre la visite » (ou Entrée) quand le champ n'est pas vide ;
   * `true` = rattachée. Sans valeur (Preview du Builder, contrôle statique) :
   * le champ se remplit librement, rien n'est envoyé. Un échec n'annule
   * jamais le geste : la scène l'indique et un second « Poursuivre » continue. */
  sign?: (offering: OfferingKind, signature: string) => Promise<boolean>;
  /** Force la réduction des animations (sinon : préférence du système). */
  reducedMotion?: boolean;
  /** Facteur de durée (pilote : 4 = ralenti à 25 %). */
  timeScale?: number;
  onStateChange?: (state: OfferingsV1State) => void;
  /** 13-L5-B — habit de la collection Épure : MÊME moteur (états,
   * chorégraphie, transmission, signature, focus), composition et encre
   * Épure (`config/symbolic-offerings-epure-tokens.ts`). Sans valeur :
   * l'Intemporel de `skinVariant`, inchangé. */
  dress?: "epure";
  /** 13-B.10 — la composition d'un univers culturel : MÊME moteur ; elle
   * apporte ses cartes, ses objets, ses encres et sa collection. */
  composition?: OfferingsCulturalComposition;
}

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void) {
  const mq = window.matchMedia?.(REDUCED_QUERY);
  mq?.addEventListener("change", onChange);
  return () => mq?.removeEventListener("change", onChange);
}

function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia?.(REDUCED_QUERY).matches ?? false,
    () => false,
  );
}

type AnimRequest = { type: "enter"; offering: OfferingKind } | { type: "status" } | { type: "return" };

/** Lot 2 — état de la signature du geste affiché. */
export type SignatureStatus = "idle" | "sending" | "signed" | "failed";

/** Longueur maximale d'une signature (décision PO), en caractères. */
export const SIGNATURE_MAX_LENGTH = 40;

export function SymbolicOfferingsV1({
  skinVariant,
  language = "fr",
  headingLevel = "section",
  initialOffering = null,
  transmit,
  continueAction = "returnToCards",
  sign,
  reducedMotion,
  timeScale = 1,
  onStateChange,
  dress: requestedDress,
  composition,
}: SymbolicOfferingsV1Props) {
  const dress = composition === undefined ? requestedDress : composition.collection === "epure" ? "epure" : undefined;
  const epure = dress === "epure";
  const tokens: Readonly<Record<"mobile" | "desktop", OfferingsEngineComposition>> =
    composition ?? (epure ? OFFERINGS_EPURE_TOKENS : OFFERINGS_V1_TOKENS[skinVariant]);
  const ink = composition?.ink ?? (epure ? OFFERINGS_EPURE_INK : OFFERINGS_V1_INK[skinVariant]);
  // Épure : papier pétrole sombre, voile de la transition A assombrissant.
  const veilVariant: SkinVariant = epure ? "dark" : skinVariant;
  const text = useMemo<OfferingsV1Texts>(
    () => (epure ? { ...OFFERINGS_V1_TEXTS[language], subtitle: OFFERINGS_EPURE_SUBTITLE } : OFFERINGS_V1_TEXTS[language]),
    [epure, language],
  );
  const systemReduced = useSystemReducedMotion();
  const reduced = reducedMotion ?? systemReduced;

  const [state, setState] = useState<OfferingsV1State>(
    initialOffering !== null ? { phase: "scene", offering: initialOffering, status: "confirmed" } : { phase: "cards" },
  );
  const [announcement, setAnnouncement] = useState("");
  const [signature, setSignature] = useState("");
  const [signStatus, setSignStatus] = useState<SignatureStatus>("idle");
  const [warm, setWarm] = useState<ReadonlySet<OfferingKind>>(() => new Set());
  // 13-B.10 : les objets d'une composition culturelle diffèrent d'un format à
  // l'autre ; seul le format affiché télécharge les siens. `null` : non mesuré.
  const [shownLayout, setShownLayout] = useState<string | null>(null);
  const cultural = composition !== undefined;
  const warmUp = useCallback(
    (offering: OfferingKind) => {
      if (cultural) {
        const layouts = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-layout]") ?? [])];
        setShownLayout(layouts.find((n) => n.getClientRects().length > 0)?.dataset.layout ?? null);
      }
      setWarm((w) => (w.has(offering) ? w : new Set([...w, offering])));
    },
    [cultural],
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const runRef = useRef(0);
  const animRequest = useRef<AnimRequest | null>(null);
  const focusRequest = useRef<string | null>(null);
  const animations = useRef<Animation[]>([]);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    onStateChange?.(state);
  }, [state, onStateChange]);

  const clearPending = useCallback(() => {
    animations.current.forEach((a) => a.cancel());
    animations.current = [];
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }, []);
  useEffect(() => clearPending, [clearPending]);

  const wait = useCallback(
    (ms: number) => new Promise<void>((resolve) => timers.current.push(window.setTimeout(resolve, ms))),
    [],
  );

  // Joue les étapes demandées par le dernier changement d'état, avant
  // l'affichage (aucune image de l'état final ne précède l'animation).
  useLayoutEffect(() => {
    const root = rootRef.current;
    const request = animRequest.current;
    animRequest.current = null;
    if (root !== null && request !== null) {
      const steps: AnimationStep[] =
        request.type === "enter"
          ? [...transitionSteps(veilVariant), ...gestureSteps(request.offering)]
          : request.type === "status"
            ? statusSteps()
            : returnSteps();
      for (const step of steps) {
        for (const node of root.querySelectorAll<HTMLElement>(`[data-a~="${step.target}"]`)) {
          // Sans API Web Animations, l'état final statique s'affiche tel quel.
          if (typeof node.animate !== "function") continue;
          const section = node.closest<HTMLElement>("[data-canvas-w]");
          const px = section !== null ? section.clientWidth / Number(section.dataset.canvasW) : 1;
          const keyframes = step.keyframes.map((k) =>
            typeof k.transform === "string" ? { ...k, transform: k.transform.split("{px}").join(`${px}px`) } : k,
          );
          animations.current.push(
            node.animate(keyframes, { duration: step.duration * timeScale, delay: step.delay * timeScale, easing: step.easing, fill: "backwards" }),
          );
        }
      }
    }
    const focusTarget = focusRequest.current;
    focusRequest.current = null;
    if (root !== null && focusTarget !== null) {
      const candidates = [...root.querySelectorAll<HTMLElement>(`[data-focus="${focusTarget}"]`)];
      // La composition affichée (l'autre est en `display: none`) ; à défaut
      // de mise en page, la première.
      (candidates.find((n) => n.getClientRects().length > 0) ?? candidates[0])?.focus({ preventScroll: true });
    }
  });

  const settle = useCallback(
    async (run: number, offering: OfferingKind, motion: Promise<void>) => {
      const send = transmit ?? (async () => true);
      let ok = false;
      try {
        [ok] = await Promise.all([send(offering), motion]);
      } catch {
        await motion;
        ok = false;
      }
      if (run !== runRef.current) return;
      if (!reduced) animRequest.current = { type: "status" };
      focusRequest.current = ok ? "confirmation" : "retry";
      setAnnouncement(ok ? text.layouts.mobile.confirmations[offering].join(" ") : text.failure);
      setState({ phase: "scene", offering, status: ok ? "confirmed" : "failed" });
    },
    [transmit, reduced, text],
  );

  const perform = useCallback(
    (offering: OfferingKind) => {
      if (state.phase !== "cards") return;
      clearPending();
      const run = ++runRef.current;
      if (!reduced) animRequest.current = { type: "enter", offering };
      focusRequest.current = "status";
      setAnnouncement("");
      setSignature("");
      setSignStatus("idle");
      setState({ phase: "scene", offering, status: "pending" });
      void settle(run, offering, reduced ? Promise.resolve() : wait(MOTION_END[offering] * timeScale));
    },
    [state.phase, clearPending, reduced, settle, wait, timeScale],
  );

  const retry = useCallback(() => {
    if (state.phase !== "scene" || state.status !== "failed") return;
    const run = ++runRef.current;
    focusRequest.current = "status";
    setAnnouncement("");
    setState({ phase: "scene", offering: state.offering, status: "pending" });
    void settle(run, state.offering, Promise.resolve());
  }, [state, settle]);

  const onContinue = useCallback(async () => {
    if (state.phase !== "scene" || state.status !== "confirmed" || continueAction === null) return;
    if (signStatus === "sending") return;
    const offering = state.offering;

    // Lot 2 — signature facultative : une seule tentative, après le geste
    // déjà enregistré. Champ vide, aperçu (pas de `sign`), déjà signée ou
    // déjà en échec : on poursuit directement.
    const value = signature.trim();
    if (value !== "" && sign !== undefined && signStatus === "idle") {
      const signRun = runRef.current;
      setSignStatus("sending");
      let signed = false;
      try {
        signed = (await sign(offering, value)) === true;
      } catch {
        signed = false;
      }
      if (signRun !== runRef.current) return;
      if (!signed) {
        setSignStatus("failed");
        setAnnouncement(text.signFailure);
        focusRequest.current = "continue";
        return;
      }
      setSignStatus("signed");
    }

    if (typeof continueAction === "function") {
      continueAction(offering);
      return;
    }
    clearPending();
    const run = ++runRef.current;
    setAnnouncement("");
    const done = () => {
      if (run !== runRef.current) return;
      focusRequest.current = `card-${offering}`;
      setSignature("");
      setSignStatus("idle");
      setState({ phase: "cards" });
    };
    if (reduced) {
      done();
      return;
    }
    animRequest.current = { type: "return" };
    setState({ phase: "returning", offering });
    void wait(stepsEnd(returnSteps()) * timeScale).then(done);
  }, [state, continueAction, clearPending, reduced, wait, timeScale, signStatus, signature, sign, text]);

  return (
    <SkinScope skin={epure ? "epure" : "intemporel"} skinVariant={skinVariant}>
      <div
        ref={rootRef}
        className={`${styles.wrap} ${offeringsMediumSerif.variable} ${ebGaramond.variable} ${ebGaramondItalic.variable} ${laBelleAurore.variable}${
          epure ? ` ${avisNameSerif.variable} ${epureMediumItalic.variable}` : ""
        }`}
        data-variant={skinVariant}
        data-dress={dress}
        data-composition={composition?.id}
        data-phase={state.phase}
        data-status={state.phase === "scene" ? state.status : undefined}
        data-offering={state.phase === "cards" ? undefined : state.offering}
        lang={language}
        style={
          {
            "--ink-title": ink.title,
            "--ink-lockup": ink.lockup,
            "--ink-body": ink.body,
            "--ink-script": ink.script,
            "--button-line": ink.buttonLine,
            "--button-label": ink.buttonLabel,
            "--field-fill": ink.fieldFill,
            "--field-line": ink.fieldLine,
            "--field-hint": ink.fieldHint,
            "--field-focus-fill": ink.fieldFocusFill,
            "--field-focus-line": ink.fieldFocusLine,
            "--veil": composition?.veil ?? VEIL[veilVariant].color,
            ...(epure && {
              "--ornament-lockup": composition?.ink.script ?? OFFERINGS_EPURE_ORNAMENT_INK.lockupRule,
              "--ornament-ivory": OFFERINGS_EPURE_ORNAMENT_INK.ivoryRule,
              "--ornament-footer": composition?.ink.body ?? OFFERINGS_EPURE_ORNAMENT_INK.footer,
            }),
          } as CSSProperties
        }
      >
        {(["mobile", "desktop"] as const).map((layout) => (
          <Composition
            key={layout}
            layout={layout}
            composition={tokens[layout]}
            text={text}
            state={state}
            headingLevel={headingLevel}
            interactive={continueAction !== null}
            onPerform={perform}
            onRetry={retry}
            onContinue={() => void onContinue()}
            signature={signature}
            signStatus={signStatus}
            onSignatureChange={setSignature}
            warm={warm}
            onWarm={warmUp}
            eager={shownLayout === null || shownLayout === layout}
            reduced={reduced}
          />
        ))}
        <p className={styles.srOnly} aria-live="polite">
          {announcement}
        </p>
      </div>
    </SkinScope>
  );
}

/** M1 — la scène finale d'un geste, immobile (contrôle des maquettes). */
export function SymbolicOfferingsSceneV1({
  offering,
  skinVariant,
  language = "fr",
  headingLevel = "section",
}: {
  offering: OfferingKind;
  skinVariant: SkinVariant;
  language?: Language;
  headingLevel?: "page" | "section";
}) {
  return (
    <SymbolicOfferingsV1
      skinVariant={skinVariant}
      language={language}
      headingLevel={headingLevel}
      initialOffering={offering}
      continueAction={null}
    />
  );
}

function boxVars(box: OfferingsV1Box): CSSProperties {
  return { "--l": box.left, "--t": box.top, "--w": box.width, "--h": box.height } as CSSProperties;
}

function textVars(prefix: string, text: OfferingsV1Text): Record<string, number> {
  return {
    [`--${prefix}-size`]: text.size,
    [`--${prefix}-base`]: text.baseline,
    ...(text.trackingEm !== undefined && { [`--${prefix}-track`]: text.trackingEm }),
  };
}

function linesVars(b: OfferingsV1Lines, x: number, floor: number, maxWidth: number): CSSProperties {
  return { "--x": x, "--size": b.size, "--base": b.baseline, "--step": b.step, "--floor": `${floor}px`, "--maxw": maxWidth } as CSSProperties;
}

function maskVars(base: ImageBase): CSSProperties {
  // 13-B.10 : un WebP seul (objet extrait d'une maquette) sert les deux masques.
  const [avif, webp] = base.endsWith(".webp") ? [base, base] : [`${base}.avif`, `${base}.webp`];
  return { "--mask-avif": `url("${avif}")`, "--mask-webp": `url("${webp}")` } as CSSProperties;
}

/** Classe de masque d'un objet. */
function maskClass(base: ImageBase): string {
  return base.endsWith(".webp") ? `${styles.masked} ${styles.maskedWebp}` : styles.masked;
}

/** Ombre portée : silhouette de l'objet, décalée et floutée (σ en px de canevas). */
function Shadow({ base, box, shadow, target }: { base: ImageBase; box: OfferingsV1Box; shadow: OfferingsV1Shadow; target: string }) {
  return (
    <div
      className={`${styles.box} ${styles.blur}`}
      data-a={target}
      style={{ ...boxVars({ ...box, left: box.left + shadow.dx, top: box.top + shadow.dy }), "--sigma": shadow.sigma } as CSSProperties}
    >
      <div className={`${styles.fill} ${maskClass(base)}`} style={{ ...maskVars(base), background: shadow.color }} />
    </div>
  );
}

/** Lueur radiale, décroissance (1 − d)^1,6 jusqu'au bord de l'ellipse. */
function glowStyle(g: OfferingsV1Glow): CSSProperties {
  const stops = Array.from({ length: 11 }, (_, i) => {
    const d = i / 10;
    const alpha = g.peak * Math.pow(1 - d, 1.6);
    return `rgb(${g.rgb.join(" ")} / ${alpha.toFixed(4)}) ${(d * 100).toFixed(0)}%`;
  });
  return {
    ...boxVars({ left: g.cx - g.rx, top: g.cy - g.ry, width: 2 * g.rx, height: 2 * g.ry }),
    backgroundImage: `radial-gradient(closest-side, ${stops.join(", ")})`,
  };
}

/** AVIF 4:4:4 principal, WebP sans perte en repli ; décoratif (alt vide). */
function Picture({
  base,
  className,
  style,
  target,
  eager,
  syncDecode,
}: {
  base: ImageBase | ImageSources;
  className: string;
  style?: CSSProperties;
  target?: string;
  eager?: boolean;
  /** Réduction des animations : l'image paraît avec le reste de l'état final. */
  syncDecode?: boolean;
}) {
  // Base sans extension : `.avif` + `.webp` ; chemin `.webp` : WebP seul ;
  // paire explicite : deux noms distincts (fonds Épure).
  const avif = typeof base !== "string" ? base.avif : base.endsWith(".webp") ? null : `${base}.avif`;
  const webp = typeof base !== "string" ? base.webp : base.endsWith(".webp") ? base : `${base}.webp`;
  return (
    <picture>
      {avif !== null && <source type="image/avif" srcSet={avif} />}
      <img
        src={webp}
        alt=""
        className={className}
        style={style}
        data-a={target}
        loading={eager ? "eager" : "lazy"}
        decoding={syncDecode ? "sync" : "async"}
        draggable={false}
      />
    </picture>
  );
}

/** Préchargement d'une offrande (survol, focus, appui sur sa carte) : la même
 * `<picture>` que la scène, cachée, pour que le navigateur télécharge le
 * format qu'il affichera (AVIF ou WebP). */
function Warm({ composition, offering }: { composition: OfferingsEngineComposition; offering: OfferingKind }) {
  const scene = composition.scenes[offering];
  if (scene === undefined) return null;
  return (
    <div hidden data-warm={offering}>
      <Picture base={scene.object} className={styles.box} eager />
      {scene.flame !== undefined && <Picture base={scene.flame.image} className={styles.box} eager />}
      {scene.rays !== undefined && <Picture base={scene.rays.image} className={styles.box} eager />}
      {scene.deposit !== undefined && <Picture base={scene.deposit.image} className={styles.box} eager />}
    </div>
  );
}

/** Filet horizontal fixe, en px de canevas (centré sur `y`). */
function OrnamentRule({ x1, x2, y, stroke }: { x1: number; x2: number; y: number; stroke: number }) {
  return <span className={`${styles.box} ${styles.ornRule}`} aria-hidden="true" style={boxVars({ left: x1, top: y - stroke / 2, width: x2 - x1, height: stroke })} />;
}

/** 13-B.10 — ornement d'une composition culturelle : filets, motif, losange. */
function Divider({ divider: d }: { divider: OfferingsV1Divider }) {
  return (
    <span className={styles.ornament} aria-hidden="true" data-ornament="divider" style={{ "--ornament-ivory": d.color } as CSSProperties}>
      {d.rules.map(([x1, x2]) => (
        <OrnamentRule key={x1} x1={x1} x2={x2} y={d.y} stroke={1.5} />
      ))}
      {d.motif !== undefined && <Picture base={d.motif.image} className={styles.box} style={boxVars(d.motif.box)} />}
      {d.gem !== undefined && <span className={`${styles.box} ${styles.ornGem}`} style={boxVars({ left: d.gem - 3.5, top: d.y - 3.5, width: 7, height: 7 })} />}
    </span>
  );
}

/** La plaque d'une carte ou d'une scène : unie, ou au cadre de métal. */
function Plate({ box, plate, marker }: { box: OfferingsV1Box; plate: Omit<OfferingsV1Plate, "box">; marker: Record<string, string> }) {
  const f = plate.frame;
  if (f === undefined) {
    return (
      <span
        className={`${styles.box} ${styles.face}`}
        aria-hidden="true"
        {...marker}
        style={{ ...boxVars(box), "--face-fill": plate.fill, "--face-r": plate.radius } as CSSProperties}
      />
    );
  }
  return (
    <span
      className={`${styles.box} ${styles.frame}`}
      aria-hidden="true"
      {...marker}
      style={
        {
          ...boxVars({ left: box.left - f.outset[0], top: box.top - f.outset[1], width: box.width + 2 * f.outset[0], height: box.height + 2 * f.outset[1] }),
          "--frame": `url("${f.image}")`,
          "--frame-slice": f.slice,
        } as CSSProperties
      }
    />
  );
}

/** Épure — séparateur sous le titre : filet, rameau, filet. */
function Separator({ ornament: o }: { ornament: NonNullable<OfferingsV1Composition["ornaments"]>["separator"] }) {
  const b = o.sprig.box;
  return (
    <span className={styles.ornament} aria-hidden="true" data-ornament="separator">
      <OrnamentRule x1={b.left - o.gap - o.ruleLength} x2={b.left - o.gap} y={o.y} stroke={o.stroke} />
      <Picture base={o.sprig.image} className={styles.box} style={boxVars(b)} eager />
      <OrnamentRule x1={b.left + b.width + o.gap} x2={b.left + b.width + o.gap + o.ruleLength} y={o.y} stroke={o.stroke} />
    </span>
  );
}

/** Épure — ornement du pied (état « cartes ») : filet, cœur, filet. */
function FooterOrnament({ ornament: o }: { ornament: NonNullable<OfferingsV1Composition["ornaments"]>["footer"] }) {
  const b = o.heart.box;
  return (
    <span className={styles.ornament} aria-hidden="true" data-ornament="footer">
      <OrnamentRule x1={b.left - o.gap - o.ruleLength} x2={b.left - o.gap} y={o.y} stroke={o.stroke} />
      <Picture base={o.heart.image} className={styles.box} style={boxVars(b)} />
      <OrnamentRule x1={b.left + b.width + o.gap} x2={b.left + b.width + o.gap + o.ruleLength} y={o.y} stroke={o.stroke} />
    </span>
  );
}

function Composition({
  layout,
  composition: C,
  text,
  state,
  headingLevel,
  interactive,
  onPerform,
  onRetry,
  onContinue,
  signature,
  signStatus,
  onSignatureChange,
  warm,
  eager,
  onWarm,
  reduced,
}: {
  layout: "mobile" | "desktop";
  composition: OfferingsEngineComposition;
  text: OfferingsV1Texts;
  state: OfferingsV1State;
  headingLevel: "page" | "section";
  interactive: boolean;
  onPerform: (offering: OfferingKind) => void;
  onRetry: () => void;
  onContinue: () => void;
  signature: string;
  signStatus: SignatureStatus;
  onSignatureChange: (value: string) => void;
  warm: ReadonlySet<OfferingKind>;
  /** Ce format est affiché : ses objets se téléchargent sans attendre. */
  eager: boolean;
  onWarm: (offering: OfferingKind) => void;
  reduced: boolean;
}) {
  const TitleTag = headingLevel === "page" ? "h1" : "h2";
  const offering = state.phase === "cards" ? null : state.offering;
  const placed = (offering !== null ? C.scenes[offering] : null) ?? null;
  const cult = C.cultural;
  // Lot 2 — l'objet et tout ce qui l'accompagne descendent ou montent
  // ensemble (`lift`), à taille inchangée ; flamme calée sur la mèche et
  // lueur de la cire sont relatives à leur boîte, donc inchangées.
  const scene =
    placed === null
      ? null
      : {
          ...placed,
          box: { ...placed.box, top: placed.box.top + placed.lift },
          ...(placed.flame !== undefined && { flame: { ...placed.flame, box: { ...placed.flame.box, top: placed.flame.box.top + placed.lift } } }),
          ...(placed.halo !== undefined && { halo: { ...placed.halo, cy: placed.halo.cy + placed.lift } }),
        };
  const L = C.confirmationLayout;
  const fieldId = `${useId()}-signature`;
  const signLocked = signStatus === "sending" || signStatus === "signed";
  const inCards = state.phase === "cards";
  const status = state.phase === "scene" ? state.status : null;
  const sel = C.selection;
  const orn = C.ornaments;
  const lines = text.layouts[layout];
  const single = (flag: boolean | undefined, block: readonly string[]) => (flag === true ? [block.join(" ")] : block);
  const confirmation = offering !== null ? single(L.phraseSingleLine, lines.confirmations[offering]) : [];
  const vars = {
    "--canvas-w": C.canvas.width,
    "--canvas-h": C.canvas.height,
    "--axis": C.axis,
    ...textVars("her", C.header.heritage),
    ...textVars("sub", C.header.subtitle),
    ...textVars("title", C.header.title),
    ...textVars("script", C.header.script),
    ...(cult?.lockupLeft !== undefined && { "--lockup-left": cult.lockupLeft }),
    ...(orn !== undefined && {
      "--rule-dy": orn.subtitleRules.y - C.header.subtitle.baseline,
      "--rule-len": orn.subtitleRules.length,
      "--rule-gap": orn.subtitleRules.gap,
      "--rule-sw": orn.subtitleRules.stroke,
    }),
    ...(scene !== null && {
      "--conf-size": scene.confirmation.size,
      "--conf-base": L.phraseBaseline,
      "--conf-lh": scene.confirmation.lineHeight,
      "--conf-max": L.phraseMaxWidth ?? scene.confirmation.textMaxWidth,
      "--button-max": L.buttonMaxWidth ?? scene.buttonMaxWidth,
      "--invite-base": L.inviteBaseline,
      "--invite-size": L.inviteSize,
      "--actions-top": L.actionsTop,
      "--button-top": L.buttonTop ?? L.actionsTop,
      "--field-w": `${L.fieldWidth}px`,
      "--field-h": `${L.fieldHeight}px`,
      "--actions-max": L.actionsMaxWidth,
      "--invite-max": C.canvas.width * 0.62,
    }),
  } as CSSProperties;

  return (
    <section
      className={styles.scene}
      data-layout={layout}
      data-testid={`offerings-v1-${layout}`}
      data-canvas-w={C.canvas.width}
      style={vars}
    >
      <Picture base={sel.decor} className={styles.fond} />
      <Picture base={C.fond} className={styles.fond} target="fond" style={{ opacity: state.phase === "scene" ? 1 : 0 }} syncDecode={reduced} />

      {scene !== null && offering !== null && (
        <div className={styles.offering} aria-hidden="true" data-a="offering" style={{ opacity: state.phase === "returning" ? 0 : 1 }}>
          {/* Épure : la carte choisie, agrandie ; le Line Art reste sur son ivoire. */}
          {scene.plate !== undefined && (
            <Plate box={scene.plate.box} plate={scene.plate} marker={{ "data-plate": "" }} />
          )}
          {scene.disc !== undefined && (
            <span
              className={`${styles.box} ${styles.disc}`}
              style={boxVars({ left: scene.disc.cx - scene.disc.r, top: scene.disc.cy - scene.disc.r, width: 2 * scene.disc.r, height: 2 * scene.disc.r })}
            />
          )}
          {scene.shadows !== undefined && (
            <>
              <Shadow base={scene.object} box={scene.box} shadow={scene.shadows[0]} target="shadowLarge" />
              <Shadow base={scene.object} box={scene.box} shadow={scene.shadows[1]} target="shadowContact" />
            </>
          )}
          <Picture base={scene.object} className={styles.box} style={boxVars(scene.box)} target="object" eager={eager} syncDecode={reduced} />
          {/* 13-B.10 — ce que le visiteur dépose dans le récipient (la graine). */}
          {scene.deposit !== undefined && (
            <Picture base={scene.deposit.image} className={styles.box} style={boxVars(scene.deposit.box)} target="deposit" eager={eager} syncDecode={reduced} />
          )}
          {scene.wax !== undefined && (
            <div className={`${styles.box} ${styles.wax} ${maskClass(scene.object)}`} style={{ ...boxVars(scene.box), ...maskVars(scene.object) }} data-a="wax">
              <span className={`${styles.box} ${styles.glow}`} style={glowStyle(scene.wax)} />
            </div>
          )}
          {scene.halo !== undefined && <span className={`${styles.box} ${styles.glow}`} style={glowStyle(scene.halo)} data-a="halo" />}
          {/* Épure : les rayons dessinés jouent le rôle du halo (même cible). */}
          {scene.rays !== undefined && (
            <Picture base={scene.rays.image} className={styles.box} style={boxVars(scene.rays.box)} target="halo" eager={eager} syncDecode={reduced} />
          )}
          {scene.flame !== undefined && (
            <Picture
              base={scene.flame.image}
              className={styles.box}
              target="flame"
              eager={eager}
              syncDecode={reduced}
              style={{
                ...boxVars(scene.flame.box),
                transformOrigin: `calc(var(--px) * ${scene.flame.wick[0] - scene.flame.box.left}) calc(var(--px) * ${scene.flame.wick[1] + (placed?.lift ?? 0) - scene.flame.box.top})`,
              }}
            />
          )}
          {offering === "coeur" && (scene.plate === undefined || scene.plate.frame !== undefined) && (
            <div className={`${styles.box} ${styles.blur} ${styles.glow} ${styles.heartGlow}`} style={{ ...boxVars(scene.box), "--sigma": 18 } as CSSProperties} data-a="glow">
              <div className={`${styles.fill} ${maskClass(scene.object)}`} style={{ ...maskVars(scene.object), background: "var(--heart-glow)" }} />
            </div>
          )}
        </div>
      )}

      {eager && [...warm].map((k) => (
        <Warm key={k} composition={C} offering={k} />
      ))}

      <div className={styles.veil} data-a="veil" aria-hidden="true" />

      <header className={styles.header} data-lockup={cult?.lockupLeft !== undefined ? "left" : undefined}>
        <p className={`${styles.text} ${styles.heritage}`}>{text.heritage}</p>
        <p className={`${styles.text} ${styles.subtitle}`}>{text.subtitle}</p>
        <TitleTag className={styles.heading}>
          <span className={`${styles.text} ${styles.title}`}>{text.title}</span>{" "}
          <span className={`${styles.text} ${styles.script}`}>{text.script}</span>
        </TitleTag>
        {orn !== undefined && cult === undefined && <Separator ornament={orn.separator} />}
        {cult?.headerDividers.map((d) => <Divider key={d.y} divider={d} />)}
        {cult?.tag !== undefined && (
          <>
            <p
              className={styles.tag}
              style={{ "--x": cult.tag.x, "--y": cult.tag.y, "--size": cult.tag.size, "--step": cult.tag.step, "--turn": `${cult.tag.rotate}deg` } as CSSProperties}
            >
              {text.cultural.tag.map((line) => (
                <span key={line} className={styles.line}>
                  {line}{" "}
                </span>
              ))}
            </p>
            <Picture base={cult.tag.heart.image} className={styles.box} style={boxVars(cult.tag.heart.box)} />
          </>
        )}
      </header>

      {/* État « cartes » — validé (F1). `data-provisional` n'est plus qu'un
          repère de test, conservé tel quel. */}
      <div
        className={styles.layer}
        data-a="selectionText"
        style={{ opacity: inCards || state.phase === "returning" ? 1 : 0 }}
        aria-hidden={inCards ? undefined : true}
        inert={!inCards}
        data-provisional="cards-state"
      >
        <p className={`${styles.lines} ${styles.intro}`} data-italic={sel.intro.italic ? "" : undefined} style={linesVars(sel.intro, C.axis, 14, sel.intro.maxWidth ?? C.canvas.width * 0.62)}>
          {single(sel.intro.singleLine, lines.intro).map((line) => (
            <span key={line} className={styles.line}>
              {line}{" "}
            </span>
          ))}
        </p>
        <ul className={styles.cards}>
          {sel.cards.map((card) => {
            const cx = card.box.left + card.box.width / 2;
            // Cartes fixes du décor : marges et planchers resserrés (12–13 px)
            // pour que les textes restent dans la carte jusqu'à 320 px.
            const inner = card.box.width - 24;
            const words = text.cards[card.kind];
            const label = `${words.title} — ${words.description.join(" ")}`;
            const face = card.face;
            return (
              <li key={card.kind}>
                {face !== undefined && (
                  <>
                    <Plate box={card.box} plate={face} marker={{ "data-face": card.kind }} />
                    <Picture base={face.illustration.image} className={styles.box} style={boxVars(face.illustration.box)} />
                    <span
                      className={`${styles.box} ${styles.faceRule}`}
                      aria-hidden="true"
                      style={
                        {
                          ...boxVars({ left: cx - face.rule.length / 2, top: face.rule.y - face.rule.stroke / 2, width: face.rule.length, height: face.rule.stroke }),
                          "--face-rule": face.rule.color,
                        } as CSSProperties
                      }
                    />
                  </>
                )}
                <button
                  type="button"
                  className={`${styles.box} ${styles.card}`}
                  style={boxVars(card.box)}
                  aria-label={label}
                  data-focus={`card-${card.kind}`}
                  data-card={card.kind}
                  onClick={() => onPerform(card.kind)}
                  onPointerEnter={() => onWarm(card.kind)}
                  onPointerDown={() => onWarm(card.kind)}
                  onFocus={() => onWarm(card.kind)}
                />
                <span
                  className={`${styles.lines} ${styles.cardTitle}`}
                  aria-hidden="true"
                  style={{ ...linesVars(card.title, cx, 13, inner), ...(card.ink !== undefined && { color: card.ink.title }) }}
                >
                  <span className={styles.line}>{words.title}</span>
                </span>
                <span
                  className={`${styles.lines} ${styles.cardText}`}
                  aria-hidden="true"
                  style={{ ...linesVars(card.description, cx, 12, inner), ...(card.ink !== undefined && { color: card.ink.body }) }}
                >
                  {words.description.map((line) => (
                    <span key={line} className={styles.line}>
                      {line}{" "}
                    </span>
                  ))}
                </span>
              </li>
            );
          })}
        </ul>
        {orn !== undefined && cult === undefined && <FooterOrnament ornament={orn.footer} />}
        {cult?.cardDividers.map((d) => <Divider key={d.y} divider={d} />)}
        <p
          className={`${styles.lines} ${styles.intro} ${styles.footerText}`}
          data-italic={sel.footer.italic ? "" : undefined}
          style={{
            ...linesVars(sel.footer, C.axis, 13, sel.footer.maxWidth ?? C.canvas.width * 0.62),
            ...(cult !== undefined && { color: cult.footerColor }),
            ...(sel.footer.trackingEm !== undefined && ({ "--track": sel.footer.trackingEm } as CSSProperties)),
          }}
        >
          {(cult !== undefined ? [text.cultural.footer] : single(sel.footer.singleLine, lines.footer)).map((line) => (
            <span key={line} className={styles.line}>
              {line}{" "}
            </span>
          ))}
        </p>
        {cult !== undefined && (
          <p
            className={`${styles.lines} ${styles.thanks}`}
            style={{ ...linesVars({ lines: [], size: cult.thanks.size, baseline: cult.thanks.baseline, step: 0 }, C.axis, 15, C.canvas.width * 0.75), color: cult.thanks.color }}
          >
            {text.cultural.thanks}
          </p>
        )}
      </div>

      {/* L'élément du décor qui passe devant une carte (13-B.10). */}
      {cult?.front !== undefined && <Picture base={cult.front.image} className={`${styles.box} ${styles.front}`} style={boxVars(cult.front.box)} />}

      {scene !== null && (
        <>
          {/* Lot 2 (V2 validée) : la phrase émotionnelle, sous le grand titre. */}
          <div className={styles.confirm} data-a="status" tabIndex={-1} data-focus="status" style={{ opacity: state.phase === "returning" ? 0 : 1 }}>
            {status !== "failed" && (
              <p className={styles.confirmText} tabIndex={-1} data-focus="confirmation" hidden={status === "pending"}>
                {confirmation.map((line) => (
                  <span key={line} className={styles.line}>
                    {line}{" "}
                  </span>
                ))}
              </p>
            )}
            {status === "failed" && <p className={styles.confirmText}>{text.failure}</p>}
          </div>

          {/* Sous l'objet : l'invitation, le champ facultatif et « Poursuivre
              la visite » (empilés en Mobile, côte à côte en Desktop) ; après
              un échec du geste, « Réessayer » seul. */}
          <div
            className={styles.actions}
            data-a="continue"
            data-arrangement={L.arrangement}
            style={{ opacity: state.phase === "returning" ? 0 : 1 }}
            hidden={status === "pending"}
          >
            {status === "failed" ? (
              <div className={styles.signRow}>
                <button type="button" className={styles.continue} data-focus="retry" data-interactive="" onClick={onRetry}>
                  {text.retry}
                </button>
              </div>
            ) : (
              <form
                className={styles.signForm}
                noValidate
                data-signature-status={signStatus}
                onSubmit={(event) => {
                  event.preventDefault();
                  onContinue();
                }}
              >
                <label htmlFor={fieldId} className={`${styles.invite} ${styles.line}`}>
                  <span className={signStatus === "failed" ? styles.srOnly : undefined}>{text.signInvite}</span>
                  {signStatus === "failed" && <span data-signature-failure="">{text.signFailure}</span>}
                </label>
                <div className={styles.signRow}>
                  <input
                    id={fieldId}
                    className={styles.field}
                    type="text"
                    name="signature"
                    inputMode="text"
                    maxLength={SIGNATURE_MAX_LENGTH}
                    autoComplete="off"
                    autoCapitalize="words"
                    spellCheck={false}
                    enterKeyHint="go"
                    placeholder={text.signPlaceholder}
                    value={signature}
                    readOnly={signLocked}
                    aria-readonly={signLocked || undefined}
                    data-focus="signature"
                    onChange={(event) => onSignatureChange(event.target.value)}
                  />
                  <button
                    type="submit"
                    className={styles.continue}
                    data-focus="continue"
                    data-interactive={interactive ? "" : undefined}
                    aria-busy={signStatus === "sending" || undefined}
                  >
                    {text.continue}
                  </button>
                </div>
              </form>
            )}
          </div>
        </>
      )}
    </section>
  );
}
