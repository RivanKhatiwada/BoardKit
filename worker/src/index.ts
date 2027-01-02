interface AIResult {
  response?: unknown;
  choices?: Array<{ finish_reason?: unknown; message?: { content?: unknown; [key: string]: unknown }; [key: string]: unknown }>;
  usage?: { completion_tokens?: number };
}

interface AI {
  run(
    model: string,
    input: {
      messages: Array<{ role: "system" | "user"; content: string }>;
      max_tokens?: number;
      temperature?: number;
      response_format?: { type: "json_object" };
      chat_template_kwargs?: { enable_thinking: boolean };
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

interface GeneratedReport {
  introduction: string[];
  projectSummary: string[];
}

interface LegacyReportFields {
  summary: string;
  projectSections: {
    objectives: string;
    methodology: string;
    implementation: string;
    challenges: string;
    outcomes: string;
  };
}

const WINDOW_SECONDS = 900;
const REQUEST_LIMIT = 20;
const MAX_BODY_BYTES = 16_000;
const MAX_OUTPUT_TOKENS = 1_400;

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

function sentences(text: string): string[] {
  return text.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g)?.map((sentence) => sentence.trim()).filter(Boolean) ?? [];
}

function aiOutput(result: AIResult): unknown {
  return result.response === undefined || result.response === null || result.response === ""
    ? result.choices?.[0]?.message?.content
    : result.response;
}

function stringItems(value: unknown): string[] {
  if (typeof value === "string") return sentences(value);
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return [];
  return value.flatMap((item) => sentences(item));
}

function summaryParagraphs(value: unknown): string[] {
  if (Array.isArray(value)) {
    if (value.length === 3 && value.every((paragraph) => (
      Array.isArray(paragraph) && paragraph.length >= 5 && paragraph.length <= 6
      && paragraph.every((sentence) => typeof sentence === "string" && sentences(sentence).length === 1)
    ))) {
      return value.map((paragraph) => (paragraph as string[]).map((sentence) => sentence.trim()).join(" "));
    }
    if (value.every((sentence) => typeof sentence === "string")) {
      const summarySentences = value.flatMap((sentence) => sentences(sentence));
      if (summarySentences.length === 15) {
        return [0, 1, 2].map((paragraph) => summarySentences.slice(paragraph * 5, paragraph * 5 + 5).join(" "));
      }
      const paragraphs = value.map((paragraph) => paragraph.trim()).filter(Boolean);
      if (paragraphs.length === 3) return paragraphs;
      return [];
    }
    return [];
  }
  if (typeof value !== "string") return [];
  const paragraphs = value.split(/\n{1,}/).map((paragraph) => paragraph.trim()).filter(Boolean);
  if (paragraphs.length === 3) return paragraphs;
  const summarySentences = paragraphs.flatMap(sentences);
  if (summarySentences.length < 15 || summarySentences.length > 18) return [];
  const result: string[] = [];
  let cursor = 0;
  for (let paragraphIndex = 0; paragraphIndex < 3; paragraphIndex += 1) {
    const remaining = summarySentences.length - cursor;
    const count = Math.min(6, Math.max(5, remaining - (2 - paragraphIndex) * 5));
    result.push(summarySentences.slice(cursor, cursor + count).join(" "));
    cursor += count;
  }
  return result;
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

  const introduction = stringItems(candidate.introduction);
  const projectSummary = summaryParagraphs(candidate.summarySentences ?? candidate.projectSummary ?? candidate.summary);
  if (
    introduction.length < 4
    || introduction.length > 6
    || projectSummary.length !== 3
    || !projectSummary.every((paragraph) => sentences(paragraph).length >= 5 && sentences(paragraph).length <= 6)
  ) {
    console.error("AI report format mismatch:", {
      keys: Object.keys(candidate),
      introductionSentences: introduction.length,
      summaryParagraphs: projectSummary.length,
      summarySentenceCounts: projectSummary.map((paragraph) => sentences(paragraph).length),
    });
    return null;
  }

  const restrictedTerms = [input.theme, input.sponsors, input.areaOfFocus === "None" ? "" : input.areaOfFocus]
    .flatMap((value) => value?.split(",") ?? [])
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length > 2);
  const refersToThemeOrSponsor = (sentence: string): boolean => (
    /\b(sponsors?|sponsored|theme|area of focus)\b/i.test(sentence)
    || restrictedTerms.some((term) => sentence.toLowerCase().includes(term))
  );
  const introductionMentions = introduction.some((sentence) => refersToThemeOrSponsor(sentence));
  const summaryMentions = projectSummary.flatMap(sentences).filter(refersToThemeOrSponsor).length;
  if (introductionMentions || summaryMentions > 2) return null;

  return { introduction, projectSummary };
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
      "Write a formal, polished club project report from the user-provided data. Silently correct spelling mistakes, typos, grammar, and inconsistent capitalization throughout; for example, interpret \"RANDAM\" as \"random\". Preserve proper names and supplied facts accurately.",
      "The report body has exactly two sections:",
      "1. introduction: an array of 4 to 6 complete, well-written sentences. Introduce the project, its purpose, and what was done. Do not mention themes, sponsors, or areas of focus here.",
      "2. Summary: write exactly 15 distinct complete sentences. The first 5 sentences form paragraph 1, presenting the project context and objectives. The next 5 sentences form paragraph 2, explaining the actual activities and how they were carried out. The final 5 sentences form paragraph 3, describing the significance and outcomes of the work.",
      "Keep the writing natural, cohesive, and strictly formal, like a clear club project report, not a scientific paper. Do not add headings such as Methodology, Implementation, or Challenges; do not use lists.",
      "Be generative about broadly recognized benefits that reasonably follow from the kind of activity described, even if the user did not list them. For example, a sports activity can promote fitness, teamwork, cooperation, discipline, and fellowship; an educational visit can broaden understanding and provide practical exposure. Describe these as general or potential benefits, not as specific results that the user did not report.",
      "Never invent event-specific details such as activities, speakers, participant numbers, materials, conversations, achievements, or measured outcomes. If notes are sparse, develop the purpose and general value of the described activity without pretending unprovided details happened. Avoid empty filler and repetitive sentences.",
      "Mention a provided theme, sponsor, or area of focus only briefly in the Summary, in no more than 1 or 2 sentences total. Omit blank fields and the value \"None\".",
      "Before responding, count the sentences: introduction must have 4-6, and the Summary must have exactly 15 sentences. Return ONLY valid JSON with keys \"introduction\" (an array of 4-6 individual sentences) and \"summarySentences\" (an array of exactly 15 individual sentences, in paragraph order). No markdown fences or extra commentary.",
      JSON.stringify(input),
    ].join("\n\n");

    try {
      const requestAI = (content: string) => env.AI.run("@cf/google/gemma-4-26b-a4b-it", {
        messages: [
          {
            role: "system",
            content: "Write strictly formal, polished reports from supplied notes. Correct typos and grammar silently. The Introduction has 4-6 sentences. The Summary has exactly 15 sentences, grouped by the Worker into 3 paragraphs of 5. Reasonably explain common benefits of the stated activity, but never invent event-specific details. Mention themes and sponsors only in up to two Summary sentences. Follow the user's exact JSON format.",
          },
          { role: "user", content },
        ],
        max_tokens: MAX_OUTPUT_TOKENS,
        temperature: 0.1,
        response_format: { type: "json_object" },
        chat_template_kwargs: { enable_thinking: false },
      });
      let result = await requestAI(prompt);
      let rawOutput = aiOutput(result);
      if (rawOutput === undefined || rawOutput === null || rawOutput === "") {
        console.error("Workers AI returned an empty report:", {
          resultKeys: Object.keys(result),
          responseType: typeof result.response,
          choicesCount: result.choices?.length ?? 0,
          firstChoiceKeys: result.choices?.[0] ? Object.keys(result.choices[0]) : [],
          firstMessageKeys: result.choices?.[0]?.message ? Object.keys(result.choices[0].message) : [],
          finishReason: result.choices?.[0]?.finish_reason,
          outputTokens: result.usage?.completion_tokens,
        });
        return json({ error: { code: "ai_unavailable", message: "The AI service returned no report." } }, 502, headers);
      }
      let generated = parseGeneratedResponse(rawOutput, input);
      if (!generated) {
        result = await requestAI([
          "Rewrite the draft below so it strictly follows the requested format. Use exactly 4-6 Introduction sentences and exactly 15 Summary sentences. Correct all spelling and grammar. Keep it formal. Do not invent event-specific facts; reasonable general benefits of the described activity are allowed. Themes and sponsors may appear in no more than 2 Summary sentences and nowhere in the Introduction.",
          "Return valid JSON only, with introduction as an array of sentences and summarySentences as an array of exactly 15 sentences, in order for three paragraphs of five sentences each.",
          `Report instructions and source project data:\n${prompt}`,
          `Draft to correct:\n${typeof rawOutput === "string" ? rawOutput : JSON.stringify(rawOutput)}`,
        ].join("\n\n"));
        rawOutput = aiOutput(result);
        generated = parseGeneratedResponse(rawOutput, input);
      }
      if (!generated) {
        return json({ error: { code: "invalid_ai_response", message: "The AI response was not a valid report." } }, 502, headers);
      }
      const legacyFields: LegacyReportFields = {
        summary: generated.projectSummary.join("\n\n"),
        projectSections: {
          objectives: "",
          methodology: "",
          implementation: "",
          challenges: "",
          outcomes: "",
        },
      };
      return json({ ...generated, ...legacyFields }, 200, headers);
    } catch (error) {
      console.error("BoardKit AI generate failed:", error);
      const detail = error instanceof Error ? error.message : "Could not generate this report right now.";
      return json({ error: { code: "ai_error", message: detail } }, 502, headers);
    }
  },
};
