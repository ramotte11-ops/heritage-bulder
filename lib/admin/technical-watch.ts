import { SERVICE_IDS, type Finding, type ServiceId } from "./services-health";

/**
 * Mission 12-C.4-B — from successive checks to incidents, as pure functions.
 *
 * A check says what is true now; an incident is what stays true long enough
 * to deserve the founder's attention. Each incident is opened once, may be
 * raised once from vigilance to incident, and is closed once: whatever its
 * duration, it can never be notified twice for the same step.
 */
export const WATCH_INTERVAL_MINUTES = 10;

/** `off`: the service is deliberately not in use. A state that could not be established is not a reading. */
export type WatchReading = "ok" | "vigilance" | "incident" | "off";
export type IncidentStep = "vigilance" | "incident" | "closed";

export interface TechnicalIncident {
  id: string;
  service: ServiceId;
  vigilanceAt: string | null;
  incidentAt: string | null;
  /** What was observed when it was opened, or raised. */
  explanation: string;
  closedAt: string | null;
  /** `stopped`: the service was switched off, which is not a recovery. */
  outcome: "resolved" | "stopped" | null;
}

export type MailStatus = "off" | "ready" | "incomplete" | "failing";

export interface WatchState {
  revision: number;
  checkedAt: string;
  history: Partial<Record<ServiceId, { reading: WatchReading; at: string }[]>>;
  /** Most recent last. */
  incidents: TechnicalIncident[];
  /** Steps still to be announced by e-mail. */
  outbox: { id: string; step: "incident" | "closed" }[];
  mail: MailStatus;
}

const HISTORY = 8;
const INCIDENTS_KEPT = 50;
/** After such a silence, earlier readings no longer say anything about now. */
const MAX_GAP_MS = 45 * 60_000;

/** `count` readings out of the last `among`. */
interface Rule { count: number; among: number }
const INCIDENT: Rule = { count: 2, among: 3 };
const CLOSED: Rule = { count: 3, among: 3 };
const VIGILANCE: Rule = { count: 3, among: 4 };
/** The register catches up by itself every hour: only what outlives a pass is worth a word. */
const REGISTER_VIGILANCE: Rule = { count: 7, among: 8 };

export function readingOf({ status, chosen }: Finding): WatchReading | null {
  if (chosen) return status === "grey" ? "off" : "ok";
  return { green: "ok", orange: "vigilance", red: "incident", grey: null }[status] as WatchReading | null;
}

export function initialWatchState(at: string): WatchState {
  return { revision: 0, checkedAt: at, history: {}, incidents: [], outbox: [], mail: "off" };
}

export const isOpen = (incident: TechnicalIncident) => incident.closedAt === null;

export function advanceWatch(
  previous: WatchState, findings: Record<ServiceId, Finding>, at: string,
  { mail, newId }: { mail: MailStatus; newId: () => string },
): WatchState {
  const history: WatchState["history"] = {};
  const incidents = previous.incidents.map((incident) => ({ ...incident }));
  const outbox = mail === "off" ? [] : [...previous.outbox];
  const announce = (id: string, step: "incident" | "closed") => { if (mail !== "off") outbox.push({ id, step }); };

  for (const service of SERVICE_IDS) {
    const finding = findings[service];
    const reading = readingOf(finding);
    let past = previous.history[service] ?? [];
    if (past.length > 0 && Date.parse(at) - Date.parse(past.at(-1)!.at) > MAX_GAP_MS) past = [];
    const readings = reading ? [...past, { reading, at }].slice(-HISTORY) : past;
    history[service] = readings;
    if (!reading) continue;

    /** The date of the first matching reading, once there are enough of them. */
    const since = ({ count, among }: Rule, ...wanted: WatchReading[]) => {
      const matching = readings.slice(-among).filter((entry) => wanted.includes(entry.reading));
      return matching.length >= count ? matching[0].at : null;
    };
    const open = incidents.find((incident) => incident.service === service && isOpen(incident));
    const failing = reading !== "incident" ? null : finding.certain ? at : since(INCIDENT, "incident");
    const { explanation } = finding;

    if (failing && !open?.incidentAt) {
      const incident = open ?? { id: newId(), service, vigilanceAt: null, incidentAt: null, explanation, closedAt: null, outcome: null };
      if (!open) incidents.push(incident);
      Object.assign(incident, { incidentAt: failing, explanation });
      announce(incident.id, "incident");
    } else if (!open && reading === "vigilance") {
      const vigilanceAt = since(service === "register" ? REGISTER_VIGILANCE : VIGILANCE, "vigilance", "incident");
      if (vigilanceAt) incidents.push({ id: newId(), service, vigilanceAt, incidentAt: null, explanation, closedAt: null, outcome: null });
    } else if (open) {
      const [resolvedAt, stoppedAt] = [since(CLOSED, "ok"), since(CLOSED, "off")];
      const closedAt = resolvedAt ?? stoppedAt;
      if (closedAt) {
        Object.assign(open, { closedAt, outcome: resolvedAt ? "resolved" : "stopped" });
        // Only what was serious enough to be announced is worth a second message.
        if (open.incidentAt) announce(open.id, "closed");
      }
    }
  }

  // The open ones are never dropped, whatever their age.
  const surplus = incidents.length - INCIDENTS_KEPT;
  const kept = incidents.filter((incident, index) => isOpen(incident) || index >= surplus);
  return {
    revision: previous.revision + 1, checkedAt: at, history, incidents: kept,
    outbox: outbox.filter(({ id }) => kept.some((incident) => incident.id === id)),
    mail: mail === "ready" && previous.mail === "failing" && outbox.length > 0 ? "failing" : mail,
  };
}

export type WatchPulse = "running" | "silent";

/** The watch cannot report its own silence: whoever reads its last pass does. */
export function pulseOf({ checkedAt }: Pick<WatchState, "checkedAt">, now: Date): WatchPulse {
  return now.getTime() - Date.parse(checkedAt) > 3 * WATCH_INTERVAL_MINUTES * 60_000 ? "silent" : "running";
}

const isDate = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));
const isDateOrNull = (value: unknown) => value === null || isDate(value);

/** Anything unexpected is refused as a whole: a damaged state must never pass for a calm one. */
export function parseWatchState(data: unknown): WatchState {
  const state = data as WatchState | null;
  const valid = state && Number.isSafeInteger(state.revision) && state.revision > 0 && isDate(state.checkedAt)
    && ["off", "ready", "incomplete", "failing"].includes(state.mail)
    && state.history && typeof state.history === "object"
    && Object.values(state.history).every((entries) => Array.isArray(entries)
      && entries.every((entry) => ["ok", "vigilance", "incident", "off"].includes(entry?.reading) && isDate(entry.at)))
    && Array.isArray(state.outbox) && state.outbox.every((entry) => typeof entry?.id === "string" && ["incident", "closed"].includes(entry.step))
    && Array.isArray(state.incidents) && state.incidents.every((incident) => typeof incident?.id === "string"
      && SERVICE_IDS.includes(incident.service) && typeof incident.explanation === "string"
      && isDateOrNull(incident.vigilanceAt) && isDateOrNull(incident.incidentAt) && isDateOrNull(incident.closedAt)
      && [null, "resolved", "stopped"].includes(incident.outcome));
  if (!valid) throw new Error("Unexpected watch state");
  return state;
}
