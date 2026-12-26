/**
 * 13-B.06 (décision PO, qui remplace les 140 caractères de UX-F) — ce que le Master montre d'un chapitre du Récit : le
 * texte entier jusqu'à 240 caractères ; au-delà, un extrait qui, points de
 * suspension compris, n'en dépasse jamais 240 et ne coupe aucun mot. Le texte
 * intégral s'ouvre par « Lire la suite » : l'extrait n'est qu'un affichage, il
 * n'est écrit nulle part.
 *
 * On compte des points de code Unicode, comme `countLifeStoryCodePoints`.
 */
export const LIFE_STORY_EXCERPT_MAX = 240;

const ELLIPSIS = "…";
/** Ce qui ne termine pas un extrait : une ponctuation ouvrante ou suspendue. */
const HANGING_END = /[\s,;:.…!?¡¿«“"(\[\-–—]+$/u;

/** `null` : le texte tient en entier, rien à ouvrir. `text` est normalisé. */
export function lifeStoryExcerpt(text: string, max: number = LIFE_STORY_EXCERPT_MAX): string | null {
  const points = Array.from(text);
  if (points.length <= max) return null;
  const room = max - ELLIPSIS.length;
  const head = points.slice(0, room).join("");
  // Coupe au dernier blanc, sauf si la suite commence justement par un blanc.
  const lastSpace = points[room] === " " ? head.length : head.lastIndexOf(" ");
  const words = head.slice(0, Math.max(0, lastSpace)).replace(HANGING_END, "");
  // Un premier mot plus long que l'extrait à lui seul : aucun mot entier ne
  // tient. Il est montré jusqu'à la place disponible, entre deux signes complets.
  return `${words === "" ? wholeSigns(text, room) : words}${ELLIPSIS}`;
}

/** Jamais au milieu d'un emoji composé ou d'une lettre accentuée. */
function wholeSigns(text: string, room: number): string {
  if (typeof Intl.Segmenter !== "function") return Array.from(text).slice(0, room).join("");
  let kept = "";
  let count = 0;
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)) {
    count += Array.from(segment).length;
    if (count > room) break;
    kept += segment;
  }
  return kept;
}
