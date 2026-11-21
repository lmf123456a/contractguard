import type { StorageLike } from '../../src/audit/types';

export const AUDIT_KEY = 'contractguard.audit.v1';

export function memoryStorage(options?: { failOnWrite?: boolean }): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (options?.failOnWrite) throw new Error('QuotaExceededError');
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

export function rawStorageText(storage: StorageLike): string | null {
  return storage.getItem(AUDIT_KEY);
}
