import '@testing-library/jest-dom';

// Node 25 ships its own global `localStorage`, and without a
// `--localstorage-file` it is an object with no methods. It shadows jsdom's
// working one, so anything that reads storage in a test (the Supabase auth
// client does, on its first auth subscription) fails with
// "storage.getItem is not a function" as an unhandled rejection. Where the
// global is unusable, replace it with a small in-memory Storage.
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key: string) => (items.has(key) ? items.get(key)! : null),
    key: (index: number) => Array.from(items.keys())[index] ?? null,
    removeItem: (key: string) => void items.delete(key),
    setItem: (key: string, value: string) => void items.set(key, String(value)),
  };
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  const current = (globalThis as Record<string, unknown>)[name] as Storage | undefined;
  if (typeof current?.getItem !== 'function') {
    const replacement = memoryStorage();
    Object.defineProperty(globalThis, name, { value: replacement, configurable: true, writable: true });
    if (typeof window !== 'undefined') {
      Object.defineProperty(window, name, { value: replacement, configurable: true, writable: true });
    }
  }
}
