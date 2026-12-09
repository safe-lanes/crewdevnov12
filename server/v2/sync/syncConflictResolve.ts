// Settling a conflict from the review screen (G17, decision of 8 Dec 2026).
//
// A conflict in sync_conflict_log is what sync did when a change arrived while the other side had
// a change of its own. Sync decides by the ownership rules; a person can now look at it and
//   resolve  choose which of the two values the record should have (field conflicts only),
//   dismiss  say "seen, nothing to do" (any conflict, also many at once),
//   reopen   put a dismissed conflict back.
//
// Choosing a value never edits a conflict row's values. It does three things in ONE transaction:
//   1. writes the chosen value to the record,
//   2. writes a NEW sync_field_log row for it, even when the record already holds that value
//      ("re-assert"). That is what carries the decision to the other side, and it also heals two
//      sides that have drifted apart (G9: the owner's older edit lost to the other side's later
//      one on one side only, so the sides disagree and neither logged a conflict about it),
//   3. marks the conflict resolved with who, when and which side was chosen, and closes older
//      open conflicts of the same field (the decision made them moot).
// The values come from the conflict row on the server, never from the request.
//
// Rules:
//   - only an open conflict about one field of a BOTH_EDITABLE table the sync logs itself;
//   - the record must still exist and not be soft deleted;
//   - the field must be one sync may write (applier rule, isSyncableField);
//   - ownership (fieldOwnership.ts): a side cannot set a value on a field the OTHER side owns.
//     It may accept the owner's value or dismiss. The owner (and any field with no owner) may
//     choose either value.
// A table that logs its own changes with a database trigger is refused (the trigger, not this
// code, would have to write the log): edit the record, then dismiss the conflict.

import { sql } from "drizzle-orm";
import { isSyncableField, tableColumns } from "./syncApplier";
import { fieldOwner, roleOfInstance, type FieldOwner } from "./fieldOwnership";
import {
  CONFLICT_COLUMNS, addRecordLabels, lookupUserNames, mapConflict, type ConflictItem,
} from "./syncHistory";
import type { Queryable } from "./syncRepository";
import { getEffectiveInstanceId } from "./syncRole";
import { SyncRequestError, type Db } from "./syncService";
import { getTableSyncConfig, requiresFieldLogging, type TableSyncConfig } from "./syncConfig";

export const NOTE_MAX_CHARS = 500;
// One dismiss call takes at most this many conflicts (the screen sends one page of them).
export const DISMISS_MAX_IDS = 200;

export type Choice = "local" | "incoming";

// The signed-in person doing it: their user id and, when it is known, their name at that time.
export interface ConflictActor {
  userId: string | null;
  name: string | null;
}

export interface ConflictDetail extends ConflictItem {
  // What the record holds now (null when it is empty, or the record cannot be read).
  currentValue: string | null;
  // Whether the conflict can be settled now, and when not, why not.
  canResolve: boolean;
  cannotResolveReason: string | null;
  // Which of the two values this side may choose (see the ownership rule above).
  allowedChoices: Choice[];
  // Who owns the field (ship, office) when that is known, and which side this database is.
  fieldOwner: FieldOwner | null;
  thisSide: FieldOwner;
}

const rowsOf = (res: any): any[] => res?.rows ?? res ?? [];

// ------------------------------------------------------------------ input

export function parseConflictId(value: unknown): number {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^\d{1,15}$/.test(text)) throw new SyncRequestError(400, "The conflict id must be a number.");
  return Number(text);
}

export function parseChoice(value: unknown): Choice {
  if (value !== "local" && value !== "incoming") throw new SyncRequestError(400, "choice must be 'local' or 'incoming'.");
  return value;
}

export function cleanNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new SyncRequestError(400, "note must be text.");
  const text = value.trim();
  if (text.length > NOTE_MAX_CHARS) throw new SyncRequestError(400, `note must be at most ${NOTE_MAX_CHARS} characters.`);
  return text === "" ? null : text;
}

export function parseIds(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0) throw new SyncRequestError(400, "ids must be a list of conflict ids.");
  if (value.length > DISMISS_MAX_IDS) throw new SyncRequestError(400, `At most ${DISMISS_MAX_IDS} conflicts at a time.`);
  return [...new Set(value.map(parseConflictId))];
}

// ------------------------------------------------------------------- reads

async function loadConflict(db: Queryable, id: number, lock: boolean): Promise<Record<string, any>> {
  const rows = rowsOf(await db.execute(sql`
    SELECT ${CONFLICT_COLUMNS} FROM sync_conflict_log WHERE id = ${id} ${lock ? sql`FOR UPDATE` : sql``}
  `));
  if (!rows[0]) throw new SyncRequestError(404, "That conflict does not exist.");
  return rows[0];
}

interface Settle {
  cfg: TableSyncConfig;
  // What the record holds now, as text, and its vessel (the log of the change carries it).
  current: string | null;
  vesselId: string | null;
  thisSide: FieldOwner;
  owner: FieldOwner | null;
  allowed: Choice[];
}
type Assessment = { ok: true; settle: Settle } | { ok: false; reason: string; thisSide: FieldOwner; owner: FieldOwner | null };

// Whether this conflict can be settled now, and with what. `forUpdate` locks the record's row.
async function assess(tx: Queryable, r: Record<string, any>, forUpdate: boolean): Promise<Assessment> {
  const thisSide = roleOfInstance(await getEffectiveInstanceId(tx));
  const owner = r.field_name ? fieldOwner(String(r.table_name), String(r.field_name)) : null;
  const no = (reason: string): Assessment => ({ ok: false, reason, thisSide, owner });

  if (r.status === "resolved") return no("This conflict is already resolved.");
  if (r.status === "dismissed") return no("This conflict was dismissed. Open it again to decide.");
  if (!r.field_name) {
    return no("This conflict is about a whole record, so there is no value to choose. Dismiss it once you have looked at it.");
  }
  const table = String(r.table_name);
  const cfg = await getTableSyncConfig(tx, table);
  if (!cfg || cfg.category !== "BOTH_EDITABLE") return no("This data is no longer edited on both sides, so a value cannot be chosen here.");
  if (!(await requiresFieldLogging(tx, table))) {
    return no("This data records its own changes in the database. Change the record itself, then dismiss this conflict.");
  }
  let cols: Set<string>;
  try {
    cols = await tableColumns(tx, table);
  } catch {
    return no("This data is not available here.");
  }
  const field = String(r.field_name);
  if (!isSyncableField(cfg, cols, field)) return no("This field is not synced, so it cannot be set from here.");

  const vesselColumn = cfg.scopeMode === "own" && cfg.vesselColumn && cols.has(cfg.vesselColumn) ? cfg.vesselColumn : null;
  const found = rowsOf(await tx.execute(sql`
    SELECT ${sql.identifier(field)}::text AS current_value,
           ${vesselColumn ? sql`${sql.identifier(vesselColumn)}::text` : sql`NULL::text`} AS vessel_value,
           COALESCE((to_jsonb(t) ->> 'is_deleted')::boolean, false) AS is_deleted
    FROM ${sql.identifier(table)} t
    WHERE ${sql.identifier(cfg.identityColumn)}::text = ${String(r.row_uuid)}
    ${forUpdate ? sql`FOR UPDATE` : sql``}
  `));
  if (!found[0]) return no("The record no longer exists here.");
  if (found[0].is_deleted === true) return no("The record was deleted, so its value cannot be changed.");

  // The other side's owner keeps the last word: this side may accept the owner's value, not replace it.
  const allowed: Choice[] = owner !== null && owner !== thisSide ? ["incoming"] : ["local", "incoming"];
  return {
    ok: true,
    settle: { cfg, current: found[0].current_value ?? null, vesselId: found[0].vessel_value ?? null, thisSide, owner, allowed },
  };
}

// One conflict with its full values, the record it is about and whether it can be settled now.
export async function getConflictDetail(db: Queryable, id: number): Promise<ConflictDetail> {
  const r = await loadConflict(db, id, false);
  const a = await assess(db, r, false);
  const names = await lookupUserNames(db, [r.local_changed_by, r.incoming_changed_by, r.resolved_by_user_id]);
  const item = mapConflict(r, names, null);
  await addRecordLabels(db, [item]);
  return {
    ...item,
    currentValue: a.ok ? a.settle.current : null,
    canResolve: a.ok,
    cannotResolveReason: a.ok ? null : a.reason,
    allowedChoices: a.ok ? a.settle.allowed : [],
    fieldOwner: a.ok ? a.settle.owner : a.owner,
    thisSide: a.ok ? a.settle.thisSide : a.thisSide,
  };
}

// ----------------------------------------------------------------- resolve

function pgCode(err: any): string | undefined {
  return (err?.cause ?? err)?.code ?? err?.code;
}

// The database refusing the chosen value is a 409 with a plain reason, not a 500.
function writeError(err: any): unknown {
  const code = pgCode(err);
  if (code === "23502") return new SyncRequestError(409, "This field cannot be empty, so the empty value cannot be chosen.");
  if (code && /^(22|23)/.test(code)) {
    return new SyncRequestError(409, "The database refused this value for the record (it does not fit the field or breaks a rule on the record).");
  }
  return err;
}

export interface ResolveResult {
  conflict: ConflictItem;
  // Older open conflicts about the same field that the decision closed.
  closedTogether: number;
}

export async function resolveConflict(
  db: Db, id: number, input: { choice?: unknown; note?: unknown }, actor: ConflictActor,
): Promise<ResolveResult> {
  const choice = parseChoice(input.choice);
  const note = cleanNote(input.note);

  const closedTogether = await db.transaction(async (tx) => {
    const r = await loadConflict(tx, id, true);
    const a = await assess(tx, r, true);
    if (!a.ok) throw new SyncRequestError(409, a.reason);
    const { cfg, current, vesselId, owner, allowed } = a.settle;
    if (!allowed.includes(choice)) {
      throw new SyncRequestError(
        409,
        `The ${owner} owns this field, so only the ${owner} can set a different value. You can accept the ${owner}'s value, or dismiss this conflict.`,
      );
    }
    const field = String(r.field_name);
    const chosen: string | null = (choice === "local" ? r.local_value : r.incoming_value) ?? null;

    // 1. the record (updated_at is set here as well as by the table's trigger)
    try {
      const done = rowsOf(await tx.execute(sql`
        UPDATE ${sql.identifier(cfg.tableName)}
        SET ${sql.identifier(field)} = ${chosen}, updated_at = now()
        WHERE ${sql.identifier(cfg.identityColumn)}::text = ${String(r.row_uuid)}
        RETURNING 1 AS done
      `));
      if (done.length === 0) throw new SyncRequestError(409, "The record no longer exists here.");
    } catch (err) {
      throw writeError(err);
    }

    // 2. the change, logged as a new one so it reaches the other side
    const instanceId = await getEffectiveInstanceId(tx);
    await tx.execute(sql`
      INSERT INTO sync_field_log
        (instance_id, table_name, row_uuid, field_name, op, old_value, new_value, vessel_id, changed_by_user_id)
      VALUES
        (${instanceId}, ${cfg.tableName}, ${String(r.row_uuid)}, ${field}, 'U', ${current}, ${chosen},
         ${vesselId}, ${actor.userId ?? "system"})
    `);

    // 3. the conflict, and the older ones about the same field
    await tx.execute(sql`
      UPDATE sync_conflict_log
      SET status = 'resolved', resolved_choice = ${choice}, resolved_by_user_id = ${actor.userId},
          resolved_by_name = ${actor.name}, resolved_at = now(), resolution_note = ${note}
      WHERE id = ${id}
    `);
    const closed = rowsOf(await tx.execute(sql`
      UPDATE sync_conflict_log
      SET status = 'resolved', resolved_by_user_id = ${actor.userId}, resolved_by_name = ${actor.name},
          resolved_at = now(), resolution_note = ${`Closed together with conflict #${id}.`}
      WHERE status = 'open' AND table_name = ${String(r.table_name)} AND row_uuid = ${String(r.row_uuid)}
        AND field_name = ${field} AND id < ${id}
      RETURNING id
    `));
    return closed.length;
  });

  console.log(`[Sync] Conflict #${id} resolved by ${actor.name ?? actor.userId ?? "unknown"}: ${choice === "local" ? "this side's" : "the other side's"} value chosen.`);
  return { conflict: await readItem(db, id), closedTogether };
}

async function readItem(db: Queryable, id: number): Promise<ConflictItem> {
  const r = await loadConflict(db, id, false);
  const names = await lookupUserNames(db, [r.local_changed_by, r.incoming_changed_by, r.resolved_by_user_id]);
  const item = mapConflict(r, names, null);
  await addRecordLabels(db, [item]);
  return item;
}

// ----------------------------------------------------------- dismiss, reopen

// Marks open conflicts as seen. A conflict that is not open (already settled, or no such id) is
// counted as skipped, not an error, so a list that went stale on screen still works.
export async function dismissConflicts(
  db: Queryable, ids: number[], actor: ConflictActor, note: unknown,
): Promise<{ dismissed: number; skipped: number }> {
  const text = cleanNote(note);
  const list = sql.join(ids.map((i) => sql`${i}::bigint`), sql`, `);
  const done = rowsOf(await db.execute(sql`
    UPDATE sync_conflict_log
    SET status = 'dismissed', resolved_choice = NULL, resolved_by_user_id = ${actor.userId},
        resolved_by_name = ${actor.name}, resolved_at = now(), resolution_note = ${text}
    WHERE status = 'open' AND id IN (${list})
    RETURNING id
  `));
  return { dismissed: done.length, skipped: ids.length - done.length };
}

// A dismissed conflict goes back to open. A resolved one cannot: its value was written and sent.
export async function reopenConflict(db: Queryable, id: number): Promise<ConflictItem> {
  const done = rowsOf(await db.execute(sql`
    UPDATE sync_conflict_log
    SET status = 'open', resolved_choice = NULL, resolved_by_user_id = NULL, resolved_by_name = NULL,
        resolved_at = NULL, resolution_note = NULL
    WHERE id = ${id} AND status = 'dismissed'
    RETURNING id
  `));
  if (done.length === 0) {
    const r = await loadConflict(db, id, false); // 404 when there is no such conflict
    throw new SyncRequestError(
      409,
      r.status === "resolved" ? "A resolved conflict cannot be opened again; its value was already written and sent." : "This conflict is already open.",
    );
  }
  return readItem(db, id);
}
