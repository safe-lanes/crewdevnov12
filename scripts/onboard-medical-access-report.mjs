// Called inside the operator report's READ ONLY transaction, once per tenant DB.
export async function onboardMedicalAccessReport(client) {
  const { rows: [{ tenant }] } = await client.query("SELECT current_database() AS tenant");
  const { rows: resources } = await client.query(`SELECT muid,parent_menu FROM adm_menumaster_ac
    WHERE name='Onboard Medical' AND is_active AND NOT coalesce(is_deleted,false)`);
  const { rows: roles } = await client.query(`SELECT r.ruid,r.assigned_role,
    count(g.rauid)::int AS grant_rows,
    coalesce(bool_or(g.canview),false) AS view,coalesce(bool_or(g.cancreate),false) AS create,
    coalesce(bool_or(g.canedit),false) AS edit,coalesce(bool_or(g.candelete),false) AS delete
    FROM adm_rolemaster_ac r LEFT JOIN adm_menumaster_ac m
      ON m.name='Onboard Medical' AND m.is_active AND NOT coalesce(m.is_deleted,false)
    LEFT JOIN adm_roleaccess_ac g ON g.role_id=r.ruid AND g.menu_id=m.muid AND NOT coalesce(g.is_deleted,false)
    WHERE r.is_active AND NOT coalesce(r.is_deleted,false)
      AND lower(btrim(r.roletype)) IN ('ship','vessel')
    GROUP BY r.ruid,r.assigned_role ORDER BY r.assigned_role`);
  const enabled = roles.filter(r => r.grant_rows === 1 && (r.view || r.create || r.edit || r.delete));
  const ready = roles.filter(r => r.grant_rows === 1 && r.view && r.create);
  const { rows: officeRoleGrants } = await client.query(`SELECT r.ruid,r.assigned_role,r.roletype,
    g.rauid,g.canview,g.cancreate,g.canedit,g.candelete
    FROM adm_rolemaster_ac r JOIN adm_roleaccess_ac g ON g.role_id=r.ruid
    JOIN adm_menumaster_ac m ON m.muid=g.menu_id
    WHERE m.name='Onboard Medical' AND m.is_active AND NOT coalesce(m.is_deleted,false)
      AND r.is_active AND NOT coalesce(r.is_deleted,false) AND NOT coalesce(g.is_deleted,false)
      AND coalesce(lower(btrim(r.roletype)),'') NOT IN ('ship','vessel')
      AND (g.canview OR g.cancreate OR g.canedit OR g.candelete)
    ORDER BY r.assigned_role,g.rauid`);
  const { rows: recorderFactGaps } = await client.query(`SELECT r.assigned_role,r.roletype,
    count(*)::int AS affected_users,
    count(*) FILTER (WHERE nullif(btrim(u.user_uuid),'') IS NULL)::int AS missing_uuid,
    count(*) FILTER (WHERE nullif(btrim(u.fullname),'') IS NULL)::int AS missing_name,
    count(*) FILTER (WHERE nullif(btrim(u.designation),'') IS NULL)::int AS missing_designation
    FROM master_users u JOIN adm_rolemaster_ac r ON lower(btrim(r.assigned_role))=lower(btrim(u.role))
      AND r.is_active AND NOT coalesce(r.is_deleted,false)
    WHERE (nullif(btrim(u.user_uuid),'') IS NULL OR nullif(btrim(u.fullname),'') IS NULL
      OR nullif(btrim(u.designation),'') IS NULL)
      AND EXISTS (SELECT 1 FROM adm_roleaccess_ac g JOIN adm_menumaster_ac m ON m.muid=g.menu_id
        WHERE g.role_id=r.ruid AND g.cancreate AND NOT coalesce(g.is_deleted,false)
          AND m.is_active AND NOT coalesce(m.is_deleted,false) AND (
            (m.name='Onboard Medical' AND g.canview
              AND lower(btrim(r.roletype)) IN ('ship','vessel')
              AND lower(btrim(u.user_type)) IN ('ship','vessel'))
            OR (m.name='CP Medical' AND nullif(btrim(u.user_uuid),'') IS NULL
              AND lower(btrim(r.roletype)) NOT IN ('ship','vessel')
              AND lower(btrim(u.user_type)) NOT IN ('ship','vessel'))))
    GROUP BY r.ruid,r.assigned_role,r.roletype ORDER BY r.assigned_role`);
  const { rows: standardForms } = await client.query(`SELECT f.name,f.category,v.fv_uuid,v.version_no,v.status,
    s.section_code,s.section_title,s.responsible_mode,s.responsible_department,
    r.assigned_role,r.roletype,s.signature_vessel_management_required,s.vessel_signature_role_uuids,
    s.is_deleted AS section_deleted
    FROM adm_forms_v2 f LEFT JOIN adm_form_versions_v2 v ON v.form_id=f.id
    LEFT JOIN frm_sections s ON s.form_version_uuid=v.fv_uuid
    LEFT JOIN adm_rolemaster_ac r ON r.ruid=s.responsible_role_uuid
    WHERE f.category<>'dynamic' ORDER BY f.name,v.version_no,s.section_code`);
  const responsibilityFlags = standardForms.filter(s =>
    ["ship", "vessel"].includes(String(s.roletype ?? "").trim().toLowerCase()) ||
    /\b(master|chief officer|chief engineer|ship|vessel)\b/i.test(s.assigned_role ?? "") ||
    s.signature_vessel_management_required);
  const { rows: legacyVersions } = await client.query(`SELECT f.name,f.category,v.fv_uuid,v.version_no,v.status,
    v.configuration,v.shared_config FROM adm_forms_v2 f JOIN adm_form_versions_v2 v ON v.form_id=f.id
    WHERE f.category<>'dynamic'
    UNION ALL SELECT name,category,NULL,version_no,'template',configuration,shared_config
      FROM adm_forms_v2 WHERE category<>'dynamic'`);
  const { rows: vesselResponsibilityRoles } = await client.query(`SELECT ruid,assigned_role FROM adm_rolemaster_ac
    WHERE lower(btrim(roletype)) IN ('ship','vessel')
      OR assigned_role ~* '\\m(master|chief officer|chief engineer|medical officer|ship|vessel)\\M'`);
  const vesselNames = new Set(["ship","vessel","master","chief officer","chief engineer","medical officer",
    ...vesselResponsibilityRoles.flatMap(r => [r.ruid,r.assigned_role]).map(v => String(v).trim().toLowerCase())]);
  const legacyResponsibilityFlags = [];
  function inspect(value, path, form) {
    if (typeof value === "string") {
      try {
        const parsed = JSON.parse(value);
        if (parsed && typeof parsed === "object") { inspect(parsed,path,form); return; }
      } catch { /* A text role value is not JSON. */ }
      if (/responsib|primaryappraiser|approver|assessor|signator|reviewer/i.test(path) &&
          !/comments?|description|instruction|question|rankgroup/i.test(path) &&
          vesselNames.has(value.trim().toLowerCase()))
        legacyResponsibilityFlags.push({ name: form.name,versionUuid: form.fv_uuid,
          version: form.version_no,status: form.status,path,configuredRole: value });
    } else if (value && typeof value === "object")
      for (const [key,child] of Object.entries(value)) inspect(child,`${path}.${key}`,form);
  }
  for (const form of legacyVersions) {
    inspect(form.configuration,"configuration",form);
    inspect(form.shared_config,"shared_config",form);
  }
  const flags = [];
  if (resources.length !== 1) flags.push("Missing or ambiguous Doctor Visits resource; not deployed or needs repair.");
  if (!enabled.length) flags.push("NO VESSEL ROLE HAS ANY DOCTOR VISITS GRANT.");
  if (!ready.length) flags.push("NO VESSEL ROLE CAN RECORD A VISIT: client administrator must grant View and Create.");
  if (roles.some(r => r.grant_rows > 1)) flags.push("Duplicate grants: authority is ambiguous and refused.");
  if (officeRoleGrants.some(g => g.cancreate || g.canedit || g.candelete))
    flags.push("OFFICE ROLES HOLD DOCTOR VISITS MUTATION GRANTS: only View is effective for Office; Create/Edit/Delete remain vessel-only. Review in the parent application; this report changes nothing.");
  if (responsibilityFlags.length || legacyResponsibilityFlags.length)
    flags.push("STOP: Standard Form vessel responsibility requires the client's workflow decision.");
  if (recorderFactGaps.length) flags.push("STOP FOR REVIEW: incomplete master-user recorder facts; assess legitimate recording access before release, never invent or submit actor facts from the browser.");
  return { tenant,readOnly: true,resourceLabel: "Vessel → Doctor Visits",
    resourceKey: "Onboard Medical",resourceCount: resources.length,vesselRoles: roles,
    rolesWithAnyGrant: enabled.length,rolesAbleToRecord: ready.length,officeRoleGrants,flags,
    readyForOnboardRecording: resources.length === 1 && ready.length > 0 &&
      !roles.some(r => r.grant_rows > 1) && !responsibilityFlags.length &&
      !legacyResponsibilityFlags.length && !recorderFactGaps.length,
    standardForms,responsibilityFlags,legacyResponsibilityFlags,recorderFactGaps,
    requiredAction: "Per tenant: confirm medical-care roles with the client; administrator grants rights immediately at deployment; verify using a designated TEST vessel/crew, never real crew." };
}
