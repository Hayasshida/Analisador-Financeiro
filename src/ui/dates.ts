import {
  getFinancialMonthWindow,
  type FinancialMonthWindow,
} from "../packages/finance-app";

export function tryGetFinancialMonthWindow(
  referenceMonth: string,
  startDay: number,
): FinancialMonthWindow | null {
  if (!referenceMonth) {
    return null;
  }
  try {
    return getFinancialMonthWindow(referenceMonth, startDay);
  } catch {
    return null;
  }
}

export function getTodayIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getCurrentReferenceMonth(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatIsoDatePtBr(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

const SHORT_MONTH_NAMES_PT_BR = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
] as const;

export function formatReferenceMonthShortPtBr(referenceMonth: string): string {
  const [yearStr = "", monthStr = ""] = referenceMonth.split("-");
  const monthIndex = Number.parseInt(monthStr, 10) - 1;
  const monthLabel = SHORT_MONTH_NAMES_PT_BR[monthIndex];
  if (!monthLabel || yearStr.length !== 4) {
    return referenceMonth;
  }
  return `${monthLabel}/${yearStr.slice(2)}`;
}

export function formatDeadlineDistancePtBr(
  deadlineIso: string,
  todayIso: string = getTodayIsoDate(),
): string {
  const [year = 0, month = 1, day = 1] = deadlineIso
    .split("-")
    .map((part) => Number.parseInt(part, 10));
  const [tYear = 0, tMonth = 1, tDay = 1] = todayIso
    .split("-")
    .map((part) => Number.parseInt(part, 10));

  const deadlineUtc = Date.UTC(year, month - 1, day);
  const todayUtc = Date.UTC(tYear, tMonth - 1, tDay);
  const diffDays = Math.round((deadlineUtc - todayUtc) / 86_400_000);

  if (diffDays === 0) {
    return "vence hoje";
  }
  if (diffDays === 1) {
    return "falta 1 dia";
  }
  if (diffDays > 1) {
    return `faltam ${diffDays} dias`;
  }
  if (diffDays === -1) {
    return "vencido há 1 dia";
  }
  return `vencido há ${Math.abs(diffDays)} dias`;
}
