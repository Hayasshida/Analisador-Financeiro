import { runMigrations, type SqlExecutor } from "../../database";
import { createAuthService } from "./auth-service";
import { createBankAccountService } from "./bank-account-service";
import { createCategoryService } from "./category-service";
import { createDashboardService } from "./dashboard-service";
import { createEntryService } from "./entry-service";
import { createGoalService } from "./goal-service";
import { createOfxImportService } from "./ofx-import-service";
import { createPersonService } from "./person-service";
import type { App } from "./types";
import { createUserService } from "./user-service";

export async function createApp(db: SqlExecutor): Promise<App> {
  await runMigrations(db);

  const { auth, requireCurrentUser, syncCurrentUser } = createAuthService(db);
  const user = createUserService(db, requireCurrentUser, syncCurrentUser);
  const people = createPersonService(db, requireCurrentUser);
  const categories = createCategoryService(db, requireCurrentUser);
  const bankAccounts = createBankAccountService(db, requireCurrentUser);
  const entries = createEntryService(db, requireCurrentUser);
  const goals = createGoalService(db, requireCurrentUser);
  const ofxImport = createOfxImportService(db, requireCurrentUser);
  const dashboard = createDashboardService(db, requireCurrentUser, goals);

  return {
    auth,
    user,
    people,
    categories,
    bankAccounts,
    entries,
    goals,
    ofxImport,
    dashboard,
  };
}
