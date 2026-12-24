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

function hasBinaryParam(params: readonly SqlParam[]): boolean {
  return params.some((value) => value instanceof Uint8Array);
}

function normalizeTauriParams(params: readonly SqlParam[]): TauriSqlParam[] {
  return normalizeSqlParams(params).map((value) =>
    value instanceof Uint8Array ? Array.from(value) : value,
  );
}

async function runSingleStatementInPinnedTx<T>(
  openTransaction: () => Promise<TransactionSession>,
  action: (tx: TransactionSession) => Promise<T>,
): Promise<T> {
  const tx = await openTransaction();
  try {
    const result = await action(tx);
    await tx.commit();
    return result;
  } catch (error) {
    try {
      await tx.rollback();
    } catch {
      // Preserve the original failure when rollback also fails.
    }
    throw error;
  }
}

export async function createTauriSqlExecutor(
  databasePath: string = DEFAULT_DATABASE_PATH,
): Promise<SqlExecutor> {
  const database = await Database.load(databasePath);

  async function openPinnedTransaction(): Promise<TransactionSession> {
    const txId = await invoke<number>("sql_tx_begin", {
      db: database.path,
    });
    let finished = false;

    return {
      async executeRaw(sql, params = []): Promise<SqlExecuteResult> {
        return invoke<SqlExecuteResult>("sql_tx_execute", {
          txId,
          query: sql,
          values: normalizeTauriParams(params),
        });
      },

      async selectRaw<T = Record<string, unknown>>(
        sql: string,
        params: readonly SqlParam[] = [],
      ): Promise<T[]> {
        return invoke<T[]>("sql_tx_select", {
          txId,
          query: sql,
          values: normalizeTauriParams(params),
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
  }

  // All queries and transactions serialize through createQueuedSqlExecutor.
  // Transactions additionally pin a single sqlx PoolConnection on the Rust
  // side via sql_tx_* commands so pool recycling can never split a transaction
  // across connections. Standalone queries carrying Uint8Array parameters also
  // route through sql_tx_* so Rust binds byte arrays as SQLite BLOB (rather
  // than plugin-sql's JSON TEXT fallback) identically inside and outside
  // transactions.
  const executor = createQueuedSqlExecutor({
    async executeRaw(sql, params = []): Promise<SqlExecuteResult> {
      if (hasBinaryParam(params)) {
        return runSingleStatementInPinnedTx(openPinnedTransaction, (tx) =>
          tx.executeRaw(sql, params),
        );
      }
      const result = await database.execute(sql, normalizeTauriParams(params));
      return {
        rowsAffected: result.rowsAffected,
        lastInsertId: result.lastInsertId,
      };
    },

    async selectRaw<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      if (hasBinaryParam(params)) {
        return runSingleStatementInPinnedTx(openPinnedTransaction, (tx) =>
          tx.selectRaw<T>(sql, params),
        );
      }
      return database.select<T[]>(sql, normalizeTauriParams(params));
    },

    beginTransaction: openPinnedTransaction,
  });

  await executor.execute("PRAGMA foreign_keys = ON");
  return executor;
}
