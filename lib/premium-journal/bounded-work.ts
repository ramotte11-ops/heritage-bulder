// QG-QUAL-01 — Travail borné d'un passage du journal : plusieurs entrées à la
// fois, et une échéance qui rend la main même si une dépendance reste muette.
// Une fonction planifiée est coupée par la plateforme : s'arrêter soi-même
// laisse une trace, être coupé n'en laisse aucune.

/** Entrées traitées à la fois par passage (chacune fait un à quatre appels successifs). */
export const PARALLEL = 12;

/** Attend `task` ; rejette dès l'échéance sans attendre une réponse qui ne vient pas. */
export async function untilStopped<T>(task: Promise<T>, stop?: AbortSignal): Promise<T> {
  if (!stop) return task;
  let onStop!: () => void;
  const stopped = new Promise<never>((_resolve, reject) => {
    onStop = () => reject(new Error("premium journal: pass deadline reached"));
    if (stop.aborted) onStop();
    else stop.addEventListener("abort", onStop, { once: true });
  });
  try {
    return await Promise.race([task, stopped]);
  } finally {
    stop.removeEventListener("abort", onStop);
  }
}

/** Traite `items`, `PARALLEL` au plus à la fois ; rend ceux que l'échéance a laissés inachevés. */
export async function inParallel<T>(items: readonly T[], each: (item: T) => Promise<void>, stop?: AbortSignal): Promise<T[]> {
  const left = new Set(items.keys());
  let next = 0;
  const worker = async () => {
    while (next < items.length && !stop?.aborted) {
      const index = next;
      next += 1;
      await each(items[index]);
      left.delete(index);
    }
  };
  try {
    await untilStopped(Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, worker)), stop);
  } catch (error) {
    if (!stop?.aborted) throw error;
  }
  return [...left].map((index) => items[index]);
}
