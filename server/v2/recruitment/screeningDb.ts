import { AsyncLocalStorage } from "node:async_hooks";
import { getDb } from "../db";

export type ScreeningEffects = { commit: Array<() => Promise<void>>; rollback: Array<() => Promise<void>> };
const scope = new AsyncLocalStorage<{ base: any; tx: any; active: boolean; effects: ScreeningEffects }>();
export function getScreeningDb() {
  const base = getDb(), current = scope.getStore();
  if (!current) return base;
  if (!current.active || current.base !== base) throw Error("Screening transaction context is not valid.");
  return current.tx;
}
export async function withScreeningTransaction<T>(base: any, tx: any, work: () => Promise<T>,
  effects: ScreeningEffects = { commit: [], rollback: [] }): Promise<T> {
  const current = { base, tx, active: true, effects };
  try { return await scope.run(current, work); }
  finally { current.active = false; }
}
export function onScreeningRollback(work: () => Promise<void>) {
  const current = scope.getStore();
  if (!current?.active) throw Error("A file write requires an active screening transaction.");
  current.effects.rollback.push(work);
}
export async function onScreeningCommit(work: () => Promise<void>) {
  const current = scope.getStore();
  if (!current) { await work(); return; }
  if (!current.active) throw Error("Screening transaction has ended.");
  current.effects.commit.push(work);
}
