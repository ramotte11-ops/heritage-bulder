/**
 * UX-B — the browser's Back and Forward, heard before the App Router.
 *
 * Browsers call the window's `popstate` listeners in the order they were
 * added (capture makes no difference on the window itself), and the App
 * Router adds its own as soon as it hydrates: it would already have changed
 * the screen when the Builder's guard is told. So one listener is added
 * before hydration (`instrumentation-client.ts`) and hands the event to the
 * guard in place, if any. Without a guard it does nothing at all.
 */
type PopstateHandler = (event: PopStateEvent) => void;

const RELAY = Symbol.for("heritage.popstateRelay");
type RelayWindow = Window & { [RELAY]?: { handler: PopstateHandler | null } };

function relay(): { handler: PopstateHandler | null } {
  const host = window as RelayWindow;
  const present = host[RELAY];
  if (present !== undefined) return present;
  const created: { handler: PopstateHandler | null } = { handler: null };
  host[RELAY] = created;
  window.addEventListener("popstate", (event) => created.handler?.(event));
  return created;
}

export function installPopstateRelay(): void {
  relay();
}

/** Puts a guard in place; the returned function removes it. */
export function guardPopstate(handler: PopstateHandler): () => void {
  const target = relay();
  target.handler = handler;
  return () => {
    if (target.handler === handler) target.handler = null;
  };
}
