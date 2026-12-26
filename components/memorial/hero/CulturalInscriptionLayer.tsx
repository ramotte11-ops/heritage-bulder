import type { CulturalInscription, InscriptionBox } from "@/config/hero-compositions";

/**
 * 13-B.01 — the cultural inscription: one vector layer over the decor, never
 * baked in it. Replacing the calligraphy is replacing `inscription.src`.
 */
export function CulturalInscriptionLayer({
  inscription,
  box,
  zIndex,
}: {
  inscription: CulturalInscription;
  box: InscriptionBox;
  /** Only for a renderer whose layers are ordered by z-index. */
  zIndex?: number;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={inscription.src}
      alt={inscription.text}
      lang={inscription.lang}
      draggable={false}
      data-hero-inscription={inscription.validated ? "validated" : "provisional"}
      style={{
        position: "absolute",
        zIndex,
        pointerEvents: "none",
        left: `${box.leftPct}%`,
        top: `${box.topPct}%`,
        width: `${box.widthPct}%`,
        height: "auto",
      }}
    />
  );
}
