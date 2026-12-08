import type { Language } from "@/config/languages";

/**
 * The language's own currency layout (symbol before or after the amount); no
 * cents when the amount is whole. Pure: shared by the offer cards and the
 * checkout button (10-C.2 re-confirmation message). Never a source of price.
 */
export function formatOfferPrice(price: { amountMinor: number; currency?: "EUR" }, language: Language): string {
  const whole = price.amountMinor % 100 === 0;
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency: price.currency ?? "EUR",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(price.amountMinor / 100);
}
