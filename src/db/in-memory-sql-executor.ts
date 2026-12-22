import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SqlExecuteResult, SqlExecutor, SqlParam } from "./sql-executor";

export interface InMemorySqlExecutor extends SqlExecutor {
  close(): void;
}

function translatePositionalParams(sql: string): string {
  let result = "";
  let inSingleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]!;
    if (ch === "'") {
      result += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        result += "'";
        i++;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }

    if (!inSingleQuote && ch === "$") {
      let j = i + 1;
      while (j < sql.length && sql[j]! >= "0" && sql[j]! <= "9") {
        j++;
      }
      if (j > i + 1) {
        result += "?" + sql.slice(i + 1, j);
        i = j - 1;
        continue;
      }
    }

    result += ch;
  }

  return result;
}

function normalizeParams(params: readonly SqlParam[]): SQLInputValue[] {
  return params.map((value) => {
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    return value;
  });
}

export function createInMemorySqlExecutor(): InMemorySqlExecutor {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");

  let txDepth = 0;
  let txQueue: Promise<void> = Promise.resolve();

  const rawExecutor: SqlExecutor = {
    async execute(sql, params = []): Promise<SqlExecuteResult> {
      const stmt = database.prepare(translatePositionalParams(sql));
      const info = stmt.run(...normalizeParams(params));
      return {
        rowsAffected: Number(info.changes),
        lastInsertId:
          info.lastInsertRowid !== undefined
            ? Number(info.lastInsertRowid)
            : undefined,
      };
    },

    async select<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      const stmt = database.prepare(translatePositionalParams(sql));
      const rows = stmt.all(...normalizeParams(params));
      return rows.map((row) => ({ ...(row as Record<string, unknown>) }) as T);
    },

    async transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      if (txDepth > 0) {
        const savepoint = `sp_${txDepth}`;
        txDepth++;
        database.exec(`SAVEPOINT ${savepoint}`);
        try {
          const result = await fn(rawExecutor);
          database.exec(`RELEASE SAVEPOINT ${savepoint}`);
          return result;
        } catch (error) {
          database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
          database.exec(`RELEASE SAVEPOINT ${savepoint}`);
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
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn(rawExecutor);
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      } finally {
        txDepth = 0;
        releaseQueue();
      }
    },
  };

  return {
    ...rawExecutor,
    close(): void {
      database.close();
    },
  };
}
