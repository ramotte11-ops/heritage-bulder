import styles from "./CulturalSeparator.module.css";

/**
 * 13-B.12 — séparateur d'une identité culturelle en Intemporel : le rameau de
 * l'univers entre deux filets, aux places relevées sur les maquettes (pixels
 * source de la scène). En Épure, les places sont déjà celles du moteur
 * (`CONTRIBUTIONS_EPURE_CHROME`) : seuls le rameau et l'encre y changent.
 */
type Span = readonly [number, number];
interface Place {
  y: number;
  left: Span;
  right: Span;
  sprig: { x: Span; y: Span };
}

const PLACES = {
  "intemporel-desktop": { y: 324, left: [576, 768], right: [914, 1106], sprig: { x: [796, 886], y: [298, 350] } },
  /** Au-dessus du titre, à la place de l'emblème. */
  "intemporel-mobile-top": { y: 130, left: [311, 405], right: [534, 630], sprig: { x: [418, 518], y: [96, 159] } },
  "intemporel-mobile": { y: 531, left: [247, 405], right: [536, 694], sprig: { x: [418, 518], y: [498, 561] } },
  /** État vide, dont l'en-tête est plus serré : la carte centrale garde sa place. */
  "intemporel-empty-desktop": { y: 235, left: [576, 768], right: [914, 1106], sprig: { x: [798, 884], y: [210, 260] } },
  "intemporel-empty-mobile-top": { y: 88, left: [311, 405], right: [534, 630], sprig: { x: [423, 513], y: [59, 116] } },
  "intemporel-empty-mobile": { y: 402, left: [247, 405], right: [536, 694], sprig: { x: [423, 513], y: [373, 430] } },
} as const satisfies Record<string, Place>;

const u = (v: number) => `calc(var(--u) * ${v})`;

export function CulturalSeparator({ place, sprig }: { place: keyof typeof PLACES; sprig: string }) {
  const p: Place = PLACES[place];
  return (
    <>
      {[p.left, p.right].map(([x0, x1]) => (
        <span key={x0} className={styles.rule} style={{ left: u(x0), top: u(p.y), width: u(x1 - x0) }} aria-hidden="true" />
      ))}
      {/* eslint-disable-next-line @next/next/no-img-element -- ornement statique de la scène */}
      <img className={styles.sprig} src={sprig} alt="" style={{ left: u(p.sprig.x[0]), top: u(p.sprig.y[0]), width: u(p.sprig.x[1] - p.sprig.x[0]), height: u(p.sprig.y[1] - p.sprig.y[0]) }} />
    </>
  );
}
