/**
 * PalanTelex — The Eye of Flight Ops
 * Frontend Application Logic & Reactive State Controller.
 */

// Application State Factory for Clean "New Flight" Initial State
function getBlankFlightState() {
  const savedTare = parseInt(localStorage.getItem("ops_ake_tare")) || 65;
  return {
    id: null,
    flight_number: "",
    flight_date: "",
    day_month_formatted: "",
    aircraft_reg: "",
    aircraft_type: "",
    dep_airport_icao: "LTFJ",
    dep_airport_iata: "SAW",
    arr_airport_icao: "",
    arr_airport_iata: "",
    cabin_version: "",
    crew_cockpit: 2,
    crew_cabin: 0,
    flight_reference: "",

    off_block_time: "",
    airborne_time: "",
    est_arrival_time: "",
    actual_arrival_time: "",
    has_delay: false,
    delay_code_1: "",
    delay_code_2: "",
    delay_time_1: "",
    delay_time_2: "",

    total_pax: 0,
    adult_pax: 0,
    child_pax: 0,
    infant_pax: 0,
    business_pax: 0,
    economy_pax: 0,
    pad_pax: 0,
    pax_zones: {},
    eob_value: "0",

    baggage_pieces: 0,
    baggage_weight: 0,
    crew_baggage_pieces: 0,
    crew_baggage_weight: 0,
    cargo_weight: 0,
    mail_weight: 0,
    eic_weight: 0,
    daa_weight: 0,
    total_compartment_load: 0,

    compartments: { cp1: 0, cp2: 0, cp3: 0, cp4: 0, cp5: 0 },
    ake_tare_weight: savedTare,

    ulds: [],
    inbound_ulds: [],
    cpm_special_instructions: "",
    ucm_special_instructions: "",
    ldm_special_instructions: "",

    message_mvt: "",
    message_ldm: "",
    message_cpm: "",
    message_ucm: "",

    mvt_manual_override: false,
    ldm_manual_override: false,
    cpm_manual_override: false,
    ucm_manual_override: false,

    airline_profile: "DEFAULT"
  };
}

let currentFlight = getBlankFlightState();
let lastParsedResponse = null;

// Initialize on DOM Ready with Clean State (Blank Form)
document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  setupEventListeners();
  initTareWeightControls();
  initCleanFlightState();
  loadUploadedFilesList();
});

// Setup event listeners
function setupEventListeners() {
  // Mini dropzone in Uploaded Files panel
  const miniDropzone = document.getElementById("mini-dropzone");
  if (miniDropzone) {
    miniDropzone.addEventListener("click", () => {
      document.getElementById("file-upload").click();
    });
    miniDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      miniDropzone.classList.add("border-blue-400", "bg-blue-900/30");
    });
    miniDropzone.addEventListener("dragleave", (e) => {
      e.preventDefault();
      miniDropzone.classList.remove("border-blue-400", "bg-blue-900/30");
    });
    miniDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      miniDropzone.classList.remove("border-blue-400", "bg-blue-900/30");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        uploadDocumentBatch(e.dataTransfer.files);
      }
    });
  }

  // Toggle Uploaded Files panel collapse
  const toggleFilesBtn = document.getElementById("btn-toggle-files-panel");
  if (toggleFilesBtn) {
    toggleFilesBtn.addEventListener("click", () => {
      const content = document.getElementById("files-panel-content");
      const icon = document.getElementById("icon-toggle-files");
      if (content.classList.contains("hidden")) {
        content.classList.remove("hidden");
        icon.className = "fa-solid fa-chevron-up";
      } else {
        content.classList.add("hidden");
        icon.className = "fa-solid fa-chevron-down";
      }
    });
  }

  // Clear Uploaded Files history
  const clearFilesBtn = document.getElementById("btn-clear-files-history");
  if (clearFilesBtn) {
    clearFilesBtn.addEventListener("click", clearUploadedFilesHistory);
  }

  // Dismiss Cross-Check Banner button
  const dismissCrossCheckBtn = document.getElementById("btn-dismiss-cross-check");
  if (dismissCrossCheckBtn) {
    dismissCrossCheckBtn.addEventListener("click", () => {
      const banner = document.getElementById("cross-check-banner");
      if (banner) banner.classList.add("hidden");
    });
  }

  // Preview Re-parse button in Modal
  const previewReparseBtn = document.getElementById("btn-preview-reparse");
  if (previewReparseBtn) {
    previewReparseBtn.addEventListener("click", async () => {
      const fileId = previewReparseBtn.dataset.fileId;
      if (fileId) {
        closeModal("modal-doc-preview");
        await reparseUploadedFile(fileId);
      }
    });
  }

  // Sample dropdown
  const sampleBtn = document.getElementById("btn-samples");
  const sampleMenu = document.getElementById("sample-dropdown-menu");
  sampleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sampleMenu.classList.toggle("hidden");
  });
  document.addEventListener("click", () => {
    sampleMenu.classList.add("hidden");
  });

  // Theme toggle
  document.getElementById("btn-theme-toggle").addEventListener("click", toggleTheme);

  // File Upload
  const fileInput = document.getElementById("file-upload");
  fileInput.addEventListener("change", handleFileUpload);

  // Drag and drop overlay
  const overlay = document.getElementById("drag-drop-overlay");
  let dragCounter = 0;

  window.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragCounter++;
    if (overlay) overlay.classList.remove("hidden");
  });

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });

  window.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) {
      dragCounter = 0;
      if (overlay) overlay.classList.add("hidden");
    }
  });

  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragCounter = 0;
    if (overlay) overlay.classList.add("hidden");
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      uploadDocumentBatch(e.dataTransfer.files);
    }
  });

  // Track manual edits to protect operator inputs from being overwritten
  document.querySelectorAll(".ops-input").forEach(input => {
    input.addEventListener("input", (e) => {
      const fieldId = e.target.id.replace("f-", "").replace(/-/g, "_");
      if (!currentFlight.manually_edited_fields) currentFlight.manually_edited_fields = [];
      if (!currentFlight.manually_edited_fields.includes(fieldId)) {
        currentFlight.manually_edited_fields.push(fieldId);
      }
    });
  });

  // Paste Text Modal
  document.getElementById("btn-paste-modal").addEventListener("click", () => {
    openModal("modal-paste");
  });

  // Action Buttons
  document.getElementById("btn-generate-all").addEventListener("click", triggerGenerate);
  document.getElementById("btn-save-flight").addEventListener("click", saveFlight);
  document.getElementById("btn-export-txt").addEventListener("click", exportMessagesTxt);
  document.getElementById("btn-new-flight").addEventListener("click", resetNewFlight);
  document.getElementById("btn-apply-review").addEventListener("click", applyReviewedFields);

  // Dynamic calculation inputs
  ["f-cp1", "f-cp2", "f-cp3", "f-cp4", "f-cp5"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateCompartmentTotalDisplay);
  });

  document.getElementById("f-cp5").addEventListener("input", (e) => {
    const cp5Val = parseInt(e.target.value) || 0;
    if (currentFlight && currentFlight.ulds) {
      currentFlight.ulds.forEach((u, idx) => {
        if (u.uld_type === 'BULK' || (u.position && u.position.startsWith('5'))) {
          u.weight = cp5Val;
          const inputEl = document.getElementById(`uld-wt-${idx}`);
          if (inputEl) inputEl.value = cp5Val;
        }
      });
    }
  });

  ["f-bag-pcs", "f-bag-wt"].forEach(id => {
    document.getElementById(id).addEventListener("input", updateAverageBagDisplay);
  });

  // Delay toggle checkbox
  document.getElementById("f-has-delay").addEventListener("change", (e) => {
    document.getElementById("delay-fields-row").style.display = e.target.checked ? "grid" : "none";
  });

  // Textarea manual edits listener
  ["msg-mvt", "msg-ldm", "msg-cpm", "msg-ucm"].forEach(id => {
    const el = document.getElementById(id);
    el.addEventListener("input", () => {
      const type = id.replace("msg-", "");
      currentFlight[`${type}_manual_override`] = true;
      currentFlight[`message_${type}`] = el.value;
      const pill = document.getElementById(`${type}-status-pill`);
      if (pill) {
        pill.innerText = "Edited";
        pill.className = "text-2xs px-1.5 py-0.5 rounded badge-warn font-semibold";
      }
    });
  });

  // Keyboard Shortcuts
  window.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      triggerGenerate();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      saveFlight();
    }
  });

  // Live payload sync & re-validation when components change
  ["f-cargo-wt", "f-mail-wt", "f-eic-wt"].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.addEventListener("input", () => {
        if (currentFlight.flight_number) {
          triggerGenerate();
        }
      });
    }
  });
}

// Initialize Tare Weight controls in Section F and Settings tab
function initTareWeightControls() {
  const savedTare = parseInt(localStorage.getItem("ops_ake_tare")) || 65;
  currentFlight.ake_tare_weight = savedTare;

  const fTareInput = document.getElementById("f-ake-tare-weight");
  if (fTareInput) {
    fTareInput.value = savedTare;
    fTareInput.addEventListener("input", (e) => onTareWeightChanged(e.target.value));
  }

  const settingTareInput = document.getElementById("setting-ake-tare");
  if (settingTareInput) {
    settingTareInput.value = savedTare;
    settingTareInput.addEventListener("input", (e) => onTareWeightChanged(e.target.value));
  }

  const tareDisplay = document.getElementById("ake-tare-display");
  if (tareDisplay) tareDisplay.innerText = savedTare;
}

// Live handler when operator changes Tare Weight (Dara)
function onTareWeightChanged(newVal) {
  const tare = parseInt(newVal) || 65;
  currentFlight.ake_tare_weight = tare;
  localStorage.setItem("ops_ake_tare", tare.toString());

  const tareDisplay = document.getElementById("ake-tare-display");
  if (tareDisplay) tareDisplay.innerText = tare;

  const fTareInput = document.getElementById("f-ake-tare-weight");
  if (fTareInput && parseInt(fTareInput.value) !== tare) fTareInput.value = tare;

  const settingTare = document.getElementById("setting-ake-tare");
  if (settingTare && parseInt(settingTare.value) !== tare) settingTare.value = tare;

  // Recalculate weights for existing AKE ULDs with baggage pieces
  const avg = computeAvgBagWeight();
  if (currentFlight.ulds && currentFlight.ulds.length > 0) {
    currentFlight.ulds.forEach((u, idx) => {
      if (u.baggage_pieces && u.baggage_pieces > 0 && u.uld_type === "AKE" && avg > 0) {
        u.weight = Math.round((avg * u.baggage_pieces) + tare);
        const inputEl = document.getElementById(`uld-wt-${idx}`);
        if (inputEl) inputEl.value = u.weight;
      }
    });
  }

  // Refresh messages if flight is active
  if (currentFlight.flight_number || (currentFlight.ulds && currentFlight.ulds.length > 0)) {
    triggerGenerate();
  }
}

// Initialize or Reset to a completely clean blank "New Flight" state
function initCleanFlightState() {
  currentFlight = getBlankFlightState();
  populateFormFromState();

  // Clear message textareas
  document.getElementById("msg-mvt").value = "";
  document.getElementById("msg-ldm").value = "";
  document.getElementById("msg-cpm").value = "";
  document.getElementById("msg-ucm").value = "";

  // Reset status badges to Draft
  ["mvt", "ldm", "cpm", "ucm"].forEach(type => {
    const pill = document.getElementById(`${type}-status-pill`);
    if (pill) {
      pill.innerText = "Draft";
      pill.className = "text-2xs px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono";
    }
  });

  renderCleanValidationUI();
  renderCrossCheckBanner([]);
}

// Render clean validation placeholder
function renderCleanValidationUI() {
  const cntErr = document.getElementById("cnt-errors");
  const cntWarn = document.getElementById("cnt-warnings");
  if (cntErr) cntErr.innerText = "0";
  if (cntWarn) cntWarn.innerText = "0";

  const errPill = document.getElementById("pill-errors");
  const warnPill = document.getElementById("pill-warnings");
  const okPill = document.getElementById("pill-ok");
  if (errPill) errPill.className = "text-2xs px-2 py-0.5 rounded badge-muted font-semibold";
  if (warnPill) warnPill.className = "text-2xs px-2 py-0.5 rounded badge-muted font-semibold";
  if (okPill) {
    okPill.innerText = "New Flight (Clean)";
    okPill.className = "text-2xs px-2 py-0.5 rounded badge-muted font-semibold";
  }

  const container = document.getElementById("validation-list");
  if (container) {
    container.innerHTML = `
      <div class="text-slate-400 text-xs text-center py-8">
        <i class="fa-solid fa-file-circle-check text-3xl text-slate-600 mb-2"></i>
        <div class="font-medium text-slate-300">Clean Flight Form Ready</div>
        <div class="text-2xs text-slate-500 mt-1">Upload operational documents, select a sample flight, or fill in fields manually.</div>
      </div>
    `;
  }
}

// Populate form controls from currentFlight state
function populateFormFromState() {
  const f = currentFlight;
  const isBlank = !f.flight_number && !f.aircraft_reg && (!f.total_pax || f.total_pax === 0);

  document.getElementById("f-flight-number").value = f.flight_number || "";
  document.getElementById("f-day-month").value = f.day_month_formatted || f.flight_date || "";
  document.getElementById("f-aircraft-reg").value = f.aircraft_reg || "";
  document.getElementById("f-aircraft-type").value = f.aircraft_type || "";
  document.getElementById("f-dep-icao").value = f.dep_airport_icao || "LTFJ";
  document.getElementById("f-dep-iata").value = f.dep_airport_iata || "SAW";
  document.getElementById("f-arr-icao").value = f.arr_airport_icao || "";
  document.getElementById("f-arr-iata").value = f.arr_airport_iata || "";
  document.getElementById("f-cabin-version").value = f.cabin_version || "";
  document.getElementById("f-crew-cockpit").value = isBlank ? "" : (f.crew_cockpit ?? 2);
  document.getElementById("f-crew-cabin").value = isBlank ? "" : (f.crew_cabin ?? 0);

  document.getElementById("f-off-block").value = f.off_block_time || "";
  document.getElementById("f-airborne").value = f.airborne_time || "";
  document.getElementById("f-est-arrival").value = f.est_arrival_time || "";
  document.getElementById("f-eob-val").value = f.eob_value || "0";

  document.getElementById("f-has-delay").checked = !!f.has_delay;
  document.getElementById("delay-fields-row").style.display = f.has_delay ? "grid" : "none";
  document.getElementById("f-delay-code-1").value = f.delay_code_1 || "";
  document.getElementById("f-delay-code-2").value = f.delay_code_2 || "";
  document.getElementById("f-delay-time-1").value = f.delay_time_1 || "";
  document.getElementById("f-delay-time-2").value = f.delay_time_2 || "";

  document.getElementById("f-total-pax").value = isBlank ? "" : (f.total_pax ?? 0);
  document.getElementById("f-adult-pax").value = isBlank ? "" : (f.adult_pax ?? 0);
  document.getElementById("f-child-pax").value = isBlank ? "" : (f.child_pax ?? 0);
  document.getElementById("f-infant-pax").value = isBlank ? "" : (f.infant_pax ?? 0);
  document.getElementById("f-bus-pax").value = isBlank ? "" : (f.business_pax ?? 0);
  document.getElementById("f-econ-pax").value = isBlank ? "" : (f.economy_pax ?? 0);

  const c = f.compartments || {};
  document.getElementById("f-cp1").value = isBlank ? "" : (c.cp1 ?? 0);
  document.getElementById("f-cp2").value = isBlank ? "" : (c.cp2 ?? 0);
  document.getElementById("f-cp3").value = isBlank ? "" : (c.cp3 ?? 0);
  document.getElementById("f-cp4").value = isBlank ? "" : (c.cp4 ?? 0);
  document.getElementById("f-cp5").value = isBlank ? "" : (c.cp5 ?? 0);

  // Sync bulk ULDs to Compartment 5 loadsheet weight
  if (f.ulds && c.cp5 !== undefined) {
    f.ulds.forEach(u => {
      if (u.uld_type === 'BULK' || (u.position && u.position.startsWith('5'))) {
        u.weight = c.cp5;
      }
    });
  }

  document.getElementById("f-bag-pcs").value = isBlank ? "" : (f.baggage_pieces ?? 0);
  document.getElementById("f-bag-wt").value = isBlank ? "" : (f.baggage_weight ?? 0);
  document.getElementById("f-crew-bag-pcs").value = isBlank ? "" : (f.crew_baggage_pieces ?? 0);
  document.getElementById("f-crew-bag-wt").value = isBlank ? "" : (f.crew_baggage_weight ?? 0);
  document.getElementById("f-cargo-wt").value = isBlank ? "" : (f.cargo_weight ?? 0);
  document.getElementById("f-mail-wt").value = isBlank ? "" : (f.mail_weight ?? 0);
  document.getElementById("f-eic-wt").value = isBlank ? "" : (f.eic_weight ?? 0);

  document.getElementById("active-flight-badge").innerText = isBlank ? "NEW / FLIGHT" : `${f.flight_number || 'FLT'} / ${f.day_month_formatted || f.flight_date || 'DATE'}`;

  const tare = f.ake_tare_weight || parseInt(localStorage.getItem("ops_ake_tare")) || 65;
  const tareDisplay = document.getElementById("ake-tare-display");
  if (tareDisplay) tareDisplay.innerText = tare;
  const fTareInput = document.getElementById("f-ake-tare-weight");
  if (fTareInput && parseInt(fTareInput.value) !== tare) fTareInput.value = tare;

  updateCompartmentTotalDisplay();
  updateAverageBagDisplay();
  renderUldTable();
}

// Read inputs into currentFlight object
function syncInputsToState() {
  const f = currentFlight;
  f.flight_number = document.getElementById("f-flight-number").value.trim().toUpperCase();
  f.day_month_formatted = document.getElementById("f-day-month").value.trim().toUpperCase();
  f.aircraft_reg = document.getElementById("f-aircraft-reg").value.trim().toUpperCase();
  f.aircraft_type = document.getElementById("f-aircraft-type").value.trim().toUpperCase();
  f.dep_airport_icao = document.getElementById("f-dep-icao").value.trim().toUpperCase();
  f.dep_airport_iata = document.getElementById("f-dep-iata").value.trim().toUpperCase();
  f.arr_airport_icao = document.getElementById("f-arr-icao").value.trim().toUpperCase();
  f.arr_airport_iata = document.getElementById("f-arr-iata").value.trim().toUpperCase();
  f.cabin_version = document.getElementById("f-cabin-version").value.trim().toUpperCase();
  f.crew_cockpit = parseInt(document.getElementById("f-crew-cockpit").value) || 0;
  f.crew_cabin = parseInt(document.getElementById("f-crew-cabin").value) || 0;

  f.off_block_time = document.getElementById("f-off-block").value.trim();
  f.airborne_time = document.getElementById("f-airborne").value.trim();
  f.est_arrival_time = document.getElementById("f-est-arrival").value.trim();
  f.eob_value = document.getElementById("f-eob-val").value.trim();

  f.has_delay = document.getElementById("f-has-delay").checked;
  f.delay_code_1 = document.getElementById("f-delay-code-1").value.trim();
  f.delay_code_2 = document.getElementById("f-delay-code-2").value.trim();
  f.delay_time_1 = document.getElementById("f-delay-time-1").value.trim();
  f.delay_time_2 = document.getElementById("f-delay-time-2").value.trim();

  f.total_pax = parseInt(document.getElementById("f-total-pax").value) || 0;
  f.adult_pax = parseInt(document.getElementById("f-adult-pax").value) || 0;
  f.child_pax = parseInt(document.getElementById("f-child-pax").value) || 0;
  f.infant_pax = parseInt(document.getElementById("f-infant-pax").value) || 0;
  f.business_pax = parseInt(document.getElementById("f-bus-pax").value) || 0;
  f.economy_pax = parseInt(document.getElementById("f-econ-pax").value) || 0;

  f.compartments = {
    cp1: parseInt(document.getElementById("f-cp1").value) || 0,
    cp2: parseInt(document.getElementById("f-cp2").value) || 0,
    cp3: parseInt(document.getElementById("f-cp3").value) || 0,
    cp4: parseInt(document.getElementById("f-cp4").value) || 0,
    cp5: parseInt(document.getElementById("f-cp5").value) || 0
  };
  f.total_compartment_load = f.compartments.cp1 + f.compartments.cp2 + f.compartments.cp3 + f.compartments.cp4 + f.compartments.cp5;

  f.baggage_pieces = parseInt(document.getElementById("f-bag-pcs").value) || 0;
  f.baggage_weight = parseInt(document.getElementById("f-bag-wt").value) || 0;
  f.crew_baggage_pieces = parseInt(document.getElementById("f-crew-bag-pcs").value) || 0;
  f.crew_baggage_weight = parseInt(document.getElementById("f-crew-bag-wt").value) || 0;
  f.cargo_weight = parseInt(document.getElementById("f-cargo-wt").value) || 0;
  f.mail_weight = parseInt(document.getElementById("f-mail-wt").value) || 0;
  f.eic_weight = parseInt(document.getElementById("f-eic-wt").value) || 0;

  document.getElementById("active-flight-badge").innerText = `${f.flight_number || 'FLT'} / ${f.day_month_formatted || 'DATE'}`;
}

// Trigger message generation via backend
async function triggerGenerate() {
  syncInputsToState();
  try {
    const res = await fetch("/api/generate-messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(currentFlight)
    });
    if (!res.ok) throw new Error("Message generation error");
    const data = await res.json();

    // Populate message boxes
    document.getElementById("msg-mvt").value = data.messages.mvt;
    document.getElementById("msg-ldm").value = data.messages.ldm;
    document.getElementById("msg-cpm").value = data.messages.cpm;
    document.getElementById("msg-ucm").value = data.messages.ucm;

    // Reset status pills
    ["mvt", "ldm", "cpm", "ucm"].forEach(type => {
      const pill = document.getElementById(`${type}-status-pill`);
      if (pill) {
        pill.innerText = "Generated";
        pill.className = "text-2xs px-1.5 py-0.5 rounded badge-ok font-semibold";
      }
    });

    // Update validation feedback
    renderValidationUI(data.validation);

    // Update AKE calculation info
    if (data.ake_calculation_info && data.ake_calculation_info.avg_baggage_weight > 0) {
      document.getElementById("avg-bag-badge").innerText = `Avg: ${data.ake_calculation_info.avg_baggage_weight} kg/pc`;
    }

  } catch (err) {
    showToast("Error generating messages: " + err.message, "error");
  }
}

// Render validation UI
function renderValidationUI(val) {
  const errPill = document.getElementById("pill-errors");
  const warnPill = document.getElementById("pill-warnings");
  const okPill = document.getElementById("pill-ok");

  document.getElementById("cnt-errors").innerText = val.error_count;
  document.getElementById("cnt-warnings").innerText = val.warning_count;

  if (val.error_count > 0) {
    errPill.classList.remove("hidden");
    okPill.classList.add("hidden");
  } else {
    errPill.classList.add("hidden");
  }

  if (val.warning_count > 0) {
    warnPill.classList.remove("hidden");
    okPill.classList.add("hidden");
  } else {
    warnPill.classList.add("hidden");
  }

  if (val.error_count === 0 && val.warning_count === 0) {
    okPill.classList.remove("hidden");
  }

  // Render detail list in Validation Tab
  const listContainer = document.getElementById("validation-list");
  listContainer.innerHTML = "";

  if (val.items.length === 0) {
    listContainer.innerHTML = `<div class="p-3 rounded bg-emerald-950/40 border border-emerald-800 text-xs text-emerald-300 flex items-center gap-2"><i class="fa-solid fa-check-circle"></i> All checks passed. No discrepancies or missing fields detected.</div>`;
    return;
  }

  val.items.forEach(it => {
    let badgeClass = "badge-info";
    let icon = "fa-circle-info";
    if (it.level === "ERROR") {
      badgeClass = "badge-err";
      icon = "fa-circle-xmark";
    } else if (it.level === "WARNING") {
      badgeClass = "badge-warn";
      icon = "fa-triangle-exclamation";
    }

    const row = document.createElement("div");
    row.className = `p-2.5 rounded border flex items-start gap-2.5 text-xs ${badgeClass}`;
    row.innerHTML = `
      <i class="fa-solid ${icon} mt-0.5"></i>
      <div class="flex-1">
        <div class="flex items-center justify-between">
          <span class="font-bold uppercase text-2xs tracking-wider">${it.category} • ${it.level}</span>
          <span class="text-2xs font-mono opacity-70">${it.rule_id}</span>
        </div>
        <div class="mt-0.5 text-xs">${it.message}</div>
      </div>
    `;
    listContainer.appendChild(row);
  });
}

// ULD Table Rendering & Calculation
function renderUldTable() {
  const tbody = document.getElementById("uld-table-body");
  tbody.innerHTML = "";

  currentFlight.ulds.forEach((u, idx) => {
    // Operational Rule: Bulk Compartment 5 defaults to 'BY' content code
    if ((u.uld_type === 'BULK' || (u.position && u.position.startsWith('5'))) && !u.content_code) {
      u.content_code = 'BY';
    }
    const tr = document.createElement("tr");
    tr.className = "hover:bg-slate-800/50 transition";

    tr.innerHTML = `
      <td class="py-1 px-2 font-bold text-sky-400">
        <input type="text" value="${u.position}" onchange="updateUldField(${idx}, 'position', this.value)" class="ops-input w-12 px-1 py-0.5 text-center text-xs">
      </td>
      <td class="py-1 px-2">
        <select onchange="updateUldField(${idx}, 'uld_type', this.value)" class="ops-input text-2xs px-1 py-0.5">
          <option value="AKE" ${u.uld_type === 'AKE' ? 'selected' : ''}>AKE</option>
          <option value="PLA" ${u.uld_type === 'PLA' ? 'selected' : ''}>PLA</option>
          <option value="BULK" ${u.uld_type === 'BULK' ? 'selected' : ''}>BULK</option>
        </select>
      </td>
      <td class="py-1 px-2">
        <input type="text" value="${u.uld_number || ''}" onchange="updateUldField(${idx}, 'uld_number', this.value)" placeholder="${(u.uld_type === 'BULK' || (u.position && u.position.startsWith('5'))) ? '' : 'ULD No'}" class="ops-input w-24 px-1 py-0.5 text-xs">
      </td>
      <td class="py-1 px-2">
        <input type="text" value="${u.destination || ''}" onchange="updateUldField(${idx}, 'destination', this.value)" placeholder="KUL" class="ops-input w-12 px-1 py-0.5 uppercase text-xs">
      </td>
      <td class="py-1 px-2">
        <input type="number" value="${u.baggage_pieces ?? ''}" oninput="calcAkePieceWeight(${idx}, this.value)" placeholder="Pcs" class="ops-input w-14 px-1 py-0.5 text-amber-300 text-xs">
      </td>
      <td class="py-1 px-2">
        <input type="number" id="uld-wt-${idx}" value="${u.weight ?? 0}" onchange="updateUldField(${idx}, 'weight', parseInt(this.value)||0)" class="ops-input w-16 px-1 py-0.5 font-bold text-emerald-400 text-xs">
      </td>
      <td class="py-1 px-2">
        <select onchange="updateUldField(${idx}, 'content_code', this.value)" class="ops-input text-2xs px-1 py-0.5">
          <option value="" ${!u.content_code ? 'selected' : ''}>- (None)</option>
          <option value="BY" ${u.content_code === 'BY' ? 'selected' : ''}>BY (Y Bag)</option>
          <option value="BT" ${u.content_code === 'BT' ? 'selected' : ''}>BT (Transfer)</option>
          <option value="BS" ${u.content_code === 'BS' ? 'selected' : ''}>BS (Special)</option>
          <option value="B" ${u.content_code === 'B' ? 'selected' : ''}>B (Bag)</option>
          <option value="C" ${u.content_code === 'C' ? 'selected' : ''}>C (Cargo)</option>
          <option value="E" ${u.content_code === 'E' ? 'selected' : ''}>E (Equip)</option>
          <option value="N" ${u.content_code === 'N' ? 'selected' : ''}>N (Nil/Empty)</option>
          <option value="X" ${u.content_code === 'X' ? 'selected' : ''}>X (Blocked)</option>
        </select>
      </td>
      <td class="py-1 px-2">
        <input type="text" value="${u.remarks || ''}" onchange="updateUldField(${idx}, 'remarks', this.value)" placeholder="FAK" class="ops-input w-16 px-1 py-0.5 text-2xs">
      </td>
      <td class="py-1 px-1 text-center">
        <button onclick="removeUldRow(${idx})" class="text-slate-500 hover:text-red-400 px-1"><i class="fa-solid fa-trash-can"></i></button>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

function updateUldField(idx, field, val) {
  if (currentFlight.ulds[idx]) {
    currentFlight.ulds[idx][field] = val;
    if (field === 'content_code') {
      currentFlight.ulds[idx].is_nil = (val === 'N');
      currentFlight.ulds[idx].is_blocked = (val === 'X');
    }
  }
}

// Calculate AKE weight according to rule: avg * pcs + 65kg
function calcAkePieceWeight(idx, pcsVal) {
  const pcs = parseInt(pcsVal);
  if (isNaN(pcs) || pcs <= 0) {
    currentFlight.ulds[idx].baggage_pieces = null;
    return;
  }
  currentFlight.ulds[idx].baggage_pieces = pcs;

  const u = currentFlight.ulds[idx];
  // Bulk (Compartment 5 / Pos 52): Never calculate AKE piece weight!
  // Directly take Loadsheet Compartment 5 weight!
  if (u.uld_type === 'BULK' || (u.position && u.position.startsWith('5'))) {
    const cp5Input = document.getElementById("f-cp5");
    const cp5Val = cp5Input && cp5Input.value !== "" ? (parseInt(cp5Input.value) || 0) : (currentFlight.compartments?.cp5 ?? 0);
    u.weight = cp5Val;
    const inputEl = document.getElementById(`uld-wt-${idx}`);
    if (inputEl) inputEl.value = cp5Val;
    return;
  }

  const avg = computeAvgBagWeight();
  const tare = currentFlight.ake_tare_weight || 65;
  if (avg > 0) {
    const calcWt = Math.round((avg * pcs) + tare);
    currentFlight.ulds[idx].weight = calcWt;
    const inputEl = document.getElementById(`uld-wt-${idx}`);
    if (inputEl) inputEl.value = calcWt;
  }
}

function computeAvgBagWeight() {
  const pcs = parseInt(document.getElementById("f-bag-pcs").value) || currentFlight.baggage_pieces || 0;
  const wt = parseInt(document.getElementById("f-bag-wt").value) || currentFlight.baggage_weight || 0;
  if (pcs > 0 && wt > 0) {
    return wt / pcs;
  }
  return 0.0;
}

function updateAverageBagDisplay() {
  const avg = computeAvgBagWeight();
  const badge = document.getElementById("avg-bag-badge");
  if (avg > 0) {
    badge.innerText = `Avg: ${avg.toFixed(2)} kg/pc`;
    badge.className = "px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-2xs font-mono text-emerald-300";
  } else {
    badge.innerText = "Avg: -- kg/pc";
  }
}

function updateCompartmentTotalDisplay() {
  const c1 = parseInt(document.getElementById("f-cp1").value) || 0;
  const c2 = parseInt(document.getElementById("f-cp2").value) || 0;
  const c3 = parseInt(document.getElementById("f-cp3").value) || 0;
  const c4 = parseInt(document.getElementById("f-cp4").value) || 0;
  const c5 = parseInt(document.getElementById("f-cp5").value) || 0;
  const tot = c1 + c2 + c3 + c4 + c5;
  document.getElementById("comp-sum-display").innerText = tot;
}

function addUldRow() {
  currentFlight.ulds.push({
    position: "POS",
    uld_type: "AKE",
    uld_number: "",
    destination: currentFlight.arr_airport_iata || "KUL",
    weight: 0,
    content_code: "BY",
    remarks: "",
    baggage_pieces: null,
    is_nil: false,
    is_blocked: false
  });
  renderUldTable();
}

function removeUldRow(idx) {
  currentFlight.ulds.splice(idx, 1);
  renderUldTable();
}

// Copy single message to clipboard with linebreaks preserved
async function copyMessage(elementId, msgName) {
  const el = document.getElementById(elementId);
  if (!el || !el.value) {
    showToast(`${msgName} message is empty!`, "warning");
    return;
  }
  try {
    await navigator.clipboard.writeText(el.value);
    showToast(`${msgName} copied to clipboard! (Line breaks preserved)`, "success");
  } catch (err) {
    // Fallback copy
    el.select();
    document.execCommand("copy");
    showToast(`${msgName} copied to clipboard!`, "success");
  }
}

// File Upload Handler (Supports Multi-File Drag & Drop or Selector)
async function handleFileUpload(e) {
  const files = e.target.files;
  if (!files || files.length === 0) return;
  await uploadDocumentBatch(files);
  e.target.value = "";
}

// Upload & Process Document Batch
async function uploadDocumentBatch(fileList) {
  const files = Array.from(fileList);
  if (files.length === 0) return;

  const formData = new FormData();
  files.forEach(f => formData.append("files", f));
  syncInputsToState();
  formData.append("existing_flight_json", JSON.stringify(currentFlight));

  const filenames = files.map(f => f.name).join(", ");
  showToast(`Uploading & analyzing ${files.length} document(s)...`, "info");

  try {
    const res = await fetch("/api/upload-documents", {
      method: "POST",
      body: formData
    });
    if (!res.ok) throw new Error(`Server returned ${res.status}`);
    const data = await res.json();
    openMultiDocReviewModal(data);
    loadUploadedFilesList();
  } catch (err) {
    showToast("Document processing error: " + err.message, "error");
  }
}

// Direct Pasted Text Analysis
async function submitPastedText() {
  const text = document.getElementById("paste-text-input").value;
  if (!text.trim()) {
    showToast("Please enter text!", "warning");
    return;
  }
  closeModal("modal-paste");
  showToast("Analyzing text...", "info");

  try {
    const res = await fetch("/api/parse-text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw_text: text, source_name: "Pasted Text" })
    });
    const data = await res.json();
    openReviewModal(data);
    loadUploadedFilesList();
  } catch (err) {
    showToast("Text analysis error: " + err.message, "error");
  }
}

// Load preloaded sample (single or multi-doc flight bundle)
async function loadSample(sampleId) {
  document.getElementById("sample-dropdown-menu").classList.add("hidden");
  showToast("Loading operational flight document(s)...", "info");

  try {
    const res = await fetch(`/api/samples/load/${sampleId}`, { method: "POST" });
    if (!res.ok) throw new Error("Could not load sample");
    const data = await res.json();
    if (data.merged_flight) {
      openMultiDocReviewModal(data);
    } else {
      openReviewModal(data);
    }
    loadUploadedFilesList();
  } catch (err) {
    showToast(err.message, "error");
  }
}

// Multi-Document Ingestion Review Modal
function openMultiDocReviewModal(mergeResp) {
  lastParsedResponse = mergeResp;
  const docs = mergeResp.documents || [];
  const flt = mergeResp.merged_flight || {};
  const checklist = mergeResp.verification_checklist || [];
  renderCrossCheckBanner(mergeResp.cross_check_items || (flt && flt.cross_checks) || []);

  // Update header badges
  const docBadge = document.getElementById("review-doc-count-badge");
  if (docBadge) docBadge.innerText = `${docs.length} Doc${docs.length > 1 ? 's' : ''}`;

  const fnLabel = document.getElementById("review-filename-label");
  if (fnLabel) {
    fnLabel.innerText = docs.map(d => `${d.filename} [${d.doc_type}]`).join(" • ");
  }

  // Render Document Chips Strip
  const chipsContainer = document.getElementById("review-docs-chips");
  if (chipsContainer) {
    chipsContainer.innerHTML = "";
    docs.forEach(d => {
      const chip = document.createElement("span");
      let typeBg = "bg-blue-900/80 text-blue-200 border-blue-700";
      let icon = "fa-file-lines";
      if (d.doc_type === "LOADSHEET") { typeBg = "bg-sky-900/80 text-sky-200 border-sky-700"; icon = "fa-file-pdf"; }
      else if (d.doc_type === "LOADING_PLAN") { typeBg = "bg-purple-900/80 text-purple-200 border-purple-700"; icon = "fa-boxes-stacked"; }
      else if (d.doc_type === "TRIP_INFO") { typeBg = "bg-emerald-900/80 text-emerald-200 border-emerald-700"; icon = "fa-plane-departure"; }

      chip.className = `px-2 py-0.5 rounded font-mono font-semibold text-2xs border flex items-center gap-1.5 ${typeBg}`;
      chip.innerHTML = `<i class="fa-solid ${icon}"></i><span>${d.filename}</span> <span class="opacity-75">(${d.extracted_fields_count} fields)</span>`;
      chipsContainer.appendChild(chip);
    });
  }

  // Cross-flight mismatch alert
  const mismatchAlert = document.getElementById("review-mismatch-alert");
  if (mismatchAlert) {
    if (mergeResp.cross_flight_mismatch) {
      mismatchAlert.classList.remove("hidden");
      document.getElementById("review-mismatch-msg").innerText = mergeResp.mismatch_details || "Warning: Uploaded documents belong to different flights.";
    } else {
      mismatchAlert.classList.add("hidden");
    }
  }

  // FOCUSED VERIFICATION CHECKLIST
  const checklistBadge = document.getElementById("review-checklist-badge");
  if (checklistBadge) {
    checklistBadge.innerText = `${checklist.length} item${checklist.length !== 1 ? 's' : ''}`;
    checklistBadge.className = checklist.length > 0 ? "text-2xs px-2 py-0.5 rounded font-mono font-bold bg-amber-900/80 text-amber-300 border border-amber-700" : "text-2xs px-2 py-0.5 rounded font-mono font-bold bg-emerald-900/80 text-emerald-300 border border-emerald-700";
  }

  const checklistItems = document.getElementById("review-checklist-items");
  if (checklistItems) {
    checklistItems.innerHTML = "";
    if (checklist.length === 0) {
      checklistItems.innerHTML = `
        <div class="p-3 bg-emerald-950/40 border border-emerald-800/80 rounded-md text-emerald-300 text-xs flex items-center gap-2">
          <i class="fa-solid fa-circle-check text-emerald-400 text-base"></i>
          <span>All operational parameters extracted with high confidence ($\ge 90\%$) and zero conflicts. Flight ready for 1-click generation!</span>
        </div>
      `;
    } else {
      checklist.forEach((item, idx) => {
        const row = document.createElement("div");
        row.className = "p-2.5 rounded bg-slate-900/90 border border-amber-700/60 text-xs space-y-1.5";
        
        let headerColor = "text-amber-400";
        let icon = "fa-triangle-exclamation";
        if (item.reason === "CONFLICT") { headerColor = "text-red-400"; icon = "fa-code-compare"; }
        else if (item.reason === "AMBIGUOUS_OCR") { headerColor = "text-yellow-400"; icon = "fa-magnifying-glass"; }

        let candButtons = "";
        if (item.candidates && item.candidates.length > 1) {
          candButtons = `<div class="flex items-center gap-2 mt-1">
            <span class="text-2xs text-slate-400">Select candidate:</span>
            ${item.candidates.map(c => `
              <button onclick="selectCandidateField('${item.field_name}', '${c}')" class="px-2 py-1 rounded bg-slate-800 hover:bg-sky-600 text-sky-200 border border-slate-700 text-2xs font-mono font-bold transition">
                ${c}
              </button>
            `).join("")}
          </div>`;
        }

        row.innerHTML = `
          <div class="flex items-center justify-between">
            <span class="font-bold ${headerColor} flex items-center gap-1.5">
              <i class="fa-solid ${icon}"></i>
              <span>${item.field_label}</span>
            </span>
            <span class="text-2xs px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">${item.reason}</span>
          </div>
          <div class="text-slate-300 text-2xs">${item.message}</div>
          ${candButtons}
        `;
        checklistItems.appendChild(row);
      });
    }
  }

  // RENDER FULL LINEAGE TABLE
  const tbody = document.getElementById("review-fields-tbody");
  tbody.innerHTML = "";

  // Combine fields from all documents
  let allFields = {};
  docs.forEach(d => {
    Object.assign(allFields, d.fields || {});
  });

  const keys = Object.keys(allFields);
  if (keys.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="p-4 text-center text-slate-400">No tabular fields found. Enter flight data directly in form.</td></tr>`;
  } else {
    keys.forEach(k => {
      const f = allFields[k];
      const pct = Math.round((f.confidence || 1.0) * 100);
      let pctColor = "text-emerald-400";
      if (pct < 80) pctColor = "text-amber-400";
      if (pct < 60) pctColor = "text-red-400";

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td class="py-1.5 px-3 font-semibold text-slate-300">${f.label || f.label_en || k}</td>
        <td class="py-1.5 px-3 font-bold text-sky-400">
          <input type="text" id="rev-val-${k}" value="${f.value}" class="ops-input px-2 py-0.5 rounded text-xs w-full font-mono">
        </td>
        <td class="py-1.5 px-3 text-slate-300 text-2xs truncate max-w-xs">
          <span class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 font-mono text-2xs">${f.doc_type || 'DOC'}: ${f.source_file || 'File'}</span>
        </td>
        <td class="py-1.5 px-3 text-slate-400 text-2xs font-mono">${f.location_hint || 'Text Layer'}</td>
        <td class="py-1.5 px-3 text-right font-bold font-mono ${pctColor}">${pct}%</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // Raw text preview
  const rawTextPre = document.getElementById("review-raw-text");
  if (rawTextPre) {
    rawTextPre.innerText = docs.map(d => `=== [${d.doc_type}] ${d.filename} ===\n(Extracted via ${d.method})\n\n`).join("\n");
  }

  openModal("modal-review");
}

// Single-document review modal fallback
function openReviewModal(parseResp) {
  openMultiDocReviewModal({
    success: parseResp.success,
    documents: [
      {
        filename: parseResp.filename,
        doc_type: "LOADSHEET",
        success: parseResp.success,
        method: parseResp.method,
        extracted_fields_count: Object.keys(parseResp.fields || {}).length,
        fields: parseResp.fields || {}
      }
    ],
    merged_flight: parseResp.suggested_flight,
    verification_checklist: [],
    conflicts: [],
    cross_flight_mismatch: false
  });
}

// Candidate Selector helper
function selectCandidateField(fieldName, chosenValue) {
  if (lastParsedResponse && lastParsedResponse.merged_flight) {
    lastParsedResponse.merged_flight[fieldName] = chosenValue;
  }
  const input = document.getElementById(`rev-val-${fieldName}`);
  if (input) input.value = chosenValue;
  showToast(`Selected "${chosenValue}" for ${fieldName}`, "info");
}

// Apply reviewed fields into master flight state and trigger generation
function applyReviewedFields() {
  if (!lastParsedResponse) {
    closeModal("modal-review");
    return;
  }

  const targetFlight = lastParsedResponse.merged_flight || lastParsedResponse.suggested_flight;
  if (targetFlight) {
    currentFlight = Object.assign({}, currentFlight, targetFlight);
  }

  populateFormFromState();

  const crossItems = lastParsedResponse.cross_check_items || (currentFlight.cross_checks || []);
  renderCrossCheckBanner(crossItems);

  closeModal("modal-review");
  showToast("Operational documents merged & messages generated!", "success");
  triggerGenerate();
}

// HTML string sanitizer helper
function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Render Cross-Document Reconciliation Banner
function renderCrossCheckBanner(crossCheckItems) {
  const banner = document.getElementById("cross-check-banner");
  const list = document.getElementById("cross-check-items-list");
  const summaryBadge = document.getElementById("cross-check-summary-badge");
  const mainIcon = document.getElementById("cross-check-main-icon");
  const iconBadge = document.getElementById("cross-check-icon-badge");

  const modalSection = document.getElementById("modal-cross-check-section");
  const modalList = document.getElementById("modal-cross-check-items");
  const modalBadge = document.getElementById("modal-cross-check-badge");

  if (!crossCheckItems || crossCheckItems.length === 0) {
    if (banner) {
      banner.classList.add("hidden");
      if (list) list.innerHTML = "";
    }
    if (modalSection) {
      modalSection.classList.add("hidden");
      if (modalList) modalList.innerHTML = "";
    }
    return;
  }

  const mismatches = crossCheckItems.filter(c => c.status === "MISMATCH");
  const matches = crossCheckItems.filter(c => c.status === "MATCH");

  if (banner && list) {
    banner.classList.remove("hidden");
    list.innerHTML = "";

    if (mismatches.length > 0) {
      banner.className = "rounded-lg p-3 border shadow-md transition-all bg-amber-950/40 border-amber-600/70 text-amber-200";
      if (iconBadge) iconBadge.className = "w-6 h-6 rounded-full flex items-center justify-center text-xs bg-amber-600/30 text-amber-300 border border-amber-500/40";
      if (mainIcon) mainIcon.className = "fa-solid fa-triangle-exclamation";
      if (summaryBadge) {
        summaryBadge.className = "px-2 py-0.5 rounded text-2xs font-bold font-mono bg-amber-900/80 text-amber-300 border border-amber-600";
        summaryBadge.innerText = `${mismatches.length} Discrepanc${mismatches.length > 1 ? 'ies' : 'y'} • ${matches.length} Verified`;
      }
    } else {
      banner.className = "rounded-lg p-3 border shadow-md transition-all bg-emerald-950/40 border-emerald-600/70 text-emerald-200";
      if (iconBadge) iconBadge.className = "w-6 h-6 rounded-full flex items-center justify-center text-xs bg-emerald-600/30 text-emerald-300 border border-emerald-500/40";
      if (mainIcon) mainIcon.className = "fa-solid fa-circle-check";
      if (summaryBadge) {
        summaryBadge.className = "px-2 py-0.5 rounded text-2xs font-bold font-mono bg-emerald-900/80 text-emerald-300 border border-emerald-600";
        summaryBadge.innerText = "0 Discrepancies • All Verified (Safe to Proceed)";
      }
    }
  }

  if (modalSection && modalList) {
    modalSection.classList.remove("hidden");
    modalList.innerHTML = "";
    if (modalBadge) {
      modalBadge.innerText = mismatches.length > 0 
        ? `${mismatches.length} Discrepanc${mismatches.length > 1 ? 'ies' : 'y'}` 
        : "0 Discrepancies • All Verified (Safe to Proceed)";
      modalBadge.className = mismatches.length > 0
        ? "px-2 py-0.5 rounded text-2xs font-bold font-mono bg-amber-900/80 text-amber-300 border border-amber-700"
        : "px-2 py-0.5 rounded text-2xs font-bold font-mono bg-emerald-900/80 text-emerald-300 border border-emerald-700";
    }
  }

  crossCheckItems.forEach(item => {
    const isMismatch = item.status === "MISMATCH";
    const itemCard = document.createElement("div");
    itemCard.className = `p-2 rounded border text-xs flex items-start justify-between gap-2 ${
      isMismatch ? "bg-amber-900/25 border-amber-700/50 text-amber-100" : "bg-emerald-900/20 border-emerald-700/40 text-emerald-100"
    }`;

    itemCard.innerHTML = `
      <div class="flex items-start gap-2 flex-1">
        <i class="fa-solid ${isMismatch ? 'fa-triangle-exclamation text-amber-400' : 'fa-circle-check text-emerald-400'} mt-0.5 shrink-0"></i>
        <div class="space-y-0.5">
          <div class="flex items-center gap-2">
            <span class="font-bold text-slate-100">${escapeHtml(item.title)}</span>
            <span class="px-1.5 py-0.2 rounded text-2xs font-mono font-semibold ${
              isMismatch ? 'bg-amber-800/80 text-amber-200' : 'bg-emerald-800/80 text-emerald-200'
            }">${isMismatch ? escapeHtml(item.status) : 'VERIFIED'}</span>
          </div>
          <p class="text-2xs text-slate-300">${escapeHtml(item.message)}</p>
          ${item.doc1_name ? `
            <div class="text-3xs text-slate-400 font-mono mt-1 flex flex-wrap gap-2">
              <span class="bg-slate-800/80 px-1.5 py-0.5 rounded border border-slate-700"><b>${escapeHtml(item.doc1_name)}:</b> ${escapeHtml(item.doc1_val || 'N/A')}</span>
              <span class="bg-slate-800/80 px-1.5 py-0.5 rounded border border-slate-700"><b>${escapeHtml(item.doc2_name)}:</b> ${escapeHtml(item.doc2_val || 'N/A')}</span>
              ${isMismatch && item.difference ? `<span class="bg-red-950/80 text-red-300 px-1.5 py-0.5 rounded border border-red-700/60 font-bold">Diff: ${escapeHtml(item.difference)}</span>` : ''}
            </div>
          ` : ''}
        </div>
      </div>
    `;

    if (list) list.appendChild(itemCard);
    if (modalList) modalList.appendChild(itemCard.cloneNode(true));
  });
}

// Save Flight to SQLite
async function saveFlight() {
  syncInputsToState();
  try {
    const res = await fetch("/api/flights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(currentFlight)
    });
    const data = await res.json();
    if (data.success) {
      currentFlight.id = data.flight_id;
      showToast(`Flight successfully saved! (ID: ${data.flight_id})`, "success");
    }
  } catch (err) {
    showToast("Save error: " + err.message, "error");
  }
}

// Load flight history list
async function loadHistoryList() {
  const container = document.getElementById("history-table-container");
  container.innerHTML = `<div class="text-xs text-slate-400 p-2">Loading...</div>`;

  try {
    const res = await fetch("/api/flights");
    const list = await res.json();

    if (list.length === 0) {
      container.innerHTML = `<div class="text-xs text-slate-400 p-4 text-center">No saved flight records yet.</div>`;
      return;
    }

    container.innerHTML = "";
    list.forEach(flt => {
      const card = document.createElement("div");
      card.className = "p-3 rounded-lg bg-slate-800/80 border border-slate-700 flex items-center justify-between hover:border-sky-500 transition cursor-pointer";
      card.onclick = () => loadSavedFlight(flt.id);

      card.innerHTML = `
        <div>
          <div class="flex items-center gap-2">
            <span class="font-bold text-sky-400 font-mono text-sm">${flt.flight_number}</span>
            <span class="text-2xs px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 font-mono">${flt.flight_date}</span>
            <span class="text-2xs px-1.5 py-0.5 rounded bg-slate-900 text-emerald-300 font-mono">${flt.aircraft_reg}</span>
          </div>
          <div class="text-2xs text-slate-400 mt-1">Route: ${flt.route || '---'} • Updated: ${new Date(flt.updated_at).toLocaleTimeString()}</div>
        </div>
        <div class="flex items-center space-x-2">
          <button onclick="event.stopPropagation(); deleteSavedFlight('${flt.id}')" class="text-slate-500 hover:text-red-400 px-2 py-1"><i class="fa-solid fa-trash-can"></i></button>
          <i class="fa-solid fa-chevron-right text-slate-500 text-xs"></i>
        </div>
      `;
      container.appendChild(card);
    });
  } catch (err) {
    container.innerHTML = `<div class="text-xs text-red-400 p-2">Error: ${err.message}</div>`;
  }
}

// Load a specific flight from SQLite
async function loadSavedFlight(id) {
  try {
    const res = await fetch(`/api/flights/${id}`);
    if (!res.ok) throw new Error("Could not load flight");
    currentFlight = await res.json();
    populateFormFromState();
    triggerGenerate();
    switchTab("tab-mvt-ldm");
    showToast(`Flight ${currentFlight.flight_number} loaded!`, "success");
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function deleteSavedFlight(id) {
  if (!confirm("Are you sure you want to delete this flight record?")) return;
  try {
    const res = await fetch(`/api/flights/${id}`, { method: "DELETE" });
    if (res.ok) {
      showToast("Flight deleted", "info");
      loadHistoryList();
    }
  } catch (err) {
    showToast(err.message, "error");
  }
}

// Export all messages as .txt
async function exportMessagesTxt() {
  syncInputsToState();
  try {
    const res = await fetch("/api/export-messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(currentFlight)
    });
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `MESSAGES_${currentFlight.flight_number || 'OPS'}_${currentFlight.flight_date || 'DATE'}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast("All messages exported to .txt file!", "success");
  } catch (err) {
    showToast("Export error: " + err.message, "error");
  }
}

// Reset form for fresh flight (Clean State)
function resetNewFlight() {
  if (currentFlight.flight_number && !confirm("Are you sure you want to reset the form and create a new flight?")) {
    return;
  }
  initCleanFlightState();
  showToast("New flight form ready.", "info");
}

// Tab Switching
function switchTab(tabId) {
  document.querySelectorAll(".tab-pane").forEach(el => el.classList.add("hidden"));
  document.querySelectorAll(".tab-btn").forEach(el => el.classList.remove("active"));

  const targetPane = document.getElementById(tabId);
  if (targetPane) targetPane.classList.remove("hidden");

  // Activate button
  const btns = document.querySelectorAll(".tab-btn");
  btns.forEach(btn => {
    if (btn.getAttribute("onclick").includes(tabId)) {
      btn.classList.add("active");
    }
  });

  if (tabId === "tab-history") loadHistoryList();
}

// Modal utilities
function openModal(modalId) {
  const m = document.getElementById(modalId);
  if (m) m.classList.remove("hidden");
}
function closeModal(modalId) {
  const m = document.getElementById(modalId);
  if (m) m.classList.add("hidden");
}

// Toast notification
function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");

  let bg = "bg-slate-800 text-white border border-slate-700";
  let icon = "fa-circle-info text-sky-400";
  if (type === "success") {
    bg = "bg-emerald-900/90 text-white border border-emerald-600";
    icon = "fa-circle-check text-emerald-300";
  } else if (type === "warning") {
    bg = "bg-amber-900/90 text-white border border-amber-600";
    icon = "fa-triangle-exclamation text-amber-300";
  } else if (type === "error") {
    bg = "bg-red-900/90 text-white border border-red-600";
    icon = "fa-circle-xmark text-red-300";
  }

  toast.className = `toast ${bg} flex items-center gap-2`;
  toast.innerHTML = `<i class="fa-solid ${icon}"></i><span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.3s";
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}

// Theme handling
function initTheme() {
  const saved = localStorage.getItem("ops_theme") || "dark";
  document.documentElement.setAttribute("data-theme", saved);
  updateThemeIcon(saved);
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("ops_theme", next);
  updateThemeIcon(next);
}

function updateThemeIcon(theme) {
  const icon = document.getElementById("theme-icon");
  if (theme === "dark") {
    icon.className = "fa-solid fa-moon text-sky-400";
  } else {
    icon.className = "fa-solid fa-sun text-amber-500";
  }
}

// Settings Form
async function saveSettingsForm() {
  const tare = parseInt(document.getElementById("setting-ake-tare").value) || 65;
  const prof = document.getElementById("setting-airline-profile").value;
  const key = document.getElementById("setting-ai-key").value;

  onTareWeightChanged(tare);
  currentFlight.airline_profile = prof;

  try {
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ake_tare_weight: tare, airline_profile: prof, ai_api_key: key })
    });
    showToast("Settings saved!", "success");
    if (currentFlight.flight_number) triggerGenerate();
  } catch (err) {
    showToast("Error saving settings", "error");
  }
}

// --- Uploaded Documents History Manager ---

async function loadUploadedFilesList() {
  try {
    const res = await fetch("/api/uploaded-files");
    if (!res.ok) return;
    const files = await res.json();
    renderUploadedFilesList(files);
  } catch (err) {
    console.error("Failed to load uploaded files list:", err);
  }
}

function renderUploadedFilesList(files) {
  const container = document.getElementById("uploaded-files-list");
  const countBadge = document.getElementById("uploaded-files-count");
  if (!container) return;

  if (countBadge) {
    countBadge.innerText = `${files.length} doc${files.length !== 1 ? 's' : ''}`;
  }

  if (!files || files.length === 0) {
    container.innerHTML = `
      <div id="uploaded-files-empty" class="text-center py-2 text-slate-500 text-2xs">
        No documents uploaded yet. Upload documents or pick a sample to view history.
      </div>
    `;
    return;
  }

  container.innerHTML = "";
  files.forEach(f => {
    const card = document.createElement("div");
    card.className = "p-2 rounded bg-slate-900/90 border border-slate-700/60 hover:border-slate-600 transition flex items-center justify-between text-xs gap-2 group";

    let badgeBg = "bg-blue-900/60 text-blue-300 border-blue-700/50";
    let icon = "fa-file-lines text-sky-400";
    if (f.doc_type === "LOADSHEET") {
      badgeBg = "bg-sky-900/60 text-sky-300 border-sky-700/50";
      icon = "fa-file-pdf text-red-400";
    } else if (f.doc_type === "LOADING_PLAN") {
      badgeBg = "bg-purple-900/60 text-purple-300 border-purple-700/50";
      icon = "fa-boxes-stacked text-purple-400";
    } else if (f.doc_type === "TRIP_INFO") {
      badgeBg = "bg-emerald-900/60 text-emerald-300 border-emerald-700/50";
      icon = "fa-plane-departure text-emerald-400";
    }

    let timeStr = "";
    if (f.uploaded_at) {
      try {
        const d = new Date(f.uploaded_at);
        timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } catch (e) {
        timeStr = f.uploaded_at.substring(11, 16);
      }
    }

    card.innerHTML = `
      <div class="flex items-center gap-2 min-w-0 flex-1">
        <i class="fa-solid ${icon} text-sm shrink-0"></i>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-medium text-slate-200 truncate text-xs" title="${f.filename}">${f.filename}</span>
            <span class="px-1.5 py-0.2 rounded font-mono font-semibold text-3xs border ${badgeBg}">${f.doc_type}</span>
          </div>
          <div class="flex items-center gap-2 text-3xs text-slate-400 font-mono mt-0.5">
            <span><i class="fa-solid fa-plane text-sky-500 mr-0.5"></i>${f.flight_number} ${f.flight_date !== '---' ? '/' + f.flight_date : ''}</span>
            ${timeStr ? `<span><i class="fa-regular fa-clock text-slate-500 mr-0.5"></i>${timeStr}</span>` : ''}
            <span class="text-slate-500">${f.extracted_count || 0} fields</span>
          </div>
        </div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button onclick="previewUploadedFile('${f.id}')" class="px-1.5 py-1 rounded bg-slate-800 hover:bg-sky-600 text-slate-300 hover:text-white border border-slate-700 transition" title="Preview Extracted Text">
          <i class="fa-solid fa-eye text-2xs"></i>
        </button>
        <button onclick="reparseUploadedFile('${f.id}')" class="px-1.5 py-1 rounded bg-slate-800 hover:bg-emerald-600 text-slate-300 hover:text-white border border-slate-700 transition" title="Re-Parse & Apply to Flight">
          <i class="fa-solid fa-rotate text-2xs"></i>
        </button>
        <button onclick="deleteUploadedFile('${f.id}')" class="px-1.5 py-1 rounded bg-slate-800 hover:bg-red-600 text-slate-400 hover:text-white border border-slate-700 transition" title="Delete from History">
          <i class="fa-solid fa-trash-can text-2xs"></i>
        </button>
      </div>
    `;
    container.appendChild(card);
  });
}

async function previewUploadedFile(fileId) {
  showToast("Loading document details...", "info");
  try {
    const res = await fetch(`/api/uploaded-files/${fileId}`);
    if (!res.ok) throw new Error("Document not found");
    const doc = await res.json();

    document.getElementById("preview-doc-title").innerText = doc.filename;
    document.getElementById("preview-doc-type-badge").innerText = doc.doc_type;
    document.getElementById("preview-flight-val").innerText = doc.flight_number || "---";
    document.getElementById("preview-date-val").innerText = doc.flight_date || "---";
    document.getElementById("preview-time-val").innerText = doc.uploaded_at ? doc.uploaded_at.replace("T", " ").substring(0, 19) : "---";
    document.getElementById("preview-size-val").innerText = doc.file_size ? `${Math.round(doc.file_size / 1024)} KB` : "---";

    document.getElementById("preview-doc-text").innerText = doc.raw_text || "(No raw text captured for this document)";

    const reparseBtn = document.getElementById("btn-preview-reparse");
    if (reparseBtn) reparseBtn.dataset.fileId = doc.id;

    openModal("modal-doc-preview");
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function reparseUploadedFile(fileId) {
  showToast("Re-parsing document & merging into flight...", "info");
  try {
    syncInputsToState();
    const res = await fetch(`/api/reparse-file/${fileId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ existing_flight: currentFlight })
    });
    if (!res.ok) throw new Error("Failed to re-parse document");
    const data = await res.json();
    openMultiDocReviewModal(data);
    loadUploadedFilesList();
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function deleteUploadedFile(fileId) {
  try {
    const res = await fetch(`/api/uploaded-files/${fileId}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Failed to delete record");
    showToast("Document removed from history", "info");
    loadUploadedFilesList();
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function clearUploadedFilesHistory() {
  if (!confirm("Are you sure you want to clear all document history?")) return;
  try {
    await fetch("/api/uploaded-files", { method: "DELETE" });
    showToast("Document history cleared", "info");
    loadUploadedFilesList();
  } catch (err) {
    showToast(err.message, "error");
  }
}

