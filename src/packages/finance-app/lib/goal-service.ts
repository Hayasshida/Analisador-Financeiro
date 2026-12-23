import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";
import {
  assertValidIsoDate,
  getFinancialMonthWindow,
} from "./financial-month";
import { compareByNamePtBr } from "./named-entity-service";
import type {
  App,
  CreateGoalContributionInput,
  CreateMonthlyLimitInput,
  CreateSavingsGoalInput,
  GoalContribution,
  GoalType,
  ListMonthlyLimitsOptions,
  MonthlyLimitGoal,
  MonthlyLimitProgress,
  MonthlyLimitStatus,
  SavingsGoal,
  SavingsGoalProgress,
  UpdateMonthlyLimitInput,
  UpdateSavingsGoalInput,
  User,
} from "./types";

interface GoalRow {
  id: string;
  user_id: string;
  type: GoalType;
  name: string;
  target_cents: number;
  category_id: string | null;
  person_id: string | null;
  deadline_on: string | null;
  created_at: string;
  updated_at: string;
}

interface ExpenseSummaryRow {
  category_id: string | null;
  person_id: string | null;
  amount_cents: number;
}

interface ContributionAggregateRow {
  goal_id: string;
  accumulated_cents: number;
  contributions_count: number;
}

interface ContributionRow {
  id: string;
  user_id: string;
  goal_id: string;
  amount_cents: number;
  contributed_on: string;
  note: string | null;
  created_at: string;
}

const GOAL_SELECT_COLUMNS = `
  id,
  user_id,
  type,
  name,
  target_cents,
  category_id,
  person_id,
  deadline_on,
  created_at,
  updated_at
`;

const CONTRIBUTION_SELECT_COLUMNS = `
  id,
  user_id,
  goal_id,
  amount_cents,
  contributed_on,
  note,
  created_at
`;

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

function mapSavingsGoalRow(row: GoalRow): SavingsGoal {
  return {
    id: row.id,
    userId: row.user_id,
    type: "savings_goal",
    name: row.name,
    targetCents: row.target_cents,
    deadlineOn: row.deadline_on,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapContributionRow(row: ContributionRow): GoalContribution {
  return {
    id: row.id,
    userId: row.user_id,
    goalId: row.goal_id,
    amountCents: row.amount_cents,
    contributedOn: row.contributed_on,
    note: row.note,
    createdAt: row.created_at,
  };
}

function roundPercentOneDecimal(numerator: number, denominator: number): number {
  return Math.round((numerator / denominator) * 1000) / 10;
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

function goalNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Meta não encontrada.");
}

function contributionNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Aporte não encontrado.");
}

function validateMonthlyLimitFields(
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

function validateSavingsGoalFields(
  input: CreateSavingsGoalInput | UpdateSavingsGoalInput,
): {
  readonly name: string;
  readonly targetCents: number;
  readonly deadlineOn: string | null;
} {
  const name = input.name.trim();
  if (!name) {
    throw new AppError("VALIDATION_ERROR", "Informe o nome da Meta.");
  }

  if (!Number.isSafeInteger(input.targetCents) || input.targetCents <= 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um valor-alvo válido maior que R$ 0,00.",
    );
  }

  const rawDeadline = input.deadlineOn?.trim() ?? "";
  const deadlineOn = rawDeadline ? assertValidIsoDate(rawDeadline) : null;

  return {
    name,
    targetCents: input.targetCents,
    deadlineOn,
  };
}

function validateContributionFields(input: CreateGoalContributionInput): {
  readonly amountCents: number;
  readonly contributedOn: string;
  readonly note: string | null;
} {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um valor de Aporte válido maior que R$ 0,00.",
    );
  }

  const contributedOn = assertValidIsoDate(input.contributedOn.trim());
  const trimmedNote = input.note?.trim() ?? "";

  return {
    amountCents: input.amountCents,
    contributedOn,
    note: trimmedNote || null,
  };
}

export function createGoalService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["goals"] {
  async function findGoalRowForUser(
    executor: SqlExecutor,
    userId: string,
    id: string,
  ): Promise<GoalRow | null> {
    const rows = await executor.select<GoalRow>(
      `SELECT ${GOAL_SELECT_COLUMNS}
       FROM goals
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    return rows[0] ?? null;
  }

  async function requireSavingsGoalRowForUser(
    executor: SqlExecutor,
    userId: string,
    goalId: string,
    mismatchMessage: string,
  ): Promise<GoalRow> {
    const existing = await findGoalRowForUser(executor, userId, goalId);
    if (!existing) {
      throw goalNotFoundError();
    }
    if (existing.type !== "savings_goal") {
      throw new AppError("VALIDATION_ERROR", mismatchMessage);
    }
    return existing;
  }

  async function assertOptionalLinkedEntityForUser(
    executor: SqlExecutor,
    userId: string,
    entityId: string | null,
    table: "people" | "categories",
    notFoundMessage: string,
  ): Promise<void> {
    if (entityId === null) {
      return;
    }
    const rows = await executor.select<{ id: string }>(
      `SELECT id FROM ${table} WHERE id = $1 AND user_id = $2`,
      [entityId, userId],
    );
    if (rows.length === 0) {
      throw new AppError("NOT_FOUND", notFoundMessage);
    }
  }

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
        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          validated.categoryId,
          "categories",
          "Categoria não encontrada.",
        );
        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          validated.personId,
          "people",
          "Pessoa não encontrada.",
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
        const existing = await findGoalRowForUser(tx, user.id, id);
        if (!existing) {
          throw goalNotFoundError();
        }
        if (existing.type !== "monthly_limit") {
          throw new AppError(
            "VALIDATION_ERROR",
            "A Meta informada não é um Limite de Gasto Mensal.",
          );
        }

        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          validated.categoryId,
          "categories",
          "Categoria não encontrada.",
        );
        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          validated.personId,
          "people",
          "Pessoa não encontrada.",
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

    async listSavingsGoals(): Promise<SavingsGoalProgress[]> {
      const user = requireCurrentUser();
      const [goalRows, aggregateRows] = await Promise.all([
        db.select<GoalRow>(
          `SELECT ${GOAL_SELECT_COLUMNS}
           FROM goals
           WHERE user_id = $1 AND type = 'savings_goal'`,
          [user.id],
        ),
        db.select<ContributionAggregateRow>(
          `SELECT goal_id,
                  COALESCE(SUM(amount_cents), 0) AS accumulated_cents,
                  COUNT(*) AS contributions_count
           FROM goal_contributions
           WHERE user_id = $1
           GROUP BY goal_id`,
          [user.id],
        ),
      ]);

      const totalsByGoalId = new Map(
        aggregateRows.map((row) => [
          row.goal_id,
          {
            accumulatedCents: Number(row.accumulated_cents ?? 0),
            contributionsCount: Number(row.contributions_count ?? 0),
          },
        ]),
      );

      return goalRows
        .map(mapSavingsGoalRow)
        .sort(compareByNamePtBr)
        .map((goal) => {
          const totals = totalsByGoalId.get(goal.id) ?? {
            accumulatedCents: 0,
            contributionsCount: 0,
          };
          return {
            ...goal,
            accumulatedCents: totals.accumulatedCents,
            remainingCents: Math.max(
              0,
              goal.targetCents - totals.accumulatedCents,
            ),
            progressPercent: roundPercentOneDecimal(
              totals.accumulatedCents,
              goal.targetCents,
            ),
            contributionsCount: totals.contributionsCount,
          };
        });
    },

    async createSavingsGoal(
      input: CreateSavingsGoalInput,
    ): Promise<SavingsGoal> {
      const user = requireCurrentUser();
      const validated = validateSavingsGoalFields(input);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO goals (
            id, user_id, type, name, target_cents, category_id, person_id,
            deadline_on, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            id,
            user.id,
            "savings_goal",
            validated.name,
            validated.targetCents,
            null,
            null,
            validated.deadlineOn,
            now,
            now,
          ],
        );

        const created = await findGoalRowForUser(tx, user.id, id);
        if (!created) {
          throw new Error("Failed to read created goal.");
        }
        return mapSavingsGoalRow(created);
      });
    },

    async updateSavingsGoal(
      id: string,
      input: UpdateSavingsGoalInput,
    ): Promise<SavingsGoal> {
      const user = requireCurrentUser();
      const validated = validateSavingsGoalFields(input);
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await requireSavingsGoalRowForUser(
          tx,
          user.id,
          id,
          "A Meta informada não é um Objetivo de Economia.",
        );

        await tx.execute(
          `UPDATE goals
           SET name = $1,
               target_cents = $2,
               deadline_on = $3,
               updated_at = $4
           WHERE id = $5 AND user_id = $6`,
          [
            validated.name,
            validated.targetCents,
            validated.deadlineOn,
            now,
            id,
            user.id,
          ],
        );

        const updated = await findGoalRowForUser(tx, user.id, id);
        if (!updated) {
          throw goalNotFoundError();
        }
        return mapSavingsGoalRow(updated);
      });
    },

    async delete(id: string): Promise<void> {
      const user = requireCurrentUser();
      const result = await db.execute(
        `DELETE FROM goals
         WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      if (result.rowsAffected === 0) {
        throw goalNotFoundError();
      }
    },

    async listContributions(goalId: string): Promise<GoalContribution[]> {
      const user = requireCurrentUser();
      await requireSavingsGoalRowForUser(
        db,
        user.id,
        goalId,
        "Aportes existem apenas para Objetivos de Economia.",
      );

      const rows = await db.select<ContributionRow>(
        `SELECT ${CONTRIBUTION_SELECT_COLUMNS}
         FROM goal_contributions
         WHERE goal_id = $1 AND user_id = $2
         ORDER BY contributed_on DESC, created_at DESC, id DESC`,
        [goalId, user.id],
      );
      return rows.map(mapContributionRow);
    },

    async addContribution(
      goalId: string,
      input: CreateGoalContributionInput,
    ): Promise<GoalContribution> {
      const user = requireCurrentUser();
      const validated = validateContributionFields(input);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await requireSavingsGoalRowForUser(
          tx,
          user.id,
          goalId,
          "Aportes só podem ser registrados em Objetivos de Economia.",
        );

        await tx.execute(
          `INSERT INTO goal_contributions (
            id, user_id, goal_id, amount_cents, contributed_on, note, created_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            id,
            user.id,
            goalId,
            validated.amountCents,
            validated.contributedOn,
            validated.note,
            now,
          ],
        );

        const rows = await tx.select<ContributionRow>(
          `SELECT ${CONTRIBUTION_SELECT_COLUMNS}
           FROM goal_contributions
           WHERE id = $1 AND user_id = $2`,
          [id, user.id],
        );
        const created = rows[0];
        if (!created) {
          throw new Error("Failed to read created contribution.");
        }
        return mapContributionRow(created);
      });
    },

    async deleteContribution(contributionId: string): Promise<void> {
      const user = requireCurrentUser();
      const result = await db.execute(
        `DELETE FROM goal_contributions
         WHERE id = $1 AND user_id = $2`,
        [contributionId, user.id],
      );
      if (result.rowsAffected === 0) {
        throw contributionNotFoundError();
      }
    },
  };
}
