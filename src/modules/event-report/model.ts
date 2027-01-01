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

export const eventStates = [
  "Organized",
  "Co-hosted",
  "Collaborated",
] as const;

export type EventState = (typeof eventStates)[number];

export interface Guest {
  name: string;
  designation: string;
  club: string;
}

export interface ReportHeadings {
  about: string;
  introduction: string;
  summary: string;
  photos: string;
  feedback: string;
}

export interface ProjectSections {
  objectives: string;
  methodology: string;
  implementation: string;
  challenges: string;
  outcomes: string;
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
  collaboratedWith: string;
  committee: string;
  sponsors: string[];
  guests: Guest[];
  areaOfFocus: (typeof focusAreas)[number];
  state: EventState;
  theme: string;
  whatHow: string;
  outcome: string;
  introduction: string[];
  summary: string;
  projectSections: ProjectSections;
  photos: string[];
  feedback: string[];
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
  collaboratedWith: "",
  committee: "",
  sponsors: [],
  guests: [],
  areaOfFocus: "None",
  state: "Organized",
  theme: "",
  whatHow: "",
  outcome: "",
  introduction: ["", "", "", "", ""],
  summary: "",
  projectSections: {
    objectives: "",
    methodology: "",
    implementation: "",
    challenges: "",
    outcomes: "",
  },
  photos: [],
  feedback: [],
  headings: {
    about: "About:",
    introduction: "Introduction:",
    summary: "Summary:",
    photos: "Photos:",
    feedback: "Feedback:",
  },
});
