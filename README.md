# BoardKit

**A simple workspace for clear, print-ready club project reports.**

[Open BoardKit](https://rivankhatiwada.github.io/BoardKit/) · [Source code](https://github.com/RivanKhatiwada/BoardKit) · Live AI Worker: `https://boardkit-ai.rivankhatiwada.workers.dev`

BoardKit helps club teams turn project notes into a formal report. Add event details, describe what your team did, generate a report with AI, edit the preview, and export it as a PDF.

## What you can do

- Generate a formal report with a **4–6 sentence Introduction** and a **three-paragraph Summary**.
- Edit report text directly in the live A4 preview.
- Add guests, feedback, a club letterhead, and event photos.
- Save drafts locally in your browser and print or export reports to PDF.
- Install BoardKit as a progressive web app and use its cached app shell offline.
- In Meeting Minutes, edit report text directly on the preview, choose meeting time from a time picker, and paste a numbered or bulleted attendance list to fill member names and update the present count.
- Treasurer, Director, and Meeting Minutes reports include side-by-side submission and approval signatures; report dates display ordinal suffixes as superscripts.

> **Live site:** This repository is published as a GitHub Pages project site at [`rivankhatiwada.github.io/BoardKit/`](https://rivankhatiwada.github.io/BoardKit/).

## Run BoardKit locally

**Requirements:** Node.js 20.3 or later and npm.

```sh
git clone https://github.com/RivanKhatiwada/BoardKit.git
cd BoardKit
npm install
cp .env.example .env
npm run dev
```

Open the local URL printed by Astro, usually `http://localhost:4321`. The example environment file points to the live AI Worker; you can also set `PUBLIC_AI_PROXY_URL` to another Worker URL. Without a configured AI service, the rest of the report editor remains available.

## AI report generation

The optional Cloudflare Worker generates reports using the project details you provide. Each report has an Introduction of 4–6 sentences followed by a Summary of three paragraphs, each 5–6 sentences. The AI silently corrects spelling and grammar and can describe broadly recognized benefits of the activity, without inventing event-specific details. Themes and sponsors appear only briefly in the Summary.

Your report stays in local browser storage unless you explicitly choose **Generate with AI**. When you generate a report, the form data is sent to the Worker for processing. AI wording can be inaccurate, so review names, dates, locations, and generated claims before sharing.

**Live API endpoint:** `https://boardkit-ai.rivankhatiwada.workers.dev/api/generate`

The endpoint accepts `POST` requests with JSON. The `eventTitle`, `date` (`YYYY-MM-DD`), `venue`, and `whatHow` fields are required. The Worker uses Cloudflare Workers AI's Gemma 4 26B-A4B model (a mixture-of-experts model with 4B active parameters), checks request origins, validates input, and applies a per-IP rate limit. AI usage may incur Cloudflare charges.

### Deploy your own Worker

1. Install Wrangler or use the version included in this repository, then authenticate with Cloudflare:

   ```sh
   npx wrangler login
   ```

2. In `worker/wrangler.toml`, set the origins allowed to call your Worker. Use comma-separated **origins only**—scheme and hostname, with no path. For example:

   ```toml
   ALLOWED_ORIGINS = "http://localhost:4321,https://rivankhatiwada.github.io"
   ```

   A site path such as `/BoardKit/` is not part of its browser origin. Add each separate custom domain you use.

3. Configure the `RATE_LIMIT_KV` namespace ID in the same file. The `AI` binding is provided by Cloudflare Workers AI; no AI API key is needed.

4. From the repository root, check and deploy the Worker:

   ```sh
   npm run worker:check
   npm run worker:deploy
   ```

5. Set `PUBLIC_AI_PROXY_URL` to the Worker base URL (do not add `/api/generate`) when building the frontend. For a local production build:

   ```sh
   PUBLIC_AI_PROXY_URL=https://your-worker.example.workers.dev npm run build
   ```

The GitHub Pages workflow already builds the frontend with the production Worker URL and the correct `/BoardKit` project-site base path.

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the local Astro development server |
| `npm run check` | Check Astro pages and TypeScript |
| `npm run build` | Create the static production site |
| `npm run preview` | Preview the production build locally |
| `npm run worker:check` | Type-check the Cloudflare Worker |
| `npm run worker:dev` | Run the Worker locally with Wrangler |
| `npm run worker:deploy` | Deploy the Worker to Cloudflare |

## How the app fits together

The browser renders the report workspaces and keeps drafts on the current device. Only AI report generation sends project details to the Cloudflare Worker.

```mermaid
flowchart LR
  person[Club member] --> pages[Astro pages]
  pages --> modules[Report modules]
  modules --> drafts[Browser local storage]
  modules --> reports[Live previews and PDF print]
  modules -->|Generate with AI| worker[Cloudflare Worker]
  worker --> model[Cloudflare Workers AI]
```

### Source modules

Each report module separates its screen behavior, data shape, and local draft storage:

| Module | What it does |
| --- | --- |
| `src/modules/event-report/` | Project/event report form, live document preview, photos and letterhead, AI generation, report data model, and browser draft storage. |
| `src/modules/minutes/` | Meeting details, attendance, agendas, discussions, signatures, inline preview editing, validation, printing, and local draft storage. |
| `src/modules/treasurer-reports/` | Treasurer report editor, financial calculations and report data, live preview, signatures, and local draft storage. |
| `src/modules/director-report/` | Director report editor, report data, live preview, signatures, and local draft storage. |
| `src/modules/ordinal-date.ts` | Shared safe DOM formatter for dates with superscript ordinal suffixes. |
| `src/modules/registry.ts` | Central list of the report modules shown by the home screen. |

Within each report module, `client.ts` connects the page controls to the preview and draft; `model.ts` defines the report data and defaults; and `storage.ts` reads, writes, or clears that module's browser-saved draft. The Treasurer and Minutes modules also have an `index.ts` entry used by the module registry.

### Pages and supporting files

| Path | Purpose |
| --- | --- |
| `src/pages/index.astro` | Home screen and links to the report workspaces. |
| `src/pages/event-report.astro` | Project/event report workspace. |
| `src/pages/minutes.astro` | Meeting minutes workspace. |
| `src/pages/treasurer-reports.astro` | Treasurer report workspace. |
| `src/pages/director-report.astro` | Director report workspace. |
| `src/layouts/BaseLayout.astro` | Shared HTML document shell, metadata, global styles, and app-wide elements. |
| `src/styles/` | Shared styling plus workspace-specific screen and print layouts. |
| `worker/` | Cloudflare Worker endpoint that validates and forwards report-generation requests to Workers AI. |
| `public/` | Static assets, PWA manifest, icons, and service worker for install and offline app-shell support. |

```text
src/
  layouts/             Shared Astro layout
  modules/             Report modules, shared date helper, and registry
  pages/               Home and report workspaces
  styles/              Shared, workspace, and print styles
worker/                Cloudflare AI API
public/                PWA assets and service worker
```

## Privacy and project contributions

Drafts, photos, and letterhead are stored in the browser on the current device; they are not synced or backed up. Project data is sent to the AI Worker only when you choose AI report generation. Never put Cloudflare credentials in frontend code or commit them to the repository.

Bug reports and pull requests are welcome. Keep changes focused, preserve the local-first behavior, and document user-visible changes.

## License

BoardKit is provided under the MIT License and without warranty. See [`LICENSE`](LICENSE).
