import { minutesModule } from "./minutes";
import { treasurerReportsModule } from "./treasurer-reports";

export interface BoardModule {
  id: string;
  label: string;
  href: string;
  status: "available" | "planned";
}

export const modules: BoardModule[] = [
  { id: "event-report", label: "Project Report", href: "/event-report", status: "available" },
  minutesModule,
  { id: "director-report", label: "Director Report", href: "/director-report", status: "available" },
  treasurerReportsModule,
];
