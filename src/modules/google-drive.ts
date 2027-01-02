const GOOGLE_CLIENT_ID = import.meta.env.PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? "";
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;

interface GoogleTokenResponse {
  access_token?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleIdentity {
  accounts: {
    oauth2: {
      initTokenClient(options: {
        client_id: string;
        scope: string;
        include_granted_scopes: boolean;
        callback(response: GoogleTokenResponse): void;
        error_callback?(error: { message?: string }): void;
      }): GoogleTokenClient;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

export interface GoogleDriveSaveOptions {
  button: HTMLButtonElement;
  preview: HTMLElement;
  pageSelector: string;
  filename(): string;
  validate(): boolean;
  status: HTMLElement;
  onInvalid?: () => void;
}

let googleScriptPromise: Promise<void> | undefined;
let pdfLibrariesPromise: Promise<{
  html2canvas: typeof import("html2canvas").default;
  jsPDF: typeof import("jspdf").jsPDF;
}> | undefined;

function loadPdfLibraries() {
  pdfLibrariesPromise ??= Promise.all([import("html2canvas"), import("jspdf")]).then(
    ([canvasModule, pdfModule]) => ({ html2canvas: canvasModule.default, jsPDF: pdfModule.jsPDF }),
  );
  return pdfLibrariesPromise;
}

function setStatus(status: HTMLElement, message: string, isError = false): void {
  if (message) status.replaceChildren(document.createTextNode(message));
  else status.replaceChildren();
  status.classList.toggle("is-error", isError);
}

function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts.oauth2) return Promise.resolve();
  if (googleScriptPromise) return googleScriptPromise;

  googleScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.dataset.boardkitGoogleIdentity = "true";
    script.onload = () => {
      if (window.google?.accounts.oauth2) resolve();
      else {
        googleScriptPromise = undefined;
        reject(new Error("Google Sign-In loaded without its authorization API."));
      }
    };
    script.onerror = () => {
      googleScriptPromise = undefined;
      reject(new Error("Could not load Google Sign-In."));
    };
    document.head.append(script);
  });

  return googleScriptPromise;
}

function requestDriveAccessToken(): Promise<string> {
  const identity = window.google?.accounts.oauth2;
  if (!identity) return Promise.reject(new Error("Google Sign-In is not ready. Please try again."));

  return new Promise((resolve, reject) => {
    const client = identity.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: DRIVE_SCOPE,
      include_granted_scopes: true,
      callback: (response) => {
        if (response.error) {
          reject(new Error(response.error_description || `Google authorization failed: ${response.error}`));
        } else if (response.access_token) {
          resolve(response.access_token);
        } else {
          reject(new Error("Google did not return an access token."));
        }
      },
      error_callback: (error) => reject(new Error(error.message || "Google authorization was interrupted.")),
    });
    client.requestAccessToken({ prompt: "" });
  });
}

async function waitForImages(root: HTMLElement): Promise<void> {
  await Promise.all([...root.querySelectorAll("img")].map((image) => image.decode()));
}

async function capturePage(
  element: HTMLElement,
  captureId: string,
  html2canvas: typeof import("html2canvas").default,
): Promise<HTMLCanvasElement> {
  element.dataset.driveCaptureId = captureId;
  try {
    return await html2canvas(element, {
      backgroundColor: "#ffffff",
      scale: 2,
      useCORS: true,
      logging: false,
      onclone: (clonedDocument) => {
        const clone = clonedDocument.querySelector<HTMLElement>(`[data-drive-capture-id="${captureId}"]`);
        if (!clone) throw new Error("Could not prepare the report page for PDF export.");
        const workspace = clone.closest<HTMLElement>(
          ".workspace-shell, .minutes-shell, .director-shell, .treasurer-shell",
        );
        workspace?.removeAttribute("data-mobile-view");
        const stage = clone.closest<HTMLElement>(
          ".preview-stage, .minutes-stage, .director-stage, .treasurer-stage",
        );
        if (stage) {
          stage.style.setProperty("display", "block", "important");
          stage.style.setProperty("visibility", "visible", "important");
          stage.style.setProperty("padding", "0", "important");
        }
        clone.style.setProperty("transform", "none", "important");
        clone.style.setProperty("box-shadow", "none", "important");
        clone.style.setProperty("border", "0", "important");
        clone.style.setProperty("background", "#ffffff", "important");
        clone.querySelectorAll<HTMLElement>("[contenteditable='true']").forEach((editable) => {
          editable.removeAttribute("contenteditable");
          editable.style.setProperty("border", "0", "important");
          editable.style.setProperty("outline", "none", "important");
          editable.style.setProperty("background", "transparent", "important");
        });
      },
    });
  } finally {
    delete element.dataset.driveCaptureId;
  }
}

async function createReportPdf(preview: HTMLElement, pageSelector: string): Promise<Blob> {
  const { html2canvas, jsPDF } = await loadPdfLibraries();
  await document.fonts.ready;
  await waitForImages(preview);

  const pageElements = [
    ...(preview.matches(pageSelector) ? [preview] : []),
    ...preview.querySelectorAll<HTMLElement>(pageSelector),
  ];
  if (pageElements.length === 0) throw new Error("The report preview has no pages to save.");

  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
  let pageAdded = false;

  for (const [pageIndex, element] of pageElements.entries()) {
    const canvas = await capturePage(element, `page-${pageIndex}`, html2canvas);
    const pageHeightPx = Math.round((canvas.width / PAGE_WIDTH_MM) * PAGE_HEIGHT_MM);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the report image for PDF export.");

    for (let y = 0; y < canvas.height; y += pageHeightPx) {
      const sliceHeight = Math.min(pageHeightPx, canvas.height - y);
      const pageCanvas = document.createElement("canvas");
      pageCanvas.width = canvas.width;
      pageCanvas.height = sliceHeight;
      const pageContext = pageCanvas.getContext("2d");
      if (!pageContext) throw new Error("Could not prepare a report page for PDF export.");
      pageContext.drawImage(canvas, 0, y, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);

      if (pageAdded) pdf.addPage("a4", "portrait");
      const heightMm = (sliceHeight / canvas.width) * PAGE_WIDTH_MM;
      pdf.addImage(pageCanvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, PAGE_WIDTH_MM, heightMm, undefined, "FAST");
      pageAdded = true;
    }
  }

  return pdf.output("blob");
}

async function uploadPdf(token: string, filename: string, pdf: Blob): Promise<{ webViewLink: string }> {
  const metadata = new Blob([JSON.stringify({ name: filename, mimeType: "application/pdf" })], {
    type: "application/json",
  });
  const body = new FormData();
  body.append("metadata", metadata);
  body.append("file", pdf, filename);

  const response = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id%2Cname%2CwebViewLink",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body,
    },
  );
  const result = await response.json() as {
    webViewLink?: string;
    error?: { message?: string };
  };
  if (!response.ok) throw new Error(result.error?.message || `Google Drive upload failed (${response.status}).`);
  if (!result.webViewLink) throw new Error("Google Drive saved the report but did not return its file link.");
  return { webViewLink: result.webViewLink };
}

function safeFilename(filename: string): string {
  const normalized = filename.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ");
  return `${normalized.replace(/\.pdf$/i, "") || "BoardKit report"}.pdf`;
}

export function bindGoogleDriveSave(options: GoogleDriveSaveOptions): void {
  const { button, preview, pageSelector, filename, validate, status, onInvalid } = options;

  if (GOOGLE_CLIENT_ID) {
    button.disabled = true;
    setStatus(status, "Loading Google sign-in…");
    void loadGoogleIdentity().then(() => {
      button.disabled = false;
      setStatus(status, "");
    }).catch((error: unknown) => {
      button.disabled = false;
      setStatus(status, error instanceof Error ? error.message : "Could not load Google Sign-In.", true);
      console.error("Google Sign-In could not be initialized.", error);
    });
  }

  button.addEventListener("click", async () => {
    if (button.disabled) return;
    if (!GOOGLE_CLIENT_ID) {
      setStatus(status, "Add PUBLIC_GOOGLE_CLIENT_ID in the app settings to enable Drive saves.", true);
      return;
    }
    if (!window.google?.accounts.oauth2) {
      button.disabled = true;
      setStatus(status, "Loading Google sign-in…");
      void loadGoogleIdentity().then(() => {
        button.disabled = false;
        setStatus(status, "Google sign-in is ready. Click Save to Google Drive again.");
      }).catch((error: unknown) => {
        button.disabled = false;
        setStatus(status, error instanceof Error ? error.message : "Could not load Google Sign-In.", true);
      });
      return;
    }
    if (!validate()) {
      onInvalid?.();
      return;
    }

    button.disabled = true;
    button.textContent = "Waiting for Google…";
    try {
      const tokenPromise = requestDriveAccessToken();
      setStatus(status, "Approve access to save this PDF to your Drive.");
      const token = await tokenPromise;
      button.textContent = "Preparing PDF…";
      setStatus(status, "Preparing your report PDF…");
      const pdf = await createReportPdf(preview, pageSelector);
      const reportName = safeFilename(filename());
      button.textContent = "Uploading…";
      setStatus(status, "Uploading PDF to Google Drive…");
      const uploaded = await uploadPdf(token, reportName, pdf);
      button.textContent = "Saved to Drive";
      status.replaceChildren(document.createTextNode("Saved to Google Drive. "));
      const link = document.createElement("a");
      link.href = uploaded.webViewLink;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open file";
      status.append(link);
      status.classList.remove("is-error");
    } catch (error) {
      button.textContent = "Save to Google Drive";
      setStatus(status, error instanceof Error ? error.message : "Could not save this report to Google Drive.", true);
      console.error("Could not save the report to Google Drive.", error);
    } finally {
      button.disabled = false;
    }
  });
}
