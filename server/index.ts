import { startDocumentPreparationWorker } from "./v2/company-forms/documentArchive";
import express, { type Request, Response, NextFunction } from "express";
import rateLimit from "express-rate-limit";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { apiNotFound } from "./middleware/apiNotFound";
import { runMigrations } from "./migrationRunner";
import { tenantConnectionManager } from "./utils/tenantConnectionManager";
import { tenantMiddleware } from "./middleware/tenantMiddleware";
import { authMiddleware } from "./middleware/authMiddleware";
import assistantServiceRoutes from "./v2/assistant/serviceRoutes";
import { crewingAlertEngine } from "./v2/alerts/crewingAlertEngine";
import { autoSyncScheduler } from "./v2/sync/autoSyncScheduler";
import { syncPruneScheduler } from "./v2/sync/syncPrune";
import { syncDriftScheduler } from "./v2/sync/syncDrift";
import { syncHealthScheduler } from "./v2/sync/syncHealthScheduler";
import { stopRunningSync } from "./v2/sync/syncStop";
import { shutdownWaitMs } from "./v2/sync/syncShutdown";
import { initSyncCapture } from "./v2/sync/initSyncCapture";
import { runSyncStartupTasks } from "./v2/sync/syncStartup";
import { getBaseDb } from "./v2/db";

const app = express();
if (process.env.TEST_BACKEND === "true") {
  if (process.env.TEST_DATABASE_VERIFIED !== "true" || process.env.PORT === "5000")
    throw new Error("Dedicated test backend requires verified database isolation.");
  app.get("/api/test-database-identity", (_req, res) => {
    res.json({ ...JSON.parse(process.env.TEST_DATABASE_IDENTITY!), instance: process.env.TEST_BACKEND_INSTANCE,
      documentPreparationMode: "awaited" });
  });
  const { installTestDocumentPreparations } = await import("../scripts/test-document-preparations");
  installTestDocumentPreparations(app);
}
app.set("trust proxy", 1);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: false, limit: '10mb' }));

const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 2000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests", message: "Please try again later." },
  skip: (req) => req.path === "/api/health",
});

const tenantInitLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests", message: "Tenant init rate limit exceeded. Please try again later." },
});

app.use("/api/", apiLimiter);
app.use("/api/v2/tenant/init", tenantInitLimiter);

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    // Part H contains confidential wording and identities; never capture it.
    if (!path.startsWith("/api/v2/crew-internal")) capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Run database migrations automatically before starting server
  await runMigrations();

  // Initialize multi-tenant connection manager (no-op if MASTER_DATABASE_URL not set)
  await tenantConnectionManager.init();

  // Ship-office sync: start recording field changes (SYN-01)
  await initSyncCapture(getBaseDb);
  // Blank ship: make the first admin named in SHIP_BOOTSTRAP_ADMIN_ID so they can open Sync and import.
  // Office: encrypt ship keys still stored in clear text. Per company on a multi-company office.
  await runSyncStartupTasks(log);

  // Assistant live data (service-to-service, stage 2): authenticated by service secret + signed identity in
  // its own service; mounted before the browser-token middlewares (see server/v2/assistant/serviceRoutes.ts)
  app.use("/api/v2/assistant", assistantServiceRoutes);

  // Apply tenant middleware before routes
  app.use(tenantMiddleware);

  // Apply JWT auth middleware after tenant resolution
  app.use(authMiddleware);
  
  const server = await registerRoutes(app);

  // Unmatched /api paths must fail loudly with 404 JSON instead of falling
  // through to the SPA catch-all (which returns 200 + index.html and
  // silently masks client calls to mistyped/renamed/removed endpoints —
  // this previously made a group of legacy test suites fail in ways that
  // took real effort to diagnose).
  app.use("/api", apiNotFound);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    
    // Log error but don't throw - prevents unnecessary server shutdowns
    log(`API Error ${status}: ${message}`);
    if (status >= 500) {
      log(`Server Error Details: ${err.stack || err}`);
    }
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = parseInt(process.env.PORT || "5000", 10);
  const httpServer = server.listen({
    port,
    host: "0.0.0.0",
  }, () => {
    log(`serving on port ${port}`);
    // Tests explicitly await queue work before teardown. Production retains its
    // existing periodic worker; no test timer may outlive a test's fixtures.
    if (process.env.TEST_BACKEND !== "true") startDocumentPreparationWorker();
    // Ship-office sync: the automatic timer runs on ships only (the office answers ships).
    void autoSyncScheduler.start().catch((err) => log(`Automatic sync not started: ${err?.message || err}`));
    // Once a day, on ships and the office: remove old sync bookkeeping that is no longer needed.
    syncPruneScheduler.start();
    // Once a day: does each row still agree with the newest change this machine logged for it?
    syncDriftScheduler.start();
    // Every few hours: one line in the sync log with the health of sync.
    syncHealthScheduler.start();
  });

  // Handle port conflicts explicitly
  httpServer.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      log(`Port ${port} is already in use. Please ensure no other process is using this port.`);
      process.exit(1);
    } else {
      log(`Server error: ${err.message}`);
      throw err;
    }
  });

  // Graceful shutdown handling to prevent port conflicts
  let isShuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    
    log(`${signal} received. Shutting down gracefully...`);
    crewingAlertEngine.stop();
    autoSyncScheduler.stop();
    syncPruneScheduler.stop();
    syncDriftScheduler.stop();
    syncHealthScheduler.stop();
    // A sync cycle that is running gets a few seconds to finish (SYNC_SHUTDOWN_WAIT_MS); if it does not, its
    // batch is marked interrupted. After an uncaught error there is no waiting, only the marking.
    const crashed = signal === 'UNCAUGHT_EXCEPTION' || signal === 'UNHANDLED_REJECTION';
    void stopRunningSync(log, crashed ? 0 : undefined).finally(() => {
      httpServer.close(async () => {
        log('HTTP server closed.');
        await tenantConnectionManager.closeAll();
        process.exit(0);
      });
      // Immediately destroy all open keep-alive connections so the port is
      // released without waiting for clients to close their end.
      httpServer.closeAllConnections();
    });

    // Force close if connections still haven't drained: 10 seconds after the sync wait.
    // Exit 0 so PM2 treats this as a clean stop, not a crash.
    setTimeout(() => {
      log('Forcing server close after 10 seconds...');
      process.exit(0);
    }, shutdownWaitMs() + 10000);
  };

  // Listen for termination signals
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGUSR2', () => gracefulShutdown('SIGUSR2')); // Used by nodemon

  // Handle uncaught errors to prevent crashes
  process.on('uncaughtException', (err) => {
    log(`Uncaught Exception: ${err.message}`);
    gracefulShutdown('UNCAUGHT_EXCEPTION');
  });

  process.on('unhandledRejection', (reason) => {
    log(`Unhandled Rejection: ${reason}`);
    gracefulShutdown('UNHANDLED_REJECTION');
  });
})();
