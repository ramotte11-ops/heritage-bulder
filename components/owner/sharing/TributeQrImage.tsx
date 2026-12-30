import { tributeQr } from "@/lib/memorial/sharing/tribute-qr";
import styles from "./TributeSharing.module.css";

/** 09-Q — the very symbol of the downloaded files. Drawn on the server. */
export function TributeQrImage({ publicSlug, label, large = false }: { publicSlug: string; label: string; large?: boolean }) {
  const { size, path } = tributeQr(publicSlug);
  return (
    <svg className={large ? `${styles.qr} ${styles.qrBig}` : styles.qr} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={label} data-tribute-qr="">
      <path fill="#fff" d={`M0 0h${size}v${size}H0z`} />
      <path fill="#000" d={path} />
    </svg>
  );
}
