export interface BoardModule {
  id: string;
  label: string;
  href: string;
  status: "available" | "planned";
}

export const modules: BoardModule[] = [
  { id: "event-report", label: "Event reports", href: "/", status: "available" },
  { id: "minutes", label: "Meeting minutes", href: "#minutes", status: "planned" },
  { id: "finance", label: "Finance", href: "#finance", status: "planned" },
];
