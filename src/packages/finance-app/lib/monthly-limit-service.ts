import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";
import { getFinancialMonthWindow } from "./financial-month";
import {
  findGoalRowForUser,
  GOAL_SELECT_COLUMNS,
  type GoalRow,
  goalNotFoundError,
  requireGoalRowForUser,
} from "./goal-helpers";
import { assertOptionalLinkedEntityForUser } from "./linked-entity-helpers";
import { roundPercentOneDecimal } from "./percent";
import { compareByNamePtBr } from "./pt-br-text";
import type {
  App,
  CreateMonthlyLimitInput,
  ListMonthlyLimitsOptions,
  MonthlyLimitGoal,
  MonthlyLimitProgress,
  MonthlyLimitStatus,
  UpdateMonthlyLimitInput,
  User,
} from "./types";

interface ExpenseSummaryRow {
  category_id: string | null;
  person_id: string | null;
  amount_cents: number;
}

const NEAR_LIMIT_THRESHOLD_PERCENT = 80;

function mapMonthlyLimitRow(row: GoalRow): MonthlyLimitGoal {
  return {
    id: row.id,
    userId: row.user_id,
    type: "monthly_limit",
    name: row.name,
    targetCents: row.target_cents,
    categoryId: row.category_id,
    personId: row.person_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function resolveMonthlyLimitStatus(
  spentCents: number,
  targetCents: number,
): MonthlyLimitStatus {
  if (spentCents > targetCents) {
    return "exceeded";
  }
  if (spentCents * 100 >= targetCents * NEAR_LIMIT_THRESHOLD_PERCENT) {
    return "near_limit";
  }
  return "ok";
}

export function validateMonthlyLimitFields(
  input: CreateMonthlyLimitInput | UpdateMonthlyLimitInput,
): {
  readonly name: string;
  readonly targetCents: number;
  readonly categoryId: string | null;
  readonly personId: string | null;
} {
  const name = input.name.trim();
  if (!name) {
    throw new AppError("VALIDATION_ERROR", "Informe o nome da Meta.");
  }

  if (!Number.isSafeInteger(input.targetCents) || input.targetCents <= 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um valor limite válido maior que R$ 0,00.",
    );
  }

  return {
    name,
    targetCents: input.targetCents,
    categoryId: input.categoryId ?? null,
    personId: input.personId ?? null,
  };
}

async function assertMonthlyLimitLinksForUser(
  executor: SqlExecutor,
  userId: string,
  categoryId: string | null,
  personId: string | null,
): Promise<void> {
  await assertOptionalLinkedEntityForUser(
    executor,
    userId,
    categoryId,
    "categories",
    "Categoria não encontrada.",
  );
  await assertOptionalLinkedEntityForUser(
    executor,
    userId,
    personId,
    "people",
    "Pessoa não encontrada.",
  );
}

type MonthlyLimitService = Pick<
  App["goals"],
  "listMonthlyLimits" | "createMonthlyLimit" | "updateMonthlyLimit"
>;

export function createMonthlyLimitService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): MonthlyLimitService {
  return {
    async listMonthlyLimits(
      options: ListMonthlyLimitsOptions,
    ): Promise<MonthlyLimitProgress[]> {
      const user = requireCurrentUser();
      const window = getFinancialMonthWindow(
        options.referenceMonth,
        user.financialMonthStartDay,
      );

      const [goalRows, expenseRows] = await Promise.all([
        db.select<GoalRow>(
          `SELECT ${GOAL_SELECT_COLUMNS}
           FROM goals
           WHERE user_id = $1 AND type = 'monthly_limit'`,
          [user.id],
        ),
        db.select<ExpenseSummaryRow>(
          `SELECT category_id, person_id, amount_cents
           FROM entries
           WHERE user_id = $1
             AND amount_cents < 0
             AND occurred_on >= $2
             AND occurred_on <= $3`,
          [user.id, window.startDate, window.endDate],
        ),
      ]);

      return goalRows
        .map(mapMonthlyLimitRow)
        .sort(compareByNamePtBr)
        .map((goal) => {
          let spentCents = 0;
          for (const expense of expenseRows) {
            if (
              goal.categoryId !== null &&
              expense.category_id !== goal.categoryId
            ) {
              continue;
            }
            if (goal.personId !== null && expense.person_id !== goal.personId) {
              continue;
            }
            spentCents += -expense.amount_cents;
          }

          return {
            ...goal,
            referenceMonth: window.referenceMonth,
            spentCents,
            remainingCents: goal.targetCents - spentCents,
            utilizationPercent: roundPercentOneDecimal(
              spentCents,
              goal.targetCents,
            ),
            status: resolveMonthlyLimitStatus(spentCents, goal.targetCents),
          };
        });
    },

    async createMonthlyLimit(
      input: CreateMonthlyLimitInput,
    ): Promise<MonthlyLimitGoal> {
      const user = requireCurrentUser();
      const validated = validateMonthlyLimitFields(input);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await assertMonthlyLimitLinksForUser(
          tx,
          user.id,
          validated.categoryId,
          validated.personId,
        );

        await tx.execute(
          `INSERT INTO goals (
            id, user_id, type, name, target_cents, category_id, person_id,
            deadline_on, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            id,
            user.id,
            "monthly_limit",
            validated.name,
            validated.targetCents,
            validated.categoryId,
            validated.personId,
            null,
            now,
            now,
          ],
        );

        const created = await findGoalRowForUser(tx, user.id, id);
        if (!created) {
          throw new Error("Failed to read created goal.");
        }
        return mapMonthlyLimitRow(created);
      });
    },

    async updateMonthlyLimit(
      id: string,
      input: UpdateMonthlyLimitInput,
    ): Promise<MonthlyLimitGoal> {
      const user = requireCurrentUser();
      const validated = validateMonthlyLimitFields(input);
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await requireGoalRowForUser(
          tx,
          user.id,
          id,
          "monthly_limit",
          "A Meta informada não é um Limite de Gasto Mensal.",
        );

        await assertMonthlyLimitLinksForUser(
          tx,
          user.id,
          validated.categoryId,
          validated.personId,
        );

        await tx.execute(
          `UPDATE goals
           SET name = $1,
               target_cents = $2,
               category_id = $3,
               person_id = $4,
               updated_at = $5
           WHERE id = $6 AND user_id = $7`,
          [
            validated.name,
            validated.targetCents,
            validated.categoryId,
            validated.personId,
            now,
            id,
            user.id,
          ],
        );

        const updated = await findGoalRowForUser(tx, user.id, id);
        if (!updated) {
          throw goalNotFoundError();
        }
        return mapMonthlyLimitRow(updated);
      });
    },
  };
}
