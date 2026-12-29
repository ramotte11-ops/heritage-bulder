import type { ReactNode } from "react";
import type { OfferingKind } from "@/config/symbolic-offerings-v1-tokens";

/**
 * Espace famille — pictogrammes au trait. SVG en ligne,
 * décoratifs (`aria-hidden`) : le sens est toujours porté par le texte voisin.
 * Couleur : `currentColor`.
 */
function Icon({ className, children, viewBox = "0 0 24 24" }: { className?: string; children: ReactNode; viewBox?: string }) {
  return (
    <svg
      className={className}
      viewBox={viewBox}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

type IconProps = { className?: string };

export function ArrowIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4.5 12h15M13.5 6l6 6-6 6" />
    </Icon>
  );
}

export function BackIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M19.5 12h-15M10.5 6l-6 6 6 6" />
    </Icon>
  );
}

export function PlusIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function PencilIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4.5 19.5l1-4L16 5a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6L8.5 18.5l-4 1zM14.5 6.5l3 3" />
    </Icon>
  );
}

export function CheckIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  );
}

export function ShareIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 14.5V4M8 7.5l4-4 4 4M7 11.500H5.500v8.500h13v-8.500H17" />
    </Icon>
  );
}

export function CopyIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="9" y="9" width="10.5" height="10.5" rx="2" />
      <path d="M15 9V6.500a2 2 0 0 0-2-2H6.500a2 2 0 0 0-2 2V13a2 2 0 0 0 2 2H9" />
    </Icon>
  );
}

export function ChatIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4.5 19.500l1.2-3.800A7.8 7.8 0 1 1 8.6 18.400l-4.1 1.100z" />
    </Icon>
  );
}

export function MailIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
      <path d="M4 7l8 6 8-6" />
    </Icon>
  );
}

export function DownloadIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.500M5 19.500h14" />
    </Icon>
  );
}

export function CalendarIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
      <path d="M4 10h16M8.5 3.500v4M15.5 3.500v4" />
    </Icon>
  );
}

export function UserIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="8" r="3.75" />
      <path d="M4.5 20c.6-3.7 3.6-5.75 7.5-5.75s6.900 2.050 7.500 5.750z" />
    </Icon>
  );
}

export function ChevronIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M6.5 9.5l5.5 5.500 5.500-5.500" />
    </Icon>
  );
}

export function MessageIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 4.250c4.700 0 8.250 3.100 8.250 7.250S16.700 18.750 12 18.750c-.950 0-1.850-.120-2.700-.360L5 20.250l.900-3.500c-1.350-1.300-2.150-3.100-2.150-5.250 0-4.150 3.550-7.250 8.250-7.250z" />
      <path d="M8.500 11.500h.010M12 11.500h.010M15.500 11.500h.010" strokeWidth="2" />
    </Icon>
  );
}

export function GiftIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4.500 11.500h15V20h-15zM3.500 8h17v3.500h-17zM12 8v12" />
      <path d="M12 8c-1.200-3.200-5.500-3.600-5.500-1.200C6.500 8 9 8 12 8zM12 8c1.200-3.200 5.500-3.600 5.500-1.200C17.500 8 15 8 12 8z" />
    </Icon>
  );
}

export function BookIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 6.500c-1.800-1.300-4.600-1.800-8-1.500v13c3.400-.300 6.200.200 8 1.500 1.800-1.300 4.600-1.800 8-1.500V5c-3.400-.300-6.200.200-8 1.500zM12 6.500v13" />
    </Icon>
  );
}

export function HeartIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M12 20s-7.500-4.600-7.500-10.100A4.150 4.150 0 0 1 12 7.400a4.150 4.150 0 0 1 7.500 2.500C19.500 15.400 12 20 12 20z" />
    </Icon>
  );
}

export function CandleIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M9.250 10.750h5.500V20.750h-5.500zM12 10.750V9" />
      <path d="M12 2.750c1.700 1.900 2.300 3.100 2.300 4.200a2.300 2.300 0 0 1-4.600 0c0-1.100.600-2.300 2.300-4.200z" />
    </Icon>
  );
}

export function FlowerIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="1.900" />
      <path d="M12 10.100c-1.900-1.700-1.900-5.100 0-6.100 1.900 1 1.900 4.400 0 6.100zM13.800 11.400c.900-2.400 4.100-3.500 5.700-2 -.400 2.100-3.500 3.200-5.700 2zM13.200 13.500c2.500.100 4.400 2.900 3.500 4.900-2.100.300-4.100-2.400-3.500-4.900zM10.800 13.500c.600 2.500-1.400 5.200-3.500 4.900-.900-2 1-4.800 3.500-4.900zM10.200 11.400c-2.200 1.200-5.300.100-5.700-2 1.600-1.500 4.800-.400 5.700 2z" />
    </Icon>
  );
}

/** 13-B.10 — les gestes propres aux univers : misbaha, pierre, diya, graine. */
const OWN_GESTURES = {
  douaa: (
    <>
      <circle cx="12" cy="9.500" r="6.250" strokeDasharray="2.300 1.300" />
      <path d="M12 15.750v2.250M12 18l-1.750 3.250M12 18v3.250M12 18l1.750 3.250" />
    </>
  ),
  pierre: <path d="M4 15.500c0-4.250 3.250-8.750 8-8.750 4.500 0 8 3.500 8 7.500 0 3-2.750 4.250-8 4.250s-8-.750-8-3zM8 13.250c.500-1.500 1.500-2.500 2.750-3" />,
  diya: (
    <>
      <path d="M3.750 12.500h16.500c-.750 3.750-3.750 6-8.250 6s-7.500-2.250-8.250-6zM9 18.500l-1 2.250h8l-1-2.250" />
      <path d="M12 3.250c1.500 1.700 2.050 2.800 2.050 3.800a2.050 2.050 0 0 1-4.100 0c0-1 .550-2.100 2.050-3.800zM12 12.500V9" />
    </>
  ),
  graine: (
    <>
      <path d="M12 20.750c-2.900 0-4.500-1.700-4.500-3.750s2-3.500 4.500-3.500 4.500 1.450 4.500 3.500-1.600 3.750-4.500 3.750zM12 13.500V8" />
      <path d="M12 9.250c0-3 1.900-5 5.500-5 0 3.250-2 5-5.500 5zM12 10.750c0-2.300-1.500-3.750-4.500-3.750 0 2.500 1.700 3.750 4.500 3.750z" />
    </>
  ),
} as const;

/** Le pictogramme d'un geste. */
export function OfferingIcon({ kind, className }: IconProps & { kind: OfferingKind }) {
  if (kind === "coeur") return <HeartIcon className={className} />;
  if (kind === "bougie") return <CandleIcon className={className} />;
  if (kind === "lys") return <FlowerIcon className={className} />;
  return <Icon className={className}>{OWN_GESTURES[kind]}</Icon>;
}
