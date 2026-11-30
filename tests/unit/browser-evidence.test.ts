// @vitest-environment node
import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { BrowserEvidence } from "../helpers/browser-evidence";

// Dynamic import intentionally avoids the automatic Vitest adapter: these tests
// exercise the collector itself rather than installing it twice.
const library = "@playwright/test";
const { chromium } = await import(/* @vite-ignore */ library);
const launch = () => chromium.launch({
  executablePath: execFileSync("which", ["chromium"], { encoding: "utf8" }).trim(),
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

it("keeps failed-call screenshot, DOM, timings, console and selected identity, even after context closure", async () => {
  const browser = await launch(), evidence = new BrowserEvidence();
  let directory: string | undefined;
  try {
    const context = await evidence.observe(await browser.newContext());
    await context.route("**/*", route => route.fulfill({ status: 200, contentType: "text/html",
      body: "<!doctype html><title>Evidence probe</title><p>Failure moment</p>" }));
    const page = await context.newPage();
    await page.goto("http://evidence.invalid/probe?token=must-not-be-retained");
    await page.evaluate(() => {
      localStorage.setItem("devPersona", JSON.stringify({ masterUserId: 42, role: "Assigned approver",
        devAuthToken: "must-not-be-retained" }));
      console.error("Evidence console marker");
    });
    await expect(page.evaluate(() => { throw new Error("Deliberate browser evidence probe"); })).rejects.toThrow("Deliberate");
    await context.close();
    directory = await evidence.finish(true, "browser-evidence.probe", "deliberate failure");
    expect(directory).toBeTruthy();
    const files = await fs.readdir(directory!);
    expect(files.some(file => file.endsWith(".png"))).toBe(true);
    expect(files.some(file => file.endsWith(".html"))).toBe(true);
    const report = await fs.readFile(`${directory}/context-0.json`, "utf8");
    expect(report).toContain("first failed browser call");
    expect(report).toContain("Evidence console marker");
    expect(report).toContain("Assigned approver");
    expect(report).not.toContain("must-not-be-retained");
    const data = JSON.parse(report);
    expect(data.network[0]).toMatchObject({ method: "GET", status: 200 });
    expect(data.network[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(data.snapshots.length).toBeGreaterThan(1);
  } finally {
    await browser.close();
    if (directory) await fs.rm(directory, { recursive: true, force: true });
  }
});

it("discards passing evidence and a new context cannot inherit switcher, session or cookie storage", async () => {
  const browser = await launch(), first = new BrowserEvidence();
  try {
    const context = await first.observe(await browser.newContext());
    await context.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<p>Pass</p>" }));
    const page = await context.newPage();
    await page.goto("http://evidence.invalid/");
    await page.evaluate(() => {
      localStorage.setItem("devPersona", '{"masterUserId":42}');
      sessionStorage.setItem("marker", "old"); document.cookie = "selection=old";
    });
    // Existing explicit success screenshot paths must not create files.
    const successPath = `generated-artifacts/browser-evidence-success-${Date.now()}.jpg`;
    const jpeg = await page.screenshot({ path: successPath, quality: 60 });
    expect([...jpeg.subarray(0, 2)]).toEqual([0xff, 0xd8]);
    await expect(fs.access(successPath)).rejects.toThrow();
    expect(await first.finish(false, "probe", "passing")).toBeUndefined();
    const second = new BrowserEvidence();
    const fresh = await second.observe(await browser.newContext());
    await fresh.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<p>Fresh</p>" }));
    const next = await fresh.newPage();
    await next.goto("http://evidence.invalid/");
    expect(await next.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, ""]);
    expect(await second.finish(false, "probe", "fresh")).toBeUndefined();
  } finally { await browser.close(); }
});
