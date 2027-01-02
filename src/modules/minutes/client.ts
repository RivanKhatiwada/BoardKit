import {
  emptyMinutes,
  hasSignature,
  type MeetingMinutes,
  type MeetingType,
  type SignatureData,
  type SignatureMode,
} from "./model";
import { ordinalDate } from "../ordinal-date";
import { bindGoogleDriveSave } from "../google-drive";
import { clearMinutesDraft, loadMinutesDraft, saveMinutesDraft } from "./storage";

const A4_WIDTH_PX = 793.7;
const A4_HEIGHT_PX = 1122.5;

const form = document.querySelector<HTMLFormElement>("#minutes-form");
const byId = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLElement)) throw new Error(`Missing element: ${id}`);
  return el as T;
};

if (form) {
  const minutesForm = form;
  const shell = document.querySelector<HTMLElement>(".minutes-shell");
  const preview = byId<HTMLElement>("minutes-preview");
  const sheetWrap = byId<HTMLElement>("minutes-sheet-wrap");
  let draft: MeetingMinutes = emptyMinutes();
  let saveTimer: number | undefined;

  function field<T extends HTMLInputElement | HTMLSelectElement>(name: string): T {
    const el = minutesForm.elements.namedItem(name);
    if (!(el instanceof HTMLElement)) throw new Error(`Missing field: ${name}`);
    return el as T;
  }

  function setStatus(text: string, state = ""): void {
    const status = byId("minutes-status");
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
        saveMinutesDraft(draft);
        setStatus("Saved locally");
      } catch {
        setStatus("Save failed", "error");
      }
    }, 300);
  }

  function formatTime(value: string): string {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (!match) return value;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return value;
    return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  }

  function normalizeTime(value: string): string {
    const timeValue = /^(\d{1,2}):(\d{2})$/.exec(value);
    if (timeValue) {
      const hour = Number(timeValue[1]);
      return hour <= 23 && Number(timeValue[2]) <= 59
        ? `${String(hour).padStart(2, "0")}:${timeValue[2]}`
        : "";
    }

    const legacyValue = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/i.exec(value.trim());
    if (!legacyValue) return "";
    const hour = Number(legacyValue[1]);
    const minute = Number(legacyValue[2] ?? "0");
    if (hour < 1 || hour > 12 || minute > 59) return "";
    const hour24 = (hour % 12) + (legacyValue[3].toUpperCase() === "PM" ? 12 : 0);
    return `${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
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
    const documentHeight = Math.max(A4_HEIGHT_PX, preview.scrollHeight);
    sheetWrap.style.height = `${Math.round(documentHeight * scale)}px`;
  }

  function makeEditable<T extends HTMLElement>(
    element: T,
    fieldName: string,
    label: string,
    index?: number,
  ): T {
    element.contentEditable = "true";
    element.dataset.editField = fieldName;
    if (index !== undefined) element.dataset.editIndex = String(index);
    element.setAttribute("aria-label", `Edit ${label}`);
    element.spellcheck = true;
    element.classList.add("doc-editable");
    return element;
  }

  function editableValue(fieldName: string, label: string, value: string): HTMLSpanElement {
    const span = makeEditable(document.createElement("span"), fieldName, label);
    span.textContent = value;
    return span;
  }

  function parseEditableDate(value: string): string {
    const text = value.trim().replace(/(\d+)(?:st|nd|rd|th)\b/gi, "$1");
    const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (isoDate) {
      const date = new Date(Date.UTC(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3])));
      if (
        date.getUTCFullYear() === Number(isoDate[1])
        && date.getUTCMonth() === Number(isoDate[2]) - 1
        && date.getUTCDate() === Number(isoDate[3])
      ) return text;
    }

    const date = new Date(text);
    if (Number.isNaN(date.getTime())) return value;
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
  }

  function saveInlineEdit(target: HTMLElement): void {
    const fieldName = target.dataset.editField;
    if (!fieldName) return;
    const value = target.innerText.replace(/\r/g, "").replace(/\n+$/, "");
    const index = Number(target.dataset.editIndex);

    switch (fieldName) {
      case "clubName":
      case "sponsorClub":
      case "meetingNumber":
      case "venue":
      case "presentCount":
      case "absentCount":
        draft[fieldName] = value;
        break;
      case "secretaryName":
      case "approverName":
        draft[fieldName] = value.replace(/^itr\.?\s*/i, "").replace(/,\s*$/, "").trim();
        break;
      case "date":
        draft.date = parseEditableDate(value);
        break;
      case "time":
        draft.time = normalizeTime(value) || value;
        break;
      case "presentMembers":
        if (Number.isInteger(index) && index >= 0 && index < draft.presentMembers.length) {
          draft.presentMembers[index] = value;
        }
        break;
      case "guests":
        if (Number.isInteger(index) && index >= 0 && index < draft.guests.length) draft.guests[index] = value;
        break;
      case "agendas":
        if (Number.isInteger(index) && index >= 0 && index < draft.agendas.length) draft.agendas[index] = value;
        break;
      case "discussions":
        if (Number.isInteger(index) && index >= 0 && index < draft.discussions.length) {
          draft.discussions[index] = value;
        }
        break;
      default:
        return;
    }

    const formField = minutesForm.elements.namedItem(fieldName);
    if (formField instanceof HTMLInputElement || formField instanceof HTMLSelectElement) {
      if (fieldName === "date") formField.value = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? draft.date : "";
      else if (fieldName === "time") formField.value = normalizeTime(draft.time);
      else if (fieldName === "secretaryName" || fieldName === "approverName") formField.value = draft[fieldName];
      else formField.value = value;
    }

    const listContainers: Record<string, string> = {
      presentMembers: "member-rows",
      guests: "guest-rows",
      agendas: "agenda-rows",
      discussions: "discussion-rows",
    };
    const listContainer = listContainers[fieldName];
    if (listContainer && Number.isInteger(index)) {
      const input = byId(listContainer).querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")[index];
      if (input) input.value = value;
    }

    scheduleSave();
    window.requestAnimationFrame(applyScale);
  }

  function finishInlineEdit(target: HTMLElement): void {
    switch (target.dataset.editField) {
      case "date":
        target.replaceChildren(
          draft.date
            ? ordinalDate(draft.date, { month: "long", dayFirst: true })
            : document.createTextNode("________________"),
        );
        break;
      case "time":
        target.textContent = formatTime(draft.time) || "________________";
        break;
      case "secretaryName":
        target.textContent = draft.secretaryName ? formatItrName(draft.secretaryName) : "Itr. Name";
        break;
      case "approverName":
        target.textContent = draft.approverName ? formatItrName(draft.approverName) : "Itr. Name";
        break;
      case "clubName":
        preview.querySelectorAll<HTMLElement>(".doc-sig-club").forEach((element) => {
          element.textContent = `Interact Club of ${draft.clubName || "Devbhumi"}`;
        });
        break;
    }
  }

  function drawListEditor(
    containerId: string,
    items: string[],
    placeholder: string,
    multiline: boolean,
    minOne: boolean,
    onChange: () => void,
  ): void {
    const container = byId<HTMLDivElement>(containerId);
    container.replaceChildren();
    items.forEach((value, index) => {
      const row = document.createElement("div");
      row.className = "m-row";
      const num = document.createElement("span");
      num.className = "m-row-num";
      num.textContent = `${index + 1}.`;
      const input = multiline ? document.createElement("textarea") : document.createElement("input");
      if (input instanceof HTMLTextAreaElement) {
        input.rows = 2;
        input.maxLength = 1000;
      } else {
        input.type = "text";
        input.maxLength = 240;
      }
      input.placeholder = placeholder;
      input.value = value;
      input.addEventListener("input", () => {
        items[index] = input.value;
        renderPreview();
        scheduleSave();
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "m-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove item ${index + 1}`);
      remove.disabled = minOne && items.length <= 1;
      remove.addEventListener("click", () => {
        items.splice(index, 1);
        onChange();
        renderPreview();
        scheduleSave();
      });
      row.append(num, input, remove);
      container.append(row);
    });
  }

  function drawAllLists(): void {
    drawListEditor("member-rows", draft.presentMembers, "Itr. Name - Role", false, true, drawAllLists);
    drawListEditor("guest-rows", draft.guests, "Guest name", false, false, drawAllLists);
    drawListEditor("agenda-rows", draft.agendas, "Agenda topic", false, true, drawAllLists);
    drawListEditor("discussion-rows", draft.discussions, "Discussion summary / decision", true, true, drawAllLists);
  }

  function readForm(): void {
    draft.clubName = field<HTMLInputElement>("clubName").value.trim();
    draft.sponsorClub = field<HTMLInputElement>("sponsorClub").value.trim();
    draft.meetingType = field<HTMLSelectElement>("meetingType").value as MeetingType;
    draft.meetingNumber = field<HTMLInputElement>("meetingNumber").value.trim();
    draft.date = field<HTMLInputElement>("date").value;
    draft.time = field<HTMLInputElement>("time").value;
    draft.venue = field<HTMLInputElement>("venue").value.trim();
    draft.presentCount = field<HTMLInputElement>("presentCount").value.trim();
    draft.absentCount = field<HTMLInputElement>("absentCount").value.trim();
    draft.secretaryName = field<HTMLInputElement>("secretaryName").value.trim();
    draft.approverName = field<HTMLInputElement>("approverName").value.trim();
    draft.presidentAbsent = field<HTMLInputElement>("presidentAbsent").checked;
    updateDynamicLabels();
  }

  function updateDynamicLabels(): void {
    const isBoard = draft.meetingType === "Board";
    const absentField = document.getElementById("absent-count-field");
    if (absentField) absentField.hidden = !isBoard;
    const approverLabel = byId("approver-label");
    approverLabel.firstChild!.textContent = draft.presidentAbsent
      ? "Minutes Approved By (Chair of the meeting) "
      : "Minutes Approved By (President Name) ";
    field<HTMLInputElement>("approverName").placeholder = draft.presidentAbsent
      ? "Chair full name"
      : "President full name";
  }

  function renderSignatureVisual(sig: SignatureData, roleLabel: string): HTMLElement {
    const slot = document.createElement("div");
    slot.className = "doc-sig-visual";
    if (sig.mode === "typed" && sig.typedText.trim()) {
      const typed = document.createElement("span");
      typed.className = "doc-sig-typed";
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
      pending.className = "doc-sig-missing";
      pending.textContent = "(Signature required)";
      slot.append(pending);
    }
    return slot;
  }

  function updateFinalizeBadge(): void {
    const ready = hasSignature(draft.secretarySignature)
      && hasSignature(draft.approverSignature)
      && Boolean(draft.secretaryName.trim())
      && Boolean(draft.approverName.trim());
    const badge = byId("minutes-finalize-badge");
    badge.textContent = ready ? "Ready to export" : "Draft · Signatures needed";
    badge.classList.toggle("is-ready", ready);
  }

  function renderPreview(): void {
    const doc = document.createElement("div");
    doc.className = "doc-inner";
    const clubDisplay = draft.clubName || "Devbhumi";

    // Centered Header matching FormatforMeetingMinutes.pdf
    const header = document.createElement("header");
    header.className = "doc-header";

    const clubLine = document.createElement("h2");
    clubLine.className = "doc-club";
    clubLine.append(document.createTextNode("Interact Club of "), editableValue("clubName", "club name", clubDisplay));

    const sponsorLine = document.createElement("p");
    sponsorLine.className = "doc-sponsor";
    sponsorLine.append(
      document.createTextNode("Sponsored by: Rotary Club of "),
      editableValue("sponsorClub", "sponsor club", draft.sponsorClub || "Birtamod Mid-Town"),
    );

    const typeLine = document.createElement("p");
    typeLine.className = "doc-type";
    typeLine.textContent = `${draft.meetingType} Meeting`;

    const noLine = document.createElement("p");
    noLine.className = "doc-meeting-no";
    noLine.append(
      document.createTextNode("Meeting no. "),
      editableValue("meetingNumber", "meeting number", draft.meetingNumber || "___"),
    );

    header.append(clubLine, sponsorLine, typeLine, noLine);
    doc.append(header);

    // Left-aligned Metadata Block followed by full-width horizontal divider
    const meta = document.createElement("section");
    meta.className = "doc-meta";
    const rows: Array<[string, string]> = [
      ["Date:", draft.date || "________________"],
      ["Time:", formatTime(draft.time) || "________________"],
      ["Venue:", draft.venue || "________________"],
    ];
    for (const [label, val] of rows) {
      const p = document.createElement("p");
      p.append(document.createTextNode(`${label} `));
      if (label === "Date:") {
        const dateValue = makeEditable(document.createElement("span"), "date", "date");
        if (draft.date) dateValue.append(ordinalDate(draft.date, { month: "long", dayFirst: true }));
        else dateValue.textContent = "________________";
        p.append(dateValue);
      } else {
        const editField = label === "Time:" ? "time" : "venue";
        const editLabel = label === "Time:" ? "time" : "venue";
        p.append(editableValue(editField, editLabel, val));
      }
      meta.append(p);
    }
    doc.append(meta);

    const divider = document.createElement("hr");
    divider.className = "doc-divider";
    doc.append(divider);

    // Attendance section
    const attendance = document.createElement("section");
    attendance.className = "doc-section";
    const attHeading = document.createElement("h3");
    attHeading.textContent = "Attendance";
    const membersSub = document.createElement("p");
    membersSub.className = "doc-subheading";
    membersSub.textContent = "Present members:";
    attendance.append(attHeading, membersSub);

    const members = draft.presentMembers
      .map((name, index) => ({ name: name.trim(), index }))
      .filter((member) => member.name);
    const membersOl = document.createElement("ol");
    (members.length ? members : [{ name: " ", index: 0 }]).forEach(({ name, index }) => {
      const li = document.createElement("li");
      makeEditable(li, "presentMembers", `present member ${index + 1}`, index).textContent = name;
      membersOl.append(li);
    });
    attendance.append(membersOl);

    const counts = document.createElement("div");
    counts.className = "doc-counts";
    const presentP = document.createElement("p");
    presentP.append(
      document.createTextNode("Present: "),
      editableValue("presentCount", "present count", draft.presentCount || (members.length ? String(members.length) : "___")),
    );
    counts.append(presentP);

    // Absent: rendered ONLY for Board meetings
    if (draft.meetingType === "Board") {
      const absentP = document.createElement("p");
      absentP.append(
        document.createTextNode("Absent: "),
        editableValue("absentCount", "absent count", draft.absentCount || "___"),
      );
      counts.append(absentP);
    }
    attendance.append(counts);
    doc.append(attendance);

    const guests = draft.guests
      .map((name, index) => ({ name: name.trim(), index }))
      .filter((guest) => guest.name);
    if (guests.length) {
      const guestSection = document.createElement("section");
      guestSection.className = "doc-section";
      const guestHeading = document.createElement("h3");
      guestHeading.textContent = "Guests";
      const guestList = document.createElement("ol");
      guests.forEach(({ name, index }) => {
        const li = document.createElement("li");
        makeEditable(li, "guests", `guest ${index + 1}`, index).textContent = name;
        guestList.append(li);
      });
      guestSection.append(guestHeading, guestList);
      doc.append(guestSection);
    }

    // Agendas:
    const agendas = draft.agendas.map((a) => a.trim()).filter(Boolean);
    const agendaSec = document.createElement("section");
    agendaSec.className = "doc-section";
    const agendaHeading = document.createElement("h3");
    agendaHeading.textContent = "Agendas:";
    agendaSec.append(agendaHeading);
    const agendaOl = document.createElement("ol");
    (agendas.length ? agendas : [" "]).forEach((a, index) => {
      const li = document.createElement("li");
      makeEditable(li, "agendas", `agenda topic ${index + 1}`, index).textContent = a;
      agendaOl.append(li);
    });
    agendaSec.append(agendaOl);
    doc.append(agendaSec);

    // Discussions
    const discussions = draft.discussions.map((d) => d.trim()).filter(Boolean);
    const discSec = document.createElement("section");
    discSec.className = "doc-section";
    const discHeading = document.createElement("h3");
    discHeading.textContent = "Discussions";
    discSec.append(discHeading);
    const discOl = document.createElement("ol");
    (discussions.length ? discussions : [" "]).forEach((d, index) => {
      const li = document.createElement("li");
      makeEditable(li, "discussions", `discussion point ${index + 1}`, index).textContent = d;
      discOl.append(li);
    });
    discSec.append(discOl);
    doc.append(discSec);

    // Two-column bottom sign-off
    const signOff = document.createElement("section");
    signOff.className = "doc-signatures";

    const secCol = document.createElement("div");
    secCol.className = "doc-sig-col";
    const secTop = document.createElement("p");
    secTop.className = "doc-sig-heading";
    secTop.textContent = "Submitted by:";
    secCol.append(secTop, renderSignatureVisual(draft.secretarySignature, "Secretary"));
    const secLine = document.createElement("div");
    secLine.className = "doc-sig-line";
    const secName = document.createElement("p");
    secName.className = "doc-sig-line-text";
    secName.append(
      editableValue("secretaryName", "Secretary name", draft.secretaryName ? formatItrName(draft.secretaryName) : "Itr. Name"),
      document.createTextNode(","),
    );
    const secRole = document.createElement("p");
    secRole.className = "doc-sig-line-text";
    secRole.textContent = "Secretary,";
    const secClub = document.createElement("p");
    secClub.className = "doc-sig-line-text";
    secClub.classList.add("doc-sig-club");
    secClub.textContent = `Interact Club of ${clubDisplay}`;
    secCol.append(secLine, secName, secRole, secClub);

    const appCol = document.createElement("div");
    appCol.className = "doc-sig-col";
    const appTop = document.createElement("p");
    appTop.className = "doc-sig-heading";
    appTop.textContent = "Approved by:";
    appCol.append(appTop, renderSignatureVisual(draft.approverSignature, draft.presidentAbsent ? "Chair" : "President"));
    const appLine = document.createElement("div");
    appLine.className = "doc-sig-line";
    const appName = document.createElement("p");
    appName.className = "doc-sig-line-text";
    appName.append(
      editableValue("approverName", "approver name", draft.approverName ? formatItrName(draft.approverName) : "Itr. Name"),
      document.createTextNode(","),
    );
    const appRole = document.createElement("p");
    appRole.className = "doc-sig-line-text";
    appRole.textContent = draft.presidentAbsent ? "Chair of the meeting," : "President,";
    const appClub = document.createElement("p");
    appClub.className = "doc-sig-line-text";
    appClub.classList.add("doc-sig-club");
    appClub.textContent = `Interact Club of ${clubDisplay}`;
    appCol.append(appLine, appName, appRole, appClub);

    signOff.append(secCol, appCol);
    doc.append(signOff);

    preview.replaceChildren(doc);
    updateFinalizeBadge();
    applyScale();
  }

  function setError(key: string, message: string): void {
    const el = document.querySelector<HTMLElement>(`[data-error="${key}"]`);
    if (el) el.textContent = message;
  }

  function validate(): boolean {
    let valid = true;
    const missing: string[] = [];

    const hasMembers = draft.presentMembers.some((m) => m.trim());
    const checks: Array<[string, boolean, string]> = [
      ["clubName", Boolean(draft.clubName), "Club name is required."],
      ["meetingNumber", Boolean(draft.meetingNumber), "Meeting number is required."],
      ["date", Boolean(draft.date), "Date is required."],
      ["time", Boolean(draft.time), "Time is required."],
      ["venue", Boolean(draft.venue), "Venue is required."],
      ["presentMembers", hasMembers, "Add at least one present member."],
      ["presentCount", draft.presentCount !== "" || hasMembers, "Present count is required."],
      ["absentCount", draft.meetingType !== "Board" || draft.absentCount !== "", "Absent count is required for Board meetings."],
      ["agendas", draft.agendas.some((a) => a.trim()), "Add at least one agenda topic."],
      ["discussions", draft.discussions.some((d) => d.trim()), "Add at least one discussion point."],
      ["secretaryName", Boolean(draft.secretaryName), "Secretary name is required."],
      ["approverName", Boolean(draft.approverName), "President or Chair name is required."],
      ["secretarySignature", hasSignature(draft.secretarySignature), "Secretary signature is required to finalize."],
      ["approverSignature", hasSignature(draft.approverSignature), `${draft.presidentAbsent ? "Chair" : "President"} signature is required to finalize.`],
    ];

    for (const [key, ok, msg] of checks) {
      setError(key, ok ? "" : msg);
      if (!ok) {
        valid = false;
        missing.push(msg);
      }
    }

    const banner = byId("minutes-validation-banner");
    if (!valid) {
      banner.hidden = false;
      banner.textContent = missing.join(" ");
    } else {
      banner.hidden = true;
      banner.textContent = "";
    }
    return valid;
  }

  // Signature Mode Tabs & Canvas Pads
  function setSignatureMode(role: "secretary" | "approver", mode: SignatureMode): void {
    const sig = role === "secretary" ? draft.secretarySignature : draft.approverSignature;
    sig.mode = mode;
    document.querySelectorAll<HTMLButtonElement>(`.sig-tab[data-role="${role}"]`).forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    });
    (["draw", "upload", "typed"] as const).forEach((m) => {
      const panel = document.querySelector<HTMLElement>(`[data-sig-panel="${role}-${m}"]`);
      if (panel) panel.hidden = m !== mode;
    });
    renderPreview();
    scheduleSave();
  }

  function setupCanvas(role: "secretary" | "approver"): void {
    const canvas = byId<HTMLCanvasElement>(`sig-canvas-${role}`);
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
      const sig = role === "secretary" ? draft.secretarySignature : draft.approverSignature;
      sig.mode = "draw";
      sig.imageDataUrl = canvas.toDataURL("image/png");
      renderPreview();
      scheduleSave();
    };
    canvas.addEventListener("pointerup", finish);
    canvas.addEventListener("pointercancel", finish);

    document.querySelector<HTMLButtonElement>(`[data-clear-sig="${role}"]`)?.addEventListener("click", () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const sig = role === "secretary" ? draft.secretarySignature : draft.approverSignature;
      sig.imageDataUrl = "";
      renderPreview();
      scheduleSave();
    });
  }

  function setupSignatureUpload(role: "secretary" | "approver"): void {
    const input = byId<HTMLInputElement>(`sig-upload-${role}`);
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file || !file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          const sig = role === "secretary" ? draft.secretarySignature : draft.approverSignature;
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

  function setupSignatureTyped(role: "secretary" | "approver"): void {
    const input = byId<HTMLInputElement>(`sig-typed-${role}`);
    input.addEventListener("input", () => {
      const sig = role === "secretary" ? draft.secretarySignature : draft.approverSignature;
      sig.mode = "typed";
      sig.typedText = input.value;
      renderPreview();
      scheduleSave();
    });
  }

  // Mobile Tab Bar
  function setMobileTab(tab: "edit" | "sign" | "preview" | "export"): void {
    if (shell) shell.dataset.mobileView = tab;
    document.querySelectorAll<HTMLButtonElement>(".m-tab").forEach((btn) => {
      const active = btn.dataset.tab === tab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    if (tab === "preview") window.requestAnimationFrame(applyScale);
  }

  document.querySelectorAll<HTMLButtonElement>(".m-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab as "edit" | "sign" | "preview" | "export";
      if (tab) setMobileTab(tab);
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".sig-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const role = btn.dataset.role as "secretary" | "approver";
      const mode = btn.dataset.mode as SignatureMode;
      if (role && mode) setSignatureMode(role, mode);
    });
  });

  preview.addEventListener("input", (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.isContentEditable) saveInlineEdit(target);
  });
  preview.addEventListener("focusout", (event) => {
    const target = event.target;
    if (target instanceof HTMLElement && target.dataset.editField) finishInlineEdit(target);
  });
  preview.addEventListener("keydown", (event) => {
    const target = event.target;
    if (event.key === "Enter" && target instanceof HTMLElement && target.dataset.editField !== "discussions") {
      event.preventDefault();
    }
  });

  minutesForm.addEventListener("input", () => {
    readForm();
    renderPreview();
    scheduleSave();
  });
  minutesForm.addEventListener("change", () => {
    readForm();
    renderPreview();
    scheduleSave();
  });

  byId("add-member").addEventListener("click", () => {
    draft.presentMembers.push("");
    drawAllLists();
    renderPreview();
    scheduleSave();
  });
  byId("add-guest").addEventListener("click", () => {
    draft.guests.push("");
    drawAllLists();
    renderPreview();
    scheduleSave();
  });
  const memberListDialog = byId<HTMLDialogElement>("member-list-dialog");
  const memberListInput = byId<HTMLTextAreaElement>("member-list-input");
  const memberListTitle = byId("member-list-title");
  const memberListDescription = byId("member-list-description");
  const importPastedList = byId<HTMLButtonElement>("import-paste-members");
  const memberListStatus = byId("member-list-status");
  let pasteTarget: "presentMembers" | "guests" = "presentMembers";
  const openPasteDialog = (target: "presentMembers" | "guests") => {
    pasteTarget = target;
    memberListInput.value = "";
    memberListStatus.textContent = "";
    memberListTitle.textContent = target === "presentMembers" ? "Paste present members" : "Paste guests";
    memberListDescription.textContent = "Paste one name per line. Numbering and bullets will be removed.";
    memberListInput.setAttribute("aria-label", target === "presentMembers" ? "Pasted member names" : "Pasted guest names");
    importPastedList.textContent = target === "presentMembers" ? "Add members" : "Add guests";
    memberListDialog.showModal();
    memberListInput.focus();
  };
  byId("paste-members").addEventListener("click", () => openPasteDialog("presentMembers"));
  byId("paste-guests").addEventListener("click", () => openPasteDialog("guests"));
  byId("cancel-paste-members").addEventListener("click", () => memberListDialog.close());
  importPastedList.addEventListener("click", () => {
    const names = memberListInput.value
      .split(/\r?\n/)
      .map((line) => line
        .trim()
        .replace(/^(?:(?:#?\d+\s*[.):\]-]|\(\d+\))[ \t]*|[•*–—-][ \t]*)+/, "")
        .trim())
      .filter(Boolean);

    if (!names.length) {
      memberListStatus.textContent = "Paste one name per line.";
      memberListInput.focus();
      return;
    }

    if (pasteTarget === "presentMembers") {
      draft.presentMembers = names;
      draft.presentCount = String(names.length);
      field<HTMLInputElement>("presentCount").value = draft.presentCount;
    } else {
      draft.guests = names;
    }
    drawAllLists();
    renderPreview();
    scheduleSave();
    memberListDialog.close();
  });
  byId("add-agenda").addEventListener("click", () => {
    draft.agendas.push("");
    drawAllLists();
    renderPreview();
    scheduleSave();
  });
  byId("add-discussion").addEventListener("click", () => {
    draft.discussions.push("");
    drawAllLists();
    renderPreview();
    scheduleSave();
  });

  byId("minutes-save").addEventListener("click", () => {
    readForm();
    saveMinutesDraft(draft);
    setStatus("Saved locally");
  });

  byId("minutes-export").addEventListener("click", () => {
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
    pageSelector: ".minutes-page",
    filename: () => `Meeting Minutes ${draft.date || ""} ${draft.meetingNumber || ""}.pdf`,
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

  byId("minutes-clear").addEventListener("click", () => {
    if (!window.confirm("Clear all meeting minutes data and signatures from this device?")) return;
    clearMinutesDraft();
    draft = emptyMinutes();
    syncFormFromDraft();
    (["secretary", "approver"] as const).forEach((role) => {
      const canvas = byId<HTMLCanvasElement>(`sig-canvas-${role}`);
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    });
    byId("minutes-validation-banner").hidden = true;
    setStatus("Cleared");
  });

  function syncFormFromDraft(): void {
    field<HTMLInputElement>("clubName").value = draft.clubName;
    field<HTMLInputElement>("sponsorClub").value = draft.sponsorClub;
    field<HTMLSelectElement>("meetingType").value = draft.meetingType;
    field<HTMLInputElement>("meetingNumber").value = draft.meetingNumber;
    field<HTMLInputElement>("date").value = draft.date;
    draft.time = normalizeTime(draft.time);
    field<HTMLInputElement>("time").value = draft.time;
    field<HTMLInputElement>("venue").value = draft.venue;
    field<HTMLInputElement>("presentCount").value = draft.presentCount;
    field<HTMLInputElement>("absentCount").value = draft.absentCount;
    field<HTMLInputElement>("secretaryName").value = draft.secretaryName;
    field<HTMLInputElement>("approverName").value = draft.approverName;
    field<HTMLInputElement>("presidentAbsent").checked = draft.presidentAbsent;
    byId<HTMLInputElement>("sig-typed-secretary").value = draft.secretarySignature.typedText;
    byId<HTMLInputElement>("sig-typed-approver").value = draft.approverSignature.typedText;
    updateDynamicLabels();
    drawAllLists();
    setSignatureMode("secretary", draft.secretarySignature.mode);
    setSignatureMode("approver", draft.approverSignature.mode);
    renderPreview();
  }

  setupCanvas("secretary");
  setupCanvas("approver");
  setupSignatureUpload("secretary");
  setupSignatureUpload("approver");
  setupSignatureTyped("secretary");
  setupSignatureTyped("approver");

  const loaded = loadMinutesDraft();
  if (loaded) {
    draft = {
      ...emptyMinutes(),
      ...loaded,
      secretarySignature: { ...emptyMinutes().secretarySignature, ...(loaded.secretarySignature ?? {}) },
      approverSignature: { ...emptyMinutes().approverSignature, ...(loaded.approverSignature ?? {}) },
    };
  }
  syncFormFromDraft();

  let resizeTimer: number | undefined;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(applyScale, 80);
  });
}
