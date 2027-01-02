export type MeetingType = "Board" | "General";
export type SignatureMode = "draw" | "upload" | "typed";

export interface SignatureData {
  mode: SignatureMode;
  imageDataUrl: string;
  typedText: string;
}

export interface MeetingMinutes {
  clubName: string;
  sponsorClub: string;
  meetingType: MeetingType;
  meetingNumber: string;
  date: string;
  time: string;
  venue: string;
  presentMembers: string[];
  guests: string[];
  presentCount: string;
  absentCount: string;
  agendas: string[];
  discussions: string[];
  secretaryName: string;
  approverName: string;
  presidentAbsent: boolean;
  secretarySignature: SignatureData;
  approverSignature: SignatureData;
}

export const emptySignature = (): SignatureData => ({
  mode: "draw",
  imageDataUrl: "",
  typedText: "",
});

export const emptyMinutes = (): MeetingMinutes => ({
  clubName: "Devbhumi",
  sponsorClub: "Birtamod Mid-Town",
  meetingType: "Board",
  meetingNumber: "",
  date: "",
  time: "",
  venue: "",
  presentMembers: [""],
  guests: [],
  presentCount: "",
  absentCount: "",
  agendas: [""],
  discussions: [""],
  secretaryName: "",
  approverName: "",
  presidentAbsent: false,
  secretarySignature: emptySignature(),
  approverSignature: emptySignature(),
});

export function hasSignature(sig: SignatureData): boolean {
  if (sig.mode === "typed") return Boolean(sig.typedText.trim());
  return Boolean(sig.imageDataUrl);
}
