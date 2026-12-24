import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import {
  isForeignKeyConstraintError,
  isUniqueConstraintError,
  runMigrations,
  type SqlExecutor,
} from "../index";
import { createTauriSqlExecutor } from "../tauri";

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

  it("creates entries table enforcing RESTRICT on bank_accounts, SET NULL on people/categories, source check, and conditional import_key uniqueness", async () => {
    const db = createTestDb();
    await runMigrations(db);

    await insertUser(db, "user-1", "ana");
    await db.execute(
      `INSERT INTO bank_accounts (id, user_id, name, account_type, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      ["acc-1", "user-1", "Conta 1", "checking", "2026-01-01T00:00:00.000Z"],
    );
    await db.execute(
      `INSERT INTO bank_accounts (id, user_id, name, account_type, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      ["acc-2", "user-1", "Conta 2", "savings", "2026-01-01T00:00:00.000Z"],
    );
    await db.execute(
      `INSERT INTO people (id, user_id, name, created_at)
       VALUES ($1, $2, $3, $4)`,
      ["person-1", "user-1", "Maria", "2026-01-01T00:00:00.000Z"],
    );
    await db.execute(
      `INSERT INTO categories (id, user_id, name, created_at)
       VALUES ($1, $2, $3, $4)`,
      ["cat-1", "user-1", "Alimentação", "2026-01-01T00:00:00.000Z"],
    );

    const insertEntry = (params: {
      id: string;
      bankAccountId: string;
      personId?: string | null;
      categoryId?: string | null;
      amountCents: number;
      occurredOn: string;
      description: string;
      source: string;
      importKey?: string | null;
    }) =>
      db.execute(
        `INSERT INTO entries (
          id, user_id, bank_account_id, person_id, category_id,
          amount_cents, occurred_on, description, source, import_key,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          params.id,
          "user-1",
          params.bankAccountId,
          params.personId ?? null,
          params.categoryId ?? null,
          params.amountCents,
          params.occurredOn,
          params.description,
          params.source,
          params.importKey ?? null,
          "2026-03-10T12:00:00.000Z",
          "2026-03-10T12:00:00.000Z",
        ],
      );

    // Multiple manual entries with NULL import_key are allowed on the same bank account
    await insertEntry({
      id: "entry-1",
      bankAccountId: "acc-1",
      personId: "person-1",
      categoryId: "cat-1",
      amountCents: -5000,
      occurredOn: "2026-03-10",
      description: "Almoço",
      source: "manual",
    });
    await insertEntry({
      id: "entry-2",
      bankAccountId: "acc-1",
      amountCents: 15000,
      occurredOn: "2026-03-11",
      description: "Reembolso",
      source: "manual",
    });

    // Non-null import_key is unique per bank_account_id, but allowed on a different bank_account_id
    await insertEntry({
      id: "entry-ofx-1",
      bankAccountId: "acc-1",
      amountCents: -2500,
      occurredOn: "2026-03-12",
      description: "Mercado",
      source: "ofx",
      importKey: "fitid:1001",
    });
    await insertEntry({
      id: "entry-ofx-2",
      bankAccountId: "acc-2",
      amountCents: -2500,
      occurredOn: "2026-03-12",
      description: "Mercado",
      source: "ofx",
      importKey: "fitid:1001",
    });
    await expect(
      insertEntry({
        id: "entry-ofx-dup",
        bankAccountId: "acc-1",
        amountCents: -2500,
        occurredOn: "2026-03-12",
        description: "Duplicado",
        source: "ofx",
        importKey: "fitid:1001",
      }),
    ).rejects.toThrow();

    // Invalid source rejected
    await expect(
      insertEntry({
        id: "entry-bad-source",
        bankAccountId: "acc-1",
        amountCents: 100,
        occurredOn: "2026-03-12",
        description: "CSV",
        source: "csv",
      }),
    ).rejects.toThrow();

    // Deleting a bank_account with entries is blocked by ON DELETE RESTRICT
    let deleteAccountError: unknown = null;
    try {
      await db.execute("DELETE FROM bank_accounts WHERE id = $1", ["acc-1"]);
    } catch (error) {
      deleteAccountError = error;
    }
    expect(deleteAccountError).not.toBeNull();
    expect(isForeignKeyConstraintError(deleteAccountError)).toBe(true);

    // Deleting a person or category sets person_id / category_id to NULL preserving the entry
    await db.execute("DELETE FROM people WHERE id = $1", ["person-1"]);
    await db.execute("DELETE FROM categories WHERE id = $1", ["cat-1"]);
    const preserved = await db.select<{
      id: string;
      person_id: string | null;
      category_id: string | null;
    }>("SELECT id, person_id, category_id FROM entries WHERE id = $1", [
      "entry-1",
    ]);
    expect(preserved).toEqual([
      { id: "entry-1", person_id: null, category_id: null },
    ]);
  });

  it("detects SQLite foreign key constraint errors from Error objects and Tauri IPC strings", () => {
    expect(
      isForeignKeyConstraintError(new Error("FOREIGN KEY constraint failed")),
    ).toBe(true);
    expect(
      isForeignKeyConstraintError(
        "error returned from database: (code: 787) FOREIGN KEY constraint failed",
      ),
    ).toBe(true);
    expect(
      isForeignKeyConstraintError(new Error("UNIQUE constraint failed: a.b")),
    ).toBe(false);
  });

  it("creates goals and goal_contributions tables enforcing user FK, goal type/amount checks, SET NULL on category/person, and CASCADE on goal_contributions", async () => {
    const db = createTestDb();
    await runMigrations(db);

    await insertUser(db, "user-1", "ana");
    await db.execute(
      `INSERT INTO people (id, user_id, name, created_at)
       VALUES ($1, $2, $3, $4)`,
      ["person-1", "user-1", "Maria", "2026-01-01T00:00:00.000Z"],
    );
    await db.execute(
      `INSERT INTO categories (id, user_id, name, created_at)
       VALUES ($1, $2, $3, $4)`,
      ["cat-1", "user-1", "Alimentação", "2026-01-01T00:00:00.000Z"],
    );

    // Valid monthly_limit goal referencing category and person
    await db.execute(
      `INSERT INTO goals (
        id, user_id, type, name, target_cents, category_id, person_id, deadline_on, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        "goal-limit-1",
        "user-1",
        "monthly_limit",
        "Limite Alimentação Maria",
        100_000,
        "cat-1",
        "person-1",
        null,
        "2026-03-01T00:00:00.000Z",
        "2026-03-01T00:00:00.000Z",
      ],
    );

    // Valid savings_goal with contribution
    await db.execute(
      `INSERT INTO goals (
        id, user_id, type, name, target_cents, category_id, person_id, deadline_on, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        "goal-savings-1",
        "user-1",
        "savings_goal",
        "Reserva de Emergência",
        1_000_000,
        null,
        null,
        "2026-12-31",
        "2026-03-01T00:00:00.000Z",
        "2026-03-01T00:00:00.000Z",
      ],
    );

    await db.execute(
      `INSERT INTO goal_contributions (
        id, user_id, goal_id, amount_cents, contributed_on, note, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        "contrib-1",
        "user-1",
        "goal-savings-1",
        250_000,
        "2026-03-10",
        "Aporte inicial",
        "2026-03-10T12:00:00.000Z",
      ],
    );

    // Invalid goal type rejected
    await expect(
      db.execute(
        `INSERT INTO goals (
          id, user_id, type, name, target_cents, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          "goal-bad-type",
          "user-1",
          "budget",
          "Inválida",
          10_000,
          "2026-03-01T00:00:00.000Z",
          "2026-03-01T00:00:00.000Z",
        ],
      ),
    ).rejects.toThrow();

    // Non-positive target_cents rejected
    await expect(
      db.execute(
        `INSERT INTO goals (
          id, user_id, type, name, target_cents, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          "goal-zero-target",
          "user-1",
          "monthly_limit",
          "Zero",
          0,
          "2026-03-01T00:00:00.000Z",
          "2026-03-01T00:00:00.000Z",
        ],
      ),
    ).rejects.toThrow();

    // Non-positive contribution amount_cents rejected
    await expect(
      db.execute(
        `INSERT INTO goal_contributions (
          id, user_id, goal_id, amount_cents, contributed_on, note, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          "contrib-zero",
          "user-1",
          "goal-savings-1",
          0,
          "2026-03-11",
          null,
          "2026-03-11T12:00:00.000Z",
        ],
      ),
    ).rejects.toThrow();

    // Deleting person and category sets person_id/category_id to NULL on goals without deleting the goal
    await db.execute("DELETE FROM people WHERE id = $1", ["person-1"]);
    await db.execute("DELETE FROM categories WHERE id = $1", ["cat-1"]);
    const preservedGoal = await db.select<{
      id: string;
      category_id: string | null;
      person_id: string | null;
    }>("SELECT id, category_id, person_id FROM goals WHERE id = $1", [
      "goal-limit-1",
    ]);
    expect(preservedGoal).toEqual([
      { id: "goal-limit-1", category_id: null, person_id: null },
    ]);

    // Deleting the savings goal cascades to its goal_contributions
    await db.execute("DELETE FROM goals WHERE id = $1", ["goal-savings-1"]);
    const remainingContributions = await db.select<{ id: string }>(
      "SELECT id FROM goal_contributions",
    );
    expect(remainingContributions).toEqual([]);
  });
});

interface RecordedIpcCall {
  cmd: string;
  args: Record<string, unknown>;
}

describe("Tauri SQLite executor atomic transactions", () => {
  afterEach(() => {
    clearMocks();
    vi.unstubAllGlobals();
  });

  function setupMockTauriIpc(options?: {
    onExecute?: (txId: number, query: string, values: unknown) => void;
    onSelect?: (txId: number, query: string, values: unknown) => void;
    onCommit?: (txId: number) => void;
    onRollback?: (txId: number) => void;
  }): RecordedIpcCall[] {
    vi.stubGlobal("window", {});
    const calls: RecordedIpcCall[] = [];
    let nextTxId = 1;

    mockIPC((cmd, payload) => {
      const args = (payload ?? {}) as Record<string, unknown>;
      calls.push({ cmd, args });

      switch (cmd) {
        case "plugin:sql|load":
          return args.db;
        case "plugin:sql|execute":
          return [1, 1];
        case "plugin:sql|select":
          return [];
        case "sql_tx_begin":
          return nextTxId++;
        case "sql_tx_execute":
          options?.onExecute?.(
            args.txId as number,
            args.query as string,
            args.values,
          );
          return { rowsAffected: 1, lastInsertId: 42 };
        case "sql_tx_select":
          options?.onSelect?.(
            args.txId as number,
            args.query as string,
            args.values,
          );
          return [{ id: "row-1", active: 1 }];
        case "sql_tx_commit":
          options?.onCommit?.(args.txId as number);
          return null;
        case "sql_tx_rollback":
          options?.onRollback?.(args.txId as number);
          return null;
        default:
          throw new Error(`Unexpected IPC command: ${cmd}`);
      }
    });

    return calls;
  }

  it("pins transaction statements and nested transactions onto a single Rust tx session and normalizes params", async () => {
    const calls = setupMockTauriIpc();
    const db = await createTauriSqlExecutor("sqlite:test.db");

    let leakedTx: SqlExecutor | null = null;
    const output = await db.transaction(async (tx) => {
      leakedTx = tx;
      const insert = await tx.execute(
        "INSERT INTO samples (flag, payload) VALUES ($1, $2)",
        [true, new Uint8Array([1, 2, 255])],
      );
      expect(insert).toEqual({ rowsAffected: 1, lastInsertId: 42 });

      const nestedRows = await tx.transaction(async (nestedTx) => {
        return nestedTx.select<{ id: string; active: number }>(
          "SELECT id, active FROM samples WHERE flag = $1",
          [false],
        );
      });
      return nestedRows;
    });

    expect(output).toEqual([{ id: "row-1", active: 1 }]);
    await expect(leakedTx!.execute("SELECT 1")).rejects.toThrow(
      /no longer active/i,
    );

    const txCalls = calls.filter((call) => call.cmd.startsWith("sql_tx_"));
    expect(txCalls).toEqual([
      { cmd: "sql_tx_begin", args: { db: "sqlite:test.db" } },
      {
        cmd: "sql_tx_execute",
        args: {
          txId: 1,
          query: "INSERT INTO samples (flag, payload) VALUES ($1, $2)",
          values: [1, [1, 2, 255]],
        },
      },
      {
        cmd: "sql_tx_select",
        args: {
          txId: 1,
          query: "SELECT id, active FROM samples WHERE flag = $1",
          values: [0],
        },
      },
      { cmd: "sql_tx_commit", args: { txId: 1 } },
    ]);

    // Never issues BEGIN IMMEDIATE / COMMIT / ROLLBACK through pooled plugin:sql|execute.
    const pooledSqls = calls
      .filter((call) => call.cmd === "plugin:sql|execute")
      .map((call) => call.args.query);
    expect(pooledSqls).toEqual(["PRAGMA foreign_keys = ON"]);
  });

  it("rolls back the pinned Rust tx session on error and preserves the original error if rollback also fails", async () => {
    const calls = setupMockTauriIpc({
      onRollback: () => {
        throw new Error("rollback ipc failed");
      },
    });
    const db = await createTauriSqlExecutor("sqlite:test.db");

    await expect(
      db.transaction(async (tx) => {
        await tx.execute("INSERT INTO items (id) VALUES ($1)", ["item-1"]);
        throw new Error("original domain error");
      }),
    ).rejects.toThrow("original domain error");

    const txCommands = calls
      .filter((call) => call.cmd.startsWith("sql_tx_"))
      .map((call) => call.cmd);
    expect(txCommands).toEqual([
      "sql_tx_begin",
      "sql_tx_execute",
      "sql_tx_rollback",
    ]);
  });

  it("propagates commit failures without sending a redundant rollback", async () => {
    const calls = setupMockTauriIpc({
      onCommit: () => {
        throw "error returned from database: (code: 787) FOREIGN KEY constraint failed";
      },
    });
    const db = await createTauriSqlExecutor("sqlite:test.db");

    let caught: unknown = null;
    try {
      await db.transaction(async (tx) => {
        await tx.execute("INSERT INTO children (id) VALUES ($1)", ["c-1"]);
      });
    } catch (error) {
      caught = error;
    }

    expect(isForeignKeyConstraintError(caught)).toBe(true);
    const txCommands = calls
      .filter((call) => call.cmd.startsWith("sql_tx_"))
      .map((call) => call.cmd);
    expect(txCommands).toEqual([
      "sql_tx_begin",
      "sql_tx_execute",
      "sql_tx_commit",
    ]);
  });

  it("serializes concurrent Tauri transactions in FIFO order with separate txIds", async () => {
    const calls = setupMockTauriIpc();
    const db = await createTauriSqlExecutor("sqlite:test.db");

    const first = db.transaction(async (tx) => {
      await tx.execute("INSERT INTO items (id) VALUES ($1)", ["first"]);
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
    const second = db.transaction(async (tx) => {
      await tx.execute("INSERT INTO items (id) VALUES ($1)", ["second"]);
    });

    await Promise.all([first, second]);

    const txSequence = calls
      .filter((call) => call.cmd.startsWith("sql_tx_"))
      .map((call) => `${call.cmd}:${call.args.txId ?? "new"}`);
    expect(txSequence).toEqual([
      "sql_tx_begin:new",
      "sql_tx_execute:1",
      "sql_tx_commit:1",
      "sql_tx_begin:new",
      "sql_tx_execute:2",
      "sql_tx_commit:2",
    ]);
  });

  it("routes standalone Uint8Array queries through the binary-safe Rust binding path with identical normalized params and keeps non-binary queries on plugin-sql", async () => {
    const calls = setupMockTauriIpc();
    const db = await createTauriSqlExecutor("sqlite:test.db");

    const binaryExecuteSql =
      "INSERT INTO blobs (flag, payload, label, empty) VALUES ($1, $2, $3, $4)";
    const binaryExecuteParams = [
      true,
      new Uint8Array([0, 127, 255]),
      "ok",
      null,
    ] as const;
    const binarySelectSql =
      "SELECT id FROM blobs WHERE flag = $1 AND payload = $2";
    const binarySelectParams = [false, new Uint8Array([1, 2, 3])] as const;

    // Non-binary standalone queries continue using plugin:sql|execute and plugin:sql|select.
    await db.execute(
      "INSERT INTO flags (active, label) VALUES ($1, $2)",
      [true, "plain"],
    );
    await db.select("SELECT id FROM flags WHERE active = $1", [false]);

    // Standalone binary queries route through the Rust sql_tx_* path so SQLite binds BLOB (not JSON TEXT).
    const standaloneInsert = await db.execute(
      binaryExecuteSql,
      binaryExecuteParams,
    );
    expect(standaloneInsert).toEqual({ rowsAffected: 1, lastInsertId: 42 });

    const standaloneRows = await db.select<{ id: string; active: number }>(
      binarySelectSql,
      binarySelectParams,
    );
    expect(standaloneRows).toEqual([{ id: "row-1", active: 1 }]);

    // Transactional binary queries use the exact same Rust command & normalized payload.
    await db.transaction(async (tx) => {
      await tx.execute(binaryExecuteSql, binaryExecuteParams);
      await tx.select(binarySelectSql, binarySelectParams);
    });

    // Non-binary standalone calls used plugin-sql with boolean normalization.
    const plainPluginExecute = calls.find(
      (call) =>
        call.cmd === "plugin:sql|execute" &&
        call.args.query === "INSERT INTO flags (active, label) VALUES ($1, $2)",
    );
    const plainPluginSelect = calls.find(
      (call) =>
        call.cmd === "plugin:sql|select" &&
        call.args.query === "SELECT id FROM flags WHERE active = $1",
    );
    expect(plainPluginExecute?.args.values).toEqual([1, "plain"]);
    expect(plainPluginSelect?.args.values).toEqual([0]);

    // Binary queries NEVER hit plugin:sql|execute or plugin:sql|select.
    expect(
      calls.filter(
        (call) =>
          (call.cmd === "plugin:sql|execute" ||
            call.cmd === "plugin:sql|select") &&
          (call.args.query === binaryExecuteSql ||
            call.args.query === binarySelectSql),
      ),
    ).toEqual([]);

    // Standalone and transactional binary queries emit identical sql_tx_* calls and normalized values.
    const txCalls = calls.filter((call) => call.cmd.startsWith("sql_tx_"));
    expect(txCalls).toEqual([
      { cmd: "sql_tx_begin", args: { db: "sqlite:test.db" } },
      {
        cmd: "sql_tx_execute",
        args: {
          txId: 1,
          query: binaryExecuteSql,
          values: [1, [0, 127, 255], "ok", null],
        },
      },
      { cmd: "sql_tx_commit", args: { txId: 1 } },
      { cmd: "sql_tx_begin", args: { db: "sqlite:test.db" } },
      {
        cmd: "sql_tx_select",
        args: {
          txId: 2,
          query: binarySelectSql,
          values: [0, [1, 2, 3]],
        },
      },
      { cmd: "sql_tx_commit", args: { txId: 2 } },
      { cmd: "sql_tx_begin", args: { db: "sqlite:test.db" } },
      {
        cmd: "sql_tx_execute",
        args: {
          txId: 3,
          query: binaryExecuteSql,
          values: [1, [0, 127, 255], "ok", null],
        },
      },
      {
        cmd: "sql_tx_select",
        args: {
          txId: 3,
          query: binarySelectSql,
          values: [0, [1, 2, 3]],
        },
      },
      { cmd: "sql_tx_commit", args: { txId: 3 } },
    ]);
  });

  it("rolls back the pinned Rust session when a standalone Uint8Array query fails", async () => {
    const calls = setupMockTauriIpc({
      onExecute: () => {
        throw "error returned from database: (code: 2067) UNIQUE constraint failed: blobs.payload";
      },
    });
    const db = await createTauriSqlExecutor("sqlite:test.db");

    await expect(
      db.execute("INSERT INTO blobs (payload) VALUES ($1)", [
        new Uint8Array([9, 8, 7]),
      ]),
    ).rejects.toContain("UNIQUE constraint failed: blobs.payload");

    const txCommands = calls
      .filter((call) => call.cmd.startsWith("sql_tx_"))
      .map((call) => call.cmd);
    expect(txCommands).toEqual([
      "sql_tx_begin",
      "sql_tx_execute",
      "sql_tx_rollback",
    ]);
  });
});
