import { CREW_SECTIONS, type CrewFormField, type CrewSectionKey } from "../../../shared/v2/crew-app/sections";
import type { CrewFieldValues } from "../../../shared/v2/crew-app/types";
import { localDay, toDay } from "../crew-mobile/services/expiryStatus";

/** Field name -> message for the crew member. */
export type FieldErrors = Record<string, string>;

const MAX_TEXT = 200;
const MAX_MULTILINE = 500;

const fieldsOf = (section: CrewSectionKey): CrewFormField[] => CREW_SECTIONS[section].fields;

/** The editable fields of a saved row, in the form the app sends them back. */
export function toFormValues(section: CrewSectionKey, row: object | null | undefined): CrewFieldValues {
  const saved = new Map<string, unknown>(Object.entries(row ?? {}));
  return Object.fromEntries(
    fieldsOf(section).map(({ name, type }) => {
      const value = saved.get(name);
      const text = value == null ? null : String(value).trim() || null;
      return [name, type === "day" ? toDay(text) : text];
    }),
  );
}

function checkField(field: CrewFormField, value: string | null, today: string): string | null {
  if (value === null) return field.required ? `${field.label} is required.` : null;
  if (value.length > (field.type === "multiline" ? MAX_MULTILINE : MAX_TEXT)) return `${field.label} is too long.`;
  switch (field.type) {
    case "number":
      return /^\d{1,4}(\.\d{1,2})?$/.test(value) ? null : `${field.label} must be a number.`;
    case "choice":
      return field.options?.includes(value) ? null : `Choose a ${field.label.toLowerCase()} from the list.`;
    case "day":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !isCalendarDay(value)) return `${field.label} is not a valid date.`;
      if (field.range === "past" && value > today) return `${field.label} cannot be a future date.`;
      if (field.range === "future" && value < today) return `${field.label} cannot be a past date.`;
      return null;
    default:
      return null;
  }
}

function isCalendarDay(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * Keeps only the fields that differ from the saved record and checks those. A value that was
 * already saved is never refused, so an old record can still be corrected field by field.
 */
export function readChanges(
  section: CrewSectionKey,
  input: CrewFieldValues,
  current: CrewFieldValues,
  creating: boolean,
  today = localDay(new Date()),
): { changes: CrewFieldValues; errors: FieldErrors } {
  const changes: CrewFieldValues = {};
  const errors: FieldErrors = {};
  const fields = new Map(fieldsOf(section).map((field) => [field.name, field]));

  for (const [name, raw] of Object.entries(input)) {
    const field = fields.get(name);
    if (!field) {
      errors[name] = "This field cannot be changed from the app.";
      continue;
    }
    const value = raw?.trim() || null;
    if (value === (current[name] ?? null)) continue;
    if (field.createOnly && !creating) {
      errors[name] = `${field.label} cannot be changed. Remove the record and add a new one.`;
      continue;
    }
    changes[name] = value;
    const error = checkField(field, value, today);
    if (error) errors[name] = error;
  }

  if (creating) {
    fields.forEach((field, name) => {
      if (field.required && !changes[name]) errors[name] = `${field.label} is required.`;
    });
  }

  const order = CREW_SECTIONS[section].dayOrder;
  if (order) {
    const [start, end, message] = order;
    const after = { ...current, ...changes };
    const changed = start in changes || end in changes;
    if (changed && !errors[start] && !errors[end] && after[start] && after[end] && after[start]! > after[end]!) {
      errors[end] = message;
    }
  }
  return { changes, errors };
}

/** Previous values of the changed fields. */
export function pickPrevious(changes: CrewFieldValues, current: CrewFieldValues): CrewFieldValues {
  return Object.fromEntries(Object.keys(changes).map((name) => [name, current[name] ?? null]));
}

/** Fields the office changed after the crew member sent the submission. */
export function changedSince(previous: CrewFieldValues, current: CrewFieldValues): string[] {
  return Object.keys(previous).filter((name) => (previous[name] ?? null) !== (current[name] ?? null));
}
