import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";
import type { GoalType } from "./types";

export interface GoalRow {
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

export const GOAL_SELECT_COLUMNS = `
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

export function goalNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Meta não encontrada.");
}

export async function findGoalRowForUser(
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

export async function requireGoalRowForUser(
  executor: SqlExecutor,
  userId: string,
  goalId: string,
  expectedType: GoalType,
  mismatchMessage: string,
): Promise<GoalRow> {
  const existing = await findGoalRowForUser(executor, userId, goalId);
  if (!existing) {
    throw goalNotFoundError();
  }
  if (existing.type !== expectedType) {
    throw new AppError("VALIDATION_ERROR", mismatchMessage);
  }
  return existing;
}
