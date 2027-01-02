import {
  emptyLedgerEntry,
  emptyTreasurerReport,
  formatAmount,
  hasSignature,
  parseAmount,
  type LedgerEntry,
  type SignatureData,
  type SignatureMode,
  type TreasurerReport,
} from "./model";
import { bindGoogleDriveSave } from "../google-drive";
import { clearTreasurerDraft, loadTreasurerDraft, saveTreasurerDraft } from "./storage";

const A4_WIDTH_PX = 793.7;
const A4_HEIGHT_PX = 1122.5;

const form = document.querySelector<HTMLFormElement>("#treasurer-form");
const byId = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing element: ${id}`);
  return el as T;
};

if (form) {
  const treasurerForm = form;
  const shell = document.querySelector<HTMLElement>(".treasurer-shell");
  const preview = byId<HTMLElement>("treasurer-preview");
  const sheetWrap = byId<HTMLElement>("treasurer-sheet-wrap");
  let draft: TreasurerReport = emptyTreasurerReport();
  let saveTimer: number | undefined;

  function field<T extends HTMLInputElement>(name: string): T {
    const el = treasurerForm.elements.namedItem(name);
    if (!(el instanceof HTMLElement)) throw new Error(`Missing field: ${name}`);
    return el as T;
  }

  function setStatus(text: string, state = ""): void {
    const status = byId("treasurer-status");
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
        saveTreasurerDraft(draft);
        setStatus("Saved locally");
      } catch {
        setStatus("Save failed", "error");
      }
    }, 300);
  }

  function formatDate(iso: string): string {
    if (!iso) return "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const [y, m, d] = iso.split("-").map(Number);
    if (!y || !m || !d) return iso;
    return `${y}/${String(m).padStart(2, "0")}/${String(d).padStart(2, "0")}`;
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

  function computeTotals(): { beginning: number; incomeTotal: number; expensesTotal: number; closing: number } {
    const beginning = parseAmount(draft.beginningBalanceAmount);
    const incomeTotal = draft.income.reduce((sum, item) => sum + parseAmount(item.amount), 0);
    const expensesTotal = draft.expenses.reduce((sum, item) => sum + parseAmount(item.amount), 0);
    return {
      beginning,
      incomeTotal,
      expensesTotal,
      closing: beginning + incomeTotal - expensesTotal,
    };
  }

  function drawLedgerEditor(containerId: string, entries: LedgerEntry[], labelPrefix: string, descPlaceholder: string): void {
    const container = byId<HTMLDivElement>(containerId);
    container.replaceChildren();
    entries.forEach((entry, index) => {
      const card = document.createElement("div");
      card.className = "t-entry-card";

      const head = document.createElement("div");
      head.className = "t-entry-head";
      const label = document.createElement("span");
      label.textContent = `${labelPrefix} #${index + 1}`;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "t-row-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${labelPrefix.toLowerCase()} ${index + 1}`);
      remove.disabled = entries.length <= 1;
      remove.addEventListener("click", () => {
        entries.splice(index, 1);
        drawAllEntries();
        renderPreview();
        scheduleSave();
      });
      head.append(label, remove);

      const fields = document.createElement("div");
      fields.className = "t-entry-fields";

      const descInput = document.createElement("input");
      descInput.type = "text";
      descInput.maxLength = 200;
      descInput.placeholder = descPlaceholder;
      descInput.className = "t-span-2";
      descInput.value = entry.particulars;
      descInput.addEventListener("input", () => {
        entry.particulars = descInput.value;
        renderPreview();
        scheduleSave();
      });

      const dateInput = document.createElement("input");
      dateInput.type = "date";
      dateInput.value = entry.date;
      dateInput.ariaLabel = `${labelPrefix} ${index + 1} date`;
      dateInput.addEventListener("input", () => {
        entry.date = dateInput.value;
        renderPreview();
        scheduleSave();
      });

      const amountInput = document.createElement("input");
      amountInput.type = "number";
      amountInput.step = "any";
      amountInput.placeholder = "Amount";
      amountInput.value = entry.amount;
      amountInput.addEventListener("input", () => {
        entry.amount = amountInput.value;
        renderPreview();
        scheduleSave();
      });

      fields.append(descInput, dateInput, amountInput);
      card.append(head, fields);
      container.append(card);
    });
  }

  function drawAllEntries(): void {
    drawLedgerEditor("income-rows", draft.income, "Income", "Description of Income");
    drawLedgerEditor("expense-rows", draft.expenses, "Expense", "Description of Expenses");
  }

  function readForm(): void {
    draft.clubName = field<HTMLInputElement>("clubName").value.trim();
    draft.sponsorClub = field<HTMLInputElement>("sponsorClub").value.trim();
    draft.reportMonth = field<HTMLInputElement>("reportMonth").value.trim();
    draft.beginningBalanceDate = field<HTMLInputElement>("beginningBalanceDate").value;
    draft.beginningBalanceAmount = field<HTMLInputElement>("beginningBalanceAmount").value.trim();
    draft.treasurerName = field<HTMLInputElement>("treasurerName").value.trim();
    draft.approverName = field<HTMLInputElement>("approverName").value.trim();
  }

  function renderSignatureVisual(sig: SignatureData, roleLabel: string): HTMLElement {
    const slot = document.createElement("div");
    slot.className = "tr-sig-visual";
    if (sig.mode === "typed" && sig.typedText.trim()) {
      const typed = document.createElement("span");
      typed.className = "tr-sig-typed";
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
      pending.className = "tr-sig-missing";
      pending.textContent = "(Signature required)";
      slot.append(pending);
    }
    return slot;
  }

  function updateFinalizeBadge(): void {
    const ready = Boolean(draft.clubName.trim())
      && draft.beginningBalanceAmount.trim() !== ""
      && Boolean(draft.treasurerName.trim())
      && Boolean(draft.approverName.trim())
      && hasSignature(draft.treasurerSignature)
      && hasSignature(draft.approverSignature);
    const badge = byId("treasurer-finalize-badge");
    badge.textContent = ready ? "Ready to export" : "Draft · Signatures needed";
    badge.classList.toggle("is-ready", ready);
  }

  function makeCell(text: string, className = ""): HTMLTableCellElement {
    const td = document.createElement("td");
    td.textContent = text;
    if (className) td.className = className;
    return td;
  }

  function renderPreview(): void {
    const totals = computeTotals();
    byId("income-total-display").textContent = formatAmount(totals.incomeTotal);
    byId("expense-total-display").textContent = formatAmount(totals.expensesTotal);
    byId("closing-balance-display").textContent = formatAmount(totals.closing);

    const doc = document.createElement("div");
    doc.className = "tr-inner";

    // Header matching uploaded Treasurer Report template
    const header = document.createElement("header");
    header.className = "tr-header";
    const clubDisplay = draft.clubName || "________________";
    const sponsorDisplay = draft.sponsorClub || "________";

    const clubLine = document.createElement("h2");
    clubLine.className = "tr-club";
    clubLine.textContent = `Interact Club of ${clubDisplay}`;

    const sponsorLine = document.createElement("p");
    sponsorLine.className = "tr-sponsor";
    sponsorLine.textContent = `Sponsored by: Rotary Club of ${sponsorDisplay}`;

    const subLine = document.createElement("p");
    subLine.className = "tr-subtitle";
    subLine.textContent = draft.reportMonth
      ? `Monthly Treasurer Report — ${draft.reportMonth}`
      : "Monthly Treasurer Report";

    header.append(clubLine, sponsorLine, subLine);
    doc.append(header);

    const hasBeginning = draft.beginningBalanceAmount.trim() !== "" || Boolean(draft.beginningBalanceDate);
    const filledIncome = draft.income.filter(
      (item) => item.date.trim() || item.particulars.trim() || item.amount.trim(),
    );
    const filledExpenses = draft.expenses.filter(
      (item) => item.date.trim() || item.particulars.trim() || item.amount.trim(),
    );

    if (hasBeginning || filledIncome.length > 0 || filledExpenses.length > 0) {
      // 3-column Ledger Table: Date | Particulars | Amount
      const table = document.createElement("table");
      table.className = "tr-table";

      const thead = document.createElement("thead");
      const headRow = document.createElement("tr");
      ["Date", "Particulars", "Amount"].forEach((col) => {
        const th = document.createElement("th");
        th.textContent = col;
        headRow.append(th);
      });
      thead.append(headRow);
      table.append(thead);

      const tbody = document.createElement("tbody");

      // Beginning Balance row
      if (hasBeginning) {
        const begRow = document.createElement("tr");
        begRow.className = "tr-opening-row";
        begRow.append(
          makeCell(formatDate(draft.beginningBalanceDate) || "(Last Day of Previous month)", "tr-date-cell tr-small-cell"),
          makeCell("Beginning Balance"),
          makeCell(draft.beginningBalanceAmount.trim() !== "" ? formatAmount(totals.beginning) : "—", "tr-amount-cell"),
        );
        tbody.append(begRow);
      }

      // Income section (only when non-empty)
      if (filledIncome.length > 0) {
        if (tbody.children.length > 0) {
          const spacer1 = document.createElement("tr");
          spacer1.className = "tr-spacer-row";
          const s1 = document.createElement("td");
          s1.colSpan = 3;
          spacer1.append(s1);
          tbody.append(spacer1);
        }

        const incHead = document.createElement("tr");
        incHead.className = "tr-section-row";
        incHead.append(makeCell(""), makeCell("Income", "tr-center-cell"), makeCell(""));
        tbody.append(incHead);

        filledIncome.forEach((item) => {
          const tr = document.createElement("tr");
          tr.append(
            makeCell(formatDate(item.date) || "—", "tr-date-cell"),
            makeCell(item.particulars || "—"),
            makeCell(item.amount.trim() !== "" ? formatAmount(parseAmount(item.amount)) : "—", "tr-amount-cell"),
          );
          tbody.append(tr);
        });

        const incTotal = document.createElement("tr");
        incTotal.className = "tr-total-row";
        incTotal.append(makeCell(""), makeCell("Total", "tr-center-cell"), makeCell(formatAmount(totals.incomeTotal), "tr-amount-cell"));
        tbody.append(incTotal);
      }

      // Expenses section (only when non-empty)
      if (filledExpenses.length > 0) {
        if (tbody.children.length > 0) {
          const spacer2 = document.createElement("tr");
          spacer2.className = "tr-spacer-row";
          const s2 = document.createElement("td");
          s2.colSpan = 3;
          spacer2.append(s2);
          tbody.append(spacer2);
        }

        const expHead = document.createElement("tr");
        expHead.className = "tr-section-row";
        expHead.append(makeCell(""), makeCell("Expenses", "tr-center-cell"), makeCell(""));
        tbody.append(expHead);

        filledExpenses.forEach((item) => {
          const tr = document.createElement("tr");
          tr.append(
            makeCell(formatDate(item.date) || "—", "tr-date-cell"),
            makeCell(item.particulars || "—"),
            makeCell(item.amount.trim() !== "" ? formatAmount(parseAmount(item.amount)) : "—", "tr-amount-cell"),
          );
          tbody.append(tr);
        });

        const expTotal = document.createElement("tr");
        expTotal.className = "tr-total-row";
        expTotal.append(makeCell(""), makeCell("Total", "tr-center-cell"), makeCell(formatAmount(totals.expensesTotal), "tr-amount-cell"));
        tbody.append(expTotal);
      }

      // Closing Balance row
      const closingRow = document.createElement("tr");
      closingRow.className = "tr-closing-row";
      closingRow.append(makeCell(""), makeCell("Closing Balance", "tr-center-cell"), makeCell(formatAmount(totals.closing), "tr-amount-cell"));
      tbody.append(closingRow);

      table.append(tbody);
      doc.append(table);
    }

    // Bottom Sign-off row matching template
    const signOff = document.createElement("section");
    signOff.className = "tr-signatures";

    const leftCol = document.createElement("div");
    leftCol.className = "tr-sig-col";
    const leftHeading = document.createElement("p");
    leftHeading.className = "tr-sig-heading";
    leftHeading.textContent = "Submitted by:";
    leftCol.append(leftHeading, renderSignatureVisual(draft.treasurerSignature, "Treasurer"));
    const leftLine = document.createElement("div");
    leftLine.className = "tr-sig-line";
    const leftName = document.createElement("p");
    leftName.className = "tr-sig-label";
    leftName.textContent = draft.treasurerName || "<name>";
    const leftRole = document.createElement("p");
    leftRole.className = "tr-sig-label";
    leftRole.textContent = "Treasurer,";
    const leftClub = document.createElement("p");
    leftClub.className = "tr-sig-label";
    leftClub.textContent = `Interact Club of ${clubDisplay}`;
    leftCol.append(leftLine, leftName, leftRole, leftClub);

    const rightCol = document.createElement("div");
    rightCol.className = "tr-sig-col";
    const rightHeading = document.createElement("p");
    rightHeading.className = "tr-sig-heading";
    rightHeading.textContent = "Approved by:";
    rightCol.append(rightHeading, renderSignatureVisual(draft.approverSignature, "President"));
    const rightLine = document.createElement("div");
    rightLine.className = "tr-sig-line";
    const rightName = document.createElement("p");
    rightName.className = "tr-sig-label";
    rightName.textContent = draft.approverName || "<name>";
    const rightRole = document.createElement("p");
    rightRole.className = "tr-sig-label";
    rightRole.textContent = "President,";
    const rightClub = document.createElement("p");
    rightClub.className = "tr-sig-label";
    rightClub.textContent = `Interact Club of ${clubDisplay}`;
    rightCol.append(rightLine, rightName, rightRole, rightClub);

    signOff.append(leftCol, rightCol);
    doc.append(signOff);

    preview.replaceChildren(doc);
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
    const checks: Array<[string, boolean, string]> = [
      ["clubName", Boolean(draft.clubName), "Club name is required."],
      ["beginningBalanceAmount", draft.beginningBalanceAmount.trim() !== "", "Beginning Balance is required."],
      ["treasurerName", Boolean(draft.treasurerName), "Treasurer name is required."],
      ["approverName", Boolean(draft.approverName), "Approver name is required."],
      ["treasurerSignature", hasSignature(draft.treasurerSignature), "Treasurer signature is required."],
      ["approverSignature", hasSignature(draft.approverSignature), "President signature is required."],
    ];
    for (const [key, ok, msg] of checks) {
      setError(key, ok ? "" : msg);
      if (!ok) {
        valid = false;
        missing.push(msg);
      }
    }
    const banner = byId("treasurer-validation-banner");
    if (!valid) {
      banner.hidden = false;
      banner.textContent = missing.join(" ");
    } else {
      banner.hidden = true;
      banner.textContent = "";
    }
    return valid;
  }

  function setSignatureMode(role: "treasurer" | "approver", mode: SignatureMode): void {
    const sig = role === "treasurer" ? draft.treasurerSignature : draft.approverSignature;
    sig.mode = mode;
    document.querySelectorAll<HTMLButtonElement>(`.t-sig-tab[data-role="${role}"]`).forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    });
    (["draw", "upload", "typed"] as const).forEach((m) => {
      const panel = document.querySelector<HTMLElement>(`[data-sig-panel="${role}-${m}"]`);
      if (panel) panel.hidden = m !== mode;
    });
    renderPreview();
    scheduleSave();
  }

  function setupCanvas(role: "treasurer" | "approver"): void {
    const canvas = byId<HTMLCanvasElement>(`t-sig-canvas-${role}`);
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
      const sig = role === "treasurer" ? draft.treasurerSignature : draft.approverSignature;
      sig.mode = "draw";
      sig.imageDataUrl = canvas.toDataURL("image/png");
      renderPreview();
      scheduleSave();
    };
    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", finish);

    document.querySelector<HTMLButtonElement>(`[data-clear-sig="${role}"]`)?.addEventListener("click", () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const sig = role === "treasurer" ? draft.treasurerSignature : draft.approverSignature;
      sig.imageDataUrl = "";
      renderPreview();
      scheduleSave();
    });
  }

  function setupSignatureUpload(role: "treasurer" | "approver"): void {
    const input = byId<HTMLInputElement>(`t-sig-upload-${role}`);
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file || !file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          const sig = role === "treasurer" ? draft.treasurerSignature : draft.approverSignature;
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

  function setupSignatureTyped(role: "treasurer" | "approver"): void {
    const input = byId<HTMLInputElement>(`t-sig-typed-${role}`);
    input.addEventListener("input", () => {
      const sig = role === "treasurer" ? draft.treasurerSignature : draft.approverSignature;
      sig.mode = "typed";
      sig.typedText = input.value;
      renderPreview();
      scheduleSave();
    });
  }

  function setMobileTab(tab: "edit" | "sign" | "preview" | "export"): void {
    if (shell) shell.dataset.mobileView = tab;
    document.querySelectorAll<HTMLButtonElement>(".t-tab").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (tab === "preview") window.requestAnimationFrame(applyScale);
  }

  document.querySelectorAll<HTMLButtonElement>(".t-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab as "edit" | "sign" | "preview" | "export";
      if (tab) setMobileTab(tab);
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".t-sig-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const role = btn.dataset.role as "treasurer" | "approver";
      const mode = btn.dataset.mode as SignatureMode;
      if (role && mode) setSignatureMode(role, mode);
    });
  });

  treasurerForm.addEventListener("input", () => {
    readForm();
    renderPreview();
    scheduleSave();
  });
  treasurerForm.addEventListener("change", () => {
    readForm();
    renderPreview();
    scheduleSave();
  });

  byId("add-income-row").addEventListener("click", () => {
    draft.income.push(emptyLedgerEntry());
    drawAllEntries();
    renderPreview();
    scheduleSave();
  });

  byId("add-expense-row").addEventListener("click", () => {
    draft.expenses.push(emptyLedgerEntry());
    drawAllEntries();
    renderPreview();
    scheduleSave();
  });

  byId("treasurer-save").addEventListener("click", () => {
    readForm();
    saveTreasurerDraft(draft);
    setStatus("Saved locally");
  });

  byId("treasurer-export").addEventListener("click", () => {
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
    pageSelector: ".treasurer-page",
    filename: () => `${draft.reportMonth || "Monthly"} Treasurer Report.pdf`,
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

  byId("treasurer-clear").addEventListener("click", () => {
    if (!window.confirm("Clear all treasurer report data and signatures from this device?")) return;
    clearTreasurerDraft();
    draft = emptyTreasurerReport();
    syncFormFromDraft();
    (["treasurer", "approver"] as const).forEach((role) => {
      const canvas = byId<HTMLCanvasElement>(`t-sig-canvas-${role}`);
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    });
    byId("treasurer-validation-banner").hidden = true;
    setStatus("Cleared");
  });

  function syncFormFromDraft(): void {
    field<HTMLInputElement>("clubName").value = draft.clubName;
    field<HTMLInputElement>("sponsorClub").value = draft.sponsorClub;
    field<HTMLInputElement>("reportMonth").value = draft.reportMonth;
    field<HTMLInputElement>("beginningBalanceDate").value = draft.beginningBalanceDate;
    field<HTMLInputElement>("beginningBalanceAmount").value = draft.beginningBalanceAmount;
    field<HTMLInputElement>("treasurerName").value = draft.treasurerName;
    field<HTMLInputElement>("approverName").value = draft.approverName;
    byId<HTMLInputElement>("t-sig-typed-treasurer").value = draft.treasurerSignature.typedText;
    byId<HTMLInputElement>("t-sig-typed-approver").value = draft.approverSignature.typedText;
    drawAllEntries();
    setSignatureMode("treasurer", draft.treasurerSignature.mode);
    setSignatureMode("approver", draft.approverSignature.mode);
    renderPreview();
  }

  setupCanvas("treasurer");
  setupCanvas("approver");
  setupSignatureUpload("treasurer");
  setupSignatureUpload("approver");
  setupSignatureTyped("treasurer");
  setupSignatureTyped("approver");

  const loaded = loadTreasurerDraft();
  if (loaded) {
    draft = {
      ...emptyTreasurerReport(),
      ...loaded,
      income: Array.isArray(loaded.income) && loaded.income.length ? loaded.income : [emptyLedgerEntry()],
      expenses: Array.isArray(loaded.expenses) && loaded.expenses.length ? loaded.expenses : [emptyLedgerEntry()],
      treasurerSignature: { ...emptyTreasurerReport().treasurerSignature, ...(loaded.treasurerSignature ?? {}) },
      approverSignature: { ...emptyTreasurerReport().approverSignature, ...(loaded.approverSignature ?? {}) },
    };
  }
  syncFormFromDraft();

  let resizeTimer: number | undefined;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(applyScale, 80);
  });
}
