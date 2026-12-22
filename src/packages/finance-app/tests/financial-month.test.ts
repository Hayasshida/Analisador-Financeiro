import { describe, expect, it } from "vitest";
import {
  AppError,
  getFinancialMonthWindow,
  getReferenceMonthForDate,
  shiftReferenceMonth,
} from "../index";

describe("Mês Financeiro window calculation", () => {
  it("computes full calendar months when startDay is 1, including leap and non-leap February and December", () => {
    expect(getFinancialMonthWindow("2025-01", 1)).toEqual({
      referenceMonth: "2025-01",
      startDay: 1,
      startDate: "2025-01-01",
      endDate: "2025-01-31",
    });

    expect(getFinancialMonthWindow("2025-04", 1)).toEqual({
      referenceMonth: "2025-04",
      startDay: 1,
      startDate: "2025-04-01",
      endDate: "2025-04-30",
    });

    expect(getFinancialMonthWindow("2025-02", 1)).toEqual({
      referenceMonth: "2025-02",
      startDay: 1,
      startDate: "2025-02-01",
      endDate: "2025-02-28",
    });

    expect(getFinancialMonthWindow("2024-02", 1)).toEqual({
      referenceMonth: "2024-02",
      startDay: 1,
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });

    expect(getFinancialMonthWindow("2025-12", 1)).toEqual({
      referenceMonth: "2025-12",
      startDay: 1,
      startDate: "2025-12-01",
      endDate: "2025-12-31",
    });
  });

  it("computes cross-month windows for intermediate start days including February and year rollover", () => {
    expect(getFinancialMonthWindow("2025-01", 5)).toEqual({
      referenceMonth: "2025-01",
      startDay: 5,
      startDate: "2025-01-05",
      endDate: "2025-02-04",
    });

    expect(getFinancialMonthWindow("2025-02", 5)).toEqual({
      referenceMonth: "2025-02",
      startDay: 5,
      startDate: "2025-02-05",
      endDate: "2025-03-04",
    });

    expect(getFinancialMonthWindow("2025-12", 5)).toEqual({
      referenceMonth: "2025-12",
      startDay: 5,
      startDate: "2025-12-05",
      endDate: "2026-01-04",
    });
  });

  it("computes windows for startDay 28 across January, February (leap and non-leap), and year rollover", () => {
    expect(getFinancialMonthWindow("2025-01", 28)).toEqual({
      referenceMonth: "2025-01",
      startDay: 28,
      startDate: "2025-01-28",
      endDate: "2025-02-27",
    });

    expect(getFinancialMonthWindow("2025-02", 28)).toEqual({
      referenceMonth: "2025-02",
      startDay: 28,
      startDate: "2025-02-28",
      endDate: "2025-03-27",
    });

    expect(getFinancialMonthWindow("2024-02", 28)).toEqual({
      referenceMonth: "2024-02",
      startDay: 28,
      startDate: "2024-02-28",
      endDate: "2024-03-27",
    });

    expect(getFinancialMonthWindow("2025-12", 28)).toEqual({
      referenceMonth: "2025-12",
      startDay: 28,
      startDate: "2025-12-28",
      endDate: "2026-01-27",
    });
  });

  it("rejects out-of-range startDay and invalid referenceMonth formats", () => {
    for (const invalidDay of [0, -1, 29, 31, 5.5, Number.NaN]) {
      expect(() => getFinancialMonthWindow("2025-05", invalidDay)).toThrow(
        AppError,
      );
      try {
        getFinancialMonthWindow("2025-05", invalidDay);
      } catch (error) {
        expect(error).toMatchObject({ code: "VALIDATION_ERROR" });
      }
    }

    for (const invalidMonth of ["2025-00", "2025-13", "2025-5", "2025/05", "invalid"]) {
      expect(() => getFinancialMonthWindow(invalidMonth, 1)).toThrow(AppError);
      try {
        getFinancialMonthWindow(invalidMonth, 1);
      } catch (error) {
        expect(error).toMatchObject({ code: "VALIDATION_ERROR" });
      }
    }
  });

  it("resolves the Mês Financeiro reference month for a given ISO date and shifts months across year boundaries", () => {
    expect(getReferenceMonthForDate("2026-03-01", 1)).toBe("2026-03");
    expect(getReferenceMonthForDate("2026-03-31", 1)).toBe("2026-03");
    expect(getReferenceMonthForDate("2026-03-09", 10)).toBe("2026-02");
    expect(getReferenceMonthForDate("2026-03-10", 10)).toBe("2026-03");
    expect(getReferenceMonthForDate("2026-01-04", 5)).toBe("2025-12");
    expect(getReferenceMonthForDate("2026-01-05", 5)).toBe("2026-01");

    expect(shiftReferenceMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftReferenceMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftReferenceMonth("2026-06", -5)).toBe("2026-01");
  });
});
