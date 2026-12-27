// Journal en mémoire pour les tests d'énumération et de durée : écritures
// conditionnelles et lectures fortes comme Netlify Blobs, avec le délai voulu
// par appel. Le vrai client reste éprouvé par le banc lib/blobs/testing.
import type { JournalStore } from "../premium-journal";

export type StoreDelays = { list?: number; read?: number; write?: number };

export const pause = (ms: number) => (ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

export function memoryJournalStore({ list = 0, read = 0, write = 0 }: StoreDelays = {}) {
  const values = new Map<string, { data: string; etag: string }>();
  let version = 0;
  const calls = { list: 0, read: 0, write: 0 };
  const store: JournalStore = {
    async set(key, value, options) {
      calls.write += 1;
      await pause(write);
      const current = values.get(key);
      if ("onlyIfNew" in options ? current !== undefined : current?.etag !== options.onlyIfMatch) return { modified: false };
      version += 1;
      values.set(key, { data: value, etag: `"${version}"` });
      return { modified: true, etag: `"${version}"` };
    },
    async getWithMetadata(key) {
      calls.read += 1;
      await pause(read);
      return values.get(key) ?? null;
    },
    async list({ prefix }) {
      calls.list += 1;
      await pause(list);
      return { blobs: [...values.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
  return { store, values, calls };
}
