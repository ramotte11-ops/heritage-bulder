import { describe, expect, it } from "vitest";
import { composeDigestMail, composePublicationMail, type DigestMemorial } from "./family-mails";

const ORIGIN = "https://app.herelys.com";
const ID = "11111111-1111-4111-8111-111111111111";
const facts = { memorialId: ID, language: "fr", displayName: "Éléonore Vasseur", slug: "9f3a1c7be204", accessibleUntil: "2036-12-28T10:00:00Z" };
const row = (overrides: Partial<DigestMemorial> = {}): DigestMemorial =>
  ({ display_name: "Éléonore Vasseur", language: "fr", condolences: 0, offerings: 0, stories: 0, photos: 0, ...overrides });
const NOW = new Date("2026-12-28T17:30:00Z");
const hrefs = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map(([, href]) => href);

/** Neither commerce nor tracking in a family mail (décision PO). */
const COMMERCIAL = /premium|offre|offer|oferta|prix|price|precio|€|prolong|renew|renov|découvrez|upgrade/i;

describe("09-Q — the mail of a first publication", () => {
  it.each([
    ["fr", "Votre hommage HERITAGE est en ligne", "28\u00a0décembre\u00a02036"],
    ["en", "Your HERITAGE tribute is online", "28\u00a0December\u00a02036"],
    ["es", "Su homenaje HERITAGE está en línea", "28\u00a0de\u00a0diciembre\u00a0de\u00a02036"],
  ])("%s: the name, the address, the date and the family space", (language, subject, date) => {
    const mail = composePublicationMail({ ...facts, language }, ORIGIN);
    expect(mail.subject).toBe(subject);
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain("Éléonore Vasseur");
      expect(body).toContain(date);
      expect(body).toContain("https://herelys.com/hommage/9f3a1c7be204");
      expect(body).toContain(`${ORIGIN}/owner/hommages/${ID}/partager`);
      expect(body).not.toMatch(/\{\w+\}|undefined|null/);
      expect(body).not.toMatch(COMMERCIAL);
    }
    expect(mail.html).toContain(`<html lang="${language}">`);
    expect(mail.html).not.toMatch(/<img|<script|<link/);
    expect(new Set(hrefs(mail.html))).toEqual(new Set(["https://herelys.com/hommage/9f3a1c7be204", `${ORIGIN}/owner/hommages/${ID}/partager`]));
  });

  it("escapes what the family wrote, and never lets a name become a placeholder", () => {
    const name = '<img src=x onerror=alert(1)> & "{date}"';
    const { html, text, subject } = composePublicationMail({ ...facts, displayName: name }, ORIGIN);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;{date}&quot;");
    expect(text).toContain(name);
    expect(subject).toBe("Votre hommage HERITAGE est en ligne");
  });

  it("without a stored end, says nothing of a date", () => {
    const { html, text } = composePublicationMail({ ...facts, accessibleUntil: null }, ORIGIN);
    expect(html + text).not.toContain("accessible jusqu");
  });
});

describe("09-Q — the digest", () => {
  it("counts, singular and plural, and groups what awaits the family's approval", () => {
    const { text } = composeDigestMail({ rhythm: "daily", firstReceivedAt: "2026-12-28T09:00:00Z", memorials: [row({ condolences: 1, offerings: 5, stories: 1, photos: 1 })] }, ORIGIN, NOW);
    expect(text).toContain("- 1 message de condoléances");
    expect(text).toContain("- 5 gestes symboliques");
    expect(text).toContain("- 2 souvenirs attendent votre accord");
    expect(text).toContain("n’apparaissent qu’avec votre accord");
    expect(text).toContain("une fois par jour au plus");
  });

  it("only speaks of approval when something awaits it", () => {
    const { html, text } = composeDigestMail({ rhythm: "daily", firstReceivedAt: "2026-12-28T09:00:00Z", memorials: [row({ offerings: 1 })] }, ORIGIN, NOW);
    expect(html + text).not.toContain("avec votre accord");
    expect(text).toContain("- 1 geste symbolique");
  });

  it.each([
    ["daily", "2026-12-28T00:30:00+01:00", "Aujourd’hui"],
    ["daily", "2026-12-27T23:30:00+01:00", "Depuis hier"],
    ["daily", "2026-12-25T12:00:00Z", "Ces derniers jours"],
    ["weekly", "2026-12-22T12:00:00Z", "Cette semaine"],
    ["weekly", "2026-12-16T12:00:00Z", "Ces derniers jours"],
  ] as const)("%s, first received %s: « %s »", (rhythm, firstReceivedAt, when) => {
    expect(composeDigestMail({ rhythm, firstReceivedAt, memorials: [row({ offerings: 2 })] }, ORIGIN, NOW).text).toContain(`${when}, de nouvelles marques`);
  });

  it.each(["fr", "en", "es"])("%s: one mail for several tributes, no commerce, a way to change its rhythm", (language) => {
    const mail = composeDigestMail({
      rhythm: "weekly", firstReceivedAt: "2026-12-27T12:00:00Z",
      memorials: [row({ language, condolences: 4 }), row({ language, display_name: "Augustin <b>V</b>", photos: 2 })],
    }, ORIGIN, NOW);
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain("Éléonore Vasseur");
      expect(body).toContain(`${ORIGIN}/owner/notifications`);
      expect(body).not.toMatch(/\{\w+\}|undefined|null/);
      expect(body).not.toMatch(COMMERCIAL);
    }
    expect(mail.html).toContain("Augustin &lt;b&gt;V&lt;/b&gt;");
    expect(hrefs(mail.html)).toEqual([`${ORIGIN}/owner`, `${ORIGIN}/owner/notifications`]);
  });
});
