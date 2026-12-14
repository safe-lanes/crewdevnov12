// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { extractPromotionErrorMessage } from "@/modules/promotions/promotionErrorUtils";

describe("extractPromotionErrorMessage", () => {
  it("extracts plain server message text from raw HTTP status + JSON Error strings", () => {
    const err403 = new Error(
      '403: {"error":"forbidden","message":"You do not have permission to edit A2 Minimum Promotion Criteria."}',
    );
    expect(extractPromotionErrorMessage(err403, "Failed to save draft")).toBe(
      "You do not have permission to edit A2 Minimum Promotion Criteria.",
    );

    const err409 = new Error(
      '409: {"error":"conflict","message":"This checklist was changed by someone else — please reload."}',
    );
    expect(extractPromotionErrorMessage(err409, "Failed to save")).toBe(
      "This checklist was changed by someone else — please reload.",
    );
  });

  it("falls back to JSON error field, stripped plain text, or fallback string without raw status/JSON", () => {
    expect(
      extractPromotionErrorMessage(new Error('400: {"error":"Invalid promotion review payload"}'), "Fallback"),
    ).toBe("Invalid promotion review payload");

    expect(
      extractPromotionErrorMessage(new Error("403: Access denied"), "Fallback"),
    ).toBe("Access denied");

    expect(extractPromotionErrorMessage(new Error(""), "Fallback")).toBe("Fallback");
  });
});
