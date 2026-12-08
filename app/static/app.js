const state = {
  health: null,
  clients: [],
  selectedClientId: null,
  masters: null,
  activeMasterTab: "vessels",
  samples: [],
  fileId: null,
  inspection: null,
  profile: null,
  superecoBatch: null,
  conversion: null,
};

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showBanner(msg, type = "info") {
  const el = document.getElementById("global-banner");
  el.textContent = msg;
  el.className = `notice notice-${type}`;
  el.classList.remove("hidden");
  setTimeout(() => el.classList.add("hidden"), 6000);
}

function goStep(stepNum) {
  document.querySelectorAll(".step-section").forEach((s) => s.classList.add("hidden"));
  document.getElementById(`step-${stepNum}`).classList.remove("hidden");
  document.querySelectorAll(".step-btn").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.step) === stepNum);
  });
}

async function api(url, opts = {}) {
  const res = await fetch(url, opts);
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const data = await res.json();
      detail = data.detail || JSON.stringify(data);
    } catch (_) {}
    throw new Error(detail);
  }
  return res.json();
}

async function init() {
  try {
    state.health = await api("/api/health");
    const badge = document.getElementById("engine-badge");
    if (state.health.ai_configured) {
      badge.className = "badge badge-ai";
      badge.textContent = `AI Mode: ${state.health.ai_model}`;
    } else {
      badge.className = "badge badge-fuzzy";
      badge.textContent = "Local Fuzzy Mode (add OPENAI_API_KEY in Secrets for AI)";
    }

    await loadClients();
    state.samples = await api("/api/samples");
    renderSamples();
  } catch (err) {
    showBanner(`Startup error: ${err.message}`, "warn");
  }
}

async function loadClients(selectId = null) {
  state.clients = await api("/api/clients");
  const sel = document.getElementById("client-select");
  sel.innerHTML = state.clients
    .map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`)
    .join("");
  state.selectedClientId = selectId || state.selectedClientId || (state.clients[0]?.id ?? null);
  if (state.selectedClientId) {
    sel.value = state.selectedClientId;
    await loadMasters();
  }
}

async function onClientChange() {
  state.selectedClientId = document.getElementById("client-select").value;
  await loadMasters();
}

function getSelectedClient() {
  return state.clients.find((c) => c.id === state.selectedClientId);
}

async function loadMasters() {
  if (!state.selectedClientId) return;
  state.masters = await api(`/api/clients/${state.selectedClientId}/masters`);
  const c = getSelectedClient();
  document.getElementById("step2-client-name").textContent = c ? c.name : state.selectedClientId;
  const tplEl = document.getElementById("sail-template-status");
  if (tplEl) {
    tplEl.innerHTML = c?.sail_template_filename
      ? `Active template: <strong>${esc(c.sail_template_filename)}</strong> (exports directly into this 14-sheet SAIL workbook)`
      : `Using default 3-sheet template — upload this client's official SAIL Crew Import Template (.xlsx) to auto-import Page 1 masters.`;
  }
  renderMasterTabs();
  renderMasterTable();
  await loadVesselImos();
}

async function loadVesselImos() {
  const el = document.getElementById("vessel-imos-status");
  if (!el || !state.selectedClientId) return;
  try {
    const res = await api(`/api/clients/${state.selectedClientId}/vessel-imos`);
    if (res.count > 0) {
      const preview = res.vessels.slice(0, 5).map((v) => `${v.vessel_name} (${v.imo})`).join(", ");
      const more = res.count > 5 ? ` + ${res.count - 5} more` : "";
      el.innerHTML = `<strong>${res.count} Company Vessels</strong> with IMO loaded: ${esc(preview)}${esc(more)}.`;
    } else {
      el.innerHTML = `No Company Vessel IMOs uploaded yet — upload a CSV/Excel with <code>IMO</code>, <code>Vessel Name</code>, and <code>Vessel Type</code>.`;
    }
  } catch {
    el.textContent = "Could not load Company Vessel IMOs.";
  }
}

async function uploadVesselImos() {
  const input = document.getElementById("vessel-imos-input");
  if (!input.files.length) return showBanner("Choose a .csv or .xlsx file with IMO and Vessel Name columns first.", "warn");
  const fd = new FormData();
  fd.append("file", input.files[0]);
  try {
    showBanner("Importing Company Vessel IMOs...", "info");
    const res = await api(`/api/clients/${state.selectedClientId}/upload-vessel-imos`, {
      method: "POST",
      body: fd,
    });
    input.value = "";
    await loadVesselImos();
    showBanner(`Imported ${res.imported_count} Company Vessels with IMO. Any other IMO in Sea Service will auto-lookup as External.`, "ok");
  } catch (err) {
    showBanner(`Vessel IMO import failed: ${err.message}`, "warn");
  }
}

async function uploadSailTemplate() {
  const input = document.getElementById("sail-template-input");
  if (!input.files.length) return showBanner("Choose a SAIL Crew Import Template (.xlsx) first.", "warn");
  const fd = new FormData();
  fd.append("file", input.files[0]);
  try {
    showBanner("Parsing SAIL template and extracting Page 1 masters...", "info");
    const res = await api(`/api/clients/${state.selectedClientId}/upload-sail-template`, {
      method: "POST",
      body: fd,
    });
    input.value = "";
    await loadClients(state.selectedClientId);
    const c = res.counts;
    showBanner(
      `Imported SAIL template (${res.sheets_detected.length} data sheets): ${c.vessels} vessels, ${c.ranks} ranks, ${c.manning_agents} manning agents, ${c.nationalities} nationalities, ${c.trainings} trainings, ${c.licenses} licenses.`,
      "ok"
    );
  } catch (err) {
    showBanner(`Template import failed: ${err.message}`, "warn");
  }
}

function toggleNewClientForm() {
  document.getElementById("new-client-form").classList.toggle("hidden");
}

async function createClient() {
  const name = document.getElementById("new-client-name").value.trim();
  const description = document.getElementById("new-client-desc").value.trim();
  if (!name) return showBanner("Please enter a client name.", "warn");
  try {
    const created = await api("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description }),
    });
    document.getElementById("new-client-name").value = "";
    document.getElementById("new-client-desc").value = "";
    toggleNewClientForm();
    await loadClients(created.id);
    showBanner(`Created client workspace "${created.name}".`, "ok");
  } catch (err) {
    showBanner(err.message, "warn");
  }
}

function selectMasterTab(cat) {
  state.activeMasterTab = cat;
  renderMasterTabs();
  renderMasterTable();
}

function renderMasterTabs() {
  document.querySelectorAll("#master-tabs .tab-btn").forEach((btn) => {
    const cat = btn.dataset.cat;
    const count = state.masters?.[cat]?.length ?? 0;
    const labelMap = {
      vessels: "Vessels",
      ranks: "Ranks",
      trainings: "Trainings",
      licenses: "Licenses",
      manning_agents: "Manning Agents",
      nationalities: "Nationalities",
    };
    btn.textContent = `${labelMap[cat]} (${count})`;
    btn.classList.toggle("active", cat === state.activeMasterTab);
  });
}

function renderMasterTable() {
  const tbody = document.getElementById("master-table-body");
  const items = state.masters?.[state.activeMasterTab] ?? [];
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="muted">No master items in this category yet. Add items above.</td></tr>`;
    return;
  }
  tbody.innerHTML = items
    .map(
      (item, idx) => `
      <tr>
        <td><strong>${esc(item.code)}</strong></td>
        <td>${esc(item.name)}</td>
        <td class="muted">${esc((item.aliases || []).join(", "))}</td>
        <td><button class="btn btn-secondary btn-sm" onclick="removeMasterItem(${idx})">Remove</button></td>
      </tr>`
    )
    .join("");
}

function addMasterItem() {
  const code = document.getElementById("add-master-code").value.trim();
  const name = document.getElementById("add-master-name").value.trim();
  const aliasesRaw = document.getElementById("add-master-aliases").value.trim();
  if (!code || !name) return showBanner("Both SAIL Code and Official SAIL Name are required.", "warn");
  const aliases = aliasesRaw ? aliasesRaw.split(",").map((a) => a.trim()).filter(Boolean) : [];
  state.masters[state.activeMasterTab].push({ code, name, aliases });
  document.getElementById("add-master-code").value = "";
  document.getElementById("add-master-name").value = "";
  document.getElementById("add-master-aliases").value = "";
  renderMasterTabs();
  renderMasterTable();
}

function removeMasterItem(idx) {
  state.masters[state.activeMasterTab].splice(idx, 1);
  renderMasterTabs();
  renderMasterTable();
}

async function uploadMasterCsv() {
  const input = document.getElementById("master-csv-input");
  if (!input.files.length) return;
  const cat = state.activeMasterTab;
  const fd = new FormData();
  fd.append("file", input.files[0]);
  try {
    showBanner(`Importing ${cat} master CSV...`, "info");
    const res = await api(`/api/clients/${state.selectedClientId}/upload-master-csv/${cat}`, {
      method: "POST",
      body: fd,
    });
    input.value = "";
    state.masters = res.masters;
    renderMasterTabs();
    renderMasterTable();
    showBanner(`Imported ${res.imported_count} ${cat} master items from CSV.`, "ok");
  } catch (err) {
    input.value = "";
    showBanner(`CSV import failed: ${err.message}`, "warn");
  }
}

async function saveMasters() {
  try {
    state.masters = await api(`/api/clients/${state.selectedClientId}/masters`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.masters),
    });
    showBanner("Saved client SAIL masters.", "ok");
  } catch (err) {
    showBanner(err.message, "warn");
  }
}

function renderSamples() {
  const grid = document.getElementById("sample-grid");
  grid.innerHTML = state.samples
    .map(
      (s) => `
      <div class="sample-card">
        <div>
          <h4>${esc(s.label)}</h4>
          <p class="muted" style="margin:6px 0 0;">${esc(s.description)}</p>
        </div>
        <div class="row">
          <button class="btn btn-primary btn-sm" onclick="analyzeSample('${esc(s.key)}', '${esc(s.recommended_client)}')">
            Analyze with Recommended Client
          </button>
          <button class="btn btn-secondary btn-sm" onclick="analyzeSample('${esc(s.key)}', null)">
            Use Current Client
          </button>
        </div>
      </div>`
    )
    .join("");
}

async function analyzeSuperEcoSampleBatch() {
  try {
    if (state.selectedClientId !== "client-supereco") {
      state.selectedClientId = "client-supereco";
      document.getElementById("client-select").value = "client-supereco";
      await loadMasters();
    }
    showBanner("Analyzing SuperEco real batch (5212 + 7725) against 97 Trainings, 24 Licenses & Fleet IMOs...", "info");
    const res = await api(`/api/clients/${state.selectedClientId}/supereco/analyze-sample-batch`, { method: "POST" });
    state.superecoBatch = res;
    state.profile = null;
    state.fileId = null;
    renderSuperEcoReviewStep();
    goStep(3);
  } catch (err) {
    showBanner(`SuperEco batch analysis failed: ${err.message}`, "warn");
  }
}

async function uploadSuperEcoBatch() {
  const input = document.getElementById("supereco-batch-input");
  if (!input.files.length) return showBanner("Select one or more SuperEco Seafarer_Code_*.xlsx files first.", "warn");
  const fd = new FormData();
  for (const f of input.files) fd.append("files", f);
  try {
    showBanner(`Analyzing ${input.files.length} SuperEco seafarer file(s)...`, "info");
    const res = await api(`/api/clients/${state.selectedClientId}/supereco/analyze-batch`, {
      method: "POST",
      body: fd,
    });
    state.superecoBatch = res;
    state.profile = null;
    state.fileId = null;
    renderSuperEcoReviewStep();
    goStep(3);
  } catch (err) {
    showBanner(`SuperEco batch analysis failed: ${err.message}`, "warn");
  }
}

function renderSuperEcoReviewStep() {
  const b = state.superecoBatch;
  if (!b) return;
  document.getElementById("review-meta").innerHTML =
    `SuperEco Batch: <strong>${b.crew_count} crew (${esc(b.crew_ids.join(", "))})</strong> &middot; ${b.total_certificates} certificates &middot; ${b.total_services} sea services &middot; <strong>${b.auto_mapped_high} auto-mapped (high)</strong> &middot; ${b.keep_original_count} client-specific kept as-is`;
  document.getElementById("reused-banner").classList.add("hidden");

  const destOptions = [
    "Licenses & Certificates",
    "Training Courses",
    "Travel Documents",
    "Travel Visas",
    "Ignore",
  ];

  const vContainer = document.getElementById("value-mappings-container");
  const rowsHtml = b.rules
    .map((r, idx) => {
      const dOpts = destOptions
        .map((d) => `<option value="${esc(d)}" ${r.dest_sheet === d ? "selected" : ""}>${esc(d)}</option>`)
        .join("");

      let masterControl = `<input type="text" value="${esc(r.sail_name)}" onchange="updateSuperEcoRuleName(${idx}, this.value)" style="min-width:260px;" />`;
      if (r.dest_sheet === "Licenses & Certificates" || r.dest_sheet === "Training Courses") {
        const mList = r.dest_sheet === "Licenses & Certificates" ? (state.masters.licenses || []) : (state.masters.trainings || []);
        const opts = [`<option value="">-- Keep Original: ${esc(r.source_type)} --</option>`]
          .concat(
            mList.map(
              (m) =>
                `<option value="${esc(m.code)}" ${r.sail_code === m.code ? "selected" : ""}>${esc(m.code)} — ${esc(m.name)}</option>`
            )
          )
          .join("");
        masterControl = `<select onchange="updateSuperEcoRuleMaster(${idx}, this.value)" style="min-width:280px;">${opts}</select>`;
      }

      const badgeCls = r.confidence === "high" ? "badge-high" : r.confidence === "keep_original" ? "badge-info" : "badge-medium";
      const badgeTxt = r.confidence === "keep_original" ? "keep as-is" : r.confidence;
      return `<tr>
        <td><span class="muted" style="font-size:11px;">${esc(r.source_category)}</span><br/><strong>${esc(r.source_type)}</strong> <span class="muted">(&times;${r.occurrence_count})</span></td>
        <td><select onchange="updateSuperEcoRuleDest(${idx}, this.value)">${dOpts}</select></td>
        <td>${masterControl}</td>
        <td><span class="badge ${badgeCls}">${esc(badgeTxt)}</span></td>
        <td class="muted">${esc(r.reason)}</td>
      </tr>`;
    })
    .join("");

  vContainer.innerHTML = `
    <p class="muted" style="margin-bottom:10px;">Zero-touch default: all <strong>${b.auto_mapped_high}</strong> matched items are mapped to your official SAIL masters and routed to the right sheet. Client-specific courses (<strong>${b.keep_original_count}</strong>) are kept cleanly as-is in Training Courses unless you remap them.</p>
    <table><thead><tr>
      <th>SuperEco Source (Category / Type)</th>
      <th style="width:190px;">Target SAIL Sheet</th>
      <th>Mapped SAIL Master / Output Name</th>
      <th style="width:105px;">Status</th>
      <th>Auto-Classification Reason</th>
    </tr></thead><tbody>${rowsHtml}</tbody></table>
  `;

  const vesselRowsHtml = (b.vessel_resolutions || [])
    .map((v) => {
      const badgeCls = v.company_or_external === "Company" ? "badge-high" : "badge-info";
      const srcLabel =
        v.source === "company_master"
          ? "Company IMO Master"
          : v.source === "live_web_lookup"
          ? "Live Maritime IMO Search"
          : v.source === "external_cache"
          ? "External IMO Cache"
          : "Fallback (Unknown IMO)";
      return `<tr>
        <td><code>${esc(v.imo)}</code></td>
        <td><span class="badge ${badgeCls}">${esc(v.company_or_external)}</span></td>
        <td><strong>${esc(v.vessel_name)}</strong></td>
        <td>${esc(v.vessel_type)}</td>
        <td class="muted">${esc(srcLabel)}</td>
      </tr>`;
    })
    .join("");

  document.getElementById("sheet-mappings-container").innerHTML = `
    <div class="notice notice-ok" style="margin-bottom:12px;">
      <strong>SuperEco Multi-Sheet Auto-Pipeline Active:</strong>
      Crew Details (Date of Recruitment = earliest <strong>Company vessel</strong> Sign on Date) + Travel Documents + Travel Visas + Licenses &amp; Certificates + Sea Service History + Training Courses written directly into <strong>${esc(getSelectedClient()?.sail_template_filename || "SAIL Template")}</strong> with Row 2 dummy examples cleared.
    </div>
    ${
      vesselRowsHtml
        ? `<h4 style="margin:10px 0 6px;">Vessel IMO Resolution (${b.vessel_resolutions.length} vessels detected)</h4>
           <table><thead><tr>
             <th style="width:110px;">IMO</th>
             <th style="width:110px;">Category</th>
             <th>Resolved Vessel Name</th>
             <th>Vessel Type</th>
             <th>Resolution Source</th>
           </tr></thead><tbody>${vesselRowsHtml}</tbody></table>`
        : ""
    }
  `;
}

function updateSuperEcoRuleDest(idx, newDest) {
  const r = state.superecoBatch.rules[idx];
  r.dest_sheet = newDest;
  r.sail_code = null;
  r.sail_name = r.source_type;
  r.confidence = newDest === "Ignore" ? "high" : "keep_original";
  r.reason = `Destination changed to ${newDest} by reviewer`;
  renderSuperEcoReviewStep();
}

function updateSuperEcoRuleMaster(idx, code) {
  const r = state.superecoBatch.rules[idx];
  const mList = r.dest_sheet === "Licenses & Certificates" ? (state.masters.licenses || []) : (state.masters.trainings || []);
  const m = mList.find((x) => x.code === code);
  if (m) {
    r.sail_code = m.code;
    r.sail_name = m.name;
    r.confidence = "high";
    r.reason = "Approved by reviewer";
  } else {
    r.sail_code = null;
    r.sail_name = r.source_type;
    r.confidence = "keep_original";
    r.reason = "Kept original name by reviewer";
  }
  renderSuperEcoReviewStep();
}

function updateSuperEcoRuleName(idx, val) {
  state.superecoBatch.rules[idx].sail_name = val.trim() || state.superecoBatch.rules[idx].source_type;
}

async function analyzeSample(sampleKey, recommendedClientId) {
  try {
    if (recommendedClientId && recommendedClientId !== state.selectedClientId) {
      state.selectedClientId = recommendedClientId;
      document.getElementById("client-select").value = recommendedClientId;
      await loadMasters();
    }
    showBanner("Analyzing sample file and mapping against client SAIL masters...", "info");
    const res = await api(`/api/clients/${state.selectedClientId}/analyze-sample/${sampleKey}`, {
      method: "POST",
    });
    state.fileId = res.file_id;
    state.inspection = res.inspection;
    state.profile = res.profile;
    renderReviewStep();
    goStep(3);
  } catch (err) {
    showBanner(`Analysis failed: ${err.message}`, "warn");
  }
}

async function uploadAndAnalyze() {
  const input = document.getElementById("client-file-input");
  if (!input.files.length) return showBanner("Please choose an .xlsx or .csv file first.", "warn");
  const fd = new FormData();
  fd.append("file", input.files[0]);
  try {
    showBanner("Uploading and analyzing file...", "info");
    const res = await api(`/api/clients/${state.selectedClientId}/analyze`, {
      method: "POST",
      body: fd,
    });
    state.fileId = res.file_id;
    state.inspection = res.inspection;
    state.profile = res.profile;
    renderReviewStep();
    goStep(3);
  } catch (err) {
    showBanner(`Upload analysis failed: ${err.message}`, "warn");
  }
}

function renderReviewStep() {
  const p = state.profile;
  if (!p) return;
  const engineText = p.mapper_engine === "openai" ? `OpenAI (${p.ai_model})` : "Local Fuzzy Engine";
  document.getElementById("review-meta").innerHTML =
    `Client: <strong>${esc(p.client_name)}</strong> &middot; File: <strong>${esc(p.source_filename)}</strong> &middot; Engine: <strong>${esc(engineText)}</strong> &middot; Fingerprint: <strong>${esc(p.header_fingerprint)}</strong>`;
  document.getElementById("reused-banner").classList.toggle("hidden", !p.reused_saved_profile);

  renderValueMappings();
  renderSheetMappings();
}

function renderValueMappings() {
  const container = document.getElementById("value-mappings-container");
  const categories = [
    ["trainings", "Trainings"],
    ["licenses", "Licenses"],
    ["vessels", "Vessels"],
    ["ranks", "Ranks"],
    ["manning_agents", "Manning Agents"],
    ["nationalities", "Nationalities"],
  ];

  let html = "";
  for (const [cat, label] of categories) {
    const entries = state.profile.value_mappings[cat] || [];
    if (!entries.length) continue;
    const isCrossRoutable = cat === "licenses" || cat === "trainings";
    html += `<h4 style="margin:14px 0 6px;">${esc(label)} (${entries.length})</h4>`;
    html += `<table><thead><tr>
      <th>Client Value</th>
      ${isCrossRoutable ? `<th style="width:155px;">Target SAIL Sheet</th>` : ""}
      <th>Mapped SAIL Master (${esc(state.profile.client_name)})</th>
      <th style="width:110px;">Confidence</th>
      <th>Reason</th>
    </tr></thead><tbody>`;
    entries.forEach((entry, idx) => {
      const effCat = isCrossRoutable ? (entry.target_category || cat) : cat;
      const isRerouted = isCrossRoutable && effCat !== cat;
      const masterList = state.masters[effCat] || [];
      const options = [`<option value="">-- Unmapped --</option>`]
        .concat(
          masterList.map(
            (m) =>
              `<option value="${esc(m.code)}" ${entry.sail_code === m.code ? "selected" : ""}>${esc(m.code)} — ${esc(m.name)}</option>`
          )
        )
        .join("");
      const targetCell = isCrossRoutable
        ? `<td>
            <select onchange="updateTargetCategory('${cat}', ${idx}, this.value)" style="min-width:130px;">
              <option value="licenses" ${effCat === "licenses" ? "selected" : ""}>Licenses</option>
              <option value="trainings" ${effCat === "trainings" ? "selected" : ""}>Trainings</option>
            </select>
            ${isRerouted ? `<div style="margin-top:4px;"><span class="badge badge-ai">Routed &rarr; ${effCat === "trainings" ? "Trainings" : "Licenses"}</span></div>` : ""}
          </td>`
        : "";
      html += `<tr ${isRerouted ? `style="background:#f5f3ff;"` : ""}>
        <td><strong>${esc(entry.source_value)}</strong></td>
        ${targetCell}
        <td>
          <select onchange="updateValueMapping('${cat}', ${idx}, this.value)" style="min-width:260px;">
            ${options}
          </select>
        </td>
        <td><span class="badge badge-${esc(entry.confidence)}">${esc(entry.confidence)}</span></td>
        <td class="muted">${esc(entry.reason)}</td>
      </tr>`;
    });
    html += `</tbody></table>`;
  }
  container.innerHTML = html || `<p class="muted">No categorical values detected to map.</p>`;
}

function updateTargetCategory(cat, idx, newTargetCat) {
  const entry = state.profile.value_mappings[cat][idx];
  entry.target_category = newTargetCat;
  entry.sail_code = null;
  entry.sail_name = null;
  entry.confidence = "unmapped";
  entry.reason =
    newTargetCat !== cat
      ? `Routed to ${newTargetCat === "trainings" ? "Trainings" : "Licenses"} by reviewer — pick master`
      : "Switched back to original sheet by reviewer — pick master";
  renderValueMappings();
}

function updateValueMapping(cat, idx, newCode) {
  const entry = state.profile.value_mappings[cat][idx];
  const effCat = (cat === "licenses" || cat === "trainings") ? (entry.target_category || cat) : cat;
  const master = (state.masters[effCat] || []).find((m) => m.code === newCode);
  if (master) {
    entry.sail_code = master.code;
    entry.sail_name = master.name;
    entry.confidence = "high";
    entry.reason =
      effCat !== cat
        ? `Approved by reviewer (routed to ${effCat === "trainings" ? "Trainings" : "Licenses"})`
        : "Approved by human reviewer";
  } else {
    entry.sail_code = null;
    entry.sail_name = null;
    entry.confidence = "unmapped";
    entry.reason = "Marked unmapped by reviewer";
  }
  renderValueMappings();
}

function renderSheetMappings() {
  const container = document.getElementById("sheet-mappings-container");
  const sheets = state.profile.sheets || [];
  const inspByName = {};
  (state.inspection?.sheets || []).forEach((s) => (inspByName[s.sheet_name] = s));

  const transforms = [
    "direct_copy",
    "parse_date_dd_mmm_yyyy",
    "split_surname",
    "split_given_name",
    "combine_space",
    "uppercase_trim",
  ];

  container.innerHTML = sheets
    .map((sh, sIdx) => {
      const headers = inspByName[sh.sheet_name]?.headers || [];
      let wideHtml = "";
      if (sh.wide_columns && sh.wide_columns.length) {
        wideHtml = `<h4 style="margin:12px 0 6px;">Wide Expiry Columns (Will Unpivot into Licenses/Trainings)</h4>
        <table><thead><tr><th>Client Column</th><th>Category</th><th>Target SAIL Master</th><th>Confidence</th></tr></thead><tbody>` +
          sh.wide_columns
            .map((wc, wIdx) => {
              const mList = state.masters[wc.category] || [];
              const opts = [`<option value="">-- Unmapped --</option>`]
                .concat(
                  mList.map(
                    (m) =>
                      `<option value="${esc(m.code)}" ${wc.sail_code === m.code ? "selected" : ""}>${esc(m.code)} — ${esc(m.name)}</option>`
                  )
                )
                .join("");
              return `<tr>
                <td><strong>${esc(wc.source_column)}</strong></td>
                <td>${esc(wc.category)}</td>
                <td><select onchange="updateWideMapping(${sIdx}, ${wIdx}, this.value)">${opts}</select></td>
                <td><span class="badge badge-${esc(wc.confidence)}">${esc(wc.confidence)}</span></td>
              </tr>`;
            })
            .join("") +
          `</tbody></table>`;
      }

      const colRows = (sh.column_mappings || [])
        .map((cm, cIdx) => {
          const srcVal = cm.source_columns?.[0] || "";
          const hdrOpts = [`<option value="">-- Not mapped --</option>`]
            .concat(headers.map((h) => `<option value="${esc(h)}" ${srcVal === h ? "selected" : ""}>${esc(h)}</option>`))
            .join("");
          const trOpts = transforms
            .map((t) => `<option value="${t}" ${cm.transform === t ? "selected" : ""}>${t}</option>`)
            .join("");
          return `<tr>
            <td><strong>${esc(cm.target_field)}</strong></td>
            <td><select onchange="updateColSource(${sIdx}, ${cIdx}, this.value)">${hdrOpts}</select></td>
            <td><select onchange="updateColTransform(${sIdx}, ${cIdx}, this.value)">${trOpts}</select></td>
            <td><span class="badge badge-${esc(cm.confidence)}">${esc(cm.confidence)}</span></td>
          </tr>`;
        })
        .join("");

      return `
        <div style="border:1px solid var(--border);border-radius:8px;padding:14px;margin-bottom:14px;">
          <div class="between" style="margin-bottom:8px;">
            <div>
              <strong>Sheet: ${esc(sh.sheet_name)}</strong>
              <span class="badge badge-info" style="margin-left:8px;">Role: ${esc(sh.role)}</span>
              <span class="badge badge-info" style="margin-left:4px;">Header Row: ${sh.header_row}</span>
              <span class="badge badge-info" style="margin-left:4px;">Layout: ${esc(sh.layout)}</span>
            </div>
          </div>
          ${
            colRows
              ? `<table><thead><tr><th>SAIL Target Field</th><th>Client Source Column</th><th>Transform</th><th>Confidence</th></tr></thead><tbody>${colRows}</tbody></table>`
              : `<p class="muted">Ignored sheet.</p>`
          }
          ${wideHtml}
        </div>`;
    })
    .join("");
}

function updateColSource(sIdx, cIdx, val) {
  const cm = state.profile.sheets[sIdx].column_mappings[cIdx];
  cm.source_columns = val ? [val] : [];
  cm.confidence = val ? "high" : "unmapped";
  renderSheetMappings();
}

function updateColTransform(sIdx, cIdx, val) {
  state.profile.sheets[sIdx].column_mappings[cIdx].transform = val;
}

function updateWideMapping(sIdx, wIdx, code) {
  const wc = state.profile.sheets[sIdx].wide_columns[wIdx];
  const master = (state.masters[wc.category] || []).find((m) => m.code === code);
  if (master) {
    wc.sail_code = master.code;
    wc.sail_name = master.name;
    wc.confidence = "high";
  } else {
    wc.sail_code = null;
    wc.sail_name = null;
    wc.confidence = "unmapped";
  }
  renderSheetMappings();
}

async function saveProfileOnly() {
  if (!state.profile) return;
  try {
    await api(`/api/clients/${state.selectedClientId}/profile`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.profile),
    });
    showBanner("Client mapping profile saved to SQLite for future uploads.", "ok");
  } catch (err) {
    showBanner(err.message, "warn");
  }
}

async function runConversion() {
  if (state.superecoBatch) {
    try {
      showBanner("Converting SuperEco batch into combined 14-sheet SAIL Crew Import Template...", "info");
      const res = await api(`/api/clients/${state.selectedClientId}/supereco/convert-batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batch_id: state.superecoBatch.batch_id,
          rules: state.superecoBatch.rules,
        }),
      });
      state.conversion = res;
      renderExportStep();
      goStep(4);
      showBanner("SuperEco batch conversion complete! All 6 SAIL sheets populated.", "ok");
    } catch (err) {
      showBanner(`SuperEco conversion failed: ${err.message}`, "warn");
    }
    return;
  }
  if (!state.fileId || !state.profile) return showBanner("Please analyze a file first.", "warn");
  try {
    showBanner("Validating rows and generating SAIL Upload Template...", "info");
    const res = await api(`/api/clients/${state.selectedClientId}/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: state.fileId, profile: state.profile }),
    });
    state.conversion = res;
    renderExportStep();
    goStep(4);
    showBanner("Conversion complete! Profile saved and SAIL Excel generated.", "ok");
  } catch (err) {
    showBanner(`Conversion failed: ${err.message}`, "warn");
  }
}

function renderExportStep() {
  const r = state.conversion;
  if (!r) return;
  document.getElementById("export-meta").innerHTML =
    `Job: <strong>${esc(r.job_id)}</strong> &middot; Source: <strong>${esc(r.source_filename)}</strong>`;

  document.getElementById("download-actions").innerHTML = `
    <a href="${esc(r.sail_download_url)}" class="btn btn-success">Download Final SAIL Template (.xlsx)</a>
    <a href="${esc(r.report_download_url)}" class="btn btn-secondary">Download Exception Report (.xlsx)</a>
  `;

  document.getElementById("export-kpis").innerHTML = `
    <div class="kpi kpi-ok"><div class="kpi-val">${r.total_crew}</div><div class="kpi-label">Crew Rows</div></div>
    <div class="kpi kpi-ok"><div class="kpi-val">${r.total_licenses}</div><div class="kpi-label">License Rows</div></div>
    <div class="kpi kpi-ok"><div class="kpi-val">${r.total_trainings}</div><div class="kpi-label">Training Rows</div></div>
    <div class="kpi" style="border-color:#c4b5fd;background:#f5f3ff;"><div class="kpi-val" style="color:#6d28d9;">${r.rerouted_count || 0}</div><div class="kpi-label">Auto-Routed Lic &harr; Trn</div></div>
    <div class="kpi kpi-err"><div class="kpi-val">${r.error_count}</div><div class="kpi-label">Validation Errors</div></div>
    <div class="kpi kpi-warn"><div class="kpi-val">${r.warning_count}</div><div class="kpi-label">Warnings</div></div>
  `;

  const tbody = document.getElementById("issues-table-body");
  if (!r.issues.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="color:var(--ok);font-weight:600;">Zero validation errors or warnings. Ready for SAIL upload!</td></tr>`;
    return;
  }
  tbody.innerHTML = r.issues
    .map(
      (i) => `
      <tr>
        <td><span class="badge ${i.severity === "error" ? "badge-unmapped" : "badge-medium"}">${esc(i.severity.toUpperCase())}</span></td>
        <td>${esc(i.sheet)}</td>
        <td>${i.row_number}</td>
        <td>${esc(i.crew_id)}</td>
        <td>${esc(i.field)}</td>
        <td>${esc(i.message)}</td>
      </tr>`
    )
    .join("");
}

init();
