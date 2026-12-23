import type { MonthlyLimitStatus } from "../packages/finance-app";

export const MONTHLY_LIMIT_STATUS_LABELS: Record<MonthlyLimitStatus, string> = {
  ok: "Dentro do limite",
  near_limit: "Próximo do limite",
  exceeded: "Estourado",
};
