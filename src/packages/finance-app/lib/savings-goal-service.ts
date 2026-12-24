import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";
import { assertValidIsoDate } from "./financial-month";
import {
  findGoalRowForUser,
  GOAL_SELECT_COLUMNS,
  type GoalRow,
  goalNotFoundError,
  requireGoalRowForUser,
} from "./goal-helpers";
import { roundPercentOneDecimal } from "./percent";
import { compareByNamePtBr } from "./pt-br-text";
import type {
  App,
  CreateGoalContributionInput,
  CreateSavingsGoalInput,
  GoalContribution,
  SavingsGoal,
  SavingsGoalProgress,
  UpdateSavingsGoalInput,
  User,
} from "./types";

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

const CONTRIBUTION_SELECT_COLUMNS = `
  id,
  user_id,
  goal_id,
  amount_cents,
  contributed_on,
  note,
  created_at
`;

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

function contributionNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Aporte não encontrado.");
}

export function validateSavingsGoalFields(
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

export function validateContributionFields(input: CreateGoalContributionInput): {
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

type SavingsGoalService = Pick<
  App["goals"],
  | "listSavingsGoals"
  | "createSavingsGoal"
  | "updateSavingsGoal"
  | "listContributions"
  | "addContribution"
  | "deleteContribution"
>;

export function createSavingsGoalService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): SavingsGoalService {
  return {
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
        await requireGoalRowForUser(
          tx,
          user.id,
          id,
          "savings_goal",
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

    async listContributions(goalId: string): Promise<GoalContribution[]> {
      const user = requireCurrentUser();
      await requireGoalRowForUser(
        db,
        user.id,
        goalId,
        "savings_goal",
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
        await requireGoalRowForUser(
          tx,
          user.id,
          goalId,
          "savings_goal",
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
