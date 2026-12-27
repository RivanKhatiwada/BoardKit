import { emptyReport, type EventReport, type Guest } from "./model";
import { deleteDraft, loadDraft, saveDraft } from "./storage";

const form = document.querySelector<HTMLFormElement>("#report-form");
const byId = <T extends HTMLElement>(id: string) => {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLElement)) throw new Error(`Missing page element: ${id}`);
  return element as T;
};

if (form) {
  const reportForm = form;
  const photosInput = byId<HTMLInputElement>("photos");
  const guestRows = byId<HTMLDivElement>("guest-rows");
  const photoThumbnails = byId<HTMLDivElement>("photo-thumbnails");
  const modeInputs = [...reportForm.querySelectorAll<HTMLInputElement>('input[name="letterhead-mode"]')];
  let emblem = "";
  let customLetterhead = "";
  let photos: string[] = [];
  let saveTimer: number | undefined;

  function field<T extends HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(name: string): T {
    const element = reportForm.elements.namedItem(name);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing report field: ${name}`);
    return element as T;
  }

  function value(name: string): string {
    return field<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(name).value.trim();
  }

  function selectedMode(): "built-in" | "custom" {
    return modeInputs.find((input) => input.checked)?.value === "custom" ? "custom" : "built-in";
  }

  function setText(id: string, text: string): void {
    byId(id).textContent = text;
  }

  function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read the selected image."));
      reader.onerror = () => reject(reader.error ?? new Error("Could not read the selected image."));
      reader.readAsDataURL(file);
    });
  }

  function makeDraft(): EventReport {
    const guests = [...guestRows.querySelectorAll<HTMLFieldSetElement>(".guest-row")].map((row): Guest => ({
      name: row.querySelector<HTMLInputElement>('[data-guest="name"]')?.value.trim() ?? "",
      designation: row.querySelector<HTMLInputElement>('[data-guest="designation"]')?.value.trim() ?? "",
      club: row.querySelector<HTMLInputElement>('[data-guest="club"]')?.value.trim() ?? "",
    })).filter((guest) => guest.name || guest.designation || guest.club);

    return {
      letterhead: {
        mode: selectedMode(),
        clubName: value("clubName"),
        tagline: value("tagline"),
        emblem,
        customImage: customLetterhead,
      },
      eventTitle: value("eventTitle"),
      projectNumber: value("projectNumber"),
      date: value("date"),
      time: value("time"),
      venue: value("venue"),
      collaboratedWith: value("collaboratedWith"),
      committee: value("committee"),
      sponsors: value("sponsors"),
      areaOfFocus: value("areaOfFocus"),
      participationMode: reportForm.querySelector<HTMLInputElement>('input[name="participationMode"]:checked')?.value as EventReport["participationMode"] ?? "Hosted",
      guests,
      summary: value("summary"),
      highlights: value("highlights"),
      photos,
      feedback: value("feedback"),
    };
  }

  function addGuest(guest: Guest = { name: "", designation: "", club: "" }): void {
    const row = document.createElement("fieldset");
    row.className = "guest-row";
    row.innerHTML = `
      <legend class="sr-only">Guest details</legend>
      <label><span class="sr-only">Guest name</span><input data-guest="name" maxlength="120" placeholder="Name" /></label>
      <label><span class="sr-only">Guest designation</span><input data-guest="designation" maxlength="120" placeholder="Designation" /></label>
      <label><span class="sr-only">Guest club</span><input data-guest="club" maxlength="120" placeholder="Club" /></label>
      <button type="button" class="remove-guest" aria-label="Remove guest">×</button>`;
    row.querySelector<HTMLInputElement>('[data-guest="name"]')!.value = guest.name;
    row.querySelector<HTMLInputElement>('[data-guest="designation"]')!.value = guest.designation;
    row.querySelector<HTMLInputElement>('[data-guest="club"]')!.value = guest.club;
    guestRows.append(row);
  }

  function buildPhotoGrid(target: HTMLElement, items: string[], preview: boolean): void {
    target.replaceChildren();
    target.dataset.count = String(items.length);
    target.classList.toggle("has-photos", items.length > 0);
    if (!items.length && preview) {
      const placeholder = document.createElement("div");
      placeholder.className = "photo-placeholder";
      placeholder.textContent = "Your event photos will appear here";
      target.append(placeholder);
      return;
    }

    if (preview) {
      const rowCount = Math.ceil(items.length / 3);
      const rowSize = Math.floor(items.length / rowCount);
      const largerRows = items.length % rowCount;
      let photoIndex = 0;
      for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
        const row = document.createElement("div");
        row.className = "preview-photo-row";
        const photosInRow = rowSize + (rowIndex < largerRows ? 1 : 0);
        row.style.gridTemplateColumns = `repeat(${photosInRow}, minmax(0, 1fr))`;
        for (let column = 0; column < photosInRow; column += 1) {
          const image = document.createElement("img");
          image.src = items[photoIndex];
          image.alt = `Event photo ${photoIndex + 1}`;
          image.loading = "lazy";
          row.append(image);
          photoIndex += 1;
        }
        target.append(row);
      }
    } else {
      items.forEach((source, index) => {
        const image = document.createElement("img");
        image.src = source;
        image.alt = `Event photo ${index + 1}`;
        image.loading = "lazy";
        const tile = document.createElement("div");
        tile.className = "photo-thumb";
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-photo";
        remove.setAttribute("aria-label", `Remove photo ${index + 1}`);
        remove.textContent = "×";
        remove.addEventListener("click", () => {
          photos = photos.filter((_, photoIndex) => photoIndex !== index);
          render();
          scheduleSave();
        });
        tile.append(image, remove);
        target.append(tile);
      });
    }
  }

  function render(): void {
    const report = makeDraft();
    const builtIn = report.letterhead.mode === "built-in";
    byId<HTMLElement>("builtin-fields").hidden = !builtIn;
    byId<HTMLElement>("custom-fields").hidden = builtIn;
    field<HTMLInputElement>("clubName").required = builtIn;
    byId<HTMLElement>("builtin-choice").classList.toggle("selected", builtIn);
    byId<HTMLElement>("custom-choice").classList.toggle("selected", !builtIn);

    const letterhead = byId<HTMLElement>("preview-letterhead");
    letterhead.classList.toggle("custom-letterhead", !builtIn && Boolean(customLetterhead));
    const banner = byId<HTMLImageElement>("preview-custom-banner");
    banner.hidden = builtIn || !customLetterhead;
    banner.src = !builtIn ? customLetterhead : "";
    byId<HTMLElement>("preview-club").textContent = report.letterhead.clubName || "YOUR CLUB NAME";
    byId<HTMLElement>("preview-tagline").textContent = report.letterhead.tagline || "Your district · Your service story";
    byId<HTMLElement>("preview-club").parentElement!.hidden = !builtIn;
    byId<HTMLElement>("preview-emblem").replaceChildren();
    byId<HTMLElement>("preview-emblem").hidden = !builtIn || !emblem;
    if (builtIn && emblem) {
      const img = document.createElement("img");
      img.src = emblem;
      img.alt = "Club emblem";
      byId("preview-emblem").append(img);
    }
    byId<HTMLElement>("preview-letterhead").classList.toggle("built-in-letterhead", builtIn);

    setText("preview-project", report.projectNumber ? `NO. ${report.projectNumber}` : "COMMUNITY PROJECT");
    setText("preview-title", report.eventTitle || "Your event title");
    setText("preview-about-title", `‘${report.eventTitle || "Your event title"}’`);
    const introStart = report.participationMode === "Hosted" ? "Our club hosted" : "Our club participated in";
    setText("preview-intro", report.eventTitle ? `${introStart} ${report.eventTitle}${report.collaboratedWith ? ` in collaboration with ${report.collaboratedWith}` : ""}.` : `${introStart} a meaningful event, bringing people together around a shared purpose.`);
    setText("preview-date", report.date ? new Date(`${report.date}T00:00:00`).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "Add a date");
    setText("preview-time", report.time || "—");
    setText("preview-venue", report.venue || "Add a venue");
    setText("preview-collaborator", report.collaboratedWith);
    setText("preview-committee", report.committee);
    setText("preview-focus", report.areaOfFocus);
    setText("preview-sponsors", report.sponsors);
    byId<HTMLElement>("preview-collaborator-row").hidden = !report.collaboratedWith;
    byId<HTMLElement>("preview-committee-row").hidden = !report.committee;
    byId<HTMLElement>("preview-focus-row").hidden = !report.areaOfFocus;
    byId<HTMLElement>("preview-sponsor-row").hidden = !report.sponsors;
    setText("preview-summary", report.summary || "Your project summary will appear here as you write.");
    setText("preview-highlights", report.highlights || "The moments that made the day meaningful.");
    setText("preview-footer-club", report.letterhead.clubName || "YOUR CLUB NAME");

    const guestSection = byId<HTMLElement>("preview-guests-section");
    const guestPreview = byId<HTMLDivElement>("preview-guests");
    guestPreview.replaceChildren();
    guestSection.hidden = report.guests.length === 0;
    report.guests.forEach((guest) => {
      const line = document.createElement("p");
      line.className = "guest-preview";
      line.textContent = [guest.name, guest.designation, guest.club].filter(Boolean).join(" · ");
      guestPreview.append(line);
    });

    byId<HTMLElement>("preview-photo-count").textContent = `${photos.length} ${photos.length === 1 ? "photo" : "photos"}`;
    byId<HTMLElement>("photo-count").textContent = `${photos.length} / 3 photos`;
    byId<HTMLElement>("photo-count").classList.toggle("complete", photos.length >= 3);
    buildPhotoGrid(byId("preview-photos"), photos, true);
    buildPhotoGrid(photoThumbnails, photos, false);

    const feedbackSection = byId<HTMLElement>("preview-feedback-section");
    feedbackSection.hidden = !report.feedback;
    setText("preview-feedback", report.feedback);
    const invalidPhotos = photos.length < 3;
    byId<HTMLElement>("photos-error").textContent = invalidPhotos ? `Add ${3 - photos.length} more ${3 - photos.length === 1 ? "photo" : "photos"} before printing.` : "";
  }

  function scheduleSave(): void {
    window.clearTimeout(saveTimer);
    const status = document.querySelector<HTMLElement>(".local-status");
    if (status) {
      status.innerHTML = "<span></span> Saving…";
      status.classList.add("saving");
    }
    saveTimer = window.setTimeout(async () => {
      try {
        await saveDraft(makeDraft());
        if (status) {
          status.innerHTML = "<span></span> Saved locally";
          status.classList.remove("saving");
        }
      } catch (error) {
        if (status) {
          status.textContent = "Could not save";
          status.classList.add("save-error");
        }
        console.error("BoardKit could not save this report.", error);
      }
    }, 350);
  }

  function showError(name: string, message: string): void {
    const error = reportForm.querySelector<HTMLElement>(`[data-error="${name}"]`);
    const input = field<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(name);
    input.setAttribute("aria-invalid", message ? "true" : "false");
    if (error) error.textContent = message;
  }

  function validate(): boolean {
    const requiredFields = ["eventTitle", "date", "venue", "summary", "highlights"];
    let valid = true;
    for (const name of requiredFields) {
      const input = field<HTMLInputElement | HTMLTextAreaElement>(name);
      const missing = !input.value.trim();
      showError(name, missing ? "This field is required." : "");
      if (missing) valid = false;
    }
    if (selectedMode() === "built-in") {
      const missing = !value("clubName");
      showError("clubName", missing ? "Add your club name to complete the letterhead." : "");
      if (missing) valid = false;
    } else {
      const missing = !customLetterhead;
      const error = reportForm.querySelector<HTMLElement>('[data-error="customImage"]');
      if (error) error.textContent = missing ? "Upload a letterhead image to continue." : "";
      if (missing) valid = false;
    }
    byId<HTMLElement>("photos-error").textContent = photos.length < 3 ? `Add at least 3 photos before printing. You have ${photos.length}.` : "";
    if (photos.length < 3) valid = false;
    if (!valid) {
      const firstInvalid = reportForm.querySelector<HTMLElement>('[aria-invalid="true"], [data-error]:not(:empty)');
      firstInvalid?.scrollIntoView({ behavior: "smooth", block: "center" });
      if (firstInvalid instanceof HTMLInputElement || firstInvalid instanceof HTMLTextAreaElement) firstInvalid.focus();
    }
    return valid;
  }

  function fillDraft(draft: EventReport): void {
    const defaults = emptyReport();
    const data = { ...defaults, ...draft, letterhead: { ...defaults.letterhead, ...draft.letterhead } };
    for (const name of ["eventTitle", "projectNumber", "date", "time", "venue", "collaboratedWith", "committee", "sponsors", "areaOfFocus", "summary", "highlights", "feedback"] as const) {
      field<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(name).value = data[name];
    }
    modeInputs.forEach((input) => input.checked = input.value === data.letterhead.mode);
    field<HTMLInputElement>("clubName").value = data.letterhead.clubName;
    field<HTMLInputElement>("tagline").value = data.letterhead.tagline;
    reportForm.querySelector<HTMLInputElement>(`input[name="participationMode"][value="${data.participationMode}"]`)!.checked = true;
    emblem = data.letterhead.emblem || "";
    customLetterhead = data.letterhead.customImage || "";
    photos = Array.isArray(data.photos) ? data.photos : [];
    guestRows.replaceChildren();
    data.guests?.forEach(addGuest);
    if (emblem) byId("emblem-hint").textContent = "Emblem saved on this device";
    if (customLetterhead) byId("letterhead-hint").textContent = "Letterhead image saved on this device";
    render();
  }

  reportForm.addEventListener("input", () => {
    render();
    scheduleSave();
  });
  reportForm.addEventListener("change", () => {
    render();
    scheduleSave();
  });
  modeInputs.forEach((input) => input.addEventListener("change", render));

  byId("add-guest").addEventListener("click", () => {
    addGuest();
    scheduleSave();
  });
  guestRows.addEventListener("input", () => {
    render();
    scheduleSave();
  });
  guestRows.addEventListener("click", (event) => {
    const target = event.target;
    if (target instanceof HTMLButtonElement && target.classList.contains("remove-guest")) {
      target.closest(".guest-row")?.remove();
      render();
      scheduleSave();
    }
  });

  reportForm.querySelector<HTMLInputElement>('input[name="emblem"]')?.addEventListener("change", async (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (!file.type.startsWith("image/") || file.size > 8_000_000) throw new Error("Choose an image smaller than 8 MB.");
      emblem = await fileToDataUrl(file);
      byId("emblem-hint").textContent = file.name;
      render();
      scheduleSave();
    } catch (error) {
      byId("emblem-hint").textContent = error instanceof Error ? error.message : "Could not load this image.";
    }
  });
  reportForm.querySelector<HTMLInputElement>('input[name="customImage"]')?.addEventListener("change", async (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (!file.type.startsWith("image/") || file.size > 8_000_000) throw new Error("Choose an image smaller than 8 MB.");
      customLetterhead = await fileToDataUrl(file);
      byId("letterhead-hint").textContent = file.name;
      render();
      scheduleSave();
    } catch (error) {
      byId("letterhead-hint").textContent = error instanceof Error ? error.message : "Could not load this image.";
    }
  });
  photosInput.addEventListener("change", async () => {
    const selected = [...(photosInput.files ?? [])];
    photosInput.value = "";
    const images = selected.filter((file) => file.type.startsWith("image/") && file.size <= 8_000_000);
    if (images.length !== selected.length) {
      byId<HTMLElement>("photos-error").textContent = "Some files were skipped. Choose image files smaller than 8 MB each.";
    }
    try {
      const added = await Promise.all(images.map(fileToDataUrl));
      photos = [...photos, ...added];
      render();
      scheduleSave();
    } catch (error) {
      byId<HTMLElement>("photos-error").textContent = error instanceof Error ? error.message : "Could not load the selected images.";
    }
  });

  byId("print-report").addEventListener("click", () => {
    if (!validate()) return;
    window.print();
  });
  byId("clear-draft").addEventListener("click", async () => {
    if (!window.confirm("Clear this report and its saved images from this device?")) return;
    try {
      await deleteDraft();
      reportForm.reset();
      guestRows.replaceChildren();
      emblem = "";
      customLetterhead = "";
      photos = [];
      byId("emblem-hint").textContent = "Add a logo or emblem";
      byId("letterhead-hint").textContent = "Upload a banner image. This image will span the report frame.";
      reportForm.querySelector<HTMLInputElement>('input[name="letterhead-mode"][value="built-in"]')!.checked = true;
      reportForm.querySelector<HTMLInputElement>('input[name="participationMode"][value="Hosted"]')!.checked = true;
      render();
      const status = document.querySelector<HTMLElement>(".local-status");
      if (status) status.innerHTML = "<span></span> Draft cleared";
    } catch (error) {
      console.error("BoardKit could not clear the saved report.", error);
      window.alert("The saved report could not be cleared. Please try again.");
    }
  });

  byId("polish-report").addEventListener("click", async () => {
    const status = byId<HTMLElement>("ai-status");
    const endpoint = import.meta.env.PUBLIC_AI_PROXY_URL?.trim().replace(/\/+$/, "");
    if (!endpoint) {
      status.textContent = "AI polishing is not connected. Set PUBLIC_AI_PROXY_URL and rebuild the app.";
      return;
    }
    if (!value("eventTitle") || !value("date") || !value("venue") || !value("summary") || !value("highlights")) {
      status.textContent = "Add an event title, date, venue, summary, and highlights before polishing.";
      return;
    }
    const button = byId<HTMLButtonElement>("polish-report");
    button.disabled = true;
    status.textContent = "Polishing wording…";
    try {
      const draft = makeDraft();
      const payload = {
        eventTitle: draft.eventTitle,
        projectNumber: draft.projectNumber,
        date: draft.date,
        time: draft.time,
        venue: draft.venue,
        collaboratedWith: draft.collaboratedWith,
        committee: draft.committee,
        sponsors: draft.sponsors,
        areaOfFocus: draft.areaOfFocus,
        participationMode: draft.participationMode,
        guests: draft.guests,
        summary: draft.summary,
        highlights: draft.highlights,
        feedback: draft.feedback,
      };
      const response = await fetch(`${endpoint}/api/polish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        const errorMessage = typeof result === "object" && result !== null && "error" in result
          && typeof result.error === "object" && result.error !== null && "message" in result.error
          ? String(result.error.message)
          : `The AI proxy returned ${response.status}.`;
        throw new Error(errorMessage);
      }
      if (typeof result !== "object" || result === null || !("summary" in result) || !("highlights" in result)
        || typeof result.summary !== "string" || typeof result.highlights !== "string") {
        throw new Error("The AI proxy returned an invalid draft.");
      }
      field<HTMLTextAreaElement>("summary").value = result.summary;
      field<HTMLTextAreaElement>("highlights").value = result.highlights;
      render();
      scheduleSave();
      status.textContent = "Draft polished. Review the wording and confirm all details.";
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Could not polish the report.";
    } finally {
      button.disabled = false;
    }
  });

  render();
  void loadDraft().then((draft) => {
    if (draft) fillDraft(draft);
  }).catch((error: unknown) => {
    console.error("BoardKit could not load its saved report.", error);
    const status = document.querySelector<HTMLElement>(".local-status");
    if (status) status.textContent = "Local storage unavailable";
  });
}
