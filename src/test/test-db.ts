import { afterEach } from "vitest";
import {
  createInMemorySqlExecutor,
  type InMemorySqlExecutor,
} from "../packages/database/memory";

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
