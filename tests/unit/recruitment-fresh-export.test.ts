// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { freshRecruitmentExport, partCExportPatch } from "../../client/src/modules/recruitment/lib/freshExport";
import { generateRecruitmentPDF } from "../../client/src/lib/generateRecruitmentPDF";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const rights = (n: number) => Array.from({ length: n }, () => ({ view: true }));
it.each(["part-a/access", "screening/access", "part-c/access"])(
  "refuses rendering if %s is revoked after fetching fresh inputs", async path => {
    let revoked = false;
    const read = vi.fn(async (p: string) => {
      if (p === "part-a/access") return { view: !(revoked && path === p) };
      if (p === "part-a/export") return { core: { firstName: "fresh" } };
      const r = rights(p.startsWith("screening") ? 8 : 3);
      if (revoked && p === path) r[0].view = false;
      return { rights: r, sections: {} };
    });
    const bundle = await freshRecruitmentExport(read);
    expect(read).toHaveBeenCalledWith("part-c/export");
    revoked = true;
    await expect(bundle.assertCurrent()).rejects.toThrow("Your access changed");
  },
);
it.each(["In Progress", "Recruited", "Waitlist", "Rejected"].flatMap(status =>
  [1, 2, 3].map(section => ({ status, section }))))(
  "does not print denied C$section content or headings for $status", async ({ section }) => {
    const sections: Record<string, any> = {
      1: [{ approvalUuid: "one", approverUuid: "C1-PRIVATE", comments: "C1-SECRET" }],
      2: { vesselTypes: [{ vesselTypeName: "C2-SECRET" }] },
      3: { submittedByUuid: "C3-SECRET" },
    };
    delete sections[section];
    let blob: Blob | undefined;
    vi.spyOn(URL, "createObjectURL").mockImplementation(value => { blob = value as Blob; return "blob:test"; });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    vi.stubGlobal("document", { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } });
    const bundle = await freshRecruitmentExport(async path => {
      if (path === "part-a/access") return { view: false };
      const r = rights(path.startsWith("screening") ? 8 : 3);
      if (!path.startsWith("screening")) r[section - 1].view = false;
      return { rights: r, sections: path.startsWith("screening") ? {} : sections };
    });
    await bundle.assertCurrent();
    // Only fresh server input is passed, not any stale form state.
    await generateRecruitmentPDF(partCExportPatch(bundle.partC.sections) as any, "TEST ONLY", [], false,
      Object.keys(bundle.partC.sections).map(Number));
    expect(blob).toBeDefined();
    const dir = await mkdtemp(join(tmpdir(), "confidentiality-pdf-"));
    try {
      const file = join(dir, "test.pdf");
      await writeFile(file, Buffer.from(await blob!.arrayBuffer()));
      const text = execFileSync("pdftotext", [file, "-"], { encoding: "utf8" });
      expect(text).not.toContain(`C${section}-SECRET`);
      expect(text).not.toContain(["C.1 Approval", "C2. Suitable for", "C3 Recruited & Assigned to"][section - 1]);
      for (const other of [1, 2, 3].filter(n => n !== section)) expect(text).toContain(`C${other}-SECRET`);
    } finally { await rm(dir, { recursive: true }); }
  },
);
