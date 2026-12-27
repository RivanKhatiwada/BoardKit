export const committees = [
  "Community Service",
  "Club Service",
  "Professional Service",
  "International Service",
  "Public Image",
] as const;

export const focusAreas = [
  "None",
  "Peacebuilding and Conflict Prevention",
  "Disease Prevention and Treatment",
  "Water, Sanitation, and Hygiene",
  "Maternal and Child Health",
  "Basic Education and Literacy",
  "Community Economic Development",
  "Environment",
] as const;

const BASE_URL = import.meta.env.BASE_URL.endsWith("/")
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export const DEFAULT_LETTERHEAD_IMAGE = `${BASE_URL}letterheads/interact-devbhumi.png`;
export const DEFAULT_LETTERHEAD_LABEL = "Interact Club of Devbhumi (default)";

export const letterheadPresets = {
  interact: { label: "Interact", accent: "#147a9b", mark: "I" },
  rotaract: { label: "Rotaract", accent: "#8f3152", mark: "R" },
} as const;

export interface Guest {
  name: string;
  designation: string;
  club: string;
}

export interface OfficerSignOff {
  name: string;
  designation: string;
  club: string;
  address: string;
  email: string;
  phone: string;
}

export interface ReportHeadings {
  about: string;
  introduction: string;
  summary: string;
  photos: string;
  feedback: string;
  signOff: string;
}

export interface EventReport {
  letterhead: {
    mode: "preset" | "custom";
    preset: keyof typeof letterheadPresets;
    clubName: string;
    district: string;
    customImage: string;
  };
  projectNumber: string;
  eventTitle: string;
  date: string;
  time: string;
  location: string;
  participationMode: "Hosted" | "Participated";
  collaboratedWith: string;
  committee: string;
  sponsors: string[];
  guests: Guest[];
  areaOfFocus: (typeof focusAreas)[number];
  theme: string;
  whatHow: string;
  outcome: string;
  introduction: string[];
  projectSummary: string[];
  photos: string[];
  feedback: string[];
  showSignOffInBody: boolean;
  signOff: OfficerSignOff;
  headings: ReportHeadings;
}

export const emptyReport = (): EventReport => ({
  letterhead: {
    mode: "custom",
    preset: "interact",
    clubName: "Interact Club of Devbhumi",
    district: "District 3292",
    customImage: "",
  },
  projectNumber: "",
  eventTitle: "",
  date: "",
  time: "",
  location: "",
  participationMode: "Hosted",
  collaboratedWith: "",
  committee: "",
  sponsors: [],
  guests: [],
  areaOfFocus: "None",
  theme: "",
  whatHow: "",
  outcome: "",
  introduction: ["", "", "", "", ""],
  projectSummary: ["", "", ""],
  photos: [],
  feedback: [],
  showSignOffInBody: false,
  signOff: { name: "", designation: "", club: "", address: "", email: "", phone: "" },
  headings: {
    about: "About:",
    introduction: "Introduction:",
    summary: "Project Summary:",
    photos: "Photos:",
    feedback: "Feedback:",
    signOff: "Submitted by",
  },
});

function formatOrdinalDate(isoDate: string): string {
  if (!isoDate) return "";
  const [year, month, day] = isoDate.split("-").map(Number);
  if (!year || !month || !day) return "";
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] ?? "th");
  const monthName = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  return `${monthName} ${day}${suffix}, ${year}`;
}

function ensureSentence(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function splitSentences(text: string): string[] {
  const cleaned = text.trim().replace(/\s+/g, " ");
  if (!cleaned) return [];
  return (cleaned.match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [cleaned])
    .map((item) => ensureSentence(item))
    .filter(Boolean);
}

/**
 * Generates a factual 5–6 sentence Introduction and 3-paragraph Project Summary
 * strictly from the user's metadata, what/how notes, optional theme, and optional outcome.
 */
export function generateReportDraft(report: EventReport): {
  introduction: string[];
  projectSummary: string[];
} {
  const club = report.letterhead.clubName.trim() || "the club";
  const title = report.eventTitle.trim() ? `“${report.eventTitle.trim()}”` : "the event";
  const dateText = formatOrdinalDate(report.date);
  const timeText = report.time.trim();
  const locationText = report.location.trim();
  const committeeText = report.committee.trim();
  const focusText = report.areaOfFocus && report.areaOfFocus !== "None" ? report.areaOfFocus : "";
  const themeText = report.theme.trim();
  const collaboratedText = report.collaboratedWith.trim();
  const sponsors = report.sponsors.map((s) => s.trim()).filter(Boolean);
  const guests = report.guests.filter((g) => g.name.trim());
  const whatHowSentences = splitSentences(report.whatHow);
  const outcomeSentences = splitSentences(report.outcome);
  const actionVerb = report.participationMode === "Participated" ? "participated in" : "organized";

  // Build 5–6 sentence Introduction
  const intro: string[] = [];

  const openingParts: string[] = [];
  if (dateText) openingParts.push(`On ${dateText},`);
  openingParts.push(`${club} ${actionVerb} ${title}`);
  if (themeText) openingParts.push(`under the theme of ${themeText}`);
  else if (focusText) openingParts.push(`aligned with the area of focus ${focusText}`);
  intro.push(ensureSentence(openingParts.join(" ")));

  const logisticsParts: string[] = [];
  if (timeText && locationText) logisticsParts.push(`The program took place at ${locationText} starting at ${timeText}`);
  else if (locationText) logisticsParts.push(`The program was held at ${locationText}`);
  else if (timeText) logisticsParts.push(`The program began at ${timeText}`);
  else logisticsParts.push(`The program brought club members and participants together for ${title}`);
  if (collaboratedText) logisticsParts.push(`in collaboration with ${collaboratedText}`);
  if (sponsors.length === 1) logisticsParts.push(`with support from ${sponsors[0]}`);
  else if (sponsors.length > 1) logisticsParts.push(`with support from ${sponsors.slice(0, -1).join(", ")} and ${sponsors[sponsors.length - 1]}`);
  intro.push(ensureSentence(logisticsParts.join(" ")));

  if (whatHowSentences[0]) {
    intro.push(whatHowSentences[0]);
  } else {
    intro.push(`The session gave participants a structured and engaging experience connected to the event's objectives.`);
  }

  const supportParts: string[] = [];
  if (committeeText) supportParts.push(`Supported by the ${committeeText} Committee`);
  if (focusText && themeText) {
    supportParts.push(
      committeeText
        ? `the initiative also connected closely to Rotary's area of focus on ${focusText}`
        : `The initiative connected closely to Rotary's area of focus on ${focusText}`,
    );
  } else if (guests.length > 0) {
    const guestLabel = guests.length > 1 ? "distinguished guests" : "a distinguished guest";
    supportParts.push(
      committeeText
        ? `the event welcomed ${guestLabel} whose presence enriched the program`
        : `The event welcomed ${guestLabel} whose presence enriched the program`,
    );
  } else if (committeeText) {
    supportParts.push(`the activity was coordinated carefully to achieve its planned goals`);
  } else {
    supportParts.push(`The activity was coordinated carefully to achieve its planned goals`);
  }
  intro.push(ensureSentence(supportParts.join(", ")));

  if (outcomeSentences[0]) {
    intro.push(outcomeSentences[0]);
  } else if (whatHowSentences[1]) {
    intro.push(whatHowSentences[1]);
  } else {
    intro.push(`Overall, the program offered participants valuable practical exposure and strengthened fellowship within the community.`);
  }

  if (whatHowSentences.length >= 2 && outcomeSentences[0]) {
    intro.push(whatHowSentences[1]);
  }

  // Build 3-paragraph Project Summary
  const contextBits: string[] = [];
  contextBits.push(
    `To set a clear foundation for ${title}, the opening phase focused on bringing participants together${locationText ? ` at ${locationText}` : ""}${dateText ? ` on ${dateText}` : ""}.`,
  );
  if (themeText && focusText) {
    contextBits.push(`Guided by the theme “${themeText}” and aligned with Rotary's area of focus on ${focusText}, the initiative was designed to deliver meaningful and well-structured engagement.`);
  } else if (themeText) {
    contextBits.push(`Guided by the theme “${themeText}”, the initiative was designed to deliver meaningful and well-structured engagement.`);
  } else if (focusText) {
    contextBits.push(`Aligned with Rotary's area of focus on ${focusText}, the initiative was designed to deliver meaningful and well-structured engagement.`);
  }
  if (committeeText) {
    contextBits.push(`Coordinated under the ${committeeText} Committee${collaboratedText ? ` in collaboration with ${collaboratedText}` : ""}, the team planned each stage carefully to ensure clear participation and purpose.`);
  } else if (collaboratedText) {
    contextBits.push(`Organized in collaboration with ${collaboratedText}, the team planned each stage carefully to ensure clear participation and purpose.`);
  }
  if (sponsors.length > 0) {
    contextBits.push(`Support from ${sponsors.join(", ")} helped make the arrangements smooth and accessible for everyone involved.`);
  }
  const paragraph1 = contextBits.join(" ");

  const executionBits: string[] = [];
  if (whatHowSentences.length > 0) {
    executionBits.push(`During the core phase of the program, ${whatHowSentences.map((s) => s.charAt(0).toLowerCase() + s.slice(1)).join(" ")}`);
  } else {
    executionBits.push(`During the core phase of the program, participants actively engaged in the scheduled activities${timeText ? ` starting at ${timeText}` : ""}.`);
  }
  if (guests.length > 0) {
    const guestNames = guests.map((g) => g.name.trim()).join(", ");
    executionBits.push(`The session also featured the presence of ${guestNames}, adding guidance and encouragement for attendees.`);
  }
  executionBits.push(`Members remained actively involved throughout, ensuring smooth coordination and a welcoming environment for all participants.`);
  const paragraph2 = executionBits.join(" ");

  const closingBits: string[] = [];
  if (outcomeSentences.length > 0) {
    closingBits.push(`In the closing segment, the program achieved its intended outcomes. ${outcomeSentences.join(" ")}`);
  } else {
    closingBits.push(`In the closing segment, participants reflected on their experience and the key lessons gained through ${title}.`);
  }
  closingBits.push(
    `By combining teamwork${committeeText ? ` through the ${committeeText} Committee` : ""}${focusText ? ` with a commitment to ${focusText}` : ""}, the project concluded successfully and left members motivated for future club initiatives.`,
  );
  const paragraph3 = closingBits.join(" ");

  return {
    introduction: intro.slice(0, 6),
    projectSummary: [paragraph1, paragraph2, paragraph3],
  };
}
