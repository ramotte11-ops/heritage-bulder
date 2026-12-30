import { isLanguage, type Language } from "@/config/languages";
import { dayInWords } from "@/lib/i18n/format-day";
import { translate } from "@/lib/i18n/translate";
import { publicTributeUrl } from "@/lib/memorial/public/public-tribute-url";
import { NOTIFICATIONS_PATH, sharePath } from "@/lib/owner/sharing-paths";
import { DIGEST_MAIL_COPY, PUBLICATION_MAIL_COPY } from "./family-mail-copy";
import { button, escapeHtml, fillCopy, heading, label, link, mailDocument, paragraph, type MailContent } from "./family-mail-layout";

/** SERVER ONLY. 09-Q — the two mails to families: HTML and its plain text, from the same words. */
const languageOf = (value: string | null | undefined): Language => (value && isLanguage(value) ? value : "fr");

export interface PublicationMailFacts {
  memorialId: string;
  language: string | null;
  displayName: string | null;
  slug: string;
  /** `null` without a stored end: the sentence is left out, never invented. */
  accessibleUntil: string | null;
}

export function composePublicationMail(facts: PublicationMailFacts, origin: string): MailContent {
  const language = languageOf(facts.language);
  const copy = PUBLICATION_MAIL_COPY[language];
  const name = facts.displayName?.trim() || translate(language, "owner.defaultName");
  const date = dayInWords(language, facts.accessibleUntil);
  const address = publicTributeUrl(facts.slug);
  const space = `${origin}${sharePath(facts.memorialId)}`;
  const say = (key: keyof typeof copy, values?: Record<string, string>) => fillCopy(language, copy[key], values);
  const strong = (value: string) => `<strong>${escapeHtml(value)}</strong>`;
  const colon = language === "fr" ? "\u00a0:" : ":";

  return {
    subject: say("subject"),
    html: mailDocument(language, {
      subject: say("subject"),
      preview: say("published", { name: escapeHtml(name) }),
      body: [
        heading(say("title")),
        paragraph(say("published", { name: strong(name) })),
        paragraph(say("place")),
        label(say("find")),
        `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;word-break:break-all">${link(address, address)}</p>`,
        button(address, say("view")),
        paragraph(say("share")),
        label(say("space")),
        button(space, say("openSpace"), true),
        paragraph(say("spaceText")),
        date === null ? "" : paragraph(say("until", { date: strong(date) })),
        paragraph(say("thanks")),
        paragraph(`${say("closing")}<br>${say("team")}`, "margin-bottom:8px"),
      ].join(""),
      foot: `${say("why")}<br>${say("help")}`,
    }),
    text: [
      say("title"), say("published", { name }), say("place"),
      `${say("find")}${colon}\n${address}`, say("share"),
      `${say("space")}${colon}\n${space}`, say("spaceText"),
      ...(date === null ? [] : [say("until", { date })]),
      say("thanks"), `${say("closing")}\n${say("team")}`, `--\n${say("why")}\n${say("help")}`,
    ].join("\n\n"),
  };
}

export interface DigestMemorial {
  display_name: string | null;
  language: string | null;
  condolences: number;
  offerings: number;
  stories: number;
  photos: number;
}

export interface DigestMailFacts {
  rhythm: "daily" | "weekly";
  firstReceivedAt: string;
  memorials: readonly DigestMemorial[];
}

const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", dateStyle: "short" });
/** Calendar days between two instants, in Paris. */
const daysBetween = (from: Date, to: Date) => Math.round((Date.parse(PARIS_DAY.format(to)) - Date.parse(PARIS_DAY.format(from))) / 86_400_000);

/** Counts only: never the name nor the words of a contributor. */
export function composeDigestMail({ rhythm, firstReceivedAt, memorials }: DigestMailFacts, origin: string, now: Date): MailContent {
  const language = languageOf(memorials[0]?.language);
  const copy = DIGEST_MAIL_COPY[language];
  const several = memorials.length > 1 ? 1 : 0;
  const say = (text: string, values?: Record<string, string>) => fillCopy(language, text, values);
  // What was really received since the last mail: « Aujourd'hui » is only said of today.
  const days = daysBetween(new Date(firstReceivedAt), now);
  const when = rhythm === "weekly" ? (days <= 7 ? copy.week : copy.recently) : days <= 0 ? copy.today : days === 1 ? copy.yesterday : copy.recently;
  const subject = say(copy.subject[several]);
  const news = say(copy.news[several], { when });
  const why = say(rhythm === "weekly" ? copy.whyWeekly : copy.whyDaily);
  const count = (words: readonly [string, string], n: number) => (n > 0 ? [say(words[n === 1 ? 0 : 1], { n: String(n) })] : []);
  const blocks = memorials.map((memorial) => {
    const pending = memorial.stories + memorial.photos;
    return {
      name: memorial.display_name?.trim() || translate(language, "owner.defaultName"),
      lines: [...count(copy.condolences, memorial.condolences), ...count(copy.offerings, memorial.offerings), ...count(copy.pending, pending)],
      pending: pending > 0,
    };
  });
  const space = `${origin}/owner`;
  const preferences = `${origin}${NOTIFICATIONS_PATH}`;

  return {
    subject,
    html: mailDocument(language, {
      subject,
      preview: news,
      body: [
        heading(subject),
        paragraph(news),
        ...blocks.map((block) =>
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:#f4f1eb;border-radius:12px"><tr><td style="padding:16px 18px"><p style="margin:0 0 8px;font-size:16px;font-weight:600;color:#242424">${escapeHtml(block.name)}</p>${block.lines
            .map((line) => `<p style="margin:0 0 4px;font-size:16px;line-height:1.5;color:#242424">${line}</p>`)
            .join("")}${block.pending ? `<p style="margin:6px 0 0;font-size:14px;line-height:1.5;color:#625c54">${say(copy.pendingNote)}</p>` : ""}</td></tr></table>`),
        '<div style="height:6px"></div>',
        button(space, say(copy.openSpace)),
        paragraph(say(copy.closing), "margin-bottom:4px"),
      ].join(""),
      foot: `${why}<br>${link(preferences, say(copy.preferences))}`,
    }),
    text: [
      subject, news,
      ...blocks.map(({ name, lines, pending }) => [name, ...lines.map((line) => `- ${line}`), ...(pending ? [say(copy.pendingNote)] : [])].join("\n")),
      `${say(copy.openSpace)}\n${space}`, say(copy.closing), `--\n${why}\n${say(copy.preferences)}\n${preferences}`,
    ].join("\n\n"),
  };
}
