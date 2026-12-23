/**
 * Tests only. Testing Library reads a text with its white space normalised,
 * so a dictionary sentence holding a non-breaking space (« Où ? ») is looked
 * up in the form a reader sees on screen.
 */
export function onScreen(text: string): string {
  return text.replace(/\u00a0/g, " ");
}
