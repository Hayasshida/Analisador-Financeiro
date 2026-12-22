import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { SqlExecuteResult, SqlExecutor, SqlParam } from "./sql-executor";
import { createQueuedSqlExecutor, normalizeSqlParams } from "./sql-helpers";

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

export function createInMemorySqlExecutor(): InMemorySqlExecutor {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON;");

  const executor = createQueuedSqlExecutor({
    async executeRaw(sql, params = []): Promise<SqlExecuteResult> {
      const stmt = database.prepare(translatePositionalParams(sql));
      const info = stmt.run(
        ...(normalizeSqlParams(params) as SQLInputValue[]),
      );
      return {
        rowsAffected: Number(info.changes),
        lastInsertId:
          info.lastInsertRowid !== undefined
            ? Number(info.lastInsertRowid)
            : undefined,
      };
    },

    async selectRaw<T = Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      const stmt = database.prepare(translatePositionalParams(sql));
      const rows = stmt.all(
        ...(normalizeSqlParams(params) as SQLInputValue[]),
      );
      return rows.map((row) => ({ ...(row as Record<string, unknown>) }) as T);
    },
  });

  return {
    ...executor,
    close(): void {
      database.close();
    },
  };
}
