// T5-B2 — vague 3, arbitrage 5 : évolutivité économique. Surveillance
// automatique de la consommation, alertes ANTICIPÉES avant épuisement.
//
// Ce module ne fait que constater et alerter : il ne recharge rien, ne change
// aucun forfait, n'engage aucune dépense (arbitrage 5 : aucune recharge
// automatique, aucun nouvel engagement sans autorisation PO). Les quotas sont
// des paramètres lus du forfait en vigueur : quand l'activité fait évoluer les
// abonnements, seuls ces nombres changent, pas l'architecture.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).

/** Ressources suivies. `chainRanks` : longueur de la chaîne de l'époque active. */
export type Resource = "netlifyCredits" | "blobsStorageBytes" | "supabaseStorageBytes" | "supabaseDatabaseBytes" | "chainRanks";

export type Usage = Partial<Record<Resource, number>>;
export type Quotas = Partial<Record<Resource, number>>;

/**
 * Plafond de parcours de la vérification de continuité (PROBE_LIMIT de
 * hh1-continuity.ts) : une époque doit être tournée bien avant. La rotation
 * est un événement (nouvelle époque, ancienne gelée et vérifiable), pas une
 * reconstruction.
 */
export const CHAIN_RANKS_PER_EPOCH = 100_000;

export const ALERT_LEVELS = [
  { level: "info", ratio: 0.5 },
  { level: "warning", ratio: 0.8 },
  { level: "critical", ratio: 0.95 },
] as const;

export type Alert = { resource: Resource; level: (typeof ALERT_LEVELS)[number]["level"]; ratio: number; message: string };

const LABELS: Record<Resource, string> = {
  netlifyCredits: "crédits Netlify du mois",
  blobsStorageBytes: "stockage Netlify Blobs",
  supabaseStorageBytes: "stockage Supabase Storage",
  supabaseDatabaseBytes: "taille de la base Supabase",
  chainRanks: "longueur de la chaîne de l'époque (rotation à prévoir)",
};

/**
 * Alerte au plus haut seuil franchi, par ressource. Une ressource sans quota
 * connu ou à quota non positif est signalée (`critical`) : on ne surveille pas
 * à l'aveugle.
 */
export function capacityAlerts(usage: Usage, quotas: Quotas): Alert[] {
  const alerts: Alert[] = [];
  const limits: Quotas = { chainRanks: CHAIN_RANKS_PER_EPOCH, ...quotas };
  for (const resource of Object.keys(usage) as Resource[]) {
    const used = usage[resource]!;
    const quota = limits[resource];
    if (quota === undefined || !(quota > 0) || !Number.isFinite(used) || used < 0) {
      alerts.push({ resource, level: "critical", ratio: Number.NaN, message: `${LABELS[resource]} : quota inconnu, surveillance impossible` });
      continue;
    }
    const ratio = used / quota;
    const crossed = [...ALERT_LEVELS].reverse().find((a) => ratio >= a.ratio);
    if (crossed) {
      alerts.push({ resource, level: crossed.level, ratio,
        message: `${LABELS[resource]} : ${Math.floor(ratio * 100)} % du forfait en vigueur` });
    }
  }
  return alerts;
}

/** Projection linéaire : jours restants avant épuisement au rythme observé (null si aucune consommation). */
export function daysBeforeExhaustion(used: number, quota: number, dailyRate: number): number | null {
  if (!(dailyRate > 0)) return null;
  return Math.max(0, (quota - used) / dailyRate);
}
