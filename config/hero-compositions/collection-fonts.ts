/**
 * 13-B.01, PO decision — one set of typefaces per collection, whatever the
 * culture. These are the families the universal Heroes already load; no
 * composition may bring its own.
 */
export const HERO_COLLECTION_FONTS = {
  intemporel: {
    name: 'var(--font-heritage-hero-serif, "Cormorant Garamond", Georgia, serif)',
    dates: 'var(--font-heritage-hero-serif, "Cormorant Garamond", Georgia, serif)',
    phrase: 'var(--font-heritage-hero-script, "Brush Script MT", cursive)',
  },
  epure: {
    name: 'var(--font-heritage-serif), "Playfair Display", serif',
    dates: 'var(--font-heritage-sans), "Inter", sans-serif',
    phrase: 'var(--font-heritage-recit-serif-italic), "EB Garamond", serif',
  },
} as const;
