import type { SqlExecutor, SqlParam } from "../../database";
import {
  getFinancialMonthWindow,
  getReferenceMonthForDate,
  shiftReferenceMonth,
} from "./financial-month";
import { roundPercentOneDecimal } from "./percent";
import type {
  App,
  DashboardCategoryBreakdownItem,
  DashboardMonthlyEvolutionPoint,
  DashboardPersonBreakdownItem,
  DashboardQuery,
  DashboardSummary,
  FinancialMonthWindow,
  User,
} from "./types";

interface TotalBalanceRow {
  total_balance_cents: number;
}

interface CountRow {
  count: number;
}

interface DashboardEntryRow {
  occurred_on: string;
  amount_cents: number;
  category_id: string | null;
  category_name: string | null;
  person_id: string | null;
  person_name: string | null;
}

interface ExpenseBreakdownBucket {
  readonly id: string | null;
  readonly label: string;
  readonly totalCents: number;
  readonly sharePercent: number;
  readonly entriesCount: number;
}

const EVOLUTION_MONTHS_COUNT = 6;
const UNCATEGORIZED_LABEL = "Sem Categoria";
const UNASSIGNED_PERSON_LABEL = "Não atribuído";

function compareBreakdownDesc(
  a: { readonly totalCents: number; readonly label: string },
  b: { readonly totalCents: number; readonly label: string },
): number {
  if (b.totalCents !== a.totalCents) {
    return b.totalCents - a.totalCents;
  }
  return a.label.localeCompare(b.label, "pt-BR");
}

function buildExpenseBreakdown(
  rows: readonly DashboardEntryRow[],
  totalExpensesCents: number,
  getKey: (row: DashboardEntryRow) => string | null,
  getName: (row: DashboardEntryRow) => string | null,
  fallbackLabel: string,
): ExpenseBreakdownBucket[] {
  const buckets = new Map<
    string | null,
    { label: string; totalCents: number; entriesCount: number }
  >();

  for (const row of rows) {
    if (row.amount_cents >= 0) {
      continue;
    }
    const key = getKey(row);
    const existing = buckets.get(key);
    const expenseCents = -row.amount_cents;
    if (existing) {
      existing.totalCents += expenseCents;
      existing.entriesCount += 1;
    } else {
      buckets.set(key, {
        label: key === null ? fallbackLabel : (getName(row) ?? fallbackLabel),
        totalCents: expenseCents,
        entriesCount: 1,
      });
    }
  }

  return Array.from(buckets.entries())
    .map(([id, bucket]) => ({
      id,
      label: bucket.label,
      totalCents: bucket.totalCents,
      sharePercent:
        totalExpensesCents > 0
          ? roundPercentOneDecimal(bucket.totalCents, totalExpensesCents)
          : 0,
      entriesCount: bucket.entriesCount,
    }))
    .sort(compareBreakdownDesc);
}

function buildCategoryBreakdown(
  rows: readonly DashboardEntryRow[],
  totalExpensesCents: number,
): DashboardCategoryBreakdownItem[] {
  return buildExpenseBreakdown(
    rows,
    totalExpensesCents,
    (row) => row.category_id,
    (row) => row.category_name,
    UNCATEGORIZED_LABEL,
  ).map((item) => ({
    categoryId: item.id,
    categoryName: item.label,
    totalCents: item.totalCents,
    sharePercent: item.sharePercent,
    entriesCount: item.entriesCount,
  }));
}

function buildPersonBreakdown(
  rows: readonly DashboardEntryRow[],
  totalExpensesCents: number,
): DashboardPersonBreakdownItem[] {
  return buildExpenseBreakdown(
    rows,
    totalExpensesCents,
    (row) => row.person_id,
    (row) => row.person_name,
    UNASSIGNED_PERSON_LABEL,
  ).map((item) => ({
    personId: item.id,
    personName: item.label,
    totalCents: item.totalCents,
    sharePercent: item.sharePercent,
    entriesCount: item.entriesCount,
  }));
}

function buildEvolutionWindows(
  referenceMonth: string,
  startDay: number,
): FinancialMonthWindow[] {
  const windows: FinancialMonthWindow[] = [];
  for (let offset = -(EVOLUTION_MONTHS_COUNT - 1); offset <= 0; offset += 1) {
    const month = shiftReferenceMonth(referenceMonth, offset);
    windows.push(getFinancialMonthWindow(month, startDay));
  }
  return windows;
}

export function createDashboardService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
  goals: App["goals"],
): App["dashboard"] {
  return {
    async getSummary(query: DashboardQuery): Promise<DashboardSummary> {
      const user = requireCurrentUser();
      const window = getFinancialMonthWindow(
        query.referenceMonth,
        user.financialMonthStartDay,
      );
      const evolutionWindows = buildEvolutionWindows(
        window.referenceMonth,
        user.financialMonthStartDay,
      );
      const seriesStartDate = evolutionWindows[0]!.startDate;
      const seriesEndDate = window.endDate;

      const balanceFilterCondition =
        query.bankAccountId !== undefined
          ? "AND bank_accounts.id = $2"
          : "AND bank_accounts.archived_at IS NULL";
      const balanceSql = `SELECT COALESCE(SUM(
          bank_accounts.initial_balance_cents + COALESCE(
            (SELECT SUM(entries.amount_cents)
             FROM entries
             WHERE entries.bank_account_id = bank_accounts.id
               AND entries.user_id = bank_accounts.user_id),
            0
          )
        ), 0) AS total_balance_cents
        FROM bank_accounts
        WHERE bank_accounts.user_id = $1
          ${balanceFilterCondition}`;

      const balanceParams: SqlParam[] =
        query.bankAccountId !== undefined
          ? [user.id, query.bankAccountId]
          : [user.id];

      const entryConditions: string[] = [
        "entries.user_id = $1",
        "entries.occurred_on >= $2",
        "entries.occurred_on <= $3",
      ];
      const entryParams: SqlParam[] = [
        user.id,
        seriesStartDate,
        seriesEndDate,
      ];

      if (query.bankAccountId !== undefined) {
        entryParams.push(query.bankAccountId);
        entryConditions.push(`entries.bank_account_id = $${entryParams.length}`);
      }

      if (query.personId === null) {
        entryConditions.push("entries.person_id IS NULL");
      } else if (query.personId !== undefined) {
        entryParams.push(query.personId);
        entryConditions.push(`entries.person_id = $${entryParams.length}`);
      }

      const [
        balanceRows,
        seriesEntryRows,
        totalPendingRows,
        monthlyLimits,
        savingsGoals,
      ] = await Promise.all([
        db.select<TotalBalanceRow>(balanceSql, balanceParams),
        db.select<DashboardEntryRow>(
          `SELECT entries.occurred_on,
                  entries.amount_cents,
                  entries.category_id,
                  categories.name AS category_name,
                  entries.person_id,
                  people.name AS person_name
           FROM entries
           LEFT JOIN categories
             ON categories.id = entries.category_id
            AND categories.user_id = entries.user_id
           LEFT JOIN people
             ON people.id = entries.person_id
            AND people.user_id = entries.user_id
           WHERE ${entryConditions.join(" AND ")}`,
          entryParams,
        ),
        db.select<CountRow>(
          `SELECT COUNT(*) AS count
           FROM entries
           WHERE user_id = $1
             AND (person_id IS NULL OR category_id IS NULL)`,
          [user.id],
        ),
        goals.listMonthlyLimits({ referenceMonth: window.referenceMonth }),
        goals.listSavingsGoals(),
      ]);

      const evolutionBuckets = new Map<
        string,
        { incomeCents: number; expensesCents: number }
      >(
        evolutionWindows.map((item) => [
          item.referenceMonth,
          { incomeCents: 0, expensesCents: 0 },
        ]),
      );

      const currentMonthRows: DashboardEntryRow[] = [];

      for (const row of seriesEntryRows) {
        const refMonth = getReferenceMonthForDate(
          row.occurred_on,
          user.financialMonthStartDay,
        );
        const bucket = evolutionBuckets.get(refMonth);
        if (bucket) {
          if (row.amount_cents > 0) {
            bucket.incomeCents += row.amount_cents;
          } else {
            bucket.expensesCents += -row.amount_cents;
          }
        }
        if (refMonth === window.referenceMonth) {
          currentMonthRows.push(row);
        }
      }

      const monthlyEvolution: DashboardMonthlyEvolutionPoint[] =
        evolutionWindows.map((item) => {
          const bucket = evolutionBuckets.get(item.referenceMonth) ?? {
            incomeCents: 0,
            expensesCents: 0,
          };
          return {
            referenceMonth: item.referenceMonth,
            startDate: item.startDate,
            endDate: item.endDate,
            incomeCents: bucket.incomeCents,
            expensesCents: bucket.expensesCents,
            netResultCents: bucket.incomeCents - bucket.expensesCents,
          };
        });

      const currentBucket = evolutionBuckets.get(window.referenceMonth) ?? {
        incomeCents: 0,
        expensesCents: 0,
      };
      const totalBalanceCents = Number(balanceRows[0]?.total_balance_cents ?? 0);
      const incomeCents = currentBucket.incomeCents;
      const expensesCents = currentBucket.expensesCents;
      const expectedMonthlyIncomeCents = user.expectedMonthlyIncomeCents;
      const incomeCommitmentPercent =
        expectedMonthlyIncomeCents !== null && expectedMonthlyIncomeCents > 0
          ? roundPercentOneDecimal(expensesCents, expectedMonthlyIncomeCents)
          : null;

      const pendingEntriesCount = currentMonthRows.filter(
        (row) => row.person_id === null || row.category_id === null,
      ).length;
      const totalPendingEntriesCount = Number(totalPendingRows[0]?.count ?? 0);

      return {
        window,
        totalBalanceCents,
        incomeCents,
        expensesCents,
        netResultCents: incomeCents - expensesCents,
        expectedMonthlyIncomeCents,
        incomeCommitmentPercent,
        expensesByCategory: buildCategoryBreakdown(
          currentMonthRows,
          expensesCents,
        ),
        expensesByPerson: buildPersonBreakdown(currentMonthRows, expensesCents),
        monthlyEvolution,
        goals: {
          monthlyLimits,
          savingsGoals,
        },
        pendingEntriesCount,
        totalPendingEntriesCount,
      };
    },
  };
}
