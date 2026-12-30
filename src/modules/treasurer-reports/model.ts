export type SignatureMode = "draw" | "upload" | "typed";

export interface LedgerEntry {
  date: string;
  particulars: string;
  amount: string;
}

export interface SignatureData {
  mode: SignatureMode;
  imageDataUrl: string;
  typedText: string;
}

export interface TreasurerReport {
  clubName: string;
  sponsorClub: string;
  reportMonth: string;
  beginningBalanceDate: string;
  beginningBalanceAmount: string;
  income: LedgerEntry[];
  expenses: LedgerEntry[];
  treasurerName: string;
  approverName: string;
  treasurerSignature: SignatureData;
  approverSignature: SignatureData;
}

export const emptySignature = (): SignatureData => ({
  mode: "draw",
  imageDataUrl: "",
  typedText: "",
});

export const emptyLedgerEntry = (): LedgerEntry => ({
  date: "",
  particulars: "",
  amount: "",
});

export const emptyTreasurerReport = (): TreasurerReport => ({
  clubName: "Devbhumi",
  sponsorClub: "Birtamode Mid-Town",
  reportMonth: "",
  beginningBalanceDate: "",
  beginningBalanceAmount: "",
  income: [emptyLedgerEntry()],
  expenses: [emptyLedgerEntry()],
  treasurerName: "",
  approverName: "",
  treasurerSignature: emptySignature(),
  approverSignature: emptySignature(),
});

export function parseAmount(raw: string): number {
  const cleaned = raw.replace(/,/g, "").replace(/[^\d.-]/g, "");
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function formatAmount(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const formatted = Number.isInteger(rounded)
    ? rounded.toLocaleString("en-US")
    : rounded.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${formatted} /-`;
}

export function hasSignature(sig: SignatureData): boolean {
  if (sig.mode === "typed") return Boolean(sig.typedText.trim());
  return Boolean(sig.imageDataUrl);
}
