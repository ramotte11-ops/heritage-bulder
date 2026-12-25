import { SERVICES } from "./services-health";
import type { TechnicalIncident, WatchState } from "./technical-watch";

/**
 * SERVER ONLY. Mission 12-C.4-B — the founder's e-mail, through the Brevo
 * account HERITAGE already uses for its sign-in codes. Its SMTP access is
 * held by Supabase and only serves Supabase's own messages, hence this API
 * key. Off unless HERITAGE_ALERT_EMAIL is "enabled".
 */
type Env = Readonly<Record<string, string | undefined>>;

export interface AlertMailConfig { apiKey: string; from: string; to: string; origin: string }
export type AlertMailSetting = { status: "off" } | { status: "incomplete" } | { status: "ready"; config: AlertMailConfig };

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function readAlertMail(env: Env = process.env): AlertMailSetting {
  if (env.HERITAGE_ALERT_EMAIL !== "enabled") return { status: "off" };
  const { BREVO_API_KEY: apiKey, HERITAGE_ALERT_EMAIL_FROM: from, HERITAGE_ALERT_EMAIL_TO: to, NEXT_PUBLIC_SITE_URL: site } = env;
  if (!apiKey || !/^\S+$/.test(apiKey) || !from || !EMAIL.test(from) || !to || !EMAIL.test(to) || !site || !URL.canParse(site)) {
    return { status: "incomplete" };
  }
  return { status: "ready", config: { apiKey, from, to, origin: new URL(site).origin } };
}

const PARIS = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });
const paris = (iso: string) => `${PARIS.format(new Date(iso))}, heure de Paris`;

function paragraph(incident: TechnicalIncident): string {
  const { name, contact } = SERVICES[incident.service];
  const heading = incident.outcome === "resolved" ? "INCIDENT RÉSOLU"
    : incident.outcome === "stopped" ? "SUIVI TERMINÉ, SERVICE DÉSACTIVÉ" : "INCIDENT EN COURS";
  return [
    `${heading} : ${name}`,
    incident.explanation,
    `Détecté le ${paris(incident.incidentAt!)}.`,
    ...(incident.closedAt
      ? [`${incident.outcome === "resolved" ? "Retour à la normale constaté" : "Désactivation constatée"} le ${paris(incident.closedAt)}.`]
      : [`Responsable technique : ${contact}.`]),
  ].join("\n");
}

/** One message for everything there is to announce, `null` when there is nothing. */
export function composeAlertMail({ incidents, outbox }: Pick<WatchState, "incidents" | "outbox">, origin: string) {
  const announced = incidents.filter(({ id, incidentAt }) => incidentAt && outbox.some((entry) => entry.id === id));
  if (announced.length === 0) return null;
  const ongoing = announced.filter(({ closedAt }) => !closedAt);
  const subject = announced.length === 1
    ? `${ongoing.length ? "Incident" : announced[0].outcome === "resolved" ? "Incident résolu" : "Suivi terminé"} : ${SERVICES[announced[0].service].name}`
    : ongoing.length === 0 ? `${announced.length} incidents terminés`
      : `${ongoing.length} incident${ongoing.length > 1 ? "s" : ""} en cours${ongoing.length < announced.length ? `, ${announced.length - ongoing.length} terminé${announced.length - ongoing.length > 1 ? "s" : ""}` : ""}`;
  return {
    subject: `HERITAGE — ${subject}`,
    text: [
      ...[...ongoing, ...announced.filter(({ closedAt }) => closedAt)].map(paragraph),
      `Voir « Santé de HERITAGE » : ${origin}/admin/sante`,
      "Message automatique. Vous ne recevrez pas d’autre message pour un même incident avant sa résolution.",
    ].join("\n\n"),
  };
}

export async function sendAlertMail(
  { apiKey, from, to }: AlertMailConfig, { subject, text }: { subject: string; text: string }, doFetch: typeof fetch = fetch,
): Promise<void> {
  const response = await doFetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(5_000),
    headers: { "api-key": apiKey, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { name: "HERITAGE", email: from }, to: [{ email: to }], subject, textContent: text }),
  });
  await response.body?.cancel();
  // The provider's own message could quote the key or the address.
  if (!response.ok) throw new Error(`Alert e-mail refused: ${response.status}`);
}
