import path from "node:path";
import {build} from "vite";
import react from "@vitejs/plugin-react";

/** Test-only build. Never write production's dist output or run a Vite dev server. */
export async function buildBrowserTestClient() {
  if(process.env.TEST_DATABASE_VERIFIED!=="true")
    throw Error("Browser client build requires the guarded isolated test environment.");
  await build({
    configFile:false,
    root:path.resolve("client"),
    envDir:path.resolve("."),
    mode:"test",
    base:"/",
    plugins:[react()],
    resolve:{alias:{
      "@":path.resolve("client/src"),
      "@shared":path.resolve("shared"),
      "@assets":path.resolve("attached_assets"),
    }},
    // Exercise the same development identity UI against the guarded backend,
    // without an optimizer, HMR client, cartographer or production auth changes.
    define:{
      "import.meta.env.PROD":"false",
      "import.meta.env.DEV":"true",
      "import.meta.env.VITE_AUTH_BYPASS":JSON.stringify("true"),
    },
    build:{
      outDir:path.resolve("generated-artifacts/browser-test-client"),
      emptyOutDir:true,
      minify:false,
    },
  });
}
