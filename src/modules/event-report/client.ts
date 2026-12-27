import {
  committees,
  DEFAULT_LETTERHEAD_IMAGE,
  DEFAULT_LETTERHEAD_LABEL,
  emptyReport,
  eventStates,
  focusAreas,
  generateReportDraft,
  type EventReport,
  type EventState,
  type Guest,
} from "./model";
import { deleteDraft, loadDraft, saveDraft } from "./storage";

const A4_WIDTH_PX = 793.7;
const A4_HEIGHT_PX = 1122.5;

const form = document.querySelector<HTMLFormElement>("#report-form");
const byId = <T extends HTMLElement>(id: string) => {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) throw new Error(`Missing page element: ${id}`);
  return element as T;
};

if (form) {
  const reportForm = form;
  const shell = document.querySelector<HTMLElement>(".workspace-shell");
  const pages = byId<HTMLElement>("report-preview");
  const photosInput = byId<HTMLInputElement>("photos");
  const letterheadInput = byId<HTMLInputElement>("custom-letterhead");
  const history: EventReport[] = [];
  let draft = emptyReport();
  let activeEditor: Element | null = null;
  let saveTimer: number | undefined;
  let rerenderTimer: number | undefined;

  function field<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(name: string): T {
    const element = reportForm.elements.namedItem(name);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing report field: ${name}`);
    return element as T;
  }

  function snapshot(): EventReport {
    return {
      ...draft,
      letterhead: { ...draft.letterhead },
      sponsors: [...draft.sponsors],
      guests: draft.guests.map((guest) => ({ ...guest })),
      introduction: [...draft.introduction],
      projectSummary: [...draft.projectSummary],
      photos: [...draft.photos],
      feedback: [...draft.feedback],
      headings: { ...draft.headings },
    };
  }

  function beginEdit(target: Element): void {
    if (activeEditor === target) return;
    history.push(snapshot());
    if (history.length > 30) history.shift();
    activeEditor = target;
    byId<HTMLButtonElement>("undo-edit").disabled = false;
  }

  function status(message: string, state = ""): void {
    const item = byId<HTMLElement>("local-status");
    const dot = document.createElement("span");
    item.replaceChildren(dot, document.createTextNode(message));
    item.classList.toggle("saving", state === "saving");
    item.classList.toggle("save-error", state === "error");
  }

  function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("Could not read the selected image."));
      reader.onerror = () => reject(reader.error ?? new Error("Could not read the selected image."));
      reader.readAsDataURL(file);
    });
  }

  function activeLetterheadSrc(): string {
    return draft.letterhead.customImage || DEFAULT_LETTERHEAD_IMAGE;
  }

  function updateLetterheadUI(): void {
    const thumb = document.getElementById("letterhead-thumb") as HTMLImageElement | null;
    const name = document.getElementById("letterhead-active-name");
    const reset = document.getElementById("reset-letterhead");
    const isCustom = Boolean(draft.letterhead.customImage);
    if (thumb) thumb.src = activeLetterheadSrc();
    if (name) {
      name.textContent = isCustom
        ? (name.dataset.customLabel || "Custom uploaded letterhead")
        : DEFAULT_LETTERHEAD_LABEL;
    }
    if (reset) reset.hidden = !isCustom;
  }

  function updatePluralLabels(): void {
    const sponsorCount = draft.sponsors.filter((item) => item.trim()).length;
    byId("sponsor-label").textContent = sponsorCount > 1 ? "Sponsoring Organizations" : "Sponsoring Organization";
    const guestCount = draft.guests.filter((guest) => guest.name.trim()).length;
    const guestLabel = byId("guest-label");
    guestLabel.firstChild!.textContent = guestCount > 1 ? "Guests " : "Guest ";
  }

  function applySheetScale(): void {
    const stage = pages.parentElement;
    if (!stage) return;
    const style = window.getComputedStyle(stage);
    const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    const availableWidth = Math.max(260, stage.clientWidth - horizontalPadding);
    const scale = Math.min(1, availableWidth / A4_WIDTH_PX);
    pages.querySelectorAll<HTMLElement>(".report-page-slot").forEach((slot) => {
      slot.style.setProperty("--sheet-scale", scale.toFixed(4));
      slot.style.width = `${Math.round(A4_WIDTH_PX * scale)}px`;
      slot.style.height = `${Math.round(A4_HEIGHT_PX * scale)}px`;
    });
  }

  function makeInputRow(
    placeholder: string,
    value: string,
    binding: string,
    onRemove?: () => void,
  ): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "repeatable-row";
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 400;
    input.placeholder = placeholder;
    input.value = value;
    input.dataset.bindInput = binding;
    row.append(input);
    if (onRemove) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-row";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${placeholder.toLowerCase()}`);
      remove.addEventListener("click", () => onRemove());
      row.append(remove);
    }
    return row;
  }

  function drawSponsors(): void {
    const container = byId<HTMLDivElement>("sponsor-rows");
    container.replaceChildren();
    draft.sponsors.forEach((sponsor, index) => {
      container.append(makeInputRow("Organization name", sponsor, `sponsors.${index}`, () => {
        beginEdit(container);
        draft.sponsors.splice(index, 1);
        drawSponsors();
        updatePluralLabels();
        renderPreview();
        scheduleSave();
      }));
    });
  }

  function drawGuests(): void {
    const container = byId<HTMLDivElement>("guest-rows");
    container.replaceChildren();
    draft.guests.forEach((guest, index) => {
      const row = document.createElement("fieldset");
      row.className = "guest-row";
      row.innerHTML = `
        <legend class="sr-only">Guest ${index + 1}</legend>
        <label><span class="sr-only">Name</span><input data-guest="name" maxlength="120" placeholder="Name" /></label>
        <label><span class="sr-only">Designation</span><input data-guest="designation" maxlength="120" placeholder="Designation" /></label>
        <label><span class="sr-only">Club or organization</span><input data-guest="club" maxlength="120" placeholder="Club / org" /></label>
        <button type="button" class="remove-row" aria-label="Remove guest">×</button>`;
      row.querySelector<HTMLInputElement>('[data-guest="name"]')!.value = guest.name;
      row.querySelector<HTMLInputElement>('[data-guest="designation"]')!.value = guest.designation;
      row.querySelector<HTMLInputElement>('[data-guest="club"]')!.value = guest.club;
      row.querySelector<HTMLButtonElement>(".remove-row")!.addEventListener("click", () => {
        beginEdit(row);
        draft.guests.splice(index, 1);
        drawGuests();
        updatePluralLabels();
        renderPreview();
        scheduleSave();
      });
      container.append(row);
    });
  }

  function drawFeedback(): void {
    const feedback = byId<HTMLDivElement>("feedback-rows");
    feedback.replaceChildren();
    draft.feedback.forEach((point, index) => {
      const row = document.createElement("div");
      row.className = "feedback-row";
      const textarea = document.createElement("textarea");
      textarea.rows = 2;
      textarea.maxLength = 500;
      textarea.placeholder = "One feedback sentence";
      textarea.value = point;
      textarea.dataset.feedbackIndex = String(index);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-row";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "Remove feedback sentence");
      remove.addEventListener("click", () => {
        beginEdit(row);
        draft.feedback.splice(index, 1);
        drawFeedback();
        renderPreview();
        scheduleSave();
      });
      row.append(textarea, remove);
      feedback.append(row);
    });
  }

  function readForm(): EventReport {
    const sponsorValues = [...byId<HTMLDivElement>("sponsor-rows").querySelectorAll<HTMLInputElement>("input")]
      .map((input) => input.value.trim())
      .filter(Boolean);
    const guests = [...byId<HTMLDivElement>("guest-rows").querySelectorAll<HTMLFieldSetElement>(".guest-row")]
      .map((row): Guest => ({
        name: row.querySelector<HTMLInputElement>('[data-guest="name"]')?.value.trim() ?? "",
        designation: row.querySelector<HTMLInputElement>('[data-guest="designation"]')?.value.trim() ?? "",
        club: row.querySelector<HTMLInputElement>('[data-guest="club"]')?.value.trim() ?? "",
      }))
      .filter((guest) => guest.name || guest.designation || guest.club);
    const feedback = [...byId<HTMLDivElement>("feedback-rows").querySelectorAll<HTMLTextAreaElement>("textarea")]
      .map((input) => input.value.trim())
      .filter(Boolean);
    const rawState = field<HTMLSelectElement>("state").value;
    const state: EventState = eventStates.includes(rawState as EventState) ? rawState as EventState : "Organized";

    return {
      ...draft,
      letterhead: {
        mode: "custom",
        preset: field<HTMLSelectElement>("letterheadPreset").value as EventReport["letterhead"]["preset"],
        clubName: field<HTMLInputElement>("clubName").value.trim(),
        district: field<HTMLInputElement>("district").value.trim(),
        customImage: draft.letterhead.customImage,
      },
      projectNumber: field<HTMLInputElement>("projectNumber").value.trim(),
      eventTitle: field<HTMLInputElement>("eventTitle").value.trim(),
      date: field<HTMLInputElement>("date").value,
      time: field<HTMLInputElement>("time").value.trim(),
      location: field<HTMLInputElement>("location").value.trim(),
      collaboratedWith: field<HTMLInputElement>("collaboratedWith").value.trim(),
      committee: field<HTMLSelectElement>("committee").value,
      sponsors: sponsorValues,
      guests,
      areaOfFocus: field<HTMLSelectElement>("areaOfFocus").value as EventReport["areaOfFocus"],
      state,
      theme: field<HTMLInputElement>("theme").value.trim(),
      whatHow: field<HTMLTextAreaElement>("whatHow").value.trim(),
      outcome: field<HTMLTextAreaElement>("outcome").value.trim(),
      introduction: draft.introduction,
      projectSummary: draft.projectSummary,
      feedback,
      photos: draft.photos,
      headings: {
        about: field<HTMLInputElement>("headingAbout").value.trim(),
        introduction: field<HTMLInputElement>("headingIntroduction").value.trim(),
        summary: field<HTMLInputElement>("headingSummary").value.trim(),
        photos: field<HTMLInputElement>("headingPhotos").value.trim(),
        feedback: field<HTMLInputElement>("headingFeedback").value.trim(),
      },
    };
  }

  function editable(element: HTMLElement, dataField: string, text: string, placeholder = ""): HTMLElement {
    element.textContent = text;
    element.contentEditable = "true";
    element.dataset.field = dataField;
    element.setAttribute("role", "textbox");
    element.setAttribute("aria-label", placeholder || dataField);
    if (placeholder) element.dataset.placeholder = placeholder;
    return element;
  }

  function addPage(): HTMLElement {
    const slot = document.createElement("div");
    slot.className = "report-page-slot";

    const page = document.createElement("section");
    page.className = "report-page";
    page.setAttribute("aria-label", "Event report A4 page");

    const image = document.createElement("img");
    image.className = "report-letterhead-image";
    image.src = activeLetterheadSrc();
    image.alt = "";
    image.draggable = false;
    image.setAttribute("aria-hidden", "true");

    const body = document.createElement("div");
    body.className = "report-body";
    page.append(image, body);
    slot.append(page);
    pages.append(slot);
    return body;
  }

  function addBlock(body: HTMLElement, block: HTMLElement): HTMLElement {
    body.append(block);
    if (body.scrollHeight > body.clientHeight + 1 && body.children.length > 1) {
      block.remove();
      body = addPage();
      body.append(block);
    }
    return body;
  }

  function addMetaRow(body: HTMLElement, label: string, value: string, dataField: string): HTMLElement {
    const row = document.createElement("div");
    row.className = "metadata-row";
    const term = document.createElement("span");
    term.className = "metadata-label";
    term.textContent = label;
    const description = editable(document.createElement("span"), dataField, value, label);
    description.className = "metadata-value";
    row.append(term, description);
    return addBlock(body, row);
  }

  function addPhotoGrid(body: HTMLElement): HTMLElement {
    const heading = editable(document.createElement("h3"), "headings.photos", draft.headings.photos, "Photos heading");
    heading.className = "report-section-heading";
    body = addBlock(body, heading);
    const sizes: number[] = [];
    let remaining = draft.photos.length;
    if (remaining === 4) sizes.push(2, 2);
    else if (remaining === 5) sizes.push(3, 2);
    else {
      if (remaining >= 7 && remaining % 3 === 1) {
        sizes.push(4);
        remaining -= 4;
      }
      while (remaining >= 3) {
        sizes.push(3);
        remaining -= 3;
      }
      if (remaining) sizes.push(remaining);
    }
    let imageIndex = 0;
    for (const columns of sizes) {
      const grid = document.createElement("div");
      grid.className = "report-photo-grid";
      grid.dataset.columns = String(columns);
      if (columns === 2 && sizes.length > 1) grid.classList.add("photo-grid-centered");
      for (let column = 0; column < columns; column += 1) {
        const image = document.createElement("img");
        image.src = draft.photos[imageIndex];
        image.alt = `Project photo ${imageIndex + 1}`;
        image.draggable = false;
        grid.append(image);
        imageIndex += 1;
      }
      body = addBlock(body, grid);
    }
    return body;
  }

  function dateWithOrdinal(isoDate: string): string {
    if (!isoDate) return "";
    const [year, month, day] = isoDate.split("-").map(Number);
    if (!year || !month || !day) return "";
    const suffix = day % 100 >= 11 && day % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] ?? "th");
    const monthName = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
    return `${monthName} ${day}${suffix}, ${year}`;
  }

  function renderPreview(): void {
    pages.replaceChildren();
    letterheadInput.required = false;
    updateLetterheadUI();
    updatePluralLabels();

    let body = addPage();

    const title = editable(document.createElement("h1"), "eventTitle", draft.eventTitle, "Event title");
    title.className = "report-title report-quoted";
    body = addBlock(body, title);

    body = addMetaRow(body, "Project no:", draft.projectNumber, "projectNumber");

    const dateRow = document.createElement("div");
    dateRow.className = "metadata-row";
    const dateTerm = document.createElement("span");
    dateTerm.className = "metadata-label";
    dateTerm.textContent = "Date:";
    const dateValue = document.createElement("button");
    dateValue.type = "button";
    dateValue.className = "metadata-value metadata-date-trigger";
    dateValue.textContent = dateWithOrdinal(draft.date) || "Select date";
    dateValue.classList.toggle("is-placeholder", !draft.date);
    dateValue.setAttribute("aria-label", "Change event date");
    dateValue.addEventListener("click", () => {
      if (window.innerWidth < 1024) setMobileTab("edit");
      const dateInput = field<HTMLInputElement>("date");
      dateInput.scrollIntoView({ behavior: "smooth", block: "center" });
      dateInput.focus();
      if ("showPicker" in dateInput && typeof dateInput.showPicker === "function") {
        try {
          dateInput.showPicker();
        } catch {
          // Fallback to focused input.
        }
      }
    });
    dateRow.append(dateTerm, dateValue);
    body = addBlock(body, dateRow);

    if (draft.time) body = addMetaRow(body, "Time:", draft.time, "time");
    body = addMetaRow(body, "Location:", draft.location, "location");
    body = addMetaRow(body, "Specified Committee:", draft.committee, "committee");
    if (draft.collaboratedWith) body = addMetaRow(body, "Collaborated with:", draft.collaboratedWith, "collaboratedWith");

    const sponsors = draft.sponsors.filter((sponsor) => sponsor.trim());
    if (sponsors.length) {
      const list = document.createElement("div");
      list.className = "numbered-meta";
      const label = document.createElement("span");
      label.className = "metadata-label";
      label.textContent = sponsors.length > 1 ? "Sponsoring Organizations:" : "Sponsoring Organization:";
      const items = document.createElement("ol");
      sponsors.forEach((sponsor, index) => {
        const item = document.createElement("li");
        item.append(editable(document.createElement("span"), `sponsors.${index}`, sponsor, "Organization name"));
        items.append(item);
      });
      list.append(label, items);
      body = addBlock(body, list);
    }

    const guests = draft.guests.filter((guest) => guest.name.trim());
    if (guests.length) {
      const list = document.createElement("div");
      list.className = "numbered-meta";
      const label = document.createElement("span");
      label.className = "metadata-label";
      label.textContent = guests.length > 1 ? "Guests:" : "Guest:";
      const items = document.createElement("ol");
      guests.forEach((guest, index) => {
        const item = document.createElement("li");
        item.append(editable(document.createElement("span"), `guests.${index}.name`, guest.name, "Guest name"));
        if (guest.designation) {
          item.append(document.createTextNode(" - "), editable(document.createElement("span"), `guests.${index}.designation`, guest.designation, "Guest designation"));
        }
        if (guest.club) {
          item.append(document.createTextNode(", "), editable(document.createElement("span"), `guests.${index}.club`, guest.club, "Guest club or organization"));
        }
        items.append(item);
      });
      list.append(label, items);
      body = addBlock(body, list);
    }

    body = addMetaRow(body, "Area of Focus:", draft.areaOfFocus, "areaOfFocus");
    body = addMetaRow(body, "State:", draft.state, "state");

    const about = document.createElement("h2");
    about.className = "report-about";
    const aboutTitle = editable(document.createElement("span"), "eventTitle", draft.eventTitle, "Event title");
    aboutTitle.className = "report-quoted";
    about.append(
      editable(document.createElement("span"), "headings.about", draft.headings.about, "About heading"),
      document.createTextNode(" "),
      aboutTitle,
    );
    body = addBlock(body, about);

    const introHeading = editable(document.createElement("h3"), "headings.introduction", draft.headings.introduction, "Introduction heading");
    introHeading.className = "report-section-heading";
    body = addBlock(body, introHeading);

    const introParagraph = document.createElement("p");
    introParagraph.className = "report-copy report-intro-paragraph";
    draft.introduction.forEach((sentence, index) => {
      if (index > 0) introParagraph.append(document.createTextNode(" "));
      const span = editable(document.createElement("span"), `introduction.${index}`, sentence, `Sentence ${index + 1}`);
      span.className = "intro-sentence";
      introParagraph.append(span);
    });
    body = addBlock(body, introParagraph);

    const summaryHeading = editable(document.createElement("h3"), "headings.summary", draft.headings.summary, "Project summary heading");
    summaryHeading.className = "report-section-heading";
    body = addBlock(body, summaryHeading);
    draft.projectSummary.forEach((paragraphText, index) => {
      const paragraph = editable(document.createElement("p"), `projectSummary.${index}`, paragraphText, `Summary paragraph ${index + 1}`);
      paragraph.className = "report-copy";
      body = addBlock(body, paragraph);
    });

    if (draft.photos.length) body = addPhotoGrid(body);
    else {
      const heading = editable(document.createElement("h3"), "headings.photos", draft.headings.photos, "Photos heading");
      heading.className = "report-section-heading";
      body = addBlock(body, heading);
    }

    if (draft.feedback.length) {
      const heading = editable(document.createElement("h3"), "headings.feedback", draft.headings.feedback, "Feedback heading");
      heading.className = "report-section-heading";
      body = addBlock(body, heading);
      const feedbackList = document.createElement("ol");
      feedbackList.className = "feedback-list";
      draft.feedback.forEach((sentence, index) => {
        const item = editable(document.createElement("li"), `feedback.${index}`, sentence, `Feedback sentence ${index + 1}`);
        feedbackList.append(item);
      });
      body = addBlock(body, feedbackList);
    }

    applySheetScale();
  }

  function scheduleRerender(delay = 220): void {
    window.clearTimeout(rerenderTimer);
    rerenderTimer = window.setTimeout(() => {
      if (activeEditor && pages.contains(activeEditor)) return;
      renderPreview();
    }, delay);
  }

  function buildPhotoThumbnails(): void {
    const container = byId<HTMLDivElement>("photo-thumbnails");
    container.replaceChildren();
    draft.photos.forEach((source, index) => {
      const tile = document.createElement("div");
      tile.className = "photo-thumb";
      const image = document.createElement("img");
      image.src = source;
      image.alt = `Project photo ${index + 1}`;
      image.draggable = false;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-photo";
      remove.setAttribute("aria-label", `Remove photo ${index + 1}`);
      remove.textContent = "×";
      remove.addEventListener("click", () => {
        beginEdit(tile);
        draft.photos.splice(index, 1);
        buildPhotoThumbnails();
        renderPreview();
        scheduleSave();
      });
      tile.append(image, remove);
      container.append(tile);
    });
    byId("photo-count").textContent = `${draft.photos.length} / 3 photos`;
    byId("photo-count").classList.toggle("complete", draft.photos.length >= 3);
    byId<HTMLElement>("photos-error").textContent = draft.photos.length < 3
      ? `Add ${3 - draft.photos.length} more ${3 - draft.photos.length === 1 ? "photo" : "photos"} before export.`
      : "";
  }

  function syncFormBinding(dataField: string, text: string): void {
    const direct: Record<string, string> = {
      eventTitle: "eventTitle",
      projectNumber: "projectNumber",
      time: "time",
      location: "location",
      committee: "committee",
      collaboratedWith: "collaboratedWith",
      areaOfFocus: "areaOfFocus",
      state: "state",
      "headings.about": "headingAbout",
      "headings.introduction": "headingIntroduction",
      "headings.summary": "headingSummary",
      "headings.photos": "headingPhotos",
      "headings.feedback": "headingFeedback",
    };
    if (direct[dataField]) {
      const input = field<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(direct[dataField]);
      if (input.tagName === "SELECT") {
        const optionExists = [...(input as HTMLSelectElement).options].some((opt) => opt.value === text);
        if (optionExists) input.value = text;
      } else {
        input.value = text;
      }
      return;
    }
    const [collection, rawIndex, property] = dataField.split(".");
    const index = Number(rawIndex);
    if (collection === "introduction" || collection === "projectSummary") return;
    if (collection === "sponsors") {
      const inputs = byId<HTMLDivElement>("sponsor-rows").querySelectorAll<HTMLInputElement>("input");
      if (inputs[index]) inputs[index].value = text;
    } else if (collection === "guests" && property) {
      const row = byId<HTMLDivElement>("guest-rows").querySelectorAll<HTMLFieldSetElement>(".guest-row")[index];
      const input = row?.querySelector<HTMLInputElement>(`[data-guest="${property}"]`);
      if (input) input.value = text;
    } else if (collection === "feedback") {
      const input = byId<HTMLDivElement>("feedback-rows").querySelectorAll<HTMLTextAreaElement>("textarea")[index];
      if (input) input.value = text;
    }
  }

  function setBoundValue(dataField: string, text: string): void {
    const [collection, rawIndex, property] = dataField.split(".");
    const index = Number(rawIndex);
    if (collection === "introduction") draft.introduction[index] = text;
    else if (collection === "projectSummary") draft.projectSummary[index] = text;
    else if (collection === "sponsors") draft.sponsors[index] = text;
    else if (collection === "guests" && property && draft.guests[index]) draft.guests[index][property as keyof Guest] = text;
    else if (collection === "feedback") draft.feedback[index] = text;
    else if (collection === "headings" && rawIndex && rawIndex in draft.headings) draft.headings[rawIndex as keyof EventReport["headings"]] = text;
    else if (dataField === "eventTitle") draft.eventTitle = text;
    else if (dataField === "projectNumber") draft.projectNumber = text;
    else if (dataField === "time") draft.time = text;
    else if (dataField === "location") draft.location = text;
    else if (dataField === "committee" && committees.includes(text as (typeof committees)[number])) draft.committee = text;
    else if (dataField === "areaOfFocus" && focusAreas.includes(text as (typeof focusAreas)[number])) draft.areaOfFocus = text as EventReport["areaOfFocus"];
    else if (dataField === "state" && eventStates.includes(text as EventState)) draft.state = text as EventState;
    else if (dataField === "collaboratedWith") draft.collaboratedWith = text;
    syncFormBinding(dataField, text);
    updatePluralLabels();
  }

  function normalizedDraft(value: unknown): EventReport {
    const base = emptyReport();
    if (!value || typeof value !== "object") return base;
    const source = value as Record<string, unknown>;
    const oldLetterhead = source.letterhead && typeof source.letterhead === "object"
      ? source.letterhead as Record<string, unknown>
      : {};
    const customImage = typeof oldLetterhead.customImage === "string"
      ? oldLetterhead.customImage
      : typeof oldLetterhead.image === "string" ? oldLetterhead.image : "";
    const preset = oldLetterhead.preset === "rotaract" ? "rotaract" : "interact";
    const sponsors = Array.isArray(source.sponsors)
      ? source.sponsors.filter((item): item is string => typeof item === "string")
      : typeof source.sponsors === "string" && source.sponsors ? [source.sponsors] : [];
    const guests = Array.isArray(source.guests)
      ? source.guests.filter((item): item is Guest => Boolean(
        item && typeof item === "object" && "name" in item && "designation" in item && "club" in item,
      ))
      : [];
    const introduction = Array.isArray(source.introduction)
      ? source.introduction.filter((item): item is string => typeof item === "string")
      : typeof source.introduction === "string" ? source.introduction.split(/\n+/).slice(0, 6) : [];
    const existingSummary = Array.isArray(source.projectSummary)
      ? source.projectSummary.filter((item): item is string => typeof item === "string").slice(0, 3)
      : typeof source.summary === "string" ? [source.summary, "", ""] : [];
    const headings = source.headings && typeof source.headings === "object"
      ? source.headings as Partial<EventReport["headings"]>
      : {};
    const oldHighlights = typeof source.highlights === "string" ? source.highlights : "";
    const legacyState = source.participationMode === "Participated" ? "Collaborated" : "Organized";
    const state: EventState = eventStates.includes(source.state as EventState)
      ? source.state as EventState
      : legacyState;

    return {
      ...base,
      projectNumber: typeof source.projectNumber === "string" ? source.projectNumber : "",
      eventTitle: typeof source.eventTitle === "string" ? source.eventTitle : "",
      date: typeof source.date === "string" ? source.date : "",
      time: typeof source.time === "string" ? source.time : "",
      location: typeof source.location === "string" ? source.location : typeof source.venue === "string" ? source.venue : "",
      collaboratedWith: typeof source.collaboratedWith === "string" ? source.collaboratedWith : "",
      committee: typeof source.committee === "string" ? source.committee : "",
      areaOfFocus: focusAreas.includes(source.areaOfFocus as EventReport["areaOfFocus"]) ? source.areaOfFocus as EventReport["areaOfFocus"] : "None",
      state,
      letterhead: {
        mode: "custom",
        preset,
        clubName: typeof oldLetterhead.clubName === "string" ? oldLetterhead.clubName : base.letterhead.clubName,
        district: typeof oldLetterhead.district === "string" ? oldLetterhead.district : base.letterhead.district,
        customImage,
      },
      sponsors,
      guests,
      theme: typeof source.theme === "string" ? source.theme : "",
      whatHow: typeof source.whatHow === "string" ? source.whatHow : "",
      outcome: typeof source.outcome === "string" ? source.outcome : "",
      introduction: Array.from({ length: Math.min(6, Math.max(5, introduction.length)) }, (_, index) => introduction[index] ?? ""),
      projectSummary: Array.from({ length: 3 }, (_, index) => existingSummary[index] ?? ""),
      photos: Array.isArray(source.photos) ? source.photos.filter((item): item is string => typeof item === "string") : [],
      feedback: Array.isArray(source.feedback)
        ? source.feedback.filter((item): item is string => typeof item === "string")
        : typeof source.feedback === "string" ? source.feedback.split(/\n+/).filter(Boolean) : oldHighlights ? oldHighlights.split(/\n+/).filter(Boolean) : [],
      headings: {
        about: headings.about ?? base.headings.about,
        introduction: headings.introduction ?? base.headings.introduction,
        summary: headings.summary ?? base.headings.summary,
        photos: headings.photos ?? base.headings.photos,
        feedback: headings.feedback ?? base.headings.feedback,
      },
    };
  }

  function setFormFromDraft(value: unknown): void {
    draft = normalizedDraft(value);
    const values: Record<string, string> = {
      projectNumber: draft.projectNumber,
      eventTitle: draft.eventTitle,
      date: draft.date,
      time: draft.time,
      location: draft.location,
      collaboratedWith: draft.collaboratedWith,
      clubName: draft.letterhead.clubName,
      district: draft.letterhead.district,
      theme: draft.theme,
      whatHow: draft.whatHow,
      outcome: draft.outcome,
      letterheadMode: "custom",
      letterheadPreset: draft.letterhead.preset,
      committee: draft.committee,
      areaOfFocus: draft.areaOfFocus,
      state: draft.state,
      headingAbout: draft.headings.about,
      headingIntroduction: draft.headings.introduction,
      headingSummary: draft.headings.summary,
      headingPhotos: draft.headings.photos,
      headingFeedback: draft.headings.feedback,
    };
    for (const [name, val] of Object.entries(values)) {
      const el = reportForm.elements.namedItem(name);
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        el.value = val;
      }
    }
    drawSponsors();
    drawGuests();
    drawFeedback();
    buildPhotoThumbnails();
    renderPreview();
  }

  function scheduleSave(): void {
    window.clearTimeout(saveTimer);
    status("Saving locally…", "saving");
    saveTimer = window.setTimeout(async () => {
      try {
        await saveDraft(draft);
        status("Saved locally");
      } catch (error) {
        status("Save failed", "error");
        console.error("BoardKit could not save this report.", error);
      }
    }, 350);
  }

  function ensureGeneratedNarrative(): void {
    const hasIntro = draft.introduction.slice(0, 5).some((s) => s.trim());
    const hasSummary = draft.projectSummary.some((p) => p.trim());
    if (!hasIntro || !hasSummary) {
      const generated = generateReportDraft(draft);
      if (!hasIntro) draft.introduction = generated.introduction;
      if (!hasSummary) draft.projectSummary = generated.projectSummary;
    }
  }

  function setMobileTab(tab: "edit" | "photos" | "preview" | "export"): void {
    if (shell) shell.dataset.mobileView = tab;
    document.querySelectorAll<HTMLButtonElement>(".mobile-tab").forEach((button) => {
      const active = button.dataset.tab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    if (tab === "preview") {
      window.requestAnimationFrame(applySheetScale);
    }
  }

  function validate(): boolean {
    let valid = true;
    const requiredFields = ["projectNumber", "eventTitle", "date", "location", "committee", "state", "whatHow"];
    for (const name of requiredFields) {
      const input = field<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(name);
      const missing = !input.value.trim();
      input.setAttribute("aria-invalid", missing ? "true" : "false");
      const error = reportForm.querySelector<HTMLElement>(`[data-error="${name}"]`);
      if (error) error.textContent = missing ? "This field is required." : "";
      if (missing) valid = false;
    }
    const letterheadError = byId<HTMLElement>("letterhead-error");
    const letterheadMissing = !activeLetterheadSrc();
    letterheadError.textContent = letterheadMissing ? "Upload your club letterhead image before exporting." : "";
    if (letterheadMissing) valid = false;

    const photosError = byId<HTMLElement>("photos-error");
    photosError.textContent = draft.photos.length < 3 ? `Add at least 3 photos. You have ${draft.photos.length}.` : "";
    if (draft.photos.length < 3) valid = false;

    if (!valid) {
      const invalid = reportForm.querySelector<HTMLElement>('[aria-invalid="true"], .letterhead-error:not(:empty), #photos-error:not(:empty)');
      if (invalid && window.innerWidth < 1024) {
        if (invalid.closest('[data-group="photos"]')) setMobileTab("photos");
        else setMobileTab("edit");
      }
      invalid?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (invalid instanceof HTMLInputElement || invalid instanceof HTMLTextAreaElement || invalid instanceof HTMLSelectElement) {
        invalid.focus();
      }
    }
    return valid;
  }

  // Mobile bottom navigation tabs
  document.querySelectorAll<HTMLButtonElement>(".mobile-tab").forEach((button) => {
    button.addEventListener("click", () => {
      const tab = button.dataset.tab as "edit" | "photos" | "preview" | "export";
      if (tab) setMobileTab(tab);
    });
  });

  // Form focus/edit tracking
  reportForm.addEventListener("focusin", (event) => {
    if (event.target instanceof Element) beginEdit(event.target);
  });
  reportForm.addEventListener("focusout", (event) => {
    if (event.target === activeEditor) activeEditor = null;
  });

  // Inline live preview editing (text fields only, letterhead locked)
  pages.addEventListener("focusin", (event) => {
    if (event.target instanceof HTMLElement && event.target.dataset.field) {
      beginEdit(event.target);
    }
  });
  pages.addEventListener("paste", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.dataset.field) return;
    event.preventDefault();
    const plain = event.clipboardData?.getData("text/plain") ?? "";
    const sanitized = plain.replace(/\r?\n+/g, " ");
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    selection.deleteFromDocument();
    const node = document.createTextNode(sanitized);
    selection.getRangeAt(0).insertNode(node);
    selection.collapse(node, node.length);
    target.dispatchEvent(new Event("input", { bubbles: true }));
  });
  pages.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.dataset.field) return;
    if (!activeEditor) beginEdit(target);
    const dataField = target.dataset.field;
    const text = target.innerText.replace(/\u00a0/g, " ").trim();
    setBoundValue(dataField, text);
    pages.querySelectorAll<HTMLElement>(`[data-field="${CSS.escape(dataField)}"]`).forEach((node) => {
      if (node !== target) node.textContent = text;
    });
    scheduleSave();
  });
  pages.addEventListener("focusout", (event) => {
    if (event.target === activeEditor) {
      activeEditor = null;
      scheduleRerender(180);
    }
  });

  // Form -> preview sync (debounced)
  reportForm.addEventListener("input", () => {
    draft = readForm();
    scheduleRerender(120);
    scheduleSave();
  });
  reportForm.addEventListener("change", () => {
    draft = readForm();
    renderPreview();
    scheduleSave();
  });

  byId("add-sponsor").addEventListener("click", () => {
    beginEdit(byId("add-sponsor"));
    draft = readForm();
    draft.sponsors.push("");
    drawSponsors();
    updatePluralLabels();
    scheduleSave();
    byId<HTMLDivElement>("sponsor-rows").querySelector<HTMLInputElement>("input:last-of-type")?.focus();
  });
  byId("add-guest").addEventListener("click", () => {
    beginEdit(byId("add-guest"));
    draft = readForm();
    draft.guests.push({ name: "", designation: "", club: "" });
    drawGuests();
    updatePluralLabels();
    scheduleSave();
    byId<HTMLDivElement>("guest-rows").querySelector<HTMLInputElement>(".guest-row:last-child input")?.focus();
  });
  byId("add-feedback").addEventListener("click", () => {
    beginEdit(byId("add-feedback"));
    draft = readForm();
    draft.feedback.push("");
    drawFeedback();
    scheduleSave();
    byId<HTMLDivElement>("feedback-rows").querySelector<HTMLTextAreaElement>("textarea:last-of-type")?.focus();
  });

  byId("generate-draft").addEventListener("click", () => {
    const aiMessage = byId<HTMLElement>("ai-status");
    draft = readForm();
    if (!draft.whatHow.trim()) {
      const whatHowInput = field<HTMLTextAreaElement>("whatHow");
      whatHowInput.setAttribute("aria-invalid", "true");
      const error = reportForm.querySelector<HTMLElement>('[data-error="whatHow"]');
      if (error) error.textContent = "Add a short note on what was done & how first.";
      whatHowInput.focus();
      return;
    }
    beginEdit(byId("generate-draft"));
    const generated = generateReportDraft(draft);
    draft.introduction = generated.introduction;
    draft.projectSummary = generated.projectSummary;
    renderPreview();
    scheduleSave();
    aiMessage.textContent = "Draft generated. Click any text inside the A4 preview to edit.";
    if (window.innerWidth < 1024) setMobileTab("preview");
  });

  letterheadInput.addEventListener("change", async () => {
    const file = letterheadInput.files?.[0];
    if (!file) return;
    beginEdit(letterheadInput);
    try {
      if (!file.type.startsWith("image/") || file.size > 12_000_000) throw new Error("Choose a letterhead image smaller than 12 MB.");
      draft.letterhead.customImage = await fileToDataUrl(file);
      draft.letterhead.mode = "custom";
      const nameEl = document.getElementById("letterhead-active-name");
      if (nameEl) nameEl.dataset.customLabel = file.name;
      byId("letterhead-file-hint").textContent = `Uploaded: ${file.name}`;
      renderPreview();
      scheduleSave();
    } catch (error) {
      byId("letterhead-file-hint").textContent = error instanceof Error ? error.message : "Could not load this image.";
    } finally {
      letterheadInput.value = "";
    }
  });
  document.getElementById("reset-letterhead")?.addEventListener("click", () => {
    beginEdit(byId("reset-letterhead"));
    draft.letterhead.customImage = "";
    draft.letterhead.mode = "custom";
    const nameEl = document.getElementById("letterhead-active-name");
    if (nameEl) delete nameEl.dataset.customLabel;
    byId("letterhead-file-hint").textContent = "Reset to the default Interact Club of Devbhumi letterhead.";
    renderPreview();
    scheduleSave();
  });

  photosInput.addEventListener("change", async () => {
    const selected = [...(photosInput.files ?? [])];
    photosInput.value = "";
    const files = selected.filter((file) => file.type.startsWith("image/") && file.size <= 8_000_000);
    if (files.length !== selected.length) byId("photos-error").textContent = "Some images were skipped. Each must be smaller than 8 MB.";
    if (!files.length) return;
    beginEdit(photosInput);
    try {
      const added = await Promise.all(files.map(fileToDataUrl));
      draft = readForm();
      draft.photos.push(...added);
      buildPhotoThumbnails();
      renderPreview();
      scheduleSave();
    } catch (error) {
      byId("photos-error").textContent = error instanceof Error ? error.message : "Could not load the selected images.";
    }
  });

  byId("undo-edit").addEventListener("click", () => {
    const previous = history.pop();
    if (!previous) return;
    activeEditor = null;
    setFormFromDraft(previous);
    byId<HTMLButtonElement>("undo-edit").disabled = history.length === 0;
    scheduleSave();
  });

  byId("save-draft").addEventListener("click", async () => {
    window.clearTimeout(saveTimer);
    draft = readForm();
    try {
      await saveDraft(draft);
      status("Saved locally");
    } catch (error) {
      status("Save failed", "error");
      console.error("BoardKit could not save this report.", error);
    }
  });

  byId("print-report").addEventListener("click", async () => {
    draft = readForm();
    if (draft.whatHow.trim()) ensureGeneratedNarrative();
    renderPreview();
    if (!validate()) return;
    try {
      await Promise.all([...pages.querySelectorAll("img")].map((image) => image.decode()));
      window.print();
    } catch (error) {
      console.error("A report image could not be prepared for printing.", error);
      window.alert("A report image could not be prepared. Please re-upload the letterhead or photos and try again.");
    }
  });

  byId("clear-draft").addEventListener("click", async () => {
    if (!window.confirm("Clear this report and its saved images from this device?")) return;
    try {
      await deleteDraft();
      history.length = 0;
      byId<HTMLButtonElement>("undo-edit").disabled = true;
      setFormFromDraft(emptyReport());
      status("Report cleared");
    } catch (error) {
      console.error("BoardKit could not clear the saved report.", error);
      window.alert("The saved report could not be cleared. Please try again.");
    }
  });

  function splitIntoParagraphs(text: string): string[] {
    const cleaned = text.replace(/\r\n/g, "\n").trim();
    const chunks = cleaned.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean);
    if (chunks.length >= 3) return [chunks[0], chunks[1], chunks.slice(2).join("\n\n")];
    const lines = cleaned.split(/\n+/).map((item) => item.trim()).filter(Boolean);
    if (lines.length >= 3) return [lines[0], lines[1], lines.slice(2).join(" ")];
    return Array.from({ length: 3 }, (_, index) => chunks[index] ?? draft.projectSummary[index] ?? "");
  }

  function splitIntoSentences(text: string, targetCount: number): string[] {
    const cleaned = text.replace(/\r\n/g, "\n").trim();
    const lines = cleaned.split(/\n+/).map((item) => item.trim()).filter(Boolean);
    if (lines.length >= 5) return lines.slice(0, Math.min(6, targetCount));
    const sentences = cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)?.map((item) => item.trim()).filter(Boolean) ?? [];
    const source = sentences.length >= 5 ? sentences : lines;
    const count = Math.min(6, Math.max(5, targetCount, source.length));
    return Array.from({ length: count }, (_, index) => source[index] ?? draft.introduction[index] ?? "");
  }

  byId("polish-report").addEventListener("click", async () => {
    const message = byId<HTMLElement>("ai-status");
    const endpoint = import.meta.env.PUBLIC_AI_PROXY_URL?.trim().replace(/\/+$/, "");
    if (!endpoint) {
      message.textContent = "AI polishing is not connected. Set PUBLIC_AI_PROXY_URL and rebuild the app.";
      return;
    }
    draft = readForm();
    if (!draft.eventTitle || !draft.date || !draft.location) {
      message.textContent = "Fill in event title, date, and location before polishing.";
      return;
    }
    if (!draft.whatHow.trim() && (!draft.projectSummary.every((p) => p.trim()) || !draft.introduction.slice(0, 5).every((s) => s.trim()))) {
      message.textContent = "Add a short note on what was done & how first.";
      return;
    }
    ensureGeneratedNarrative();
    const button = byId<HTMLButtonElement>("polish-report");
    beginEdit(button);
    button.disabled = true;
    message.textContent = "Polishing wording…";
    try {
      const response = await fetch(`${endpoint}/api/polish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectNumber: draft.projectNumber,
          eventTitle: draft.eventTitle,
          date: draft.date,
          time: draft.time,
          venue: draft.location,
          participationMode: draft.state === "Collaborated" ? "Participated" : "Hosted",
          collaboratedWith: draft.collaboratedWith,
          committee: draft.committee,
          sponsors: draft.sponsors.filter(Boolean).join(", "),
          areaOfFocus: draft.areaOfFocus,
          guests: draft.guests.map((guest) => ({
            name: guest.name,
            designation: guest.designation,
            club: guest.club,
          })),
          summary: draft.projectSummary.join("\n\n"),
          highlights: draft.introduction.filter(Boolean).join("\n"),
          feedback: draft.feedback.filter(Boolean).join("\n"),
        }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const messageText = typeof result === "object" && result !== null && "error" in result
          && typeof result.error === "object" && result.error !== null && "message" in result.error
          ? String(result.error.message)
          : `The AI proxy returned ${response.status}.`;
        throw new Error(messageText);
      }
      if (!result || typeof result !== "object") {
        throw new Error("The AI proxy returned an invalid draft.");
      }
      const payload = result as Record<string, unknown>;
      if (typeof payload.summary === "string" && typeof payload.highlights === "string") {
        draft.projectSummary = splitIntoParagraphs(payload.summary);
        draft.introduction = splitIntoSentences(payload.highlights, draft.introduction.length);
      } else if (
        Array.isArray(payload.introduction) && payload.introduction.every((item) => typeof item === "string")
        && Array.isArray(payload.projectSummary) && payload.projectSummary.length === 3
        && payload.projectSummary.every((item) => typeof item === "string")
      ) {
        draft.introduction = Array.from({ length: Math.min(6, Math.max(5, payload.introduction.length)) }, (_, index) => (payload.introduction as string[])[index] ?? "");
        draft.projectSummary = payload.projectSummary as string[];
      } else {
        throw new Error("The AI proxy returned an invalid draft.");
      }
      setFormFromDraft(draft);
      scheduleSave();
      message.textContent = "Draft polished. Review the wording and facts.";
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : "Could not polish the report.";
    } finally {
      button.disabled = false;
    }
  });

  let resizeTimer: number | undefined;
  window.addEventListener("resize", () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(applySheetScale, 80);
  });

  setFormFromDraft(draft);
  void loadDraft().then((saved) => {
    if (saved) setFormFromDraft(saved);
  }).catch((error: unknown) => {
    console.error("BoardKit could not load its saved report.", error);
    status("Storage error", "error");
  });
}
