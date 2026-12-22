import { AppError } from "./errors";
import type { FinancialMonthWindow } from "./types";

const REFERENCE_MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_DATE_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const MIN_FINANCIAL_MONTH_START_DAY = 1;
export const MAX_FINANCIAL_MONTH_START_DAY = 28;

function parseIsoDateParts(isoDate: string): {
  readonly year: number;
  readonly month: number;
  readonly day: number;
} {
  const match = ISO_DATE_PATTERN.exec(isoDate);
  if (!match) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe uma data válida no formato AAAA-MM-DD.",
    );
  }
  const year = Number.parseInt(match[1]!, 10);
  const month = Number.parseInt(match[2]!, 10);
  const day = Number.parseInt(match[3]!, 10);

  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() + 1 !== month ||
    utc.getUTCDate() !== day
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe uma data válida no formato AAAA-MM-DD.",
    );
  }

  return { year, month, day };
}

export function assertValidIsoDate(isoDate: string): string {
  parseIsoDateParts(isoDate);
  return isoDate;
}

export function assertValidFinancialMonthStartDay(startDay: number): void {
  if (
    !Number.isInteger(startDay) ||
    startDay < MIN_FINANCIAL_MONTH_START_DAY ||
    startDay > MAX_FINANCIAL_MONTH_START_DAY
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      `O dia de início do Mês Financeiro deve estar entre ${MIN_FINANCIAL_MONTH_START_DAY} e ${MAX_FINANCIAL_MONTH_START_DAY}.`,
    );
  }
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseReferenceMonthParts(referenceMonth: string): {
  readonly year: number;
  readonly month: number;
} {
  const match = REFERENCE_MONTH_PATTERN.exec(referenceMonth);
  if (!match) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Mês de referência inválido. Use o formato AAAA-MM.",
    );
  }
  return {
    year: Number.parseInt(match[1]!, 10),
    month: Number.parseInt(match[2]!, 10),
  };
}

export function getFinancialMonthWindow(
  referenceMonth: string,
  startDay: number,
): FinancialMonthWindow {
  assertValidFinancialMonthStartDay(startDay);
  const { year, month } = parseReferenceMonthParts(referenceMonth);

  const startDate = formatIsoDate(year, month, startDay);
  const nextMonthYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const endUtc = new Date(0);
  endUtc.setUTCFullYear(nextMonthYear, nextMonth - 1, startDay - 1);
  const endDate = formatIsoDate(
    endUtc.getUTCFullYear(),
    endUtc.getUTCMonth() + 1,
    endUtc.getUTCDate(),
  );

  return {
    referenceMonth,
    startDay,
    startDate,
    endDate,
  };
}

function formatReferenceMonth(year: number, month: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

export function shiftReferenceMonth(
  referenceMonth: string,
  deltaMonths: number,
): string {
  const { year, month } = parseReferenceMonthParts(referenceMonth);
  if (!Number.isInteger(deltaMonths)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Deslocamento de Mês Financeiro inválido.",
    );
  }

  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const shiftedYear = Math.floor(totalMonths / 12);
  const shiftedMonth = ((totalMonths % 12) + 12) % 12 + 1;
  return formatReferenceMonth(shiftedYear, shiftedMonth);
}

export function getReferenceMonthForDate(
  isoDate: string,
  startDay: number,
): string {
  assertValidFinancialMonthStartDay(startDay);
  const { year, month, day } = parseIsoDateParts(isoDate);
  const calendarMonth = formatReferenceMonth(year, month);
  if (day < startDay) {
    return shiftReferenceMonth(calendarMonth, -1);
  }
  return calendarMonth;
}
