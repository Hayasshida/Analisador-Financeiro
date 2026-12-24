import type { SqlExecutor } from "../../database";
import { goalNotFoundError } from "./goal-helpers";
import { createMonthlyLimitService } from "./monthly-limit-service";
import { createSavingsGoalService } from "./savings-goal-service";
import type { App, User } from "./types";

export function createGoalService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["goals"] {
  const monthlyLimits = createMonthlyLimitService(db, requireCurrentUser);
  const savingsGoals = createSavingsGoalService(db, requireCurrentUser);

  return {
    ...monthlyLimits,
    ...savingsGoals,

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
  };
}
