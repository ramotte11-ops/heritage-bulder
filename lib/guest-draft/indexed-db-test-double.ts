/**
 * Test only — the few IndexedDB operations the guest store uses, in memory,
 * so that its real key and transaction code runs in unit tests. Real browser
 * behaviour is checked in a browser, not here.
 */
export function memoryIndexedDb(): IDBFactory {
  const stores = new Map<string, Map<string, unknown>>();

  function transaction() {
    const events = new EventTarget();
    let pending = 0;
    let settled = false;
    const settleSoon = () => setTimeout(() => {
      if (pending > 0 || settled) return;
      settled = true;
      events.dispatchEvent(new Event("complete"));
    });
    const request = <T>(run: () => T) => {
      const target = Object.assign(new EventTarget(), { result: undefined as T | undefined });
      pending += 1;
      queueMicrotask(() => {
        target.result = run();
        target.dispatchEvent(new Event("success"));
        pending -= 1;
        settleSoon();
      });
      return target;
    };
    settleSoon();
    return Object.assign(events, {
      objectStore(name: string) {
        const records = stores.get(name)!;
        const sorted = () => [...records.keys()].sort();
        return {
          get: (key: string) => request(() => structuredClone(records.get(key))),
          put: (value: unknown, key: string) => request(() => void records.set(key, structuredClone(value))),
          add: (value: unknown, key: string) => request(() => void records.set(key, structuredClone(value))),
          delete: (key: string) => request(() => void records.delete(key)),
          getAll: () => request(() => sorted().map((key) => structuredClone(records.get(key)))),
          getAllKeys: () => request(sorted),
        };
      },
    });
  }

  return {
    open() {
      const request = Object.assign(new EventTarget(), {
        result: Object.assign(new EventTarget(), {
          objectStoreNames: { contains: (name: string) => stores.has(name) },
          createObjectStore: (name: string) => void stores.set(name, new Map()),
          transaction,
          close() {},
        }),
      });
      setTimeout(() => {
        request.dispatchEvent(new Event("upgradeneeded"));
        request.dispatchEvent(new Event("success"));
      });
      return request;
    },
  } as unknown as IDBFactory;
}
