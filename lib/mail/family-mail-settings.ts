/**
 * SERVER ONLY. 09-Q — the switch and the settings of the mails to families
 * (first publication, new attentions). Off unless HERITAGE_FAMILY_MAIL is
 * "enabled": without it nothing is read, reserved or sent.
 */
type Env = Readonly<Record<string, string | undefined>>;

export interface FamilyMailConfig { apiKey: string; from: string; origin: string }
export type FamilyMailSetting = { status: "off" } | { status: "incomplete" } | { status: "ready"; config: FamilyMailConfig };

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

export function readFamilyMail(env: Env = process.env): FamilyMailSetting {
  if (env.HERITAGE_FAMILY_MAIL !== "enabled") return { status: "off" };
  const { BREVO_API_KEY: apiKey, HERITAGE_FAMILY_MAIL_FROM: from, NEXT_PUBLIC_SITE_URL: site } = env;
  if (!apiKey || !/^\S+$/.test(apiKey) || !from || !EMAIL.test(from) || !site || !URL.canParse(site)) return { status: "incomplete" };
  return { status: "ready", config: { apiKey, from, origin: new URL(site).origin } };
}
