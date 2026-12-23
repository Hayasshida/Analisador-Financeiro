import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import { AppError, createApp } from "../index";

const createTestDb = useTestDatabase();

describe("Auth, seed categories, and session isolation", () => {
  it("registers a new Usuário, starts unauthenticated, and seeds default Categorias", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    expect(app.auth.getCurrentUser()).toBeNull();
    await expect(app.categories.list()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });

    const registered = await app.auth.register({
      name: "Ana Silva",
      username: "ana.silva",
      password: "senha-forte-123",
    });

    expect(registered.name).toBe("Ana Silva");
    expect(registered.username).toBe("ana.silva");
    expect(registered.financialMonthStartDay).toBe(1);
    expect(registered.expectedMonthlyIncomeCents).toBeNull();
    expect(app.auth.getCurrentUser()).toBeNull();

    const loggedIn = await app.auth.login({
      username: "  ANA.SILVA  ",
      password: "senha-forte-123",
    });

    expect(loggedIn.id).toBe(registered.id);
    expect(app.auth.getCurrentUser()?.id).toBe(registered.id);

    const categories = await app.categories.list();
    expect(categories.map((c) => c.name)).toEqual([
      "Alimentação",
      "Assinaturas",
      "Educação",
      "Lazer",
      "Moradia",
      "Outros",
      "Salário",
      "Saúde",
      "Transporte",
    ]);
    expect(categories.every((c) => c.userId === registered.id)).toBe(true);
  });

  it("stores passwords exclusively as PBKDF2-SHA256 hashes with unique salt per Usuário", async () => {
    const db = createTestDb();
    const app = await createApp(db);
    const sharedPassword = "mesma-senha-segura";

    const ana = await app.auth.register({
      name: "Ana",
      username: "ana",
      password: sharedPassword,
    });
    const bruno = await app.auth.register({
      name: "Bruno",
      username: "bruno",
      password: sharedPassword,
    });

    const stored = await db.select<{
      id: string;
      password_hash: string;
      password_salt: string;
    }>("SELECT id, password_hash, password_salt FROM users ORDER BY username ASC");

    expect(stored).toHaveLength(2);
    const [anaRow, brunoRow] = stored;
    expect(anaRow?.id).toBe(ana.id);
    expect(brunoRow?.id).toBe(bruno.id);

    for (const row of stored) {
      expect(row.password_hash).not.toContain(sharedPassword);
      expect(row.password_hash).toMatch(/^pbkdf2-sha256\$\d+\$[0-9a-f]{64}$/);
      expect(row.password_salt).toMatch(/^[0-9a-f]{32}$/);
    }

    expect(anaRow!.password_salt).not.toBe(brunoRow!.password_salt);
    expect(anaRow!.password_hash).not.toBe(brunoRow!.password_hash);
  });

  it("rejects duplicate logins and invalid registration inputs with clear errors", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await app.auth.register({
      name: "Ana",
      username: "ana",
      password: "senha-valida",
    });

    await expect(
      app.auth.register({
        name: "Outra Ana",
        username: "ANA",
        password: "outra-senha",
      }),
    ).rejects.toThrow(AppError);

    await expect(
      app.auth.register({
        name: "Outra Ana",
        username: "ana",
        password: "outra-senha",
      }),
    ).rejects.toMatchObject({
      code: "USERNAME_ALREADY_EXISTS",
      message: "Já existe um Usuário cadastrado com este login.",
    });

    await expect(
      app.auth.register({
        name: "   ",
        username: "novo",
        password: "senha-valida",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe o nome do Usuário.",
    });

    await expect(
      app.auth.register({
        name: "Novo",
        username: "  ",
        password: "senha-valida",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      app.auth.register({ name: "Novo", username: "novo", password: "123" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("maps concurrent duplicate-username SQLite errors consistently", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const [first, second] = await Promise.allSettled([
      app.auth.register({
        name: "Ana 1",
        username: "ana",
        password: "senha-valida-1",
      }),
      app.auth.register({
        name: "Ana 2",
        username: "ana",
        password: "senha-valida-2",
      }),
    ]);

    const outcomes = [first, second];
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find((o) => o.status === "rejected");
    expect(rejected?.status).toBe("rejected");
    if (rejected?.status === "rejected") {
      expect(rejected.reason).toMatchObject({
        code: "USERNAME_ALREADY_EXISTS",
        message: "Já existe um Usuário cadastrado com este login.",
      });
    }
  });

  it("normalizes accented pt-BR logins across Unicode NFC/NFD forms and casing on register and login", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const registered = await app.auth.register({
      name: "José Oliveira",
      username: "  Jos\u00e9  ",
      password: "senha-forte-123",
    });

    expect(registered.username).toBe("jos\u00e9");

    // NFD decomposed accent ("jose\u0301") must be treated as duplicate of NFC ("jos\u00e9")
    await expect(
      app.auth.register({
        name: "Outro José",
        username: "jose\u0301",
        password: "outra-senha-123",
      }),
    ).rejects.toMatchObject({
      code: "USERNAME_ALREADY_EXISTS",
      message: "Já existe um Usuário cadastrado com este login.",
    });

    // Uppercase accented variants (NFC and NFD) must also be treated as duplicate
    await expect(
      app.auth.register({
        name: "José Maiúsculo",
        username: "JOSÉ",
        password: "outra-senha-123",
      }),
    ).rejects.toMatchObject({
      code: "USERNAME_ALREADY_EXISTS",
      message: "Já existe um Usuário cadastrado com este login.",
    });

    // Login must succeed with NFD decomposed form, uppercase NFC, and uppercase NFD
    const loggedInNfd = await app.auth.login({
      username: "  jose\u0301  ",
      password: "senha-forte-123",
    });
    expect(loggedInNfd.id).toBe(registered.id);
    app.auth.logout();

    const loggedInUpperNfc = await app.auth.login({
      username: "JOSÉ",
      password: "senha-forte-123",
    });
    expect(loggedInUpperNfc.id).toBe(registered.id);
    app.auth.logout();

    const loggedInUpperNfd = await app.auth.login({
      username: "JOSE\u0301",
      password: "senha-forte-123",
    });
    expect(loggedInUpperNfd.id).toBe(registered.id);
  });

  it("rejects invalid login credentials without opening a session", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await app.auth.register({
      name: "Ana",
      username: "ana",
      password: "senha-correta",
    });

    await expect(
      app.auth.login({ username: "ana", password: "senha-errada" }),
    ).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
      message: "Login ou senha inválidos.",
    });
    expect(app.auth.getCurrentUser()).toBeNull();

    await expect(
      app.auth.login({ username: "nao-existe", password: "senha-correta" }),
    ).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
      message: "Login ou senha inválidos.",
    });
    expect(app.auth.getCurrentUser()).toBeNull();
  });

  it("clears session on logout, isolates data between Usuários, and requires login on app reopen", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const ana = await app.auth.register({
      name: "Ana",
      username: "ana",
      password: "senha-ana",
    });
    const bruno = await app.auth.register({
      name: "Bruno",
      username: "bruno",
      password: "senha-bruno",
    });

    await app.auth.login({ username: "ana", password: "senha-ana" });
    const anaCategories = await app.categories.list();
    expect(anaCategories).toHaveLength(9);
    expect(anaCategories.every((c) => c.userId === ana.id)).toBe(true);

    app.auth.logout();
    expect(app.auth.getCurrentUser()).toBeNull();
    await expect(app.categories.list()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });

    await app.auth.login({ username: "bruno", password: "senha-bruno" });
    const brunoCategories = await app.categories.list();
    expect(brunoCategories).toHaveLength(9);
    expect(brunoCategories.every((c) => c.userId === bruno.id)).toBe(true);

    const anaIds = new Set(anaCategories.map((c) => c.id));
    expect(brunoCategories.some((c) => anaIds.has(c.id))).toBe(false);

    const reopenedApp = await createApp(db);
    expect(reopenedApp.auth.getCurrentUser()).toBeNull();
    await expect(reopenedApp.categories.list()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });

    const reopenedBruno = await reopenedApp.auth.login({
      username: "bruno",
      password: "senha-bruno",
    });
    expect(reopenedBruno.id).toBe(bruno.id);
    expect(await reopenedApp.categories.list()).toEqual(brunoCategories);
  });
});
