interface AIResult {
  response?: unknown;
  choices?: Array<{ message?: { content?: unknown } }>;
}

interface AI {
  run(
    model: string,
    input: {
      messages: Array<{ role: "system" | "user"; content: string }>;
      max_tokens?: number;
      temperature?: number;
    },
  ): Promise<AIResult>;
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

interface ReportInput {
  eventTitle: string;
  projectNumber?: string;
  date: string;
  time?: string;
  venue: string;
  state?: string;
  collaboratedWith?: string;
  committee?: string;
  sponsors?: string;
  areaOfFocus?: string;
  theme?: string;
  whatHow: string;
  outcome?: string;
  guests?: Array<{ name: string; designation?: string; club?: string }>;
  feedback?: string;
}

interface ProjectSections {
  objectives: string;
  methodology: string;
  implementation: string;
  challenges: string;
  outcomes: string;
}

interface GeneratedReport {
  introduction: string[];
  summary: string;
  projectSections: ProjectSections;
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

function validInput(value: unknown): value is ReportInput {
  if (!isRecord(value)) return false;
  const required = ["eventTitle", "date", "venue", "whatHow"];
  if (required.some((key) => typeof value[key] !== "string" || !(value[key] as string).trim())) {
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
  const validStates = ["Organized", "Co-hosted", "Collaborated"];
  if (value.committee !== undefined && value.committee !== "" && !committees.includes(String(value.committee))) return false;
  if (value.areaOfFocus !== undefined && value.areaOfFocus !== "" && !focusAreas.includes(String(value.areaOfFocus))) return false;
  if (value.state !== undefined && value.state !== "" && !validStates.includes(String(value.state))) return false;
  const lengths: Record<string, number> = {
    eventTitle: 200,
    projectNumber: 80,
    date: 30,
    time: 100,
    venue: 240,
    state: 40,
    collaboratedWith: 400,
    committee: 100,
    sponsors: 400,
    areaOfFocus: 160,
    theme: 200,
    whatHow: 4_000,
    outcome: 2_000,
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

function parseGeneratedResponse(raw: unknown, input: ReportInput): GeneratedReport | null {
  let candidate: unknown = raw;
  if (typeof candidate === "string") {
    const cleaned = candidate.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try {
      candidate = JSON.parse(cleaned);
    } catch {
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start === -1 || end <= start) return null;
      try {
        candidate = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
  }
  if (!isRecord(candidate)) return null;

  if (
    !Array.isArray(candidate.introduction)
    || candidate.introduction.length < 3
    || candidate.introduction.length > 6
    || !candidate.introduction.every((sentence) => typeof sentence === "string" && Boolean(sentence.trim()))
    || typeof candidate.summary !== "string"
    || !candidate.summary.trim()
    || !isRecord(candidate.projectSections)
  ) return null;

  const sectionValues = candidate.projectSections;
  const sectionKeys: Array<keyof ProjectSections> = ["objectives", "methodology", "implementation", "challenges", "outcomes"];
  if (sectionKeys.some((key) => typeof sectionValues[key] !== "string")) return null;
  const projectSections: ProjectSections = {
    objectives: (sectionValues.objectives as string).trim(),
    methodology: (sectionValues.methodology as string).trim(),
    implementation: (sectionValues.implementation as string).trim(),
    challenges: (sectionValues.challenges as string).trim(),
    outcomes: (sectionValues.outcomes as string).trim(),
  };

  const restrictedTerms = [input.theme, input.sponsors, input.areaOfFocus === "None" ? "" : input.areaOfFocus]
    .flatMap((value) => value?.split(",") ?? [])
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const removeRestrictedSentences = (text: string): string => (text.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [text])
    .map((sentence) => sentence.trim())
    .filter((sentence) => (
      !/\b(sponsors?|sponsored|theme|area of focus)\b/i.test(sentence)
      && !restrictedTerms.some((term) => sentence.toLowerCase().includes(term))
    ))
    .join(" ")
    .trim();
  const introduction = candidate.introduction
    .map((sentence) => removeRestrictedSentences(sentence as string))
    .filter(Boolean);
  if (!introduction.length) return null;

  return {
    introduction,
    summary: candidate.summary.trim(),
    projectSections: {
      ...projectSections,
      implementation: removeRestrictedSentences(projectSections.implementation),
      methodology: removeRestrictedSentences(projectSections.methodology),
      objectives: removeRestrictedSentences(projectSections.objectives),
      challenges: removeRestrictedSentences(projectSections.challenges),
      outcomes: input.outcome?.trim() || input.feedback?.trim()
        ? removeRestrictedSentences(projectSections.outcomes)
        : "",
    },
  };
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
    if (new URL(request.url).pathname !== "/api/generate") {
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
    if (!validInput(payload)) {
      return json({
        error: {
          code: "invalid_input",
          message: "Provide eventTitle, date, venue, and whatHow notes.",
        },
      }, 400, headers);
    }
    if (await rateLimited(request, env)) {
      return json({ error: { code: "rate_limited", message: "Try again in a few minutes." } }, 429, headers);
    }

    const input: ReportInput = payload;
    const prompt = [
      "Write a concise, formal project report using only facts explicitly stated in the project data below. Do not assume, infer, embellish, or invent details, results, feedback, participant groupings, tools, challenges, or impact.",
      "Silently correct typos, grammar, and inconsistent capitalization. Preserve supplied names and facts accurately.",
      "Return these report sections:",
      "- introduction: 3 to 5 complete sentences stating the project's context, objectives, and how it was conducted. Never mention themes, sponsors, or areas of focus here.",
      "- summary: 1 or 2 concise sentences. Briefly mention provided themes, sponsors, and areas of focus here only; do not include them in any other section. Ignore blank or \"None\" values.",
      "- projectSections.objectives: objectives only when stated or clearly described in the data; otherwise return an empty string.",
      "- projectSections.methodology: describe only the supplied approach or process; otherwise return an empty string.",
      "- projectSections.implementation: include only concrete steps, activities, and tools or technologies actually named in the input; otherwise return an empty string.",
      "- projectSections.challenges: include only challenges explicitly described in the input; otherwise return an empty string.",
      "- projectSections.outcomes: include only results explicitly stated in the input; otherwise return an empty string.",
      "Keep the report focused on what was done and how. Do not mention themes, sponsors, or areas of focus in projectSections. Do not add generic claims to fill space. Repeat a supported fact if needed for a coherent introduction rather than adding a new fact.",
      "Return ONLY a raw JSON object with keys \"introduction\" (array of 3-5 strings), \"summary\" (string), and \"projectSections\" (object with string keys \"objectives\", \"methodology\", \"implementation\", \"challenges\", and \"outcomes\"). Every section value is a string; use an empty string when the input does not support that section. No markdown fences or extra commentary.",
      JSON.stringify(input),
    ].join("\n\n");

    try {
      const result = await env.AI.run("@cf/ibm-granite/granite-4.0-h-micro", {
        messages: [
          {
            role: "system",
            content: "Write only factual formal project reports based on supplied notes. Never invent or assume facts. Never mention themes, sponsors, or areas of focus in the introduction or projectSections; they may appear only briefly in the 1-2 sentence summary. Silently correct spelling, grammar, and capitalization. Return only the exact requested JSON structure; use empty strings for unsupported projectSections.",
          },
          { role: "user", content: prompt },
        ],
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.1,
      });
      const rawOutput = result.response ?? result.choices?.[0]?.message?.content;
      if (rawOutput === undefined || rawOutput === null || rawOutput === "") {
        return json({ error: { code: "ai_unavailable", message: "The AI service returned no report." } }, 502, headers);
      }
      const generated = parseGeneratedResponse(rawOutput, input);
      if (!generated) {
        return json({ error: { code: "invalid_ai_response", message: "The AI response was not a valid report." } }, 502, headers);
      }
      return json(generated, 200, headers);
    } catch (error) {
      console.error("BoardKit AI generate failed:", error);
      const detail = error instanceof Error ? error.message : "Could not generate this report right now.";
      return json({ error: { code: "ai_error", message: detail } }, 502, headers);
    }
  },
};
