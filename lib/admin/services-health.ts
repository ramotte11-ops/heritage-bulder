import type { MaintenanceColor, MaintenanceStatus } from "./maintenance-status";

/**
 * Mission 12-C.3 — « Santé de HERITAGE », as pure functions: what a probe
 * observed becomes a colour and a sentence for the founder. No identifier,
 * no variable name, no provider message ever reaches these texts.
 *
 * Green is only ever the result of an observation made. Whatever was not
 * observed is grey, never green by default.
 */
export type HealthStatus = MaintenanceColor;

export type ServiceId = "site" | "database" | "media" | "video" | "payment" | "backups" | "register";

/** What a check concluded, before it is dated. */
export interface Finding {
  status: HealthStatus;
  explanation: string;
  /**
   * Mission 12-C.4-B — `chosen`: this state is a decision (a service left
   * off, a test mode), so it is shown but never an anomaly. `certain`: one
   * observation is proof enough, no confirmation is awaited.
   */
  chosen?: boolean;
  certain?: boolean;
}

export const SERVICES: Record<ServiceId, { name: string; contact: string }> = {
  site: { name: "Site public et création d’hommages", contact: "Chef 11" },
  database: { name: "Base de données (Supabase)", contact: "Chef 15" },
  media: { name: "Photos des familles (Supabase)", contact: "Chef 15" },
  video: { name: "Service vidéo (Mux)", contact: "Chef 11" },
  payment: { name: "Service de paiement (Stripe)", contact: "Chef 10" },
  backups: { name: "Sauvegardes", contact: "Chefs 11 et 15" },
  register: { name: "Registre indépendant des suppressions", contact: "Chefs 11 et 15" },
};

export interface ServiceHealth extends Finding {
  id: ServiceId;
  /** Last time this service was really observed; `null` when it never was. */
  lastReliableAt: string | null;
}

export interface HealthSnapshot {
  checkedAt: string;
  services: ServiceHealth[];
}

export const SERVICE_IDS: readonly ServiceId[] = ["site", "database", "media", "video", "payment", "backups", "register"];

const SEVERITY: Record<HealthStatus, number> = { green: 0, grey: 1, orange: 2, red: 3 };

export function worst(statuses: readonly HealthStatus[]): HealthStatus {
  // Nothing observed is not a good result.
  return statuses.reduce<HealthStatus>((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a), statuses.length > 0 ? "green" : "grey");
}

/** Dates the findings. A grey one keeps the date of the last real observation. */
export function snapshotOf(
  findings: Record<ServiceId, Finding>, checkedAt: string, previous: HealthSnapshot | null,
): HealthSnapshot {
  return {
    checkedAt,
    services: SERVICE_IDS.map((id) => ({
      id,
      ...findings[id],
      lastReliableAt: findings[id].status === "grey"
        ? previous?.services.find((service) => service.id === id)?.lastReliableAt ?? null
        : checkedAt,
    })),
  };
}

export function backupsFinding({ status, value }: MaintenanceStatus["backups"]): Finding {
  if (status === "grey" || !value) {
    return {
      status: "grey",
      explanation: "HERITAGE ne peut pas vérifier seule les sauvegardes quotidiennes : aucune information automatique n’est disponible. Elles se contrôlent dans le tableau de bord Supabase.",
    };
  }
  return {
    status,
    explanation: status === "green"
      ? "La dernière sauvegarde connue est récente et utilisable."
      : "La dernière sauvegarde connue demande une vérification.",
  };
}

const REGISTER_TEXTS: Record<NonNullable<MaintenanceStatus["register"]["value"]>["state"], string> = {
  "head-read-verified": "Le registre indépendant des suppressions répond et concorde avec la base.",
  pending: "Le registre répond, mais des suppressions attendent encore d’y être inscrites.",
  frozen: "Le registre est figé pour une opération de maintenance.",
  unqualified: "Le registre n’est pas reconnu comme mis en service.",
  unavailable: "Le registre n’a pas pu être lu.",
  divergent: "Le registre et la base ne concordent pas.",
};

/** The register's own diagnosis (Chefs 11 and 15), reworded and never softened. */
export function registerFinding(
  { register, registerQueue }: Pick<MaintenanceStatus, "register" | "registerQueue">, inService = true,
): Finding {
  if (register.status === "grey" || !register.value) {
    return { status: "grey", explanation: "L’état du registre indépendant n’a pas pu être établi." };
  }
  if (!inService && register.value.state === "unqualified") {
    return { status: "grey", chosen: true, explanation: "Le registre n’est pas activé dans cette version de HERITAGE : son état n’est pas contrôlé." };
  }
  const queue = registerQueue.status === "orange" || registerQueue.status === "red" ? registerQueue : null;
  const texts = [REGISTER_TEXTS[register.value.state]];
  if (queue?.value && (queue.value.conflicts > 0 || queue.value.ordinaryCleanupUncertain > 0)) {
    texts.push("Des opérations de suppression ou de nettoyage présentent une anomalie.");
  } else if (queue?.value && queue.value.ordinaryCleanupRunning > 0) {
    texts.push("Un nettoyage de fichiers est en cours.");
  }
  const status = worst([register.status, ...(queue ? [queue.status] : [])]);
  return { status, explanation: texts.join(" "), ...(register.value.state === "frozen" && status === "orange" ? { chosen: true } : {}) };
}
