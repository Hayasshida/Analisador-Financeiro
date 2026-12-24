import { invoke } from "@tauri-apps/api/core";
import Database from "@tauri-apps/plugin-sql";
import type { SqlExecuteResult, SqlExecutor, SqlParam } from "./sql-executor";
import {
  createQueuedSqlExecutor,
  normalizeSqlParams,
  type TransactionSession,
} from "./sql-helpers";

const DEFAULT_DATABASE_PATH = "sqlite:analisador_financeiro.db";

type TauriSqlParam = string | number | null | number[];

function normalizeTauriTxParams(params: readonly SqlParam[]): TauriSqlParam[] {
  return normalizeSqlParams(params).map((value) =>
    value instanceof Uint8Array ? Array.from(value) : value,
  );
}

export async function createTauriSqlExecutor(
  databasePath: string = DEFAULT_DATABASE_PATH,
): Promise<SqlExecutor> {
  const database = await Database.load(databasePath);

  // All queries and transactions serialize through createQueuedSqlExecutor.
  // Transactions additionally pin a single sqlx PoolConnection on the Rust
  // side via sql_tx_* commands so pool recycling can never split a transaction
  // across connections.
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

    async beginTransaction(): Promise<TransactionSession> {
      const txId = await invoke<number>("sql_tx_begin", {
        db: database.path,
      });
      let finished = false;

      return {
        async executeRaw(sql, params = []): Promise<SqlExecuteResult> {
          return invoke<SqlExecuteResult>("sql_tx_execute", {
            txId,
            query: sql,
            values: normalizeTauriTxParams(params),
          });
        },

        async selectRaw<T = Record<string, unknown>>(
          sql: string,
          params: readonly SqlParam[] = [],
        ): Promise<T[]> {
          return invoke<T[]>("sql_tx_select", {
            txId,
            query: sql,
            values: normalizeTauriTxParams(params),
          });
        },

        async commit(): Promise<void> {
          finished = true;
          await invoke<void>("sql_tx_commit", { txId });
        },

        async rollback(): Promise<void> {
          if (finished) {
            return;
          }
          finished = true;
          await invoke<void>("sql_tx_rollback", { txId });
        },
      };
    },
  });

  await executor.execute("PRAGMA foreign_keys = ON");
  return executor;
}
