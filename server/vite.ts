import express, { type Express } from "express";
import fs from "fs";
import path from "path";
import { type Server } from "http";

// `vite` and `vite.config` are development-only packages. They are loaded inside setupVite(), not at the top of
// this file, so the production bundle (npm run build -> dist/index.js) starts on a machine that installed only
// the production dependencies (the ship kit uses `npm install --omit=dev`).

// The client is built for this base path (vite.config.ts `base`, client/src/main.tsx wouter `base`).
export const CLIENT_BASE_PATH = "/crewing";

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true,
  } as any;

  const { createServer: createViteServer, createLogger } = await import("vite");
  // A variable specifier keeps esbuild from pulling vite.config (and its dev-only plugins) into the
  // production bundle. Development runs from source through tsx, which resolves the .ts file.
  const viteConfigPath = "../vite.config";
  const viteConfig = (await import(viteConfigPath)).default;
  const viteLogger = createLogger();
  const { nanoid } = await import("nanoid");

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    customLogger: {
      ...viteLogger,
      error: (msg, options) => {
        viteLogger.error(msg, options);
        process.exit(1);
      },
    },
    server: serverOptions,
    appType: "custom",
  });

  // The retired comparison page and sanitizer must not fall through to the SPA.
  app.use("/scratch/editor-comparison", (_req, res) => {
    res.status(404).type("text/plain").send("Not found");
  });
  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "..",
        "client",
        "index.html",
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`,
      );
      const page = await vite.transformIndexHtml(url, template);
      res.status(200).set({ "Content-Type": "text/html" }).end(page);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath = path.resolve(import.meta.dirname, "public");

  if (!fs.existsSync(distPath)) {
    throw new Error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`,
    );
  }

  // The development-only scratch page must not be served by the SPA fallback.
  app.use("/scratch/editor-comparison", (_req, res) => {
    res.status(404).type("text/plain").send("Not found");
  });

  // The built page asks for its files under CLIENT_BASE_PATH (/crewing/assets/...), so serve them there, and
  // send a bare "/" to the app instead of an index.html whose routes do not match "/".
  app.get("/", (_req, res) => res.redirect(302, `${CLIENT_BASE_PATH}/`));
  app.use(CLIENT_BASE_PATH, express.static(distPath));
  app.use(express.static(distPath));

  // fall through to index.html if the file doesn't exist
  app.use("*", (_req, res) => {
    res.sendFile(path.resolve(distPath, "index.html"));
  });
}
