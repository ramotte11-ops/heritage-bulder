import type { Language } from "@/config/languages";

/**
 * SERVER ONLY. 09-Q — the one layout of the mails to families: anthracite,
 * champagne and the HERITAGE wordmark, in the tables and inline styles that
 * mail clients understand. The colours are the values of the 13-A tokens,
 * which no mail client can read. No image, no tracker, no advert.
 */
export interface MailContent { subject: string; html: string; text: string }

const SANS = "Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "'Playfair Display',Georgia,'Times New Roman',serif";

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Every value written by a family goes through here. */
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ENTITIES[character]);

/** `{name}` replaced in one pass; French punctuation keeps its unbreakable space. */
export function fillCopy(language: Language, copy: string, values: Readonly<Record<string, string>> = {}): string {
  const spaced = language === "fr" ? copy.replace(/ ([:?!;»])/g, "\u00a0$1").replace(/« /g, "«\u00a0") : copy;
  return spaced.replace(/\{(\w+)\}/g, (hole, key: string) => values[key] ?? hole);
}

export const heading = (content: string) =>
  `<h1 style="margin:0 0 20px;font-family:${SANS};font-size:25px;line-height:1.3;font-weight:600;letter-spacing:-.01em;color:#242424">${content}</h1>`;

export const paragraph = (content: string, style = "") =>
  `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#242424;${style}">${content}</p>`;

export const label = (content: string) => `<p style="margin:8px 0 6px;font-size:14px;font-weight:600;color:#625c54">${content}</p>`;

export const link = (href: string, content: string) => `<a href="${escapeHtml(href)}" style="color:#6d5630;text-decoration:underline">${content}</a>`;

export function button(href: string, content: string, secondary = false): string {
  const [fill, line] = secondary ? ["#ffffff", "#857a6a"] : ["#c5ab83", "#c5ab83"];
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px"><tr><td style="border-radius:12px;background:${fill};border:1px solid ${line}"><a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 24px;font-family:${SANS};font-size:16px;font-weight:600;line-height:1.2;color:#242424;text-decoration:none">${content}</a></td></tr></table>`;
}

export function mailDocument(language: Language, { subject, preview, body, foot }: { subject: string; preview: string; body: string; foot: string }): string {
  return `<!DOCTYPE html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#f4f1eb">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${preview}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f1eb"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#242424;padding:22px 28px"><p style="margin:0;font-family:${SERIF};font-size:21px;font-weight:600;letter-spacing:.22em;color:#f4f1eb">HERITAGE</p><p style="margin:3px 0 0;font-family:${SERIF};font-style:italic;font-size:14px;letter-spacing:.06em;color:#bdbbb7">Hommage</p></td></tr>
<tr><td style="padding:32px 28px 16px;font-family:${SANS}">${body}</td></tr>
<tr><td style="padding:16px 28px 28px;font-family:${SANS}"><div style="border-top:1px solid #ddd6c9;padding-top:16px;font-size:13px;line-height:1.55;color:#625c54">${foot}</div></td></tr>
</table></td></tr></table></body></html>`;
}
