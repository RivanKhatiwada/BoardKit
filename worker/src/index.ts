interface AI {
  run(
    model: string,
    input: {
      messages: Array<{ role: "system" | "user"; content: string }>;
      max_tokens?: number;
      temperature?: number;
    },
  ): Promise<{ response?: string }>;
}

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

interface Env {
  AI: AI;
  RATE_LIMIT_KV: KVNamespace;
  ALLOWED_ORIGINS?: string;
}

interface ReportDraft {
  eventTitle: string;
  projectNumber?: string;
  date: string;
  time?: string;
  venue: string;
  collaboratedWith?: string;
  committee?: string;
  sponsors?: string;
  areaOfFocus?: string;
  participationMode: "Hosted" | "Participated";
  guests?: Array<{ name: string; designation?: string; club?: string }>;
  summary: string;
  highlights: string;
  feedback?: string;
}

const WINDOW_SECONDS = 900;
const REQUEST_LIMIT = 20;
const MAX_BODY_BYTES = 16_000;
const MAX_OUTPUT_TOKENS = 1_200;

function json(body: unknown, status: number, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function corsHeaders(origin: string, allowed: boolean): HeadersInit {
  return {
    ...(allowed ? { "Access-Control-Allow-Origin": origin, "Vary": "Origin" } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validDraft(value: unknown): value is ReportDraft {
  if (!isRecord(value)) return false;
  const required = ["eventTitle", "date", "venue", "summary", "highlights"];
  if (required.some((key) => typeof value[key] !== "string" || !(value[key] as string).trim())) {
    return false;
  }
  if (value.participationMode !== "Hosted" && value.participationMode !== "Participated") {
    return false;
  }
  if (typeof value.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.date)) return false;
  const [year, month, day] = value.date.split("-").map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (parsedDate.getUTCFullYear() !== year || parsedDate.getUTCMonth() !== month - 1 || parsedDate.getUTCDate() !== day) return false;
  const committees = ["Community Service", "Club Service", "Professional Service", "International Service", "Public Image"];
  const focusAreas = [
    "Peacebuilding and Conflict Prevention",
    "Disease Prevention and Treatment",
    "Water, Sanitation, and Hygiene",
    "Maternal and Child Health",
    "Basic Education and Literacy",
    "Community Economic Development",
    "Environment",
    "None",
  ];
  if (value.committee !== undefined && value.committee !== "" && !committees.includes(String(value.committee))) return false;
  if (value.areaOfFocus !== undefined && value.areaOfFocus !== "" && !focusAreas.includes(String(value.areaOfFocus))) return false;
  const lengths: Record<string, number> = {
    eventTitle: 200,
    projectNumber: 80,
    date: 30,
    time: 100,
    venue: 240,
    collaboratedWith: 400,
    committee: 100,
    sponsors: 400,
    areaOfFocus: 160,
    summary: 8_000,
    highlights: 5_000,
    feedback: 2_000,
  };
  for (const [key, max] of Object.entries(lengths)) {
    if (value[key] !== undefined && (typeof value[key] !== "string" || value[key].length > max)) {
      return false;
    }
  }
  if (value.guests !== undefined) {
    if (!Array.isArray(value.guests) || value.guests.length > 50) return false;
    for (const guest of value.guests) {
      if (!isRecord(guest)) return false;
      for (const key of ["name", "designation", "club"]) {
        if (typeof guest[key] !== "string" || guest[key].length > 160) return false;
      }
    }
  }
  return true;
}

async function rateLimited(request: Request, env: Env): Promise<boolean> {
  const address = request.headers.get("CF-Connecting-IP") ?? "unknown";
  const bucket = Math.floor(Date.now() / (WINDOW_SECONDS * 1000));
  const key = `rate:${address}:${bucket}`;
  const count = Number(await env.RATE_LIMIT_KV.get(key) ?? "0");
  if (count >= REQUEST_LIMIT) return true;
  await env.RATE_LIMIT_KV.put(key, String(count + 1), { expirationTtl: WINDOW_SECONDS + 60 });
  return false;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin") ?? "";
    const origins = (env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const allowed = origins.includes(origin);
    const headers = corsHeaders(origin, allowed);

    if (request.method === "OPTIONS") {
      return allowed
        ? new Response(null, { status: 204, headers })
        : json({ error: { code: "origin_not_allowed", message: "This origin is not allowed." } }, 403);
    }
    if (!allowed) {
      return json({ error: { code: "origin_not_allowed", message: "This origin is not allowed." } }, 403);
    }
    if (new URL(request.url).pathname !== "/api/polish") {
      return json({ error: { code: "not_found", message: "Endpoint not found." } }, 404, headers);
    }
    if (request.method !== "POST") {
      return json({ error: { code: "method_not_allowed", message: "Use POST for this endpoint." } }, 405, headers);
    }
    const body = await request.text();
    if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
      return json({ error: { code: "payload_too_large", message: "Request is too large." } }, 413, headers);
    }

    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return json({ error: { code: "invalid_json", message: "Request body must be valid JSON." } }, 400, headers);
    }
    if (!validDraft(payload)) {
      return json({
        error: {
          code: "invalid_draft",
          message: "Provide eventTitle, date, venue, summary, highlights, and a valid participationMode.",
        },
      }, 400, headers);
    }
    if (await rateLimited(request, env)) {
      return json({ error: { code: "rate_limited", message: "Try again in a few minutes." } }, 429, headers);
    }

    const draft: ReportDraft = payload;
    const prompt = [
      "Polish the event report wording in the user's language.",
      "Preserve every fact, date, name, number, and meaning exactly. Do not invent details.",
      "Keep optional fields empty if absent. Improve only summary and highlights.",
      "Keep the polished text concise and no longer than the original where practical.",
      "Return only a JSON object with string properties summary and highlights.",
      JSON.stringify(draft),
    ].join("\n\n");

    try {
      const result = await env.AI.run("@cf/ibm-granite/granite-4.0-h-micro", {
        messages: [{ role: "system", content: "You edit factual club event reports conservatively." }, { role: "user", content: prompt }],
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.2,
      });
      if (!result.response) {
        return json({ error: { code: "ai_unavailable", message: "The AI service returned no draft." } }, 502, headers);
      }
      const text = result.response.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const polished: unknown = JSON.parse(text);
      if (!isRecord(polished) || typeof polished.summary !== "string" || typeof polished.highlights !== "string") {
        return json({ error: { code: "invalid_ai_response", message: "The AI response was not a valid draft." } }, 502, headers);
      }
      return json({ summary: polished.summary, highlights: polished.highlights }, 200, headers);
    } catch {
      return json({ error: { code: "ai_error", message: "Could not polish this report right now." } }, 502, headers);
    }
  },
};
