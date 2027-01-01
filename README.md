# BoardKit

**Live app:** [https://rivankhatiwada.github.io/BoardKit/](https://rivankhatiwada.github.io/BoardKit/)

BoardKit is a local-first toolkit for club boards to prepare clear, consistent event reports. It starts with an event report maker and is structured to grow into minutes and finance tools without requiring an application server.

Reports are created in your browser and stored on your device. An optional Cloudflare Worker can generate formal project reports with Workers AI; the rest of the app works without it.

## What’s included

- A responsive event report form with required-field validation, repeatable guest details, and a live report preview.
- A required full-page club letterhead image, with report content composed into its open area and repeated for each printed page.
- A photo gallery that requires at least three images before printing or exporting to PDF.
- Print styling designed for readable, paginated reports without watermarks.
- An installable PWA with a basic offline shell.
- An optional, separately deployed Workers AI proxy with origin checks, input validation, and rate limiting.

## Project structure

```text
src/
  layouts/             Shared document shell
  modules/
    event-report/      Report form, model, and local draft storage
  pages/               Astro routes
  styles/              Application and print styles
worker/                Independently deployable Cloudflare Worker
public/                PWA manifest, icons, and service worker
```

The app shell uses a small module registry (`src/modules/registry.ts`) for navigation. Add future modules there and implement them under `src/modules/` as their own feature areas.

## Requirements

- Node.js 20.3 or later
- npm
- (Optional) Wrangler and a Cloudflare account to deploy the AI proxy

## Run locally

```sh
npm install
cp .env.example .env
npm run dev
```

Astro prints the local URL, usually `http://localhost:4321`. Upload a full-page club letterhead image before exporting. Drafts, letterhead, and photos remain in this browser on this device. They are not synced or backed up. Use **Print / Save PDF** to print or save a completed report.

Useful commands:

```sh
npm run check          # Astro and TypeScript checks
npm run build          # Static production build
npm run preview        # Serve the production build locally
npm run worker:check   # Type-check the Worker
npm run worker:dev     # Run the Worker locally with Wrangler
```

## Install and offline use

Open the deployed site in a supported browser and choose its install/add-to-home-screen action. BoardKit includes a web app manifest and a service worker that caches the app shell and same-origin assets after the first visit. Offline functionality depends on those assets having been loaded at least once. AI wording assistance requires a network connection.

## Connect the optional AI proxy

The static app does not expose a Workers AI credential. Deploy the Worker as a separate service, then configure the public endpoint in the frontend.

1. In `worker/wrangler.toml`, set a unique Worker `name` and replace the example `ALLOWED_ORIGINS` with the exact deployed BoardKit origin (scheme and hostname, no path). Keep `http://localhost:4321` for local development if needed.
2. Create a KV namespace and set its ID in the `RATE_LIMIT_KV` binding in `worker/wrangler.toml`. The Worker uses it for a basic per-IP request counter. For local `wrangler dev`, use Wrangler's local KV simulation or bind a development namespace.
3. Ensure the Cloudflare account has Workers AI enabled. The Worker uses the platform `AI` binding; it does not need an AI API key or secret. Wrangler's local dev command connects the AI binding remotely, so it requires an authenticated Wrangler session or `CLOUDFLARE_API_TOKEN` in the shell environment, and AI requests may incur Cloudflare usage charges.
4. From the repository root, run `npm run worker:deploy`. Wrangler builds and deploys from `worker/`.
5. Copy the deployed Worker URL (for example, `https://boardkit-ai.<account>.workers.dev`) to `PUBLIC_AI_PROXY_URL` in `.env` for local frontend development. For a static production build, provide the same variable to the build command/environment, for example `PUBLIC_AI_PROXY_URL=https://boardkit-ai.<account>.workers.dev npm run build`. Rebuild and redeploy the site after changing it.
6. Smoke test from an allowed origin by sending a JSON `POST` to `/api/generate` with `Content-Type: application/json` and a JSON object containing `eventTitle`, `date`, `venue`, and `whatHow`. A valid request returns an AI-generated introduction, summary, and project sections; check `OPTIONS` if browser CORS preflight fails. Requests without an allowed `Origin`, invalid input, and rate-limited requests return structured errors.

The proxy uses Cloudflare's Granite 4.0 H Micro model, caps generated output at 1,200 tokens per request, and allows 20 requests per IP per 15-minute window by default. Workers AI runs only when a user invokes report generation; usage is metered per inference. KV counters are intentionally basic and can be approximate under simultaneous requests; increase robustness for higher-volume deployments. Keep the Cloudflare token used by Wrangler in your local shell or secret store, never in `.env`, frontend code, or committed files.

## Contributing

Issues and pull requests are welcome. Keep new features modular, preserve local-first behavior, and avoid sending report data anywhere unless the user explicitly invokes an integration. Before opening a pull request, run `npm run check`, `npm run build`, and `npm run worker:check` when changing Worker code. Keep changes focused and include a brief explanation of user-visible behavior.

## AI and warranty

AI-generated wording can be inaccurate or change nuance. Review every generated draft and verify names, dates, locations, and other facts before sharing a report. BoardKit does not certify report content, and AI assistance is optional.

BoardKit is provided under the MIT License and without warranty. See [LICENSE](LICENSE).
