import { runMigrations } from "../db/migrations";
import type { SqlExecutor } from "../db/sql-executor";
import { createAuthService } from "./auth-service";
import { createCategoryService } from "./category-service";
import type { App } from "./types";

export async function createApp(db: SqlExecutor): Promise<App> {
  await runMigrations(db);

  const { auth, requireCurrentUser } = createAuthService(db);
  const categories = createCategoryService(db, requireCurrentUser);

  return {
    auth,
    categories,
  };
}
