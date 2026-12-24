import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";

export async function assertOptionalLinkedEntityForUser(
  executor: SqlExecutor,
  userId: string,
  entityId: string | null,
  table: "people" | "categories",
  notFoundMessage: string,
  verifiedIds?: Set<string>,
): Promise<void> {
  if (entityId === null || verifiedIds?.has(entityId)) {
    return;
  }
  const rows = await executor.select<{ id: string }>(
    `SELECT id FROM ${table} WHERE id = $1 AND user_id = $2`,
    [entityId, userId],
  );
  if (rows.length === 0) {
    throw new AppError("NOT_FOUND", notFoundMessage);
  }
  verifiedIds?.add(entityId);
}
