import type { SqlExecuteResult, SqlExecutor, SqlParam } from "./sql-executor";

export type NormalizedSqlParam = string | number | null | Uint8Array;

export function normalizeSqlParams(
  params: readonly SqlParam[],
): NormalizedSqlParam[] {
  return params.map((value) => {
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    return value;
  });
}

export function isUniqueConstraintError(
  error: unknown,
  constraintTarget?: string,
): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const match = /UNIQUE constraint failed:\s*([^\r\n]+)/i.exec(message);
  if (!match) {
    return /UNIQUE constraint failed/i.test(message) && !constraintTarget;
  }
  if (!constraintTarget) {
    return true;
  }

  const normalizedTarget = constraintTarget.trim().toLowerCase();
  const columns = match[1]!
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  return (
    columns.join(", ") === normalizedTarget ||
    columns.includes(normalizedTarget)
  );
}

export function isForeignKeyConstraintError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /FOREIGN KEY constraint failed/i.test(message);
}

export interface RawSqlOperations {
  executeRaw(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<SqlExecuteResult>;
  selectRaw<T = Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<T[]>;
}

/**
 * Wraps raw SQL operations in a single FIFO async queue so only one statement
 * or transaction runs at a time. This guarantees deterministic isolation for
 * concurrent callers and avoids interleaving queries onto other pooled
 * connections while a SQLite transaction is open.
 */
export function createQueuedSqlExecutor(ops: RawSqlOperations): SqlExecutor {
  let queue: Promise<void> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return {
    execute(sql, params = []): Promise<SqlExecuteResult> {
      return enqueue(() => ops.executeRaw(sql, params));
    },

    select<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      return enqueue(() => ops.selectRaw<T>(sql, params));
    },

    transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return enqueue(async () => {
        let active = true;

        const assertActive = () => {
          if (!active) {
            throw new Error("Transaction handle is no longer active.");
          }
        };

        const tx: SqlExecutor = {
          async execute(sql, params = []): Promise<SqlExecuteResult> {
            assertActive();
            return ops.executeRaw(sql, params);
          },
          async select<R = Record<string, unknown>>(
            sql: string,
            params: readonly SqlParam[] = [],
          ): Promise<R[]> {
            assertActive();
            return ops.selectRaw<R>(sql, params);
          },
          async transaction<R>(
            nestedFn: (nestedTx: SqlExecutor) => Promise<R>,
          ): Promise<R> {
            assertActive();
            return nestedFn(tx);
          },
        };

        await ops.executeRaw("BEGIN IMMEDIATE");
        try {
          const result = await fn(tx);
          await ops.executeRaw("COMMIT");
          return result;
        } catch (error) {
          try {
            await ops.executeRaw("ROLLBACK");
          } catch {
            // Preserve the original error if rollback itself fails.
          }
          throw error;
        } finally {
          active = false;
        }
      });
    },
  };
}
