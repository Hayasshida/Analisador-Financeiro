import type { User } from "./types";

export interface UserProfileRow {
  id: string;
  username: string;
  name: string;
  expected_monthly_income_cents: number | null;
  financial_month_start_day: number;
  created_at: string;
  updated_at: string;
}

export function mapUserRow(row: UserProfileRow): User {
  return {
    id: row.id,
    username: row.username,
    name: row.name,
    expectedMonthlyIncomeCents: row.expected_monthly_income_cents,
    financialMonthStartDay: row.financial_month_start_day,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
