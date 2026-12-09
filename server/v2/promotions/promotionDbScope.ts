import { AsyncLocalStorage } from "node:async_hooks";

// Keep all existing repositories on the same tenant transaction during a
// promotion write. This serializes target changes against saves/submission.
const scope = new AsyncLocalStorage<{ baseDb: any; db: any }>();
export function scopedPromotionDb(baseDb: any) {
  const current = scope.getStore();
  if (!current) return baseDb;
  if (current.baseDb !== baseDb) throw new Error("Tenant changed during promotion write");
  return current.db;
}
export async function withPromotionDb<T>(baseDb: any, db: any, work: () => Promise<T>): Promise<T> {
  return scope.run({ baseDb, db }, work);
}
