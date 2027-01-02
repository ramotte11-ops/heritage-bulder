/**
 * COR-01 — the Hero first, then each rubrique's decor as the reader comes
 * near it.
 *
 * Every rubrique after the first leaves the server with `data-decor="wait"`:
 * MemorialCards.module.css then sets `--decor-gate: none` on it, and the
 * decors written by `decorLayers` are not requested. Here:
 *
 * 1. `wait` becomes `held` (same effect, without the style sheet's own time
 *    limit, which only exists for a page whose script never runs);
 * 2. once the Hero's artwork and the family's photo are in — or failed, or
 *    took too long, or the reader scrolls — the rubriques are observed;
 * 3. a rubrique within one screen of the viewport loses the attribute, for
 *    good: its decor loads before it is reached and is never withdrawn.
 *
 * Nothing is hidden: texts, photographs and layout are untouched.
 */

/** Beyond this, a slow Hero no longer holds the rubrique already in sight. */
export const HERO_FIRST_MAX_MS = 4000;
const AHEAD = "100% 0px";

export function openDecorsOnApproach(root: HTMLElement): () => void {
  const [hero, ...later] = Array.from(root.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el.hasAttribute("data-memorial-section"));
  const open = (section: HTMLElement) => section.removeAttribute("data-decor");
  if (hero === undefined || later.length === 0) return () => {};
  if (typeof IntersectionObserver !== "function") {
    later.forEach(open);
    return () => {};
  }

  for (const section of later) section.setAttribute("data-decor", "held");

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        open(target as HTMLElement);
      }
    },
    { rootMargin: AHEAD },
  );
  const openAll = () => {
    observer.disconnect();
    later.forEach(open);
  };

  const pending = new Set<HTMLImageElement>();
  const settled = (event: Event) => {
    pending.delete(event.currentTarget as HTMLImageElement);
    if (pending.size === 0) start();
  };
  const release = () => {
    clearTimeout(timer);
    window.removeEventListener("scroll", start);
    for (const image of hero.querySelectorAll("img")) {
      image.removeEventListener("load", settled);
      image.removeEventListener("error", settled);
    }
  };
  let started = false;
  function start() {
    if (started) return;
    started = true;
    release();
    for (const section of later) observer.observe(section);
  }
  const timer = setTimeout(start, HERO_FIRST_MAX_MS);

  window.addEventListener("scroll", start, { passive: true });
  window.addEventListener("beforeprint", openAll);
  if (hero.getBoundingClientRect().bottom > 0) {
    for (const image of hero.querySelectorAll("img")) {
      // Only what is drawn here: the other format's copies are `display: none`.
      if (image.complete || image.getClientRects().length === 0) continue;
      pending.add(image);
      image.addEventListener("load", settled);
      image.addEventListener("error", settled);
    }
  }
  if (pending.size === 0) start();

  return () => {
    release();
    observer.disconnect();
    window.removeEventListener("beforeprint", openAll);
    // Another appearance is taking these sections' place. React runs this
    // BEFORE the new renderers measure themselves: held only afterwards, their
    // decors were already on their way — the phone's too, in Firefox, which
    // styles a container query once before it knows the container's width.
    for (const section of later) section.setAttribute("data-decor", "held");
  };
}
