import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import {
  isUniqueConstraintError,
  runMigrations,
  type SqlExecutor,
} from "../index";

const createTestDb = useTestDatabase();

async function insertUser(tx: SqlExecutor, id: string, username: string) {
  await tx.execute(
    `INSERT INTO users (
      id, username, name, password_hash, password_salt,
      expected_monthly_income_cents, financial_month_start_day,
      created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      username,
      username,
      "hash",
      "salt",
      null,
      1,
      "2026-01-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
    ],
  );
}

describe("In-memory SQLite executor and initial migrations", () => {
  it("enables foreign keys and runs initial migrations idempotently", async () => {
    const db = createTestDb();

    await runMigrations(db);
    await runMigrations(db);

    const pragma = await db.select<{ foreign_keys: number }>(
      "PRAGMA foreign_keys",
    );
    expect(pragma[0]?.foreign_keys).toBe(1);

    await expect(
      db.execute(
        "INSERT INTO categories (id, user_id, name, created_at) VALUES ($1, $2, $3, $4)",
        ["cat-1", "nonexistent-user", "Alimentação", "2026-01-01T00:00:00.000Z"],
      ),
    ).rejects.toThrow();
  });

  it("creates bank_accounts table enforcing user FK, valid account types, default zero balance, and archiving", async () => {
    const db = createTestDb();
    await runMigrations(db);

    await insertUser(db, "user-1", "ana");

    await db.execute(
      `INSERT INTO bank_accounts (id, user_id, name, account_type, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      ["acc-1", "user-1", "Conta Principal", "checking", "2026-01-01T00:00:00.000Z"],
    );

    const rows = await db.select<{
      id: string;
      institution: string | null;
      initial_balance_cents: number;
      archived_at: string | null;
    }>(
      "SELECT id, institution, initial_balance_cents, archived_at FROM bank_accounts WHERE id = $1",
      ["acc-1"],
    );
    expect(rows).toEqual([
      {
        id: "acc-1",
        institution: null,
        initial_balance_cents: 0,
        archived_at: null,
      },
    ]);

    await expect(
      db.execute(
        `INSERT INTO bank_accounts (id, user_id, name, account_type, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        ["acc-2", "nonexistent-user", "Orphan", "savings", "2026-01-01T00:00:00.000Z"],
      ),
    ).rejects.toThrow();

    await expect(
      db.execute(
        `INSERT INTO bank_accounts (id, user_id, name, account_type, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        ["acc-3", "user-1", "Invalid Type", "crypto", "2026-01-01T00:00:00.000Z"],
      ),
    ).rejects.toThrow();
  });

  it("creates people table enforcing user FK, per-user case-insensitive uniqueness, and cascade delete", async () => {
    const db = createTestDb();
    await runMigrations(db);

    await insertUser(db, "user-1", "ana");
    await insertUser(db, "user-2", "bruno");

    await db.execute(
      `INSERT INTO people (id, user_id, name, created_at)
       VALUES ($1, $2, $3, $4)`,
      ["person-1", "user-1", "Maria", "2026-01-01T00:00:00.000Z"],
    );

    // Same name is allowed for a different Usuário
    await db.execute(
      `INSERT INTO people (id, user_id, name, created_at)
       VALUES ($1, $2, $3, $4)`,
      ["person-2", "user-2", "Maria", "2026-01-01T00:00:00.000Z"],
    );

    // Duplicate name (case-insensitive) for the same Usuário is rejected
    await expect(
      db.execute(
        `INSERT INTO people (id, user_id, name, created_at)
         VALUES ($1, $2, $3, $4)`,
        ["person-3", "user-1", "maria", "2026-01-01T00:00:00.000Z"],
      ),
    ).rejects.toThrow();

    // Nonexistent user_id violates FK
    await expect(
      db.execute(
        `INSERT INTO people (id, user_id, name, created_at)
         VALUES ($1, $2, $3, $4)`,
        ["person-4", "nonexistent-user", "João", "2026-01-01T00:00:00.000Z"],
      ),
    ).rejects.toThrow();

    // Deleting the user cascades to their people only
    await db.execute("DELETE FROM users WHERE id = $1", ["user-1"]);
    const remaining = await db.select<{ id: string; user_id: string }>(
      "SELECT id, user_id FROM people",
    );
    expect(remaining).toEqual([{ id: "person-2", user_id: "user-2" }]);
  });

  it("rolls back all writes when a transaction fails", async () => {
    const db = createTestDb();
    await runMigrations(db);

    await expect(
      db.transaction(async (tx) => {
        await insertUser(tx, "user-1", "ana");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    const users = await db.select<{ id: string }>("SELECT id FROM users");
    expect(users).toEqual([]);
  });

  it("serializes concurrent top-level transactions so a rollback in one does not discard another", async () => {
    const db = createTestDb();
    await runMigrations(db);

    const first = db.transaction(async (tx) => {
      await insertUser(tx, "user-1", "ana");
      await new Promise((resolve) => setTimeout(resolve, 15));
      throw new Error("first-failed");
    });

    const second = db.transaction(async (tx) => {
      await insertUser(tx, "user-2", "bruno");
    });

    const [firstResult, secondResult] = await Promise.allSettled([first, second]);
    expect(firstResult.status).toBe("rejected");
    expect(secondResult.status).toBe("fulfilled");

    const users = await db.select<{ username: string }>(
      "SELECT username FROM users",
    );
    expect(users).toEqual([{ username: "bruno" }]);
  });

  it("rejects operations on a transaction handle after the transaction completes", async () => {
    const db = createTestDb();
    await runMigrations(db);

    let leakedTx: SqlExecutor | null = null;
    await db.transaction(async (tx) => {
      leakedTx = tx;
    });

    await expect(leakedTx!.select("SELECT 1")).rejects.toThrow(/no longer active/i);
  });

  it("detects SQLite unique constraint errors from Error objects, plain Tauri IPC strings, and composite keys", () => {
    expect(
      isUniqueConstraintError(
        new Error("UNIQUE constraint failed: users.username"),
      ),
    ).toBe(true);
    expect(
      isUniqueConstraintError(
        new Error("UNIQUE constraint failed: users.username"),
        "users.username",
      ),
    ).toBe(true);
    expect(
      isUniqueConstraintError(
        "error returned from database: (code: 2067) UNIQUE constraint failed: users.username",
        "users.username",
      ),
    ).toBe(true);
    expect(
      isUniqueConstraintError(
        "UNIQUE constraint failed: categories.user_id, categories.name",
        "categories.name",
      ),
    ).toBe(true);
    expect(
      isUniqueConstraintError(
        "UNIQUE constraint failed: categories.user_id, categories.name",
        "categories.user_id, categories.name",
      ),
    ).toBe(true);
    expect(
      isUniqueConstraintError(
        "UNIQUE constraint failed: categories.user_id, categories.name",
        "users.username",
      ),
    ).toBe(false);
    expect(isUniqueConstraintError(new Error("database is locked"))).toBe(false);
  });
});
