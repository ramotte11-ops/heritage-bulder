import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";

/** COR-01 — the family's photo could not be loaded, twice: its place keeps the
 * paper of the composition and says so, instead of a broken image. */
export function HeroPhotoUnavailable({ language, className }: { language: Language; className: string }) {
  return (
    <span className={className} data-hero-photo-unavailable="">
      {translate(language, "viewer.photoUnavailable")}
    </span>
  );
}
