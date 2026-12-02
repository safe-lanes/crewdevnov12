import { describe, expect, it } from "vitest";
import {
  MEDICAL_ACTIONS, MEDICAL_PARTS, effectiveMedicalRights,
  FITNESS_COLUMNS, CLINICAL_MEDICAL_COLUMNS,
} from "../../shared/crew-medical-permissions";

describe("Medical deny-only inheritance", () => {
  it("preserves every source combination without a denial and can never grant", () => {
    for (let mask = 0; mask < 16; mask++) {
      const source = Object.fromEntries(MEDICAL_ACTIONS.map((action, i) => [action, !!(mask & (1 << i))])) as any;
      for (const part of MEDICAL_PARTS) {
        expect(effectiveMedicalRights(source, [], part.key)).toEqual(source);
        for (const action of MEDICAL_ACTIONS) {
          const result = effectiveMedicalRights(source, [{ resource: part.key, action }], part.key);
          expect(result[action]).toBe(false);
          for (const other of MEDICAL_ACTIONS.filter(value => value !== action))
            expect(result[other]).toBe(source[other]);
        }
      }
    }
  });
  it("keeps the exact F1 field partition disjoint", () => {
    expect(FITNESS_COLUMNS.filter(column => (CLINICAL_MEDICAL_COLUMNS as readonly string[]).includes(column))).toEqual([]);
    expect([...FITNESS_COLUMNS, ...CLINICAL_MEDICAL_COLUMNS]).toHaveLength(20);
  });
});
