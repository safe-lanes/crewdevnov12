import type { Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { getScreeningDb } from "./screeningDb";
import { submissionActor, SubmissionStampError } from "./submissionStamp";

/** Identity and dates are never part of a comment write payload, even if echoed unchanged. */
export function commentAnswers(body: unknown) {
  if (!body || typeof body !== "object" || Array.isArray(body)
    || Object.keys(body).some(key => !["fieldKey", "commentText"].includes(key)))
    throw new SubmissionStampError(400, "Comment authors and dates are recorded from sign-in. Reload the form and try again.");
  const values = body as Record<string, unknown>;
  if (Object.values(values).some(value => value !== null && typeof value !== "string"))
    throw new SubmissionStampError(400, "The comment could not be saved. Check its text and try again.");
  return values;
}

export function commentStamp(actor: { uuid: string; name: string; designation: string }, editing: boolean) {
  return editing ? { editorUuid: actor.uuid, editorName: actor.name, editorDesignation: actor.designation, editedAt: new Date() }
    : { authorUuid: actor.uuid, authorName: actor.name, authorDesignation: actor.designation, authoredAt: new Date() };
}

/** Called only inside the existing candidate/tab-authorized transaction. */
export function verifiedCommentHandler(section: number, editing: boolean) {
  return async (req: Request, res: Response) => {
    const values = commentAnswers(req.body);
    const actor = (await submissionActor(req, true))!;
    const data = { ...values, ...commentStamp(actor, editing), updatedByUuid: actor.uuid };
    const table = sql.identifier(`screening_b${section}_comments`);
    const columns = (input: Record<string, unknown>) => Object.entries(input).map(([key, value]) =>
      [sql.identifier(key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`)), value] as const);
    let result;
    if (editing) {
      result = await getScreeningDb().execute(sql`UPDATE ${table} SET
        ${sql.join(columns(data).map(([key, value]) => sql`${key}=${value}`), sql`,`)}, updated_at=now()
        WHERE comment_uuid=${req.params.commentUuid} AND NOT is_deleted RETURNING *`);
    } else {
      const insert = columns({ commentUuid: randomUUID(), [`b${section}Uuid`]: req.params[`b${section}Uuid`],
        ...data, createdByUuid: actor.uuid });
      result = await getScreeningDb().execute(sql`INSERT INTO ${table}
        (${sql.join(insert.map(([key]) => key), sql`,`)})
        VALUES (${sql.join(insert.map(([, value]) => sql`${value}`), sql`,`)}) RETURNING *`);
    }
    const row = result.rows[0];
    if (!row) throw new SubmissionStampError(404, "This comment is no longer available. Reload the form.");
    return res.status(editing ? 200 : 201).json(Object.fromEntries(Object.entries(row)
      .map(([key, value]) => [key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), value])));
  };
}
