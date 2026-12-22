export type SqlParam = string | number | boolean | null | Uint8Array;

export interface SqlExecuteResult {
  rowsAffected: number;
  lastInsertId?: number;
}

export interface SqlExecutor {
  execute(sql: string, params?: readonly SqlParam[]): Promise<SqlExecuteResult>;
  select<T = Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParam[],
  ): Promise<T[]>;
  transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
}
