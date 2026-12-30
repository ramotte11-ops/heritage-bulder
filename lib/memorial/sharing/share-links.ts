import type { Language } from "@/config/languages";
import { translateWith } from "@/lib/i18n/translate";
import { publicTributeUrl } from "@/lib/memorial/public/public-tribute-url";

/** 09-Q — what a family passes on: the permanent address, in one plain sentence. */
export function tributeShareMessage(language: Language, name: string, publicSlug: string): string {
  return translateWith(language, "share.message", { name, url: publicTributeUrl(publicSlug) });
}

export function whatsappShareHref(language: Language, name: string, publicSlug: string): string {
  return `https://wa.me/?text=${encodeURIComponent(tributeShareMessage(language, name, publicSlug))}`;
}

export function mailShareHref(language: Language, name: string, publicSlug: string): string {
  const subject = encodeURIComponent(translateWith(language, "share.subject", { name }));
  return `mailto:?subject=${subject}&body=${encodeURIComponent(tributeShareMessage(language, name, publicSlug))}`;
}
