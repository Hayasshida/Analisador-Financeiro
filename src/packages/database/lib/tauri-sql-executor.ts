import Database from "@tauri-apps/plugin-sql";
import type { SqlExecuteResult, SqlExecutor, SqlParam } from "./sql-executor";
import { createQueuedSqlExecutor, normalizeSqlParams } from "./sql-helpers";

const DEFAULT_DATABASE_PATH = "sqlite:analisador_financeiro.db";

export async function createTauriSqlExecutor(
  databasePath: string = DEFAULT_DATABASE_PATH,
): Promise<SqlExecutor> {
  const database = await Database.load(databasePath);

  // All queries and transactions serialize through createQueuedSqlExecutor so
  // only one IPC call runs at a time against sqlx's SQLite pool.
  const executor = createQueuedSqlExecutor({
    async executeRaw(sql, params = []): Promise<SqlExecuteResult> {
      const result = await database.execute(sql, normalizeSqlParams(params));
      return {
        rowsAffected: result.rowsAffected,
        lastInsertId: result.lastInsertId,
      };
    },

    async selectRaw<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      return database.select<T[]>(sql, normalizeSqlParams(params));
    },
  });

  await executor.execute("PRAGMA foreign_keys = ON");
  return executor;
}
