import { describe, expect, it } from "vitest";
import { createInMemorySqlExecutor } from "./in-memory-sql-executor";
import { runMigrations } from "./migrations";

describe("In-memory SQLite executor and initial migrations", () => {
  it("enables foreign keys and runs initial migrations idempotently", async () => {
    const db = createInMemorySqlExecutor();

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

    db.close();
  });

  it("rolls back all writes when a transaction fails", async () => {
    const db = createInMemorySqlExecutor();
    await runMigrations(db);

    await expect(
      db.transaction(async (tx) => {
        await tx.execute(
          `INSERT INTO users (
            id, username, name, password_hash, password_salt,
            expected_monthly_income_cents, financial_month_start_day,
            created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            "user-1",
            "ana",
            "Ana",
            "hash",
            "salt",
            null,
            1,
            "2026-01-01T00:00:00.000Z",
            "2026-01-01T00:00:00.000Z",
          ],
        );
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    const users = await db.select<{ id: string }>("SELECT id FROM users");
    expect(users).toEqual([]);

    db.close();
  });
});
