/**
 * A small in-memory IndexedDB with what the package cache uses: versioned
 * opening with an upgrade, one object store, `get`, `put` and `clear`. Values
 * are cloned, as the real one does. jsdom and Node.js have none.
 */
export function fakeIndexedDb({ blocked = false, failing = false } = {}) {
  const databases = new Map();
  const later = action => queueMicrotask(action);

  const open = (name, version) => {
    const request = {};
    later(() => {
      if (failing) {
        request.error = new Error('synthetic IndexedDB failure');
        request.onerror?.();
        return;
      }
      if (blocked) request.onblocked?.();
      const stored = databases.get(name) || { version: 0, stores: new Map() };
      databases.set(name, stored);
      request.result = {
        get objectStoreNames() { return [...stored.stores.keys()]; },
        createObjectStore: store => stored.stores.set(store, new Map()),
        deleteObjectStore: store => stored.stores.delete(store),
        close() { databases.closed = (databases.closed || 0) + 1; },
        transaction(store) {
          const values = stored.stores.get(store);
          const transaction = {};
          const run = action => {
            const pending = {};
            later(() => {
              pending.result = action();
              transaction.oncomplete?.();
            });
            return pending;
          };
          transaction.objectStore = () => ({
            get: key => run(() => structuredClone(values.get(key))),
            put: (value, key) => {
              const copy = structuredClone(value);
              return run(() => void values.set(key, copy));
            },
            clear: () => run(() => values.clear())
          });
          return transaction;
        }
      };
      if (stored.version < version) {
        stored.version = version;
        request.onupgradeneeded?.();
      }
      request.onsuccess?.();
    });
    return request;
  };
  return { open, databases };
}
