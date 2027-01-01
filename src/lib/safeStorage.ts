const memoryFallback = new Map<string, string>();

/**
 * Safe browser storage wrapper that guards every localStorage call with try/catch
 * and degrades cleanly to an in-memory Map in private browsing, sandboxed iframes, or quota exhaustion.
 */
export const safeStorage = {
  getItem(key: string): string | null {
    if (typeof window !== 'undefined') {
      try {
        const value = window.localStorage.getItem(key);
        if (value !== null) return value;
      } catch {
        // Fallback to in-memory store
      }
    }
    return memoryFallback.has(key) ? memoryFallback.get(key)! : null;
  },

  setItem(key: string, value: string): void {
    memoryFallback.set(key, value);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Keep in-memory fallback silently
      }
    }
  },

  removeItem(key: string): void {
    memoryFallback.delete(key);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    }
  },

  clearFallback(): void {
    memoryFallback.clear();
  },
};
