import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FITNESS_RESOURCE, CLINICAL_RESOURCE, noMedicalRights } from "@shared/crew-medical-permissions";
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

    expect(screen.getByTestId(`medical-status-${CLINICAL_RESOURCE}-view`).textContent).toBe("Inherited — allowed");
    expect(screen.getByText(/Current Vessel View \+ Vessel Database View source: available/)).toBeTruthy();
    expect(screen.getByText(/not CP Medical/)).toBeTruthy();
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

  it("allows denying Fitness View from the independent operational source when CP Medical View is unavailable", () => {
    const onChange = vi.fn();
    const { rerender } = render(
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

    expect(screen.getByTestId(`medical-status-${FITNESS_RESOURCE}-view`).textContent).toBe("Inherited — unavailable");
    expect(screen.getByTestId(`medical-deny-${FITNESS_RESOURCE}-view`).hasAttribute("disabled")).toBe(false);
    expect(screen.getByTestId("medical-operational-effective-result").textContent).toContain("Allowed");
    fireEvent.click(screen.getByTestId(`medical-deny-${FITNESS_RESOURCE}-view`));
    const denial = { resource: FITNESS_RESOURCE, action: "view" } as const;
    expect(onChange).toHaveBeenCalledWith([denial]);
    rerender(
      <MedicalSectionPermissionEditor
        source={noMedicalRights()}
        denies={[denial]}
        operationalFitnessSource={true}
        vesselSummarySource={true}
        disabled={false}
        vesselClassifiedRole={true}
        onChange={onChange}
      />,
    );
    expect(screen.getByTestId("medical-operational-effective-result").textContent).toContain("Denied");
    expect(screen.getByTestId("medical-vessel-summary-source").textContent).toContain("Fitness View denial: in effect");
  });

  it("is deny-only: selecting adds a denial and clearing it only removes that denial", () => {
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
