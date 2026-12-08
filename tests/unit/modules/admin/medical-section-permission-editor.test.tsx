import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FITNESS_RESOURCE, CLINICAL_RESOURCE, DOCTOR_VISITS_RESOURCE, noMedicalRights } from "@shared/crew-medical-permissions";
import type { MedicalDenial, MedicalRights } from "@shared/crew-medical-permissions";
import { MedicalSectionPermissionEditor } from "../../../../client/src/modules/admin/MedicalSectionPermissionEditor";

afterEach(cleanup);

const withView = (): MedicalRights => ({ ...noMedicalRights(), view: true });

describe("MedicalSectionPermissionEditor", () => {
  it("exposes CP Medical clinical View to vessel-classified roles while keeping C/E/D unavailable", () => {
    const onChange = vi.fn();
    const existingDenial: MedicalDenial = { resource: CLINICAL_RESOURCE, action: "edit" };
    render(
      <MedicalSectionPermissionEditor
        source={withView()}
        denies={[existingDenial]}
        operationalFitnessSource={false}
        vesselSummarySource={true}
        disabled={false}
        vesselClassifiedRole={true}
        onChange={onChange}
      />,
    );

    expect(screen.getByTestId(`medical-deny-${CLINICAL_RESOURCE}-view`).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId(`medical-deny-${CLINICAL_RESOURCE}-view`).hasAttribute("disabled")).toBe(false);
    for (const action of ["create", "edit", "delete"]) {
      expect(screen.getByTestId(`medical-deny-${CLINICAL_RESOURCE}-${action}`).hasAttribute("disabled")).toBe(true);
    }

    fireEvent.click(screen.getByTestId(`medical-deny-${CLINICAL_RESOURCE}-view`));
    expect(onChange).toHaveBeenCalledWith([
      existingDenial,
      { resource: CLINICAL_RESOURCE, action: "view" },
    ]);
  });

  it("greys Fitness View when CP Medical View is unavailable even if Vessel summary permissions exist", () => {
    const onChange = vi.fn();
    render(
      <MedicalSectionPermissionEditor
        source={noMedicalRights()}
        denies={[]}
        operationalFitnessSource={true}
        vesselSummarySource={true}
        disabled={false}
        vesselClassifiedRole={true}
        onChange={onChange}
      />,
    );

    const fitnessView = screen.getByTestId(`medical-deny-${FITNESS_RESOURCE}-view`);
    expect(fitnessView.getAttribute("aria-checked")).toBe("false");
    expect(fitnessView.hasAttribute("disabled")).toBe(true);
    fireEvent.click(fitnessView);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText("About Fitness & expiry permissions"));
    const fitnessInfo = document.getElementById(
      screen.getByLabelText("About Fitness & expiry permissions").getAttribute("aria-describedby")!,
    );
    expect(fitnessInfo?.textContent).toContain("Also shown in Vessel → Crew List (expiry). Controlled by that screen's row.");
    expect(fitnessInfo?.textContent).not.toContain("a Fitness denial narrows it");

    fireEvent.click(screen.getByLabelText("About F2 — Doctor visits permissions"));
    const visitsInfo = document.getElementById(
      screen.getByLabelText("About F2 — Doctor visits permissions").getAttribute("aria-describedby")!,
    );
    expect(visitsInfo?.textContent).toContain("Also shown in Vessel → Doctor Visits. Controlled by that screen's row.");
  });

  it("is deny-only: unticking adds a denial and re-ticking only removes that denial", () => {
    const onChange = vi.fn();
    const source = withView();
    const { rerender } = render(
      <MedicalSectionPermissionEditor
        source={source}
        denies={[]}
        operationalFitnessSource={false}
        vesselSummarySource={false}
        disabled={false}
        vesselClassifiedRole={false}
        onChange={onChange}
      />,
    );

    const control = screen.getByTestId(`medical-deny-${FITNESS_RESOURCE}-view`);
    expect(control.getAttribute("aria-checked")).toBe("true");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(control);
    const denial: MedicalDenial = { resource: FITNESS_RESOURCE, action: "view" };
    expect(onChange).toHaveBeenLastCalledWith([denial]);

    rerender(
      <MedicalSectionPermissionEditor
        source={source}
        denies={[denial]}
        operationalFitnessSource={false}
        vesselSummarySource={false}
        disabled={false}
        vesselClassifiedRole={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByTestId(`medical-deny-${FITNESS_RESOURCE}-view`));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("greys unavailable inherited rights and never stores a grant or an inert denial", () => {
    const onChange = vi.fn();
    render(<MedicalSectionPermissionEditor source={noMedicalRights()} denies={[]}
      operationalFitnessSource={false} vesselSummarySource={false}
      disabled={false} vesselClassifiedRole={false} onChange={onChange} />);
    for (const control of screen.getAllByRole("checkbox")) {
      expect(control.hasAttribute("disabled")).toBe(true);
      expect(control.getAttribute("aria-checked")).toBe("false");
      fireEvent.click(control);
    }
    expect(onChange).not.toHaveBeenCalled();
  });

  it("uses five controls per child, no duplicate Medical heading, and one information button per part", () => {
    render(<MedicalSectionPermissionEditor source={withView()} denies={[]}
      operationalFitnessSource={false} vesselSummarySource={false}
      disabled={false} vesselClassifiedRole={false} onChange={vi.fn()} />);
    expect(screen.queryByTestId("medical-section-heading")).toBeNull();
    expect(screen.queryByText("F — Medical", { exact: true })).toBeNull();
    expect(screen.getByTestId("medical-f1-group").querySelectorAll('[role="checkbox"]')).toHaveLength(0);
    for (const resource of [FITNESS_RESOURCE, CLINICAL_RESOURCE, DOCTOR_VISITS_RESOURCE]) {
      const row = screen.getByTestId(`medical-permission-row-${resource}`);
      expect(row.querySelectorAll('[role="checkbox"]')).toHaveLength(5);
      expect(row.querySelectorAll('button[aria-expanded]')).toHaveLength(1);
      const visibleCopy = row.cloneNode(true) as HTMLElement;
      visibleCopy.querySelectorAll('[role="tooltip"]').forEach(node => node.remove());
      expect(visibleCopy.textContent).not.toContain("CP Medical");
      expect(visibleCopy.textContent).not.toContain("Inherited");
    }
  });
  it("keeps the F2 control independent of F1 Clinical denials", () => {
    const onChange = vi.fn();
    render(<MedicalSectionPermissionEditor source={withView()}
      denies={[{resource:CLINICAL_RESOURCE,action:"view"}]}
      operationalFitnessSource={false} vesselSummarySource={false}
      disabled={false} vesselClassifiedRole={false} onChange={onChange} />);
    const f2 = screen.getByTestId(`medical-deny-${DOCTOR_VISITS_RESOURCE}-view`);
    expect(f2.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(f2);
    expect(onChange).toHaveBeenCalledWith([
      {resource:CLINICAL_RESOURCE,action:"view"},
      {resource:DOCTOR_VISITS_RESOURCE,action:"view"},
    ]);
    fireEvent.click(screen.getByLabelText("About Clinical details permissions"));
    const info = document.getElementById(screen.getByLabelText("About Clinical details permissions").getAttribute("aria-describedby")!);
    expect(info?.textContent).not.toMatch(/doctor visits/i);
    expect(screen.getByLabelText("About F2 — Doctor visits permissions")).toBeTruthy();
  });

  it("bulk controls deny and restore only available rights, preserving unrelated denials", () => {
    const onChange = vi.fn();
    const unrelated: MedicalDenial = { resource: FITNESS_RESOURCE, action: "edit" };
    const props = { source: withView(), operationalFitnessSource: false, vesselSummarySource: false,
      disabled: false, vesselClassifiedRole: false, onChange };
    const { rerender } = render(<MedicalSectionPermissionEditor {...props} denies={[unrelated]} />);
    const row = screen.getByTestId(`medical-permission-row-${CLINICAL_RESOURCE}`);
    fireEvent.click(row.querySelector('[role="checkbox"]')!);
    const denial: MedicalDenial = { resource: CLINICAL_RESOURCE, action: "view" };
    expect(onChange).toHaveBeenLastCalledWith([unrelated, denial]);
    rerender(<MedicalSectionPermissionEditor {...props} denies={[unrelated, denial]} />);
    fireEvent.click(screen.getByTestId(`medical-permission-row-${CLINICAL_RESOURCE}`).querySelector('[role="checkbox"]')!);
    expect(onChange).toHaveBeenLastCalledWith([unrelated]);
  });

  it("select all restores a partial denial, then denies every available action without dropping prior denials", () => {
    const onChange = vi.fn();
    const source: MedicalRights = { view: true, create: true, edit: true, delete: true };
    const props = { source, operationalFitnessSource: false, vesselSummarySource: false,
      disabled: false, vesselClassifiedRole: false, onChange };
    const prior: MedicalDenial = { resource: CLINICAL_RESOURCE, action: "view" };
    const { rerender } = render(<MedicalSectionPermissionEditor {...props} denies={[prior]} />);
    const all = () => screen.getByTestId(`medical-select-all-${CLINICAL_RESOURCE}`);
    expect(all().getAttribute("aria-checked")).toBe("mixed");
    fireEvent.click(all());
    expect(onChange).toHaveBeenLastCalledWith([]);
    rerender(<MedicalSectionPermissionEditor {...props} denies={[]} />);
    fireEvent.click(all());
    expect(onChange).toHaveBeenLastCalledWith(["view", "create", "edit", "delete"].map(action => ({
      resource: CLINICAL_RESOURCE, action,
    })));
  });

  it("does not bulk-toggle stored CP write rights that vessel classification makes unavailable", () => {
    const onChange = vi.fn();
    const old: MedicalDenial = { resource: FITNESS_RESOURCE, action: "edit" };
    render(<MedicalSectionPermissionEditor source={{ view: true, create: true, edit: true, delete: true }}
      denies={[old]} operationalFitnessSource={false} vesselSummarySource={false}
      disabled={false} vesselClassifiedRole={true} onChange={onChange} />);
    fireEvent.click(screen.getByTestId(`medical-select-all-${FITNESS_RESOURCE}`));
    expect(onChange).toHaveBeenLastCalledWith([old, { resource: FITNESS_RESOURCE, action: "view" }]);
    for (const action of ["create", "edit", "delete"]) {
      const control = screen.getByTestId(`medical-deny-${FITNESS_RESOURCE}-${action}`);
      expect(control.getAttribute("aria-checked")).toBe("false");
      expect(control.hasAttribute("disabled")).toBe(true);
    }
  });

  it("keeps controls disabled until the role-bound permissions are ready", () => {
    const onChange = vi.fn();
    render(
      <MedicalSectionPermissionEditor
        source={withView()}
        denies={[]}
        operationalFitnessSource={true}
        vesselSummarySource={true}
        disabled={true}
        vesselClassifiedRole={true}
        onChange={onChange}
      />,
    );
    const fitnessView = screen.getByTestId(`medical-deny-${FITNESS_RESOURCE}-view`);
    expect(fitnessView.hasAttribute("disabled")).toBe(true);
    fireEvent.click(fitnessView);
    expect(onChange).not.toHaveBeenCalled();
  });
});
