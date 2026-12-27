// Journal en mémoire : répétition de restauration (restore-rehearsal.ts) et
// bancs de test. Aucune lecture ni écriture distante.
import type { JournalStore } from "./premium-journal";

/** Journal en mémoire : mêmes écritures conditionnelles que Netlify Blobs. */
export function journalInMemory(values: Map<string, { data: string; etag: string }> = new Map()): JournalStore {
  let version = 0;
  return {
    async set(key, value, options) {
      const current = values.get(key);
      if ("onlyIfNew" in options ? current !== undefined : current?.etag !== options.onlyIfMatch) return { modified: false };
      version += 1;
      values.set(key, { data: value, etag: `"memoire-${version}"` });
      return { modified: true, etag: `"memoire-${version}"` };
    },
    async getWithMetadata(key) {
      return values.get(key) ?? null;
    },
    async list({ prefix }) {
      return { blobs: [...values.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}
