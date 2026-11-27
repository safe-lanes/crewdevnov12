import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { build } from "esbuild";
import path from "node:path";

const user = {
  masterUserId: 91, userUuid: "verified-person-uuid", name: "TEST ONLY Élise Person",
  firstname: "Élise", lastname: "Person", designation: "Crew Manager",
  role: "Crewing Manager", roleId: "manager-role-uuid", userType: "Office",
};
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); localStorage.clear(); });
async function load(production = false, bypass = "true") {
  vi.resetModules();
  vi.stubEnv("PROD", production);
  vi.stubEnv("VITE_AUTH_BYPASS", bypass);
  return import("@/lib/devPersona");
}
it("stores one consistent user identity and a marked UTF-8-safe token", async () => {
  const module = await load();
  vi.spyOn(window.location, "reload").mockImplementation(() => {});
  module.applyDevPersona({ ...user, personaKey: "user-91" });
  const profile = JSON.parse(localStorage.getItem("userProfile")!);
  expect(profile).toMatchObject({ userId: "91", userUuid: user.userUuid, name: user.name, designation: user.designation, roleId: user.roleId });
  const token = module.getDevPersonaToken()!;
  const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0))));
  expect(claims).toMatchObject({ devPersona: true, id: 91, roleId: user.roleId });
  expect(module.getActiveDevPersona()).toMatchObject(user);
});
it.each([{ production: true, bypass: "true" }, { production: false, bypass: "false" }])(
  "does not read or write a development identity with $production/$bypass", async ({ production, bypass }) => {
    const module = await load(production, bypass);
    localStorage.setItem("devPersona", JSON.stringify({ ...user, personaKey: "user-91" }));
    module.applyDevPersona({ ...user, personaKey: "user-91" });
    expect(module.getDevPersonaToken()).toBeNull();
    expect(module.getActiveDevPersona()).toBeNull();
    expect(localStorage.getItem("userProfile")).toBeNull();
});
it("lists actual users under their roles and marks the specific current person", async () => {
  const module = await load();
  localStorage.setItem("devPersona", JSON.stringify({ ...user, personaKey: "user-91" }));
  const { default: Switcher } = await import("@/components/Navbar/DevPersonaSwitcher");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["/api/dev/personas"], [user, { ...user, masterUserId: 92, name: "TEST ONLY Another Person" }]);
  client.setQueryData(["/api/v2/vessel/list"], []);
  render(<QueryClientProvider client={client}><Switcher /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Dev persona switcher" }));
  expect(screen.getByText("Development only — actions are recorded as the selected user.")).toBeInTheDocument();
  const selected = screen.getByTestId("button-master-user-91");
  expect(selected).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("button-master-user-92")).toHaveAttribute("aria-pressed", "false");
  vi.spyOn(window.location, "reload").mockImplementation(() => {});
  fireEvent.click(screen.getByTestId("button-master-user-92"));
  expect(module.getActiveDevPersona()?.masterUserId).toBe(92);
});
it("cannot render the switcher in production even with the client bypass flag true", async () => {
  await load(true);
  const { default: Switcher } = await import("@/components/Navbar/DevPersonaSwitcher");
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><Switcher /></QueryClientProvider>);
  expect(screen.queryByRole("button", { name: "Dev persona switcher" })).not.toBeInTheDocument();
});
it("removes the real header's switcher import from a production bundle even if the flag is true", async () => {
  const result = await build({
    entryPoints: ["client/src/components/Navbar/HeaderComponent.tsx"], bundle: true,
    write: false, minify: true, platform: "browser", format: "esm", packages: "external",
    alias: { "@": path.resolve("client/src"), "@shared": path.resolve("shared") },
    loader: { ".css": "empty", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl" },
    define: { "import.meta.env.PROD": "true", "import.meta.env.VITE_AUTH_BYPASS": '"true"', "import.meta.env": "{}" },
    logLevel: "silent",
  });
  const output = result.outputFiles.map(file => file.text).join("\n");
  expect(output).not.toContain("button-dev-persona");
  expect(output).not.toContain("button-master-user-");
  expect(output).not.toContain("Development only — actions are recorded");
});
