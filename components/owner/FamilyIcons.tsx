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

/** Le pictogramme d'un geste : cœur, bougie, fleur (lys). */
export function OfferingIcon({ kind, className }: IconProps & { kind: OfferingKind }) {
  if (kind === "coeur") return <HeartIcon className={className} />;
  if (kind === "bougie") return <CandleIcon className={className} />;
  return <FlowerIcon className={className} />;
}
