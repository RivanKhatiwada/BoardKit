import { minutesModule } from "./minutes";
import { treasurerReportsModule } from "./treasurer-reports";

export interface BoardModule {
  id: string;
  label: string;
  href: string;
  status: "available" | "planned";
}

export const modules: BoardModule[] = [
  { id: "event-report", label: "Event reports", href: "/", status: "available" },
  minutesModule,
  treasurerReportsModule,
];
