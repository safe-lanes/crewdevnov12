// Operator-run, read-only Medical source/denial report. No app bootstrap.
export async function crewMedicalAccessReport(client) {
  const roles = (await client.query(`SELECT ruid,assigned_role,roletype FROM public.adm_rolemaster_ac
    WHERE is_active AND NOT coalesce(is_deleted,false) ORDER BY assigned_role,ruid`)).rows;
  const grants = (await client.query(`SELECT a.role_id,m.name,a.canview,a.cancreate,a.canedit,a.candelete
    FROM public.adm_roleaccess_ac a JOIN public.adm_menumaster_ac m ON m.muid=a.menu_id
    WHERE NOT coalesce(a.is_deleted,false) AND m.is_active AND NOT coalesce(m.is_deleted,false)
    AND m.name IN ('CP Medical','Crew Database','Vessel','Vessel Database','Onboard Medical')`)).rows;
  const installed = (await client.query("SELECT to_regclass('public.adm_crew_medical_overrides') IS NOT NULL AS installed")).rows[0].installed;
  const overrides = installed ? (await client.query(`SELECT role_id,resource_key,action
    FROM public.adm_crew_medical_overrides ORDER BY role_id,resource_key,action`)).rows : [];
  const rows = roles.map(role => {
    const own = name => grants.filter(g => g.role_id === role.ruid && g.name === name);
    const source = (name, action) => own(name).length === 1 && own(name)[0][`can${action}`] === true;
    const denied = (part, action) => overrides.some(d => d.role_id === role.ruid &&
      d.resource_key === `crew_database.medical.${part}` && d.action === action);
    const vessel = ["vessel", "ship"].includes(role.roletype.trim().toLowerCase());
    const actions = part => Object.fromEntries(["view", "create", "edit", "delete"].map(action =>
      [action, source("CP Medical", action) && !denied(part, action) && (action === "view" || !vessel)]));
    const operationalSource = source("Vessel", "view") && source("Vessel Database", "view");
    return { roleId: role.ruid, role: role.assigned_role,
      source: "CP Medical for Crew Database; existing identity, category and subject boundaries still apply",
      fitness: actions("fitness"), clinical: actions("clinical"), doctorVisits: actions("doctor_visits"),
      vesselCrewList: { source: operationalSource, fitnessViewDenied: denied("fitness", "view"),
        effective: operationalSource ? denied("fitness", "view") ? "Restricted" : "Allowed" : "Unavailable" },
      vesselDoctorVisits: { source: source("Onboard Medical", "view"), independentForVesselActors: true },
      officeDoctorVisitsF2View: !vessel && source("Vessel", "view") &&
        source("Onboard Medical", "view") && source("CP Medical", "view") && !denied("doctor_visits", "view"),
      medicalDirectReadGapClosed: source("Crew Database", "view") && !source("CP Medical", "view"),
      officeDoctorVisitsSourceReview: !vessel && source("Vessel", "view") &&
        source("Onboard Medical", "view") && !source("CP Medical", "view"),
      ambiguousSources: ["CP Medical", "Vessel", "Vessel Database", "Onboard Medical"].filter(name => own(name).length > 1),
    };
  });
  return { installed, rows, overrides, instructions: [
    "Apply missing 0289, 0290 and 0291 in tenant-ledger order; 0291 copies existing Clinical denials to F2 without changing grants.",
    "Review F1 Clinical details and F2 Doctor visits with each client; both inherit CP Medical independently.",
    "Fitness View denial also narrows the independently authorised Vessel crew-list expiry summary to Restricted.",
    "Vessel Doctor Visits authority remains independent of CP Medical and all three Medical denials.",
    "Office Doctor Visits needs its existing Vessel/Doctor Visits rights plus F2 Doctor visits View.",
    "medicalDirectReadGapClosed identifies roles without CP Medical View that could previously make direct Medical reads using only Crew Database View; no CP source grant is changed.",
    "Review ambiguous sources and every unexpected gain or legitimate loss before release.",
  ] };
}
