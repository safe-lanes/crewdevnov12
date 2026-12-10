import { describe, it, expect } from "vitest";
import {
  buildVesselScopeContext,
  parseAdditionalGroupVessels,
  resolveScaleOutcome,
  resolveScaleForStart,
} from "../../../../server/v2/accounts/services/engagementsService";
import type { AccWageScaleV2 } from "../../../../shared/v2/accounts/types";

/**
 * Payroll-sync wage-scale resolution. Priority is
 * Individual Vessel → SAIL Additional Group → Fleet-wide.
 * Legacy Vessel Type scales (vesselTypeUuid set) are never matched.
 */

const VESSEL_03 = "V-0003";
const VESSEL_04 = "V-0004";
const GROUP_1 = "AG-1";
const GROUP_4 = "AG-4";

// master_additional_groups.vessels holds comma-separated names (duplicates occur).
const groups = [
  { agUuid: GROUP_1, vessels: "vessel 03, vessel 03, vessel 04" },
  { agUuid: GROUP_4, vessels: "Vessel 03" },
  { agUuid: "AG-other", vessels: "vessel 09" },
];

function scale(partial: Partial<AccWageScaleV2>): AccWageScaleV2 {
  return {
    scaleUuid: "s-default",
    scaleName: "scale",
    vesselTypeUuid: null,
    vesselUuid: null,
    vesselGroupUuid: null,
    currency: "USD",
    effectiveFrom: "2025-01-01",
    effectiveTo: "2026-12-31",
    status: "active",
    ...partial,
  } as AccWageScaleV2;
}

const vesselScale = scale({ scaleUuid: "s-vessel", vesselUuid: VESSEL_03 });
const groupScale = scale({ scaleUuid: "s-group", vesselGroupUuid: GROUP_1 });
const fleetScale = scale({ scaleUuid: "s-fleet" });
const legacyTypeScale = scale({ scaleUuid: "s-legacy", vesselTypeUuid: "VT-LPG" });

const ctx03 = buildVesselScopeContext(VESSEL_03, "vessel 03", groups);
const ctx04 = buildVesselScopeContext(VESSEL_04, "vessel 04", groups);
const ctxLone = buildVesselScopeContext("V-0099", "vessel 99", groups);

describe("parseAdditionalGroupVessels", () => {
  it("splits comma-separated names, trimming and lower-casing", () => {
    expect(parseAdditionalGroupVessels(" Vessel 03 ,vessel 04,, ")).toEqual([
      "vessel 03",
      "vessel 04",
    ]);
  });

  it("accepts a JSON array of names or objects", () => {
    expect(parseAdditionalGroupVessels('["Vessel 03", {"vesselUuid": "V-1"}]')).toEqual([
      "vessel 03",
      "v-1",
    ]);
  });

  it("returns nothing for null or empty", () => {
    expect(parseAdditionalGroupVessels(null)).toEqual([]);
    expect(parseAdditionalGroupVessels("  ")).toEqual([]);
  });
});

describe("buildVesselScopeContext", () => {
  it("finds every group listing the vessel by name, case-insensitively, without duplicates", () => {
    expect(ctx03.groupUuids).toEqual([GROUP_1, GROUP_4]);
    expect(ctx04.groupUuids).toEqual([GROUP_1]);
    expect(ctxLone.groupUuids).toEqual([]);
  });

  it("also matches a group that lists the vessel UUID", () => {
    const ctx = buildVesselScopeContext("V-0005", "vessel 05", [
      { agUuid: "AG-uuid", vessels: "v-0005" },
    ]);
    expect(ctx.groupUuids).toEqual(["AG-uuid"]);
  });
});

describe("resolveScaleOutcome", () => {
  it("prefers the individual vessel scale over group and fleet-wide", () => {
    const out = resolveScaleOutcome(
      [fleetScale, groupScale, vesselScale],
      ctx03,
      "2026-06-01",
    );
    expect(out.scale?.scaleUuid).toBe("s-vessel");
    expect(out.errorReason).toBeUndefined();
  });

  it("uses the vessel group scale when no vessel scale applies", () => {
    const out = resolveScaleOutcome(
      [fleetScale, groupScale, vesselScale],
      ctx04,
      "2026-06-01",
    );
    expect(out.scale?.scaleUuid).toBe("s-group");
  });

  it("falls back to fleet-wide when neither vessel nor group scale applies", () => {
    const out = resolveScaleOutcome(
      [fleetScale, groupScale, vesselScale],
      ctxLone,
      "2026-06-01",
    );
    expect(out.scale?.scaleUuid).toBe("s-fleet");
  });

  it("picks the newest group scale when the vessel is in several groups", () => {
    const g4 = scale({
      scaleUuid: "s-group4",
      vesselGroupUuid: GROUP_4,
      effectiveFrom: "2025-06-01",
    });
    const out = resolveScaleOutcome([groupScale, g4], ctx03, "2026-06-01");
    expect(out.scale?.scaleUuid).toBe("s-group4");
  });

  it("never matches legacy Vessel Type scales", () => {
    const out = resolveScaleOutcome([legacyTypeScale, fleetScale], ctxLone, "2026-06-01");
    expect(out.scale?.scaleUuid).toBe("s-fleet");
    const none = resolveScaleOutcome([legacyTypeScale], ctxLone, "2026-06-01");
    expect(none.scale).toBeUndefined();
    expect(none.errorReason).toBe(
      "no active wage scale for vessel 'vessel 99', its vessel groups, or fleet-wide at 2026-06-01",
    );
  });

  it("ignores scales outside their effective window", () => {
    const expired = scale({
      scaleUuid: "s-old",
      vesselUuid: VESSEL_03,
      effectiveTo: "2025-12-31",
    });
    const out = resolveScaleOutcome([expired, fleetScale], ctx03, "2026-06-01");
    expect(out.scale?.scaleUuid).toBe("s-fleet");
  });

  // A sign-on predating every scale must NOT error out of sync — the
  // earliest applicable active scale is attached.
  describe("pre-scale sign-on fallback", () => {
    it("attaches the earliest future vessel scale with a note", () => {
      const out = resolveScaleOutcome([vesselScale, fleetScale], ctx03, "2024-06-10");
      expect(out.scale?.scaleUuid).toBe("s-vessel");
      expect(out.errorReason).toBeUndefined();
      expect(out.preScaleSignOnNote).toContain("sign-on 2024-06-10 predates");
      expect(out.preScaleSignOnNote).toContain("effective 2025-01-01");
    });

    it("prefers the EARLIEST future scale, not the newest", () => {
      const later = scale({
        scaleUuid: "s-vessel-later",
        vesselUuid: VESSEL_03,
        effectiveFrom: "2026-01-01",
      });
      const out = resolveScaleOutcome([later, vesselScale], ctx03, "2024-06-10");
      expect(out.scale?.scaleUuid).toBe("s-vessel");
    });

    it("falls back to a future fleet-wide scale", () => {
      const out = resolveScaleOutcome([fleetScale], ctxLone, "2024-06-10");
      expect(out.scale?.scaleUuid).toBe("s-fleet");
      expect(out.preScaleSignOnNote).toBeDefined();
    });

    it("no note when a scale is already effective at sign-on", () => {
      const out = resolveScaleOutcome([vesselScale, fleetScale], ctx03, "2026-06-01");
      expect(out.preScaleSignOnNote).toBeUndefined();
    });
  });
});

describe("resolveScaleForStart", () => {
  it("prefers the newest effective vessel scale", () => {
    const older = scale({
      scaleUuid: "s-vessel-old",
      vesselUuid: VESSEL_03,
      effectiveFrom: "2024-01-01",
    });
    expect(
      resolveScaleForStart([older, vesselScale], ctx03, "2026-06-01")?.scaleUuid,
    ).toBe("s-vessel");
  });
});
