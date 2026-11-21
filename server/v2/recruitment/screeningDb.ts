import { AsyncLocalStorage } from "node:async_hooks";
import { getDb } from "../db";

const scope = new AsyncLocalStorage<{ base: any; tx: any; active: boolean }>();
export function getScreeningDb() {
  const base = getDb(), current = scope.getStore();
  if (!current) return base;
  if (!current.active || current.base !== base) throw Error("Screening transaction context is not valid.");
  return current.tx;
}
export async function withScreeningTransaction<T>(base: any, tx: any, work: () => Promise<T>): Promise<T> {
  const current = { base, tx, active: true };
  try { return await scope.run(current, work); }
  finally { current.active = false; }
}
