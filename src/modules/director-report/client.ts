import {
  DEFAULT_DIRECTOR_LETTERHEAD,
  defaultRoleForCommittee,
  emptyDirectorReport,
  hasSignature,
  type DirectorCommittee,
  type DirectorReport,
  type SignatureData,
  type SignatureMode,
} from "./model";
import { ordinalDate } from "../ordinal-date";
import { bindGoogleDriveSave } from "../google-drive";
import { clearDirectorDraft, loadDirectorDraft, saveDirectorDraft } from "./storage";

const A4_WIDTH_PX = 793.7;
const A4_HEIGHT_PX = 1122.5;

const form = document.querySelector<HTMLFormElement>("#director-form");
const byId = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing element: ${id}`);
  return el as T;
};

if (form) {
  const directorForm = form;
  const shell = document.querySelector<HTMLElement>(".director-shell");
  const preview = byId<HTMLElement>("director-preview");
  const sheetWrap = byId<HTMLElement>("director-sheet-wrap");
  let draft: DirectorReport = emptyDirectorReport();
  let saveTimer: number | undefined;
  let customRoleEdited = false;

  function field<T extends HTMLInputElement | HTMLSelectElement>(name: string): T {
    const el = directorForm.elements.namedItem(name);
    if (!(el instanceof HTMLElement)) throw new Error(`Missing field: ${name}`);
    return el as T;
  }

  function setStatus(text: string, state = ""): void {
    const status = byId("director-status");
    const dot = document.createElement("span");
    status.replaceChildren(dot, document.createTextNode(text));
    status.classList.toggle("is-saving", state === "saving");
    status.classList.toggle("is-error", state === "error");
  }

  function scheduleSave(): void {
    window.clearTimeout(saveTimer);
    setStatus("Saving…", "saving");
    saveTimer = window.setTimeout(() => {
      try {
        saveDirectorDraft(draft);
        setStatus("Saved locally");
      } catch {
        setStatus("Save failed", "error");
      }
    }, 300);
  }

  function activeLetterhead(): string {
    return draft.customLetterhead || DEFAULT_DIRECTOR_LETTERHEAD;
  }

  function updateLetterheadUI(): void {
    const thumb = byId<HTMLImageElement>("director-lh-thumb");
    const nameEl = byId("director-lh-name");
    const reset = byId("director-lh-reset");
    const isCustom = Boolean(draft.customLetterhead);
    thumb.src = activeLetterhead();
    nameEl.textContent = isCustom
      ? (nameEl.dataset.customLabel || "Custom letterhead")
      : "Interact Club of Devbhumi (default)";
    reset.hidden = !isCustom;
  }

  function formatItrName(name: string): string {
    const trimmed = name.trim();
    if (!trimmed) return "";
    return /^itr\.?\s+/i.test(trimmed) ? trimmed : `Itr. ${trimmed}`;
  }

  function applyScale(): void {
    const stage = sheetWrap.parentElement;
    if (!stage) return;
    const style = window.getComputedStyle(stage);
    const pad = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const available = Math.max(260, stage.clientWidth - pad);
    const scale = Math.min(1, available / A4_WIDTH_PX);
    sheetWrap.style.setProperty("--sheet-scale", scale.toFixed(4));
    sheetWrap.style.width = `${Math.round(A4_WIDTH_PX * scale)}px`;
    sheetWrap.style.height = `${Math.round(A4_HEIGHT_PX * scale)}px`;
  }

  function drawProjectRows(): void {
    const container = byId<HTMLDivElement>("project-rows");
    container.replaceChildren();
    draft.rows.forEach((rowData, index) => {
      const card = document.createElement("div");
      card.className = "d-project-row";

      const head = document.createElement("div");
      head.className = "d-project-row-head";
      const label = document.createElement("span");
      label.textContent = `Project #${index + 1}`;
      const actions = document.createElement("div");
      actions.className = "d-row-actions";

      const up = document.createElement("button");
      up.type = "button";
      up.className = "d-row-btn";
      up.textContent = "↑";
      up.title = "Move up";
      up.setAttribute("aria-label", `Move project ${index + 1} up`);
      up.disabled = index === 0;
      up.addEventListener("click", () => {
        if (index === 0) return;
        const [moved] = draft.rows.splice(index, 1);
        draft.rows.splice(index - 1, 0, moved);
        drawProjectRows();
        renderPreview();
        scheduleSave();
      });

      const down = document.createElement("button");
      down.type = "button";
      down.className = "d-row-btn";
      down.textContent = "↓";
      down.title = "Move down";
      down.setAttribute("aria-label", `Move project ${index + 1} down`);
      down.disabled = index === draft.rows.length - 1;
      down.addEventListener("click", () => {
        if (index >= draft.rows.length - 1) return;
        const [moved] = draft.rows.splice(index, 1);
        draft.rows.splice(index + 1, 0, moved);
        drawProjectRows();
        renderPreview();
        scheduleSave();
      });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "d-row-btn d-row-remove";
      remove.textContent = "×";
      remove.title = "Remove row";
      remove.setAttribute("aria-label", `Remove project ${index + 1}`);
      remove.disabled = draft.rows.length <= 1;
      remove.addEventListener("click", () => {
        draft.rows.splice(index, 1);
        drawProjectRows();
        renderPreview();
        scheduleSave();
      });

      actions.append(up, down, remove);
      head.append(label, actions);

      const fields = document.createElement("div");
      fields.className = "d-project-fields";

      const nameInput = document.createElement("input");
      nameInput.type = "text";
      nameInput.maxLength = 180;
      nameInput.placeholder = "Name of Project";
      nameInput.value = rowData.name;
      nameInput.className = "d-span-2";
      nameInput.addEventListener("input", () => {
        rowData.name = nameInput.value;
        renderPreview();
        scheduleSave();
      });

      const dateInput = document.createElement("input");
      dateInput.type = "date";
      dateInput.ariaLabel = `Project ${index + 1} date`;
      dateInput.value = rowData.date;
      dateInput.addEventListener("input", () => {
        rowData.date = dateInput.value;
        renderPreview();
        scheduleSave();
      });

      const chairInput = document.createElement("input");
      chairInput.type = "text";
      chairInput.maxLength = 120;
      chairInput.placeholder = "Chair of the Event";
      chairInput.value = rowData.chair;
      chairInput.addEventListener("input", () => {
        rowData.chair = chairInput.value;
        renderPreview();
        scheduleSave();
      });

      fields.append(nameInput, dateInput, chairInput);
      card.append(head, fields);
      container.append(card);
    });
  }

  function readForm(): void {
    const newCommittee = field<HTMLSelectElement>("committee").value as DirectorCommittee;
    if (newCommittee !== draft.committee) {
      draft.committee = newCommittee;
      if (!customRoleEdited) {
        draft.directorRole = defaultRoleForCommittee(newCommittee);
        field<HTMLInputElement>("directorRole").value = draft.directorRole;
      }
    }
    draft.clubName = field<HTMLInputElement>("clubName").value.trim();
    draft.sponsorClub = field<HTMLInputElement>("sponsorClub").value.trim();
    draft.reportTitle = field<HTMLInputElement>("reportTitle").value.trim();
    draft.directorName = field<HTMLInputElement>("directorName").value.trim();
    draft.directorRole = field<HTMLInputElement>("directorRole").value.trim();
    draft.presidentName = field<HTMLInputElement>("presidentName").value.trim();
    draft.presidentRole = field<HTMLInputElement>("presidentRole").value.trim();
  }

  function renderSignatureVisual(sig: SignatureData, roleLabel: string): HTMLElement {
    const slot = document.createElement("div");
    slot.className = "dr-sig-visual";
    if (sig.mode === "typed" && sig.typedText.trim()) {
      const typed = document.createElement("span");
      typed.className = "dr-sig-typed";
      typed.textContent = sig.typedText.trim();
      slot.append(typed);
    } else if (sig.imageDataUrl) {
      const img = document.createElement("img");
      img.src = sig.imageDataUrl;
      img.alt = `${roleLabel} signature`;
      img.draggable = false;
      slot.append(img);
    } else {
      const pending = document.createElement("span");
      pending.className = "dr-sig-missing";
      pending.textContent = "(Signature required)";
      slot.append(pending);
    }
    return slot;
  }

  function updateFinalizeBadge(): void {
    const hasRows = draft.rows.some((r) => r.name.trim());
    const ready = hasRows
      && Boolean(draft.directorName.trim())
      && Boolean(draft.presidentName.trim())
      && hasSignature(draft.directorSignature)
      && hasSignature(draft.presidentSignature);
    const badge = byId("director-finalize-badge");
    badge.textContent = ready ? "Ready to export" : "Draft · Signatures needed";
    badge.classList.toggle("is-ready", ready);
  }

  function renderPreview(): void {
    updateLetterheadUI();
    preview.replaceChildren();

    const lh = document.createElement("img");
    lh.className = "dr-letterhead-image";
    lh.src = activeLetterhead();
    lh.alt = "";
    lh.draggable = false;
    lh.setAttribute("aria-hidden", "true");
    preview.append(lh);

    const body = document.createElement("div");
    body.className = "dr-body";

    const header = document.createElement("header");
    header.className = "dr-header";
    const clubDisplay = draft.clubName || "Devbhumi";

    const clubLine = document.createElement("h2");
    clubLine.className = "dr-club";
    clubLine.textContent = `Interact Club of ${clubDisplay}`;

    const sponsorLine = document.createElement("p");
    sponsorLine.className = "dr-sponsor";
    sponsorLine.textContent = `Sponsored by Rotary Club of ${draft.sponsorClub || "Birtamode Mid-Town"}`;

    header.append(clubLine, sponsorLine);
    body.append(header);

    const committeeLine = document.createElement("p");
    committeeLine.className = "dr-committee";
    committeeLine.textContent = `Committee: ${draft.committee}`;
    body.append(committeeLine);

    // 3-column table: Name of Project | Date | Chair of the Event
    const table = document.createElement("table");
    table.className = "dr-table";
    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    ["Name of Project", "Date", "Chair of the Event"].forEach((col) => {
      const th = document.createElement("th");
      th.textContent = col;
      hr.append(th);
    });
    thead.append(hr);

    const tbody = document.createElement("tbody");
    const visibleRows = draft.rows.length ? draft.rows : [{ name: "", date: "", chair: "" }];
    visibleRows.forEach((rowData) => {
      const tr = document.createElement("tr");
      const tdName = document.createElement("td");
      tdName.textContent = rowData.name || "—";
      const tdDate = document.createElement("td");
      if (rowData.date) tdDate.append(ordinalDate(rowData.date, { month: "short" }));
      else tdDate.textContent = "—";
      const tdChair = document.createElement("td");
      tdChair.textContent = rowData.chair || "—";
      tr.append(tdName, tdDate, tdChair);
      tbody.append(tr);
    });
    table.append(thead, tbody);
    body.append(table);

    // Two-column sign-off: Submitted by / Approved by
    const signOff = document.createElement("section");
    signOff.className = "dr-signatures";

    const dirCol = document.createElement("div");
    dirCol.className = "dr-sig-col";
    const dirHead = document.createElement("p");
    dirHead.className = "dr-sig-heading";
    dirHead.textContent = "Submitted by:";
    const dirLine = document.createElement("div");
    dirLine.className = "dr-sig-line";
    const dirName = document.createElement("p");
    dirName.className = "dr-sig-text";
    dirName.textContent = `${draft.directorName ? formatItrName(draft.directorName) : "Itr. Name"},`;
    const dirRole = document.createElement("p");
    dirRole.className = "dr-sig-text";
    dirRole.textContent = `${draft.directorRole || defaultRoleForCommittee(draft.committee)},`;
    const dirClub = document.createElement("p");
    dirClub.className = "dr-sig-text";
    dirClub.textContent = `Interact Club of ${clubDisplay}`;
    dirCol.append(dirHead, renderSignatureVisual(draft.directorSignature, "Director"), dirLine, dirName, dirRole, dirClub);

    const presCol = document.createElement("div");
    presCol.className = "dr-sig-col";
    const presHead = document.createElement("p");
    presHead.className = "dr-sig-heading";
    presHead.textContent = "Approved by:";
    const presLine = document.createElement("div");
    presLine.className = "dr-sig-line";
    const presName = document.createElement("p");
    presName.className = "dr-sig-text";
    presName.textContent = `${draft.presidentName ? formatItrName(draft.presidentName) : "Itr. Name"},`;
    const presRole = document.createElement("p");
    presRole.className = "dr-sig-text";
    presRole.textContent = `${draft.presidentRole || "President"},`;
    const presClub = document.createElement("p");
    presClub.className = "dr-sig-text";
    presClub.textContent = `Interact Club of ${clubDisplay}`;
    presCol.append(presHead, renderSignatureVisual(draft.presidentSignature, "President"), presLine, presName, presRole, presClub);

    signOff.append(dirCol, presCol);
    body.append(signOff);

    preview.append(body);
    updateFinalizeBadge();
    applyScale();
  }

  function setError(key: string, msg: string): void {
    const el = document.querySelector<HTMLElement>(`[data-error="${key}"]`);
    if (el) el.textContent = msg;
  }

  function validate(): boolean {
    let valid = true;
    const missing: string[] = [];
    const hasRows = draft.rows.some((r) => r.name.trim());
    const checks: Array<[string, boolean, string]> = [
      ["clubName", Boolean(draft.clubName), "Club name is required."],
      ["rows", hasRows, "Add at least one project row."],
      ["directorName", Boolean(draft.directorName), "Submitted by name is required."],
      ["presidentName", Boolean(draft.presidentName), "Approved by name is required."],
      ["directorSignature", hasSignature(draft.directorSignature), "Director signature is required."],
      ["presidentSignature", hasSignature(draft.presidentSignature), "President signature is required."],
    ];
    for (const [key, ok, msg] of checks) {
      setError(key, ok ? "" : msg);
      if (!ok) {
        valid = false;
        missing.push(msg);
      }
    }
    const banner = byId("director-validation-banner");
    if (!valid) {
      banner.hidden = false;
      banner.textContent = missing.join(" ");
    } else {
      banner.hidden = true;
      banner.textContent = "";
    }
    return valid;
  }

  function setSignatureMode(role: "director" | "president", mode: SignatureMode): void {
    const sig = role === "director" ? draft.directorSignature : draft.presidentSignature;
    sig.mode = mode;
    document.querySelectorAll<HTMLButtonElement>(`.d-sig-tab[data-role="${role}"]`).forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    });
    (["draw", "upload", "typed"] as const).forEach((m) => {
      const panel = document.querySelector<HTMLElement>(`[data-sig-panel="${role}-${m}"]`);
      if (panel) panel.hidden = m !== mode;
    });
    renderPreview();
    scheduleSave();
  }

  function setupCanvas(role: "director" | "president"): void {
    const canvas = byId<HTMLCanvasElement>(`d-sig-canvas-${role}`);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";

    let drawing = false;
    const getPos = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * canvas.width,
        y: ((e.clientY - rect.top) / rect.height) * canvas.height,
      };
    };

    canvas.addEventListener("pointerdown", (e) => {
      drawing = true;
      canvas.setPointerCapture(e.pointerId);
      const pos = getPos(e);
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const pos = getPos(e);
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
    });
    const finish = () => {
      if (!drawing) return;
      drawing = false;
      const sig = role === "director" ? draft.directorSignature : draft.presidentSignature;
      sig.mode = "draw";
      sig.imageDataUrl = canvas.toDataURL("image/png");
      renderPreview();
      scheduleSave();
    };
    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", finish);

    document.querySelector<HTMLButtonElement>(`[data-clear-sig="${role}"]`)?.addEventListener("click", () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const sig = role === "director" ? draft.directorSignature : draft.presidentSignature;
      sig.imageDataUrl = "";
      renderPreview();
      scheduleSave();
    });
  }

  function setupSignatureUpload(role: "director" | "president"): void {
    const input = byId<HTMLInputElement>(`d-sig-upload-${role}`);
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file || !file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          const sig = role === "director" ? draft.directorSignature : draft.presidentSignature;
          sig.mode = "upload";
          sig.imageDataUrl = reader.result;
          renderPreview();
          scheduleSave();
        }
      };
      reader.readAsDataURL(file);
      input.value = "";
    });
  }

  function setupSignatureTyped(role: "director" | "president"): void {
    const input = byId<HTMLInputElement>(`d-sig-typed-${role}`);
    input.addEventListener("input", () => {
      const sig = role === "director" ? draft.directorSignature : draft.presidentSignature;
      sig.mode = "typed";
      sig.typedText = input.value;
      renderPreview();
      scheduleSave();
    });
  }

  function setMobileTab(tab: "edit" | "sign" | "preview" | "export"): void {
    if (shell) shell.dataset.mobileView = tab;
    document.querySelectorAll<HTMLButtonElement>(".d-tab").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (tab === "preview") window.requestAnimationFrame(applyScale);
  }

  document.querySelectorAll<HTMLButtonElement>(".d-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab as "edit" | "sign" | "preview" | "export";
      if (tab) setMobileTab(tab);
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".d-sig-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const role = btn.dataset.role as "director" | "president";
      const mode = btn.dataset.mode as SignatureMode;
      if (role && mode) setSignatureMode(role, mode);
    });
  });

  field<HTMLInputElement>("directorRole").addEventListener("input", () => {
    customRoleEdited = true;
  });

  directorForm.addEventListener("input", () => {
    readForm();
    renderPreview();
    scheduleSave();
  });
  directorForm.addEventListener("change", () => {
    readForm();
    renderPreview();
    scheduleSave();
  });

  byId("add-project-row").addEventListener("click", () => {
    draft.rows.push({ name: "", date: "", chair: "" });
    drawProjectRows();
    renderPreview();
    scheduleSave();
  });

  byId<HTMLInputElement>("director-lh-upload").addEventListener("change", (e) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        draft.customLetterhead = reader.result;
        const nameEl = byId("director-lh-name");
        nameEl.dataset.customLabel = file.name;
        renderPreview();
        scheduleSave();
      }
    };
    reader.readAsDataURL(file);
    input.value = "";
  });

  byId("director-lh-reset").addEventListener("click", () => {
    draft.customLetterhead = "";
    delete byId("director-lh-name").dataset.customLabel;
    renderPreview();
    scheduleSave();
  });

  byId("director-save").addEventListener("click", () => {
    readForm();
    saveDirectorDraft(draft);
    setStatus("Saved locally");
  });

  byId("director-export").addEventListener("click", () => {
    readForm();
    renderPreview();
    if (!validate()) {
      if (window.innerWidth < 1024) setMobileTab("sign");
      return;
    }
    window.print();
  });

  bindGoogleDriveSave({
    button: byId<HTMLButtonElement>("drive-save"),
    preview,
    pageSelector: ".director-page",
    filename: () => `${draft.committee} Director Report.pdf`,
    validate: () => {
      readForm();
      renderPreview();
      return validate();
    },
    status: byId("drive-save-status"),
    onInvalid: () => {
      if (window.innerWidth < 1024) setMobileTab("sign");
    },
  });

  byId("director-clear").addEventListener("click", () => {
    if (!window.confirm("Clear all director report data and signatures from this device?")) return;
    clearDirectorDraft();
    draft = emptyDirectorReport();
    customRoleEdited = false;
    syncFormFromDraft();
    (["director", "president"] as const).forEach((role) => {
      const canvas = byId<HTMLCanvasElement>(`d-sig-canvas-${role}`);
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    });
    byId("director-validation-banner").hidden = true;
    setStatus("Cleared");
  });

  function syncFormFromDraft(): void {
    field<HTMLSelectElement>("committee").value = draft.committee;
    field<HTMLInputElement>("clubName").value = draft.clubName;
    field<HTMLInputElement>("sponsorClub").value = draft.sponsorClub;
    field<HTMLInputElement>("reportTitle").value = draft.reportTitle;
    field<HTMLInputElement>("directorName").value = draft.directorName;
    field<HTMLInputElement>("directorRole").value = draft.directorRole;
    field<HTMLInputElement>("presidentName").value = draft.presidentName;
    field<HTMLInputElement>("presidentRole").value = draft.presidentRole;
    byId<HTMLInputElement>("d-sig-typed-director").value = draft.directorSignature.typedText;
    byId<HTMLInputElement>("d-sig-typed-president").value = draft.presidentSignature.typedText;
    drawProjectRows();
    setSignatureMode("director", draft.directorSignature.mode);
    setSignatureMode("president", draft.presidentSignature.mode);
    renderPreview();
  }

  setupCanvas("director");
  setupCanvas("president");
  setupSignatureUpload("director");
  setupSignatureUpload("president");
  setupSignatureTyped("director");
  setupSignatureTyped("president");

  const loaded = loadDirectorDraft();
  if (loaded) {
    draft = {
      ...emptyDirectorReport(),
      ...loaded,
      rows: Array.isArray(loaded.rows) && loaded.rows.length ? loaded.rows : [{ name: "", date: "", chair: "" }],
      directorSignature: { ...emptyDirectorReport().directorSignature, ...(loaded.directorSignature ?? {}) },
      presidentSignature: { ...emptyDirectorReport().presidentSignature, ...(loaded.presidentSignature ?? {}) },
    };
    customRoleEdited = draft.directorRole !== defaultRoleForCommittee(draft.committee);
  }
  syncFormFromDraft();

  let resizeTimer: number | undefined;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(applyScale, 80);
  });
}
