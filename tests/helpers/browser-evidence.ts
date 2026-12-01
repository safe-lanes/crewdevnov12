import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BrowserContext, Page, Request } from "@playwright/test";
import { takeBrowserArtifacts } from "./browser-artifact";

// Never record headers, cookies, bearer tokens, request bodies or URL queries.
const safe = (text: string) => text
  .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
  .replace(/eyJ[\w-]+\.[\w-]+\.[\w.-]+/g, "[redacted token]");
const url = (value: string) => {
  try { const u = new URL(value); return `${u.origin}${u.pathname}`; }
  catch { return safe(value); }
};
const identity = () => {
  const pick = (key: string) => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "null");
      if (!value) return null;
      return Object.fromEntries(["masterUserId", "userId", "user_uuid", "roleId", "role",
        "userType", "fullName", "fullname", "designation", "personaKey"]
        .filter(k => value[k] !== undefined).map(k => [k, value[k]]));
    } catch { return null; }
  };
  return { devPersona: pick("devPersona"), userProfile: pick("userProfile") };
};

export type EvidenceScope = { file: string; test: string; phase: string };
type TransportFailure = {
  at: string; startedAt: string; method: string; url: string;
  origin: EvidenceScope; observedIn: EvidenceScope; error: string;
  actingIdentity: unknown;
  socketClosedBy: "NOT PROVEN"; socketEvidence: string;
};

export class BrowserEvidence {
  constructor(private readonly scope: () => EvidenceScope = () => ({
    file: "browser", test: "unattributed browser operation", phase: "NOT PROVEN",
  }), private readonly onBundle?: (directory: string, origin: EvidenceScope) => void) {}
  private records: Array<{
    context: BrowserContext; close: () => Promise<void>; closed: boolean;
    network: unknown[]; console: unknown[]; identities: unknown[];
    pages: Map<Page, { html?: string; image?: Buffer; url?: string; error?: string }>;
    snapshots: Array<{ html?: string; image?: Buffer; url?: string; error?: string; at: string }>;
    pending: Set<Promise<void>>; failureCaptured: boolean;
    instrumentation: { removeListener: (listener: object) => void }; listener: object;
    runnerOwnsContext: boolean;
    transportFailures: TransportFailure[]; lifecycle: unknown[];
    directory?: string; capturingTransport: boolean;
    writeQueue: Promise<void>;
  }> = [];
  private run = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;

  async observe(context: BrowserContext, runnerOwnsContext = false) {
    const requestOrigins = new WeakMap<Request, EvidenceScope>();
    const record = {
      context, close: context.close.bind(context), closed: false,
      network: [] as unknown[], console: [] as unknown[], identities: [] as unknown[],
      pages: new Map<Page, { html?: string; image?: Buffer; url?: string; error?: string }>(),
      snapshots: [] as Array<{ html?: string; image?: Buffer; url?: string; error?: string; at: string }>,
      pending: new Set<Promise<void>>(), failureCaptured: false,
      instrumentation: (context as any)._instrumentation,
      listener: {} as object,
      runnerOwnsContext,
      transportFailures: [] as TransportFailure[], lifecycle: [] as unknown[],
      directory: undefined as string | undefined, capturingTransport: false,
      writeQueue: Promise.resolve(),
    };
    // Route.fetch uses this context's APIRequestContext._innerFetch too. Unlike
    // requestfailed, this observes the upstream rejection before a route handler
    // catches it and defers its assertion to afterAll. Do not change or swallow
    // the rejection, and do not wait for evidence before delivering it.
    const requestContext = context.request as typeof context.request & {
      _innerFetch: (options: {
        url?: string; method?: string; request?: Request;
      }) => Promise<unknown>;
    };
    if (typeof requestContext._innerFetch !== "function")
      throw new Error("Playwright transport instrumentation unavailable; update browser evidence adapter.");
    const fetch = requestContext._innerFetch.bind(requestContext);
    requestContext._innerFetch = async options => {
      const startedAt = new Date().toISOString();
      const origin = options.request && requestOrigins.get(options.request) || { ...this.scope() };
      try { return await fetch(options); }
      catch (error) {
        const failure: TransportFailure = {
          at: new Date().toISOString(), startedAt,
          method: options.method || options.request?.method() || "GET",
          url: url(options.url || options.request?.url() || "unavailable"),
          origin, observedIn: { ...this.scope() }, error: safe(String(error)),
          actingIdentity: record.identities.at(-1) || "NOT PROVEN",
          socketClosedBy: "NOT PROVEN",
          socketEvidence: "Playwright reports the transport rejection, not which peer closed the socket. Lifecycle observations alone do not establish causation.",
        };
        record.transportFailures.push(failure);
        record.failureCaptured = true;
        const pending = this.captureTransport(record, failure);
        record.pending.add(pending);
        void pending.finally(() => record.pending.delete(pending));
        throw error;
      }
    };
    // Playwright's client instrumentation reports action/assertion failures
    // before the rejection reaches a test's finally block. This is deliberately
    // feature-checked: an upgrade must fail loudly, never silently lose capture.
    if (typeof (record.instrumentation as any)?.addListener !== "function")
      throw new Error("Playwright failure instrumentation unavailable; update browser evidence adapter.");
    record.listener = { onApiCallEnd: (call: { error?: Error; apiName?: string }) => {
      if (!call.error || record.pending.size || !context.pages().length) return;
      record.failureCaptured = true;
      record.console.push({ at: new Date().toISOString(), type: "failed-browser-call",
        apiName: call.apiName, text: safe(call.error.message) });
      for (const page of context.pages()) {
        const pending = this.snapshot(record, page);
        record.pending.add(pending);
        void pending.finally(() => record.pending.delete(pending));
      }
    } };
    (record.instrumentation as any).addListener(record.listener);
    this.records.push(record);
    await context.exposeBinding("__testEvidenceIdentity", (_source, value) => {
      record.identities.push({ at: new Date().toISOString(), value });
    });
    await context.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        original.call(this, key, value);
        if (this === localStorage && ["devPersona", "userProfile"].includes(key)) {
          try {
            const parsed = JSON.parse(value);
            const picked = Object.fromEntries(["masterUserId", "userId", "roleId", "role",
              "userType", "fullName", "fullname", "designation", "personaKey"]
              .filter(k => parsed?.[k] !== undefined).map(k => [k, parsed[k]]));
            void (window as any).__testEvidenceIdentity({ key, ...picked }).catch(() => {});
          } catch { /* Evidence must not change storage behaviour. */ }
        }
      };
    });
    const requests = new Map<Request, { at: string; method: string; url: string;
      status: number | null; durationMs: number | null; error?: string; started: number }>();
    context.on("request", request => {
      requestOrigins.set(request, { ...this.scope() });
      const row = { at: new Date().toISOString(), method: request.method(), url: url(request.url()),
        status: null, durationMs: null, started: performance.now() };
      requests.set(request, row); record.network.push(row);
    });
    context.on("response", response => {
      const row = requests.get(response.request());
      if (row) { row.status = response.status(); row.durationMs = performance.now() - row.started; }
    });
    context.on("requestfinished", request => {
      const row = requests.get(request);
      if (row) row.durationMs = performance.now() - row.started;
    });
    context.on("requestfailed", request => {
      const row = requests.get(request);
      if (row) { row.durationMs = performance.now() - row.started; row.error = safe(request.failure()?.errorText || "failed"); }
      const error = request.failure()?.errorText || "";
      // Normal navigation/route.abort cancellation is not a transport defect.
      // Native browser requests (without Route.fetch) still need evidence for
      // actual connection/DNS failures. Classification never affects assertions.
      if (/ECONNRESET|CONNECTION_(RESET|CLOSED|REFUSED)|EMPTY_RESPONSE|TIMED_OUT|NAME_NOT_RESOLVED/i.test(error)) {
        const failure: TransportFailure = {
          at: new Date().toISOString(), startedAt: row?.at || new Date().toISOString(),
          method: request.method(), url: url(request.url()),
          origin: requestOrigins.get(request) || { ...this.scope() },
          observedIn: { ...this.scope() }, error: safe(error), socketClosedBy: "NOT PROVEN",
          actingIdentity: record.identities.at(-1) || "NOT PROVEN",
          socketEvidence: "Browser requestfailed does not identify which socket peer closed the connection.",
        };
        record.transportFailures.push(failure);
        record.failureCaptured = true;
        const pending = this.captureTransport(record, failure);
        record.pending.add(pending);
        void pending.finally(() => record.pending.delete(pending));
      }
    });
    context.on("close", () => record.lifecycle.push({
      at: new Date().toISOString(), event: "context-closed", scope: this.scope(),
    }));
    context.browser()?.on("disconnected", () => record.lifecycle.push({
      at: new Date().toISOString(), event: "browser-disconnected", scope: this.scope(),
    }));
    context.on("page", page => {
      record.pages.set(page, {});
      // Older suites request success screenshots at fixed paths. Keep those
      // calls functional, but leave persistence to this failure-only collector.
      const screenshot = page.screenshot.bind(page);
      if (!runnerOwnsContext) page.screenshot = options => screenshot({
        ...options,
        // Playwright otherwise infers JPEG from path. Preserve that inference
        // when suppressing persistence, including its valid quality setting.
        type: options?.type ?? (/\.jpe?g$/i.test(options?.path || "") ? "jpeg" : "png"),
        path: undefined,
      });
      page.on("console", message => record.console.push({
        at: new Date().toISOString(), type: message.type(), text: safe(message.text()),
      }));
      page.on("pageerror", error => record.console.push({
        at: new Date().toISOString(), type: "pageerror", text: safe(error.message),
      }));
      const close = page.close.bind(page);
      page.close = async options => {
        record.lifecycle.push({ at: new Date().toISOString(), event: "page-close-requested", scope: this.scope() });
        await Promise.all([...record.pending]);
        await this.snapshot(record, page);
        await close(options);
      };
    });
    if (!runnerOwnsContext) context.close = async () => {
      if (record.closed) return;
      record.lifecycle.push({ at: new Date().toISOString(), event: "context-close-requested", scope: this.scope() });
      await Promise.all([...record.pending]);
      for (const page of context.pages()) await this.snapshot(record, page);
      record.instrumentation.removeListener(record.listener);
      // Closing the non-persistent context clears cookies, local/session storage,
      // IndexedDB and the switcher's selection. No shared profile is retained.
      await context.clearCookies();
      for (const page of context.pages()) {
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
      }
      await record.close(); record.closed = true;
    };
    return context;
  }

  private async captureTransport(record: BrowserEvidence["records"][number], failure: TransportFailure) {
    // Evidence errors must never replace an application's original rejection or
    // produce another test failure. Concurrent rejections share one screenshot
    // pass but each is independently retained in the immediately written JSON.
    try {
      // Persist metadata first: a page that becomes unavailable while taking a
      // screenshot must not erase the request and its original test identity.
      await this.writeRecord(record, failure.origin.file, failure.origin.test, 0);
      if (!record.capturingTransport) {
        record.capturingTransport = true;
        try {
          for (const page of record.context.pages()) await this.snapshot(record, page);
        } finally { record.capturingTransport = false; }
      }
      await this.writeRecord(record, failure.origin.file, failure.origin.test, 0);
    } catch (error) {
      console.error(`BROWSER FAILURE EVIDENCE CAPTURE ERROR: ${safe(String(error))}`);
    }
  }

  private async snapshot(record: BrowserEvidence["records"][number], page: Page) {
    if (page.isClosed()) return;
    const capture: { html?: string; image?: Buffer; url?: string; error?: string } = { url: url(page.url()) };
    // about:blank / closed origins can deny storage without preventing a DOM
    // or screenshot capture; one missing field must not suppress the others.
    try { record.identities.push({ at: new Date().toISOString(), value: await page.evaluate(identity) }); }
    catch (error) { record.identities.push({ unavailable: safe(String(error)) }); }
    try {
      capture.html = await page.content();
    } catch (error) { capture.error = safe(String(error)); }
    try { capture.image = await page.screenshot({ type: "png" }); }
    catch (error) { capture.error = safe(String(error)); }
    record.pages.set(page, capture);
    record.snapshots.push({ ...capture, at: new Date().toISOString() });
  }

  async finish(failed: boolean, file: string, name: string) {
    for (const record of this.records) if (!record.closed) {
      if (!record.runnerOwnsContext) await record.context.close();
      else {
        // The Playwright fixture owns teardown and its built-in failure
        // attachments. Capture first; do not close its context prematurely.
        await Promise.all([...record.pending]);
        for (const page of record.context.pages()) await this.snapshot(record, page);
        record.instrumentation.removeListener(record.listener);
      }
    }
    const legacyArtifacts = takeBrowserArtifacts();
    let directory: string | undefined;
    if ((failed || this.records.some(record => record.transportFailures.length)) && this.records.length) {
      const slug = `${path.basename(file)}--${name}`.replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 155);
      directory = path.join("generated-artifacts/browser-failures", this.run, slug);
      await fs.mkdir(directory, { recursive: true });
      for (const [c, record] of this.records.entries()) {
        // A transport bundle already exists on disk, even if this test passed.
        // Keep its original attribution and refresh it with teardown evidence.
        if (!record.directory) record.directory = directory;
        await this.writeRecord(record, file, name, c);
        directory = record.directory;
      }
      if (legacyArtifacts.length) await fs.writeFile(path.join(directory, "legacy-reports.json"),
        JSON.stringify(legacyArtifacts.map(artifact => ({
          name: safe(artifact.name), content: safe(artifact.content),
        })), null, 2));
      console.error(`BROWSER FAILURE EVIDENCE: ${directory}`);
    }
    this.records = [];
    return directory;
  }

  private async writeRecord(record: BrowserEvidence["records"][number], file: string, name: string, index: number) {
    const write = record.writeQueue.then(() => this.writeRecordNow(record, file, name, index));
    record.writeQueue = write.catch(() => {});
    return write;
  }

  private async writeRecordNow(record: BrowserEvidence["records"][number], file: string, name: string, index: number) {
    const origin = record.transportFailures[0]?.origin;
    const slug = `${path.basename(origin?.file || file)}--${origin?.test || name}`
      .replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 155);
    const firstWrite = !record.directory;
    record.directory ??= path.join("generated-artifacts/browser-failures", this.run,
      `${slug}--${randomUUID().slice(0, 8)}`);
    await fs.mkdir(record.directory, { recursive: true });
    for (const [p, capture] of record.snapshots.entries()) {
      const prefix = path.join(record.directory, `context-${index}-snapshot-${p}`);
      if (capture.html) await fs.writeFile(`${prefix}.html`, capture.html);
      if (capture.image) await fs.writeFile(`${prefix}.png`, capture.image);
    }
    await fs.writeFile(path.join(record.directory, `context-${index}.json`), JSON.stringify({
      file: origin?.file || file, test: origin?.test || name, capturedAt: new Date().toISOString(),
      capturePoint: record.transportFailures.length ? "transport rejection, before deferred suite assertion"
        : record.failureCaptured ? "first failed browser call, before finally teardown"
          : "last live page before test teardown or explicit page/context close",
      pages: [...record.pages.values()].map(({ image, html, ...rest }) => rest),
      snapshots: record.snapshots.map(({ image, html, ...rest }) => rest),
      identities: record.identities, network: record.network, console: record.console,
      transportFailures: record.transportFailures, lifecycle: record.lifecycle,
    }, null, 2));
    if (firstWrite) {
      console.error(`BROWSER FAILURE EVIDENCE: ${record.directory}`);
      this.onBundle?.(record.directory, origin || this.scope());
    }
  }
}
