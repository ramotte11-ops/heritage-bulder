/**
 * 13-L5-E — the LAYOUT width of an element, in CSS px, unaffected by any
 * ancestor transform. `getBoundingClientRect()` reports the painted box: under
 * the Memorial Cards' recede (`scale(1 − r·p)`, applied while a card is partly
 * covered by the next one) it is a few percent narrower, which made a Gallery
 * mounted in a receding card pick the wrong A13 family (1024 → 1002 px:
 * Tablet instead of Desktop) and lay its Mobile runs out at the wrong width.
 * The computed width is the layout width (fractional); the painted box is the
 * fallback where none is available (no layout, e.g. jsdom).
 */
export function layoutWidth(el: HTMLElement): number {
  const computed = getComputedStyle(el).width;
  const w = computed.endsWith("px") ? parseFloat(computed) : NaN;
  return Number.isFinite(w) && w > 0 ? w : el.getBoundingClientRect().width;
}
