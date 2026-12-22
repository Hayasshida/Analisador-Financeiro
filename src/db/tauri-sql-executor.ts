import Database from "@tauri-apps/plugin-sql";
import type { SqlExecuteResult, SqlExecutor, SqlParam } from "./sql-executor";

const DEFAULT_DATABASE_PATH = "sqlite:analisador_financeiro.db";

export async function createTauriSqlExecutor(
  databasePath: string = DEFAULT_DATABASE_PATH,
): Promise<SqlExecutor> {
  const database = await Database.load(databasePath);
  await database.execute("PRAGMA foreign_keys = ON");

  let txDepth = 0;
  let txQueue: Promise<void> = Promise.resolve();

  const normalizeParams = (params: readonly SqlParam[]): unknown[] =>
    params.map((value) => (typeof value === "boolean" ? (value ? 1 : 0) : value));

  const executor: SqlExecutor = {
    async execute(sql, params = []): Promise<SqlExecuteResult> {
      const result = await database.execute(sql, normalizeParams(params));
      return {
        rowsAffected: result.rowsAffected,
        lastInsertId: result.lastInsertId,
      };
    },

    async select<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      return database.select<T[]>(sql, normalizeParams(params));
    },

    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      if (txDepth > 0) {
        const savepoint = `sp_${txDepth}`;
        txDepth++;
        await database.execute(`SAVEPOINT ${savepoint}`);
        try {
          const result = await fn(executor);
          await database.execute(`RELEASE SAVEPOINT ${savepoint}`);
          return result;
        } catch (error) {
          await database.execute(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          await database.execute(`RELEASE SAVEPOINT ${savepoint}`);
          throw error;
        } finally {
          txDepth--;
        }
      }

      const previous = txQueue;
      let releaseQueue!: () => void;
      txQueue = new Promise<void>((resolve) => {
        releaseQueue = resolve;
      });

      await previous;
      txDepth = 1;
      await database.execute("BEGIN IMMEDIATE");
      try {
        const result = await fn(executor);
        await database.execute("COMMIT");
        return result;
      } catch (error) {
        await database.execute("ROLLBACK");
        throw error;
      } finally {
        txDepth = 0;
        releaseQueue();
      }
    },
  };

  return executor;
}
