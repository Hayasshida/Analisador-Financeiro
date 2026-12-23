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
