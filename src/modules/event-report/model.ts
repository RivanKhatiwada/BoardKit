export const committees = [
  "Community Service",
  "Club Service",
  "Professional Service",
  "International Service",
  "Public Image",
] as const;

export const focusAreas = [
  "Peacebuilding and Conflict Prevention",
  "Disease Prevention and Treatment",
  "Water, Sanitation, and Hygiene",
  "Maternal and Child Health",
  "Basic Education and Literacy",
  "Community Economic Development",
  "Environment",
  "None",
] as const;

export interface Guest {
  name: string;
  designation: string;
  club: string;
}

export interface Letterhead {
  mode: "built-in" | "custom";
  clubName: string;
  tagline: string;
  emblem: string;
  customImage: string;
}

export interface EventReport {
  letterhead: Letterhead;
  eventTitle: string;
  projectNumber: string;
  date: string;
  time: string;
  venue: string;
  collaboratedWith: string;
  committee: string;
  sponsors: string;
  areaOfFocus: string;
  participationMode: "Hosted" | "Participated";
  guests: Guest[];
  summary: string;
  highlights: string;
  photos: string[];
  feedback: string;
}

export const emptyReport = (): EventReport => ({
  letterhead: { mode: "built-in", clubName: "", tagline: "", emblem: "", customImage: "" },
  eventTitle: "",
  projectNumber: "",
  date: "",
  time: "",
  venue: "",
  collaboratedWith: "",
  committee: "",
  sponsors: "",
  areaOfFocus: "",
  participationMode: "Hosted",
  guests: [],
  summary: "",
  highlights: "",
  photos: [],
  feedback: "",
});
