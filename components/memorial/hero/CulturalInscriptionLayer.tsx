import type { CulturalInscription, InscriptionBox } from "@/config/hero-compositions";

/**
 * 13-B.01 — the cultural inscription: one vector layer over the decor, never
 * baked in it. The shared drawing is referenced, not copied, and takes the
 * composition's ink through `currentColor`.
 */
export function CulturalInscriptionLayer({
  inscription,
  ink,
  box,
  zIndex,
}: {
  inscription: CulturalInscription;
  ink: string;
  box: InscriptionBox;
  /** Only for a renderer whose layers are ordered by z-index. */
  zIndex?: number;
}) {
  const { width, height } = inscription.size;
  return (
    <svg
      role="img"
      aria-label={inscription.text}
      lang={inscription.lang}
      viewBox={`0 0 ${width} ${height}`}
      data-hero-inscription={inscription.validated ? "validated" : "provisional"}
      style={{
        position: "absolute",
        zIndex,
        pointerEvents: "none",
        left: `${box.leftPct}%`,
        top: `${box.topPct}%`,
        width: `${box.widthPct}%`,
        aspectRatio: `${width} / ${height}`,
        color: ink,
      }}
    >
      <use href={`${inscription.src}#inscription`} />
    </svg>
  );
}
