// Journal en mémoire pour les tests d'énumération et de durée : écritures
// conditionnelles et lectures fortes comme Netlify Blobs, avec le délai voulu
// par appel. Le vrai client reste éprouvé par le banc lib/blobs/testing.
import type { JournalStore } from "../premium-journal";
import { journalInMemory } from "../memory-journal";

export type StoreDelays = { list?: number; read?: number; write?: number };

export const pause = (ms: number) => (ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

export function memoryJournalStore({ list = 0, read = 0, write = 0 }: StoreDelays = {}) {
  const values = new Map<string, { data: string; etag: string }>();
  const memory = journalInMemory(values);
  const calls = { list: 0, read: 0, write: 0 };
  const store: JournalStore = {
    async set(key, value, options) {
      calls.write += 1;
      await pause(write);
      return memory.set(key, value, options);
    },
    async getWithMetadata(key, options) {
      calls.read += 1;
      await pause(read);
      return memory.getWithMetadata(key, options);
    },
    async list(options) {
      calls.list += 1;
      await pause(list);
      return memory.list(options);
    },
  };
  return { store, values, calls };
}
