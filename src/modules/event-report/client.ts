import {
  committees,
  DEFAULT_LETTERHEAD_IMAGE,
  DEFAULT_LETTERHEAD_LABEL,
  emptyReport,
  focusAreas,
  generateReportDraft,
  type EventReport,
  type Guest,
  type OfficerSignOff,
} from "./model";
import { deleteDraft, loadDraft, saveDraft } from "./storage";

const form = document.querySelector<HTMLFormElement>("#report-form");
const byId = <T extends HTMLElement>(id: string) => {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) throw new Error(`Missing page element: ${id}`);
  return element as T;
};

if (form) {
  const reportForm = form;
  const pages = byId<HTMLElement>("report-preview");
  const photosInput = byId<HTMLInputElement>("photos");
  const letterheadInput = byId<HTMLInputElement>("custom-letterhead");
  const history: EventReport[] = [];
  let draft = emptyReport();
  let activeEditor: Element | null = null;
  let saveTimer: number | undefined;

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
      signOff: { ...draft.signOff },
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
    item.innerHTML = `<span></span>${message}`;
    item.classList.toggle("saving", state === "saving");
    item.classList.toggle("save-error", state === "error");
  }

  function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the selected image."));
      reader.onerror = () => reject(reader.error ?? new Error("Could not read the selected image."));
      reader.readAsDataURL(file);
    });
  }

  function updatePluralLabels(): void {
    const sponsorCount = draft.sponsors.filter((item) => item.trim()).length;
    byId("sponsor-label").textContent = sponsorCount > 1 ? "Sponsoring Organizations" : "Sponsoring Organization";
    const guestCount = draft.guests.filter((guest) => guest.name.trim()).length;
    const guestLabel = byId("guest-label");
    guestLabel.firstChild!.textContent = guestCount > 1 ? "Guests " : "Guest ";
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
        <label><span class="sr-only">Club or organization</span><input data-guest="club" maxlength="120" placeholder="Club / organization" /></label>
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

  function drawSentences(): void {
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
        drawSentences();
        renderPreview();
        scheduleSave();
      });
      row.append(textarea, remove);
      feedback.append(row);
    });
  }

  function readForm(): EventReport {
    const sponsorValues = [...byId<HTMLDivElement>("sponsor-rows").querySelectorAll<HTMLInputElement>("input")].map((input) => input.value.trim()).filter(Boolean);
    const guests = [...byId<HTMLDivElement>("guest-rows").querySelectorAll<HTMLFieldSetElement>(".guest-row")].map((row): Guest => ({
      name: row.querySelector<HTMLInputElement>('[data-guest="name"]')?.value.trim() ?? "",
      designation: row.querySelector<HTMLInputElement>('[data-guest="designation"]')?.value.trim() ?? "",
      club: row.querySelector<HTMLInputElement>('[data-guest="club"]')?.value.trim() ?? "",
    })).filter((guest) => guest.name || guest.designation || guest.club);
    const introduction = draft.introduction;
    const feedback = [...byId<HTMLDivElement>("feedback-rows").querySelectorAll<HTMLTextAreaElement>("textarea")].map((input) => input.value.trim()).filter(Boolean);
    return {
      ...draft,
      letterhead: {
        mode: field<HTMLSelectElement>("letterheadMode").value as EventReport["letterhead"]["mode"],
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
      participationMode: reportForm.querySelector<HTMLInputElement>('input[name="participationMode"]:checked')?.value as EventReport["participationMode"] ?? "Hosted",
      collaboratedWith: field<HTMLInputElement>("collaboratedWith").value.trim(),
      committee: field<HTMLSelectElement>("committee").value,
      sponsors: sponsorValues,
      guests,
      areaOfFocus: field<HTMLSelectElement>("areaOfFocus").value as EventReport["areaOfFocus"],
      theme: field<HTMLInputElement>("theme").value.trim(),
      whatHow: field<HTMLTextAreaElement>("whatHow").value.trim(),
      outcome: field<HTMLTextAreaElement>("outcome").value.trim(),
      introduction,
      projectSummary: draft.projectSummary,
      feedback,
      photos: draft.photos,
      showSignOffInBody: field<HTMLInputElement>("showSignOffInBody").checked,
      signOff: {
        name: field<HTMLInputElement>("officerName").value.trim(),
        designation: field<HTMLInputElement>("officerDesignation").value.trim(),
        club: field<HTMLInputElement>("officerClub").value.trim(),
        address: field<HTMLInputElement>("officerAddress").value.trim(),
        email: field<HTMLInputElement>("officerEmail").value.trim(),
        phone: field<HTMLInputElement>("officerPhone").value.trim(),
      },
      headings: {
        about: field<HTMLInputElement>("headingAbout").value.trim(),
        introduction: field<HTMLInputElement>("headingIntroduction").value.trim(),
        summary: field<HTMLInputElement>("headingSummary").value.trim(),
        photos: field<HTMLInputElement>("headingPhotos").value.trim(),
        feedback: field<HTMLInputElement>("headingFeedback").value.trim(),
        signOff: field<HTMLInputElement>("headingSignOff").value.trim(),
      },
    };
  }

  function editable(element: HTMLElement, binding: string, text: string, placeholder = ""): HTMLElement {
    element.textContent = text;
    element.contentEditable = "true";
    element.dataset.bind = binding;
    element.setAttribute("role", "textbox");
    element.setAttribute("aria-label", placeholder || binding);
    if (placeholder) element.dataset.placeholder = placeholder;
    return element;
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
    const signOffFields = document.getElementById("signoff-fields");
    if (signOffFields) signOffFields.hidden = !draft.showSignOffInBody;
  }

  function addPage(): HTMLElement {
    const page = document.createElement("section");
    page.className = "report-page";
    page.setAttribute("aria-label", "Event report page");

    const image = document.createElement("img");
    image.className = "report-letterhead-image";
    image.src = activeLetterheadSrc();
    image.alt = "Club letterhead";

    const body = document.createElement("main");
    body.className = "report-body";
    page.append(image, body);
    pages.append(page);
    page.style.setProperty("--page-scale", String(page.clientWidth / 520));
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

  function addMetaRow(body: HTMLElement, label: string, value: string, binding: string): HTMLElement {
    const row = document.createElement("div");
    row.className = "metadata-row";
    const term = document.createElement("span");
    term.className = "metadata-label";
    term.textContent = label;
    const description = editable(document.createElement("span"), binding, value, label);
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
      const dateInput = field<HTMLInputElement>("date");
      dateInput.scrollIntoView({ behavior: "smooth", block: "center" });
      dateInput.focus();
      if ("showPicker" in dateInput && typeof dateInput.showPicker === "function") {
        try {
          dateInput.showPicker();
        } catch {
          // Fallback to focused input if browser blocks programmatic picker.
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
      const paragraph = editable(document.createElement("p"), `projectSummary.${index}`, paragraphText, `Project summary paragraph ${index + 1}`);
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

    if (draft.showSignOffInBody) {
      const signOffTitle = editable(document.createElement("h3"), "headings.signOff", draft.headings.signOff, "Sign-off heading");
      signOffTitle.className = "report-section-heading signoff-heading";
      body = addBlock(body, signOffTitle);
      const signOff = document.createElement("div");
      signOff.className = "signoff-block";
      const signOffLines: Array<[keyof OfficerSignOff, string]> = [
        ["name", "Officer name"],
        ["designation", "Designation"],
        ["club", "Club"],
        ["address", "Address"],
        ["email", "Email"],
        ["phone", "Phone"],
      ];
      signOffLines.forEach(([key, placeholder]) => {
        const value = draft.signOff[key];
        if (value) signOff.append(editable(document.createElement("p"), `signOff.${key}`, value, placeholder));
      });
      if (!signOff.children.length) {
        signOff.append(editable(document.createElement("p"), "signOff.name", "", "Officer name"));
        signOff.append(editable(document.createElement("p"), "signOff.designation", "", "Designation"));
        signOff.append(editable(document.createElement("p"), "signOff.club", "", "Club"));
      }
      body = addBlock(body, signOff);
    }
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

  function syncFormBinding(binding: string, text: string): void {
    const direct: Record<string, string> = {
      eventTitle: "eventTitle",
      projectNumber: "projectNumber",
      time: "time",
      location: "location",
      committee: "committee",
      collaboratedWith: "collaboratedWith",
      areaOfFocus: "areaOfFocus",
      "letterhead.clubName": "clubName",
      "letterhead.district": "district",
      "signOff.name": "officerName",
      "signOff.designation": "officerDesignation",
      "signOff.club": "officerClub",
      "signOff.address": "officerAddress",
      "signOff.email": "officerEmail",
      "signOff.phone": "officerPhone",
      "headings.about": "headingAbout",
      "headings.introduction": "headingIntroduction",
      "headings.summary": "headingSummary",
      "headings.photos": "headingPhotos",
      "headings.feedback": "headingFeedback",
      "headings.signOff": "headingSignOff",
    };
    if (direct[binding]) {
      field<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(direct[binding]).value = text;
      return;
    }
    const [collection, rawIndex, property] = binding.split(".");
    const index = Number(rawIndex);
    if (collection === "introduction" || collection === "projectSummary") {
      return;
    } else if (collection === "sponsors") {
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

  function setBoundValue(binding: string, text: string): void {
    const [collection, rawIndex, property] = binding.split(".");
    const index = Number(rawIndex);
    if (collection === "introduction") draft.introduction[index] = text;
    else if (collection === "projectSummary") draft.projectSummary[index] = text;
    else if (collection === "sponsors") draft.sponsors[index] = text;
    else if (collection === "guests" && property && draft.guests[index]) draft.guests[index][property as keyof Guest] = text;
    else if (collection === "feedback") draft.feedback[index] = text;
    else if (collection === "signOff" && property && property in draft.signOff) draft.signOff[property as keyof OfficerSignOff] = text;
    else if (collection === "headings" && rawIndex && rawIndex in draft.headings) draft.headings[rawIndex as keyof EventReport["headings"]] = text;
    else if (collection === "letterhead" && rawIndex === "clubName") draft.letterhead.clubName = text;
    else if (collection === "letterhead" && rawIndex === "district") draft.letterhead.district = text;
    else if (binding === "eventTitle") draft.eventTitle = text;
    else if (binding === "projectNumber") draft.projectNumber = text;
    else if (binding === "time") draft.time = text;
    else if (binding === "location") draft.location = text;
    else if (binding === "committee" && committees.includes(text as (typeof committees)[number])) draft.committee = text;
    else if (binding === "areaOfFocus" && focusAreas.includes(text as (typeof focusAreas)[number])) draft.areaOfFocus = text as EventReport["areaOfFocus"];
    else if (binding === "collaboratedWith") draft.collaboratedWith = text;
    syncFormBinding(binding, text);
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
    const guests = Array.isArray(source.guests) ? source.guests.filter((item): item is Guest => Boolean(
      item && typeof item === "object" && "name" in item && "designation" in item && "club" in item,
    )) : [];
    const introduction = Array.isArray(source.introduction)
      ? source.introduction.filter((item): item is string => typeof item === "string")
      : typeof source.introduction === "string" ? source.introduction.split(/\n+/).slice(0, 6) : [];
    const existingSummary = Array.isArray(source.projectSummary)
      ? source.projectSummary.filter((item): item is string => typeof item === "string").slice(0, 3)
      : typeof source.summary === "string" ? [source.summary, "", ""] : [];
    const signOff = source.signOff && typeof source.signOff === "object" ? source.signOff as Partial<OfficerSignOff> : {};
    const headings = source.headings && typeof source.headings === "object" ? source.headings as Partial<EventReport["headings"]> : {};
    const oldHighlights = typeof source.highlights === "string" ? source.highlights : "";
    const legacyLetterheadClub = typeof oldLetterhead.clubName === "string" ? oldLetterhead.clubName : "";
    return {
      ...base,
      projectNumber: typeof source.projectNumber === "string" ? source.projectNumber : "",
      eventTitle: typeof source.eventTitle === "string" ? source.eventTitle : "",
      date: typeof source.date === "string" ? source.date : "",
      time: typeof source.time === "string" ? source.time : "",
      location: typeof source.location === "string" ? source.location : typeof source.venue === "string" ? source.venue : "",
      participationMode: source.participationMode === "Participated" ? "Participated" : "Hosted",
      collaboratedWith: typeof source.collaboratedWith === "string" ? source.collaboratedWith : "",
      committee: typeof source.committee === "string" ? source.committee : "",
      areaOfFocus: focusAreas.includes(source.areaOfFocus as EventReport["areaOfFocus"]) ? source.areaOfFocus as EventReport["areaOfFocus"] : "None",
      letterhead: {
        mode: "custom",
        preset,
        clubName: typeof oldLetterhead.clubName === "string" ? oldLetterhead.clubName : typeof source.clubName === "string" ? source.clubName : legacyLetterheadClub,
        district: typeof oldLetterhead.district === "string" ? oldLetterhead.district : typeof oldLetterhead.tagline === "string" ? oldLetterhead.tagline : "",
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
      showSignOffInBody: source.showSignOffInBody === true,
      signOff: {
        name: typeof signOff.name === "string" ? signOff.name : "",
        designation: typeof signOff.designation === "string" ? signOff.designation : "",
        club: typeof signOff.club === "string" ? signOff.club : "",
        address: typeof signOff.address === "string" ? signOff.address : "",
        email: typeof signOff.email === "string" ? signOff.email : "",
        phone: typeof signOff.phone === "string" ? signOff.phone : "",
      },
      headings: {
        about: headings.about ?? base.headings.about,
        introduction: headings.introduction ?? base.headings.introduction,
        summary: headings.summary ?? base.headings.summary,
        photos: headings.photos ?? base.headings.photos,
        feedback: headings.feedback ?? base.headings.feedback,
        signOff: headings.signOff ?? base.headings.signOff,
      },
    };
  }

  function setFormFromDraft(value: unknown): void {
    draft = normalizedDraft(value);
    for (const name of ["projectNumber", "eventTitle", "date", "time", "location", "collaboratedWith", "clubName", "district", "officerName", "officerDesignation", "officerClub", "officerAddress", "officerEmail", "officerPhone"] as const) {
      const values: Record<typeof name, string> = {
        projectNumber: draft.projectNumber,
        eventTitle: draft.eventTitle,
        date: draft.date,
        time: draft.time,
        location: draft.location,
        collaboratedWith: draft.collaboratedWith,
        clubName: draft.letterhead.clubName,
        district: draft.letterhead.district,
        officerName: draft.signOff.name,
        officerDesignation: draft.signOff.designation,
        officerClub: draft.signOff.club,
        officerAddress: draft.signOff.address,
        officerEmail: draft.signOff.email,
        officerPhone: draft.signOff.phone,
      };
      field<HTMLInputElement>(name).value = values[name];
    }
    field<HTMLSelectElement>("letterheadMode").value = draft.letterhead.mode;
    field<HTMLSelectElement>("letterheadPreset").value = draft.letterhead.preset;
    field<HTMLSelectElement>("committee").value = draft.committee;
    field<HTMLSelectElement>("areaOfFocus").value = draft.areaOfFocus;
    field<HTMLInputElement>("theme").value = draft.theme;
    field<HTMLTextAreaElement>("whatHow").value = draft.whatHow;
    field<HTMLTextAreaElement>("outcome").value = draft.outcome;
    field<HTMLInputElement>("showSignOffInBody").checked = draft.showSignOffInBody;
    reportForm.querySelector<HTMLInputElement>(`input[name="participationMode"][value="${draft.participationMode}"]`)!.checked = true;
    [draft.headings.about, draft.headings.introduction, draft.headings.summary, draft.headings.photos, draft.headings.feedback, draft.headings.signOff]
      .forEach((heading, index) => field<HTMLInputElement>(["headingAbout", "headingIntroduction", "headingSummary", "headingPhotos", "headingFeedback", "headingSignOff"][index]).value = heading);
    drawSponsors();
    drawGuests();
    drawSentences();
    buildPhotoThumbnails();
    renderPreview();
  }

  function scheduleSave(): void {
    window.clearTimeout(saveTimer);
    status("Saving locally…", "saving");
    saveTimer = window.setTimeout(async () => {
      try {
        await saveDraft(draft);
        status("Saved on this device");
      } catch (error) {
        status("Could not save this draft", "error");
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

  function validate(): boolean {
    let valid = true;
    const requiredFields = ["projectNumber", "eventTitle", "date", "location", "committee", "whatHow"];
    if (draft.showSignOffInBody) {
      requiredFields.push("officerName", "officerDesignation", "officerClub");
    }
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
    if (draft.showSignOffInBody) {
      const email = field<HTMLInputElement>("officerEmail");
      if (email.value && !email.validity.valid) {
        email.setAttribute("aria-invalid", "true");
        valid = false;
      }
    }
    if (!valid) {
      const invalid = reportForm.querySelector<HTMLElement>('[aria-invalid="true"], .letterhead-error:not(:empty), #photos-error:not(:empty)');
      invalid?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (invalid instanceof HTMLInputElement || invalid instanceof HTMLTextAreaElement || invalid instanceof HTMLSelectElement) invalid.focus();
    }
    return valid;
  }

  function setSaved(value: unknown): void {
    if (!value || typeof value !== "object") return;
    const source = value as Record<string, unknown>;
    const data = { ...draft, ...source, ...("letterhead" in source ? { letterhead: source.letterhead } : {}) };
    draft = normalizedDraft(data);
    setFormFromDraft(draft);
  }

  reportForm.addEventListener("focusin", (event) => {
    if (event.target instanceof Element) beginEdit(event.target);
  });
  reportForm.addEventListener("focusout", (event) => {
    if (event.target === activeEditor) activeEditor = null;
  });
  pages.addEventListener("focusin", (event) => {
    if (event.target instanceof Element) beginEdit(event.target);
  });
  pages.addEventListener("focusout", (event) => {
    if (event.target === activeEditor) {
      activeEditor = null;
      window.setTimeout(renderPreview, 0);
    }
  });
  pages.addEventListener("input", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.dataset.bind) return;
    if (!activeEditor) beginEdit(target);
    const text = target.innerText.replace(/\u00a0/g, " ").trim();
    const binding = target.dataset.bind;
    setBoundValue(binding, text);
    pages.querySelectorAll<HTMLElement>(`[data-bind="${CSS.escape(binding)}"]`).forEach((node) => {
      if (node !== target) node.textContent = text;
    });
    scheduleSave();
  });

  reportForm.addEventListener("input", () => {
    draft = readForm();
    renderPreview();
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
    drawSentences();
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
    aiMessage.textContent = "Draft generated from your event details. Tap any line in the preview to edit.";
  });

  form.querySelectorAll<HTMLSelectElement>("#letterhead-mode, #letterhead-preset").forEach((select) => {
    select.addEventListener("change", () => {
      draft = readForm();
      renderPreview();
      scheduleSave();
    });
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
      status("Draft saved on this device");
    } catch (error) {
      status("Could not save this draft", "error");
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
          participationMode: draft.participationMode,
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
    resizeTimer = window.setTimeout(() => {
      pages.querySelectorAll<HTMLElement>(".report-page").forEach((page) => {
        page.style.setProperty("--page-scale", String(page.clientWidth / 520));
      });
    }, 100);
  });

  reportForm.querySelectorAll<HTMLDetailsElement>("details.form-card").forEach((section, index) => {
    if (window.matchMedia("(max-width: 700px)").matches && index > 0) section.open = false;
  });
  setFormFromDraft(draft);
  void loadDraft().then((saved) => {
    if (saved) setSaved(saved);
  }).catch((error: unknown) => {
    console.error("BoardKit could not load its saved report.", error);
    status("Local storage unavailable", "error");
  });
}
