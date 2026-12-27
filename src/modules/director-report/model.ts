const BASE_URL = import.meta.env.BASE_URL.endsWith("/")
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export const DEFAULT_DIRECTOR_LETTERHEAD = `${BASE_URL}letterheads/interact-devbhumi.png`;

export const directorCommittees = [
  { name: "Public Image", defaultRole: "Public Image Director" },
  { name: "Club Service", defaultRole: "Club Service Director" },
  { name: "Community Service", defaultRole: "Community Service Director" },
  { name: "International Service", defaultRole: "International Service Director" },
  { name: "Vocational / Professional Service", defaultRole: "Vocational / Professional Service Director" },
] as const;

export type DirectorCommittee = (typeof directorCommittees)[number]["name"];
export type SignatureMode = "draw" | "upload" | "typed";

export interface ProjectRow {
  name: string;
  date: string;
  chair: string;
}

export interface SignatureData {
  mode: SignatureMode;
  imageDataUrl: string;
  typedText: string;
}

export interface DirectorReport {
  customLetterhead: string;
  clubName: string;
  sponsorClub: string;
  committee: DirectorCommittee;
  reportTitle: string;
  rows: ProjectRow[];
  directorName: string;
  directorRole: string;
  presidentName: string;
  presidentRole: string;
  directorSignature: SignatureData;
  presidentSignature: SignatureData;
}

export const emptySignature = (): SignatureData => ({
  mode: "draw",
  imageDataUrl: "",
  typedText: "",
});

export const emptyDirectorReport = (): DirectorReport => ({
  customLetterhead: "",
  clubName: "Devbhumi",
  sponsorClub: "Birtamod Mid-Town",
  committee: "Public Image",
  reportTitle: "Director Report",
  rows: [{ name: "", date: "", chair: "" }],
  directorName: "",
  directorRole: "Public Image Director",
  presidentName: "",
  presidentRole: "President",
  directorSignature: emptySignature(),
  presidentSignature: emptySignature(),
});

export function defaultRoleForCommittee(committee: DirectorCommittee): string {
  return directorCommittees.find((c) => c.name === committee)?.defaultRole ?? `${committee} Director`;
}

export function hasSignature(sig: SignatureData): boolean {
  if (sig.mode === "typed") return Boolean(sig.typedText.trim());
  return Boolean(sig.imageDataUrl);
}
