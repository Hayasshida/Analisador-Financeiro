import { afterEach } from "vitest";
import {
  createInMemorySqlExecutor,
  type InMemorySqlExecutor,
} from "../db/in-memory-sql-executor";

export function useTestDatabase(): () => InMemorySqlExecutor {
  const openDatabases: InMemorySqlExecutor[] = [];

  afterEach(() => {
    while (openDatabases.length > 0) {
      openDatabases.pop()?.close();
    }
  });

  return () => {
    const db = createInMemorySqlExecutor();
    openDatabases.push(db);
    return db;
  };
}
