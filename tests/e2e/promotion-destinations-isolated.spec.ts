import { test, expect, type Page, type Route } from "@playwright/test";

const ids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
const catalog = ["AB", "Bosun", "Pumpman"].map((rank, i) => ({
  id: `rank-${i}`, crUuid: ids[i], rank, rankId: `R${i}`, isRoleRow: false,
}));
const available = catalog.map((r, i) => ({ id: i + 1, arUuid: ids[i], name: r.rank, label: r.rank, rankId: r.rankId, category: "Ratings", applicableToCompany: true }));
const crew = { crewUuid: "fixture-crew", empNo: "FIXTURE", firstName: "Fixture", familyName: "Crew", presentRank: "AB", status: "Active", nationality: "Fixture" };
const groups = ["Bosun", "Pumpman"].map((rank, i) => ({
  id: i + 1, formId: 10, ranks: JSON.stringify([rank]), configuration: JSON.stringify({ ageMin: 20 + i * 10 }),
}));

test.beforeEach(async ({ page }) => {
  let errors = 0;
  page.on("console", msg => { if (msg.type() === "error" && errors++ < 4) console.error("Browser console:", msg.text().slice(0, 700)); });
  page.on("pageerror", error => console.error("Browser error:", error.message));
  page.on("requestfailed", req => console.error("Browser request failed:", new URL(req.url()).pathname, req.failure()?.errorText));
});

async function fixtureApi(page: Page, secondarySaved = false, additionalScenario = false) {
  let mappings: any[] = [];
  let additionalMoves: any[] = additionalScenario ? [{
    moveUuid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", sourceRankUuid: ids[2], targetRankUuid: ids[1],
    sourceRank: "Pumpman", targetRank: "Bosun",
  }] : [];
  let hierarchies: any[] = [{ id: 1, groupName: "Ratings", rankPath: ["AB", "Bosun", "Pumpman"],
    rankPriorities: { AB: "primary", Bosun: "primary", Pumpman: "primary" } }];
  let review: any = { id: 1, reviewUuid: "fixture-review", crewMemberId: "FIXTURE", sourceRank: "AB",
    sourceRankUuid: ids[0], targetRankUuid: ids[secondarySaved ? 2 : 1], promotionToRank: secondarySaved ? "Pumpman" : "Bosun", status: "draft" };
  if (additionalScenario) review = { ...review, sourceRank: "Pumpman", sourceRankUuid: ids[2] };
  const writes: Array<{ method: string; path: string; data: any }> = [];
  // Intercept EVERY API request, including GET reviews (which auto-creates in
  // the real backend). Nothing in these browser tests reaches application data.
  const handler = async (route: Route) => {
    const req = route.request(), path = new URL(req.url()).pathname;
    // Vite also serves /src/api/*.ts; those are code, not API requests.
    if (!path.startsWith("/api/")) return route.continue();
    const method = req.method();
    let body: any = [];
    if (method !== "GET") {
      const data = req.postDataJSON();
      writes.push({ method, path, data });
      if (path === "/api/v2/admin/promotion-additional-moves" && method === "POST") {
        body = { moveUuid: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${additionalMoves.length}`,
          ...data, sourceRank: catalog.find(r => r.crUuid === data.sourceRankUuid)?.rank,
          targetRank: catalog.find(r => r.crUuid === data.targetRankUuid)?.rank };
        additionalMoves.push(body);
      } else if (path.startsWith("/api/v2/admin/promotion-additional-moves/") && method === "DELETE") {
        additionalMoves = additionalMoves.filter(m => !path.endsWith(m.moveUuid)); body = { success: true };
      } else if (path === "/api/v2/admin/promotion-hierarchies/1") {
        hierarchies = [{ ...hierarchies[0], ...data }];
        body = hierarchies[0];
      } else if (path === "/api/v2/promotions/reviews/fixture-review") {
        if (data.expectedPromotionToRank !== review.promotionToRank) {
          return route.fulfill({ status: 400, contentType: "application/json",
            body: JSON.stringify({ error: "The promotion destination changed since this form was opened. Refresh and reopen the review." }) });
        }
        review = { ...review, ...data }; body = review;
      } else body = { success: true };
    } else if (path.endsWith("/my-permissions")) body = { permissions: ["Admin", "Rank Admin", "Promotions", "Forms"].map(menuName => ({ menuName, canview: true, cancreate: true, canedit: true, candelete: true })), accessControlManagement: false };
    else if (path.includes("/master-data/")) body = { data: [] };
    else if (path.endsWith("/promotion-destination-ranks") || path.endsWith("/company-ranks")) body = catalog;
    else if (path.endsWith("/promotion-destinations")) body = mappings;
    else if (path.endsWith("/promotion-additional-moves")) body = additionalMoves;
    else if (path.includes("/available-ranks")) body = available;
    else if (path.endsWith("/promotion-hierarchies")) body = hierarchies;
    else if (path.endsWith("/crew/enriched")) body = [{ ...crew, presentRank: additionalScenario ? "Pumpman" : "AB" }];
    else if (path === "/api/v2/promotions/reviews") body = [review];
    else if (path.includes("/promotions/reviews/")) body = review;
    else if (path.includes("/destinations/crew/")) body = { sourceRank: additionalScenario ? "Pumpman" : "AB", canChange: true, reason: null,
      choices: additionalScenario ? [{ rankUuid: ids[1], rank: "Bosun", priority: "additional" }]
        : [{ rankUuid: ids[1], rank: "Bosun", priority: "primary" }, { rankUuid: ids[2], rank: "Pumpman", priority: "secondary" }] };
    else if (path.endsWith("/forms")) body = [{ id: 10, name: "Promotion Review Form", category: "promotion" }];
    else if (path.endsWith("/rank-groups")) body = groups;
    else if (path.endsWith("/dashboard")) body = {};
    else if (path.includes("/crew/by-emp-no/")) body = { ...crew, presentRank: additionalScenario ? "Pumpman" : "AB" };
    else if (path.endsWith("/promotion-recommendations")) body = { count: 0 };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  };
  const install = (target: Page) => target.route("**/api/**", handler);
  await install(page);
  return { writes, install, currentReview: () => review };
}

test("admin configures and reopens generic alternatives without touching backend data", async ({ page }) => {
  const fixture = await fixtureApi(page);
  await page.goto("/admin/rank-admin");
  await page.getByTestId("button-promotion-hierarchy").click();
  await expect(page.getByText("Save destinations", { exact: true })).toHaveCount(0);
  await page.getByTestId("button-edit-hierarchy-1").click();
  await expect(page.getByRole("combobox", { name: "Pumpman promotion priority" })).toContainText("Primary");
  await page.getByRole("combobox", { name: "Pumpman promotion priority" }).click();
  await page.getByRole("option", { name: "Secondary", exact: true }).click();
  await page.getByTestId("button-save-hierarchy").click();
  await expect.poll(() => fixture.writes.length).toBe(1);
  expect(fixture.writes[0]).toMatchObject({ method: "PATCH", path: "/api/v2/admin/promotion-hierarchies/1",
    data: { rankPath: ["AB", "Bosun", "Pumpman"], rankPriorities: { AB: "primary", Bosun: "primary", Pumpman: "secondary" } } });
  await page.reload();
  await page.getByTestId("button-promotion-hierarchy").click();
  const summary = page.getByText("Ratings", { exact: true }).locator("../../..");
  await expect(summary).toContainText(/AB\s*→\s*Bosun\s*Primary\s*\/\s*Pumpman\s*Secondary/);
  await page.screenshot({ path: "generated-artifacts/promotion-browser-tests/admin-grouped-summary.png" });
  await page.getByTestId("button-edit-hierarchy-1").click();
  await expect(page.getByRole("combobox", { name: "Pumpman promotion priority" })).toContainText("Secondary");
  await expect(page.getByRole("combobox", { name: "Bosun promotion priority" })).toContainText("Primary");
  await page.screenshot({ path: "generated-artifacts/promotion-browser-tests/admin-inline-priorities.png" });
  for (const rank of ["AB", "Bosun", "Pumpman"]) {
    await page.getByRole("combobox", { name: `${rank} promotion priority` }).click();
    await page.getByRole("option", { name: "Select", exact: true }).click();
  }
  await page.getByTestId("button-save-hierarchy").click();
  await expect.poll(() => fixture.writes.length).toBe(2);
  expect(fixture.writes[1].data.rankPriorities).toEqual({});
  await page.reload();
  await page.getByTestId("button-promotion-hierarchy").click();
  await expect(page.getByText("Ratings", { exact: true }).locator("../../..")).toContainText(/AB\s*→\s*Bosun\s*→\s*Pumpman/);
  await page.getByTestId("button-edit-hierarchy-1").click();
  for (const rank of ["AB", "Bosun", "Pumpman"]) {
    await expect(page.getByRole("combobox", { name: `${rank} promotion priority` })).toContainText("Select");
  }
});

test("admin adds and removes explicit directions without changing Primary/Secondary", async ({ page }) => {
  const fixture = await fixtureApi(page);
  await page.goto("/admin/rank-admin");
  await page.getByTestId("button-promotion-hierarchy").click();
  const panel = page.getByRole("region", { name: "Additional Promotion Moves" });
  for (const [source, target] of [["Pumpman", "Bosun"], ["Bosun", "Pumpman"]]) {
    await panel.getByRole("combobox", { name: "Choose source rank" }).click();
    await page.getByRole("option", { name: source, exact: true }).click();
    await panel.getByRole("combobox", { name: "Choose destination rank" }).click();
    await page.getByRole("option", { name: target, exact: true }).click();
    await panel.getByRole("button", { name: "Add move", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Add move", exact: true }).click();
    await expect(panel.getByRole("button", { name: `Remove ${source} to ${target}` })).toBeVisible();
  }
  expect(fixture.writes).toHaveLength(2);
  expect(fixture.writes.every(w => w.path === "/api/v2/admin/promotion-additional-moves")).toBe(true);
  await page.reload();
  await page.getByTestId("button-promotion-hierarchy").click();
  await expect(panel.getByRole("button", { name: "Remove Bosun to Pumpman" })).toBeVisible();
  await page.screenshot({ path: "generated-artifacts/promotion-browser-tests/additional-promotion-moves.png" });
  await panel.getByRole("button", { name: "Remove Pumpman to Bosun" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove move", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Remove Pumpman to Bosun" })).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "Remove Bosun to Pumpman" })).toBeVisible();
});

test("an additional-only review opens by UUID with a rank-only destination", async ({ page }) => {
  const fixture = await fixtureApi(page, false, true);
  await page.goto("/promotions?review=fixture-review");
  await expect(page.getByTestId("select-promotion-destination")).toContainText("Bosun", { timeout: 20000 });
  await expect(page.getByTestId("select-promotion-destination")).not.toContainText("additional");
  // The existing module consumes/removes deep-link parameters after opening.
  // Reopen the same UUID explicitly, as the normal-destination fixture does.
  await page.goto("/promotions?review=fixture-review");
  await expect(page.getByTestId("select-promotion-destination")).toContainText("Bosun");
  expect(fixture.writes).toHaveLength(0);
});

test("saved secondary review opens by UUID and remains selected on refresh", async ({ page }) => {
  const fixture = await fixtureApi(page, true);
  await page.goto("/promotions?review=fixture-review");
  const select = page.getByTestId("select-promotion-destination");
  await expect(select).toContainText("Pumpman", { timeout: 20000 });
  await page.screenshot({ path: "generated-artifacts/promotion-browser-tests/review-secondary.png" });
  expect(fixture.writes).toHaveLength(0);
  await page.goto("/promotions?review=fixture-review");
  await expect(select).toContainText("Pumpman");
  await expect(select).toBeEnabled();
  await select.click();
  await page.getByRole("option", { name: "Bosun", exact: true }).click();
  await page.getByTestId("button-save-draft").click();
  await expect.poll(() => fixture.writes.length).toBe(1);
  expect(fixture.writes[0]).toMatchObject({ method: "PATCH", path: "/api/v2/promotions/reviews/fixture-review",
    data: { promotionToRank: "Bosun", expectedPromotionToRank: "Pumpman" } });
  await page.goto("/promotions?review=fixture-review");
  await expect(select).toContainText("Bosun");
});

test("a checklist left open in another tab cannot save after the review is retargeted", async ({ page, context }) => {
  const fixture = await fixtureApi(page);
  await page.goto("/promotions?review=fixture-review");
  await expect(page.getByTestId("select-promotion-destination")).toContainText("Bosun");
  await page.getByTestId("row-promotion-checklist-progress").click();
  await expect(page.getByRole("heading", { name: "Promotion Checklist", exact: true })).toBeVisible();

  const otherTab = await context.newPage();
  await fixture.install(otherTab);
  await otherTab.goto("/promotions?review=fixture-review");
  await otherTab.getByTestId("select-promotion-destination").click();
  await otherTab.getByRole("option", { name: "Pumpman", exact: true }).click();
  await otherTab.getByTestId("button-save-draft").click();
  await expect.poll(() => fixture.currentReview().promotionToRank).toBe("Pumpman");

  await page.getByTestId("button-save-checklist").click();
  await expect(page.getByText("Save failed", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Notifications (F8)" }).getByText(/Refresh and reopen the review/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Promotion Checklist", exact: true })).toBeVisible();
  expect(fixture.writes.at(-1)?.data.expectedPromotionToRank).toBe("Bosun");
  expect(fixture.currentReview().promotionToRank).toBe("Pumpman");
  expect(fixture.currentReview().checklistProgressData).toBeUndefined();
  await otherTab.close();
});
