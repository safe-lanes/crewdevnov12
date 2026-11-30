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
  const flags = [];
  if (resources.length !== 1) flags.push("Missing or ambiguous Onboard Medical resource; not deployed or needs repair.");
  if (!enabled.length) flags.push("NO VESSEL ROLE HAS ANY ONBOARD MEDICAL GRANT.");
  if (!ready.length) flags.push("NO VESSEL ROLE CAN RECORD A VISIT: client administrator must grant View and Create.");
  if (roles.some(r => r.grant_rows > 1)) flags.push("Duplicate grants: authority is ambiguous and refused.");
  if (responsibilityFlags.length) flags.push("STOP: Standard Form vessel responsibility requires the client's workflow decision.");
  return { tenant,readOnly: true,resourceCount: resources.length,vesselRoles: roles,
    rolesWithAnyGrant: enabled.length,rolesAbleToRecord: ready.length,flags,
    readyForOnboardRecording: resources.length === 1 && ready.length > 0 &&
      !roles.some(r => r.grant_rows > 1) && !responsibilityFlags.length,
    standardForms,responsibilityFlags,
    requiredAction: "Per tenant: confirm medical-care roles with the client; administrator grants rights immediately at deployment; verify using a designated TEST vessel/crew, never real crew." };
}
