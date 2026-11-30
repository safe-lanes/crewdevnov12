import { AsyncLocalStorage } from "node:async_hooks";

const scope = new AsyncLocalStorage<{ base: any; db: any }>();
export function crewWriteDb(base: any) {
  const current = scope.getStore();
  if (!current) return base;
  if (current.base !== base) throw new Error("Tenant changed during crew write");
  return current.db;
}
export function withCrewWriteDb<T>(base: any, db: any, work: () => T): T {
  return scope.run({ base, db }, work);
}
