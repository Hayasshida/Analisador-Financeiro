import type { SqlExecutor } from "./sql-executor";

interface Migration {
  readonly version: number;
  readonly name: string;
  readonly statements: readonly string[];
}

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "001_initial_users_and_categories",
    statements: [
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        expected_monthly_income_cents INTEGER,
        financial_month_start_day INTEGER NOT NULL DEFAULT 1
          CHECK (financial_month_start_day BETWEEN 1 AND 28),
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (user_id, name COLLATE NOCASE)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_categories_user_id ON categories (user_id)`,
    ],
  },
  {
    version: 2,
    name: "002_bank_accounts",
    statements: [
      `CREATE TABLE IF NOT EXISTS bank_accounts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        institution TEXT,
        account_type TEXT NOT NULL
          CHECK (account_type IN ('checking', 'savings', 'credit_card', 'wallet')),
        initial_balance_cents INTEGER NOT NULL DEFAULT 0,
        archived_at TEXT,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_bank_accounts_user_id ON bank_accounts (user_id)`,
    ],
  },
  {
    version: 3,
    name: "003_people",
    statements: [
      `CREATE TABLE IF NOT EXISTS people (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (user_id, name COLLATE NOCASE)
      )`,
      `CREATE INDEX IF NOT EXISTS idx_people_user_id ON people (user_id)`,
    ],
  },
];

export async function runMigrations(db: SqlExecutor): Promise<void> {
  await db.execute("PRAGMA foreign_keys = ON");
  await db.execute(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )`,
  );

  const appliedRows = await db.select<{ version: number }>(
    "SELECT version FROM schema_migrations",
  );
  const appliedVersions = new Set(appliedRows.map((row) => row.version));

  for (const migration of MIGRATIONS) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }

    await db.transaction(async (tx) => {
      for (const statement of migration.statements) {
        await tx.execute(statement);
      }
      await tx.execute(
        "INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)",
        [migration.version, migration.name, new Date().toISOString()],
      );
    });
  }
}
