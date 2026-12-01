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

async function fixtureApi(page: Page, secondarySaved = false) {
  let mappings: any[] = [];
  let review: any = { id: 1, reviewUuid: "fixture-review", crewMemberId: "FIXTURE", sourceRank: "AB",
    sourceRankUuid: ids[0], targetRankUuid: ids[secondarySaved ? 2 : 1], promotionToRank: secondarySaved ? "Pumpman" : "Bosun", status: "draft" };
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
      if (path.startsWith("/api/v2/admin/promotion-destinations/")) {
        mappings = [{ sourceRankUuid: ids[0], sourceRank: "AB", primaryRankUuid: data.primaryRankUuid,
          primaryRank: "Bosun", secondaryRankUuid: data.secondaryRankUuid, secondaryRank: data.secondaryRankUuid ? "Pumpman" : null }];
        body = { success: true };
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
    else if (path.includes("/available-ranks")) body = available;
    else if (path.endsWith("/promotion-hierarchies")) body = [{ id: 1, groupName: "Ratings", rankPath: ["AB", "Bosun", "Pumpman"] }];
    else if (path.endsWith("/crew/enriched")) body = [crew];
    else if (path === "/api/v2/promotions/reviews") body = [review];
    else if (path.includes("/promotions/reviews/")) body = review;
    else if (path.includes("/destinations/crew/")) body = { sourceRank: "AB", canChange: true, reason: null,
      choices: [{ rankUuid: ids[1], rank: "Bosun", priority: "primary" }, { rankUuid: ids[2], rank: "Pumpman", priority: "secondary" }] };
    else if (path.endsWith("/forms")) body = [{ id: 10, name: "Promotion Review Form", category: "promotion" }];
    else if (path.endsWith("/rank-groups")) body = groups;
    else if (path.endsWith("/dashboard")) body = {};
    else if (path.includes("/crew/by-emp-no/")) body = crew;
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
  const section = page.getByTestId("promotion-destination-admin");
  await expect(section).toBeVisible();
  const selects = section.getByRole("combobox");
  await selects.nth(0).click();
  await page.getByRole("option", { name: "AB", exact: true }).click();
  await selects.nth(1).click();
  await page.getByRole("option", { name: "Bosun", exact: true }).click();
  await selects.nth(2).click();
  await page.getByRole("option", { name: "Pumpman", exact: true }).click();
  await section.getByRole("button", { name: "Save destinations" }).click();
  await expect.poll(() => fixture.writes.length).toBe(1);
  expect(fixture.writes[0]).toMatchObject({ method: "PUT", data: { primaryRankUuid: ids[1], secondaryRankUuid: ids[2] } });
  await page.screenshot({ path: "generated-artifacts/promotion-browser-tests/admin-destinations.png" });
  await page.reload();
  await page.getByTestId("button-promotion-hierarchy").click();
  await section.getByRole("combobox").nth(0).click();
  await page.getByRole("option", { name: "AB", exact: true }).click();
  await expect(section.getByRole("combobox").nth(1)).toContainText("Bosun");
  await expect(section.getByRole("combobox").nth(2)).toContainText("Pumpman");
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
  await page.getByRole("option", { name: "Bosun (primary)", exact: true }).click();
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
  await otherTab.getByRole("option", { name: "Pumpman (secondary)", exact: true }).click();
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
