/**
 * Tiny TTL cache for expensive, non-critical aggregates (dashboards).
 * Per-process memory; values are at most `ttlMs` stale. Never used for money
 * that drives actions — payments always read live rows under locks.
 */
const store = new Map<string, { at: number; value: unknown }>();

export async function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  store.set(key, { at: Date.now(), value });
  if (store.size > 500) for (const [k, v] of store) if (Date.now() - v.at > ttlMs) store.delete(k);
  return value;
}

export function invalidate(prefix = "") {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
