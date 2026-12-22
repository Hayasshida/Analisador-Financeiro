import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import { AppError, createApp } from "../index";

const createTestDb = useTestDatabase();

describe("Área do Usuário: profile, expected monthly income, and Mês Financeiro start day", () => {
  it("requires authentication to read or update profile", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await expect(app.user.get()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });

    await expect(
      app.user.updateProfile({
        name: "Ana",
        expectedMonthlyIncomeCents: 500_000,
        financialMonthStartDay: 5,
      }),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("updates name, expected monthly income in centavos, and Mês Financeiro start day, persisting across logout and reopen", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });
    const initial = await app.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });

    expect(initial.expectedMonthlyIncomeCents).toBeNull();
    expect(initial.financialMonthStartDay).toBe(1);

    const updated = await app.user.updateProfile({
      name: "  Ana Carolina Silva  ",
      expectedMonthlyIncomeCents: 525_075,
      financialMonthStartDay: 5,
    });

    expect(updated.id).toBe(initial.id);
    expect(updated.username).toBe("ana");
    expect(updated.name).toBe("Ana Carolina Silva");
    expect(updated.expectedMonthlyIncomeCents).toBe(525_075);
    expect(updated.financialMonthStartDay).toBe(5);

    expect(app.auth.getCurrentUser()).toEqual(updated);
    expect(await app.user.get()).toEqual(updated);

    app.auth.logout();
    const afterRelogin = await app.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });
    expect(afterRelogin).toEqual(updated);

    const cleared = await app.user.updateProfile({
      name: "Ana Carolina Silva",
      expectedMonthlyIncomeCents: null,
      financialMonthStartDay: 28,
    });

    expect(cleared.expectedMonthlyIncomeCents).toBeNull();
    expect(cleared.financialMonthStartDay).toBe(28);

    const reopenedApp = await createApp(db);
    const reopenedUser = await reopenedApp.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });
    expect(reopenedUser).toEqual(cleared);
  });

  it("validates name, expected monthly income centavos, and Mês Financeiro start day range (1..28) without mutating stored data", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });
    const initial = await app.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });

    await expect(
      app.user.updateProfile({
        name: "   ",
        expectedMonthlyIncomeCents: 500_000,
        financialMonthStartDay: 5,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    for (const invalidDay of [0, -2, 29, 31, 10.5, Number.NaN]) {
      await expect(
        app.user.updateProfile({
          name: "Ana Silva",
          expectedMonthlyIncomeCents: 500_000,
          financialMonthStartDay: invalidDay,
        }),
      ).rejects.toThrow(AppError);
      await expect(
        app.user.updateProfile({
          name: "Ana Silva",
          expectedMonthlyIncomeCents: 500_000,
          financialMonthStartDay: invalidDay,
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }

    for (const invalidIncome of [-1, -100, 123.45, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        app.user.updateProfile({
          name: "Ana Silva",
          expectedMonthlyIncomeCents: invalidIncome,
          financialMonthStartDay: 1,
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }

    expect(await app.user.get()).toEqual(initial);
  });

  it("scopes profile updates strictly to the authenticated Usuário", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await app.auth.register({
      name: "Ana",
      username: "ana",
      password: "senha-ana",
    });
    await app.auth.register({
      name: "Bruno",
      username: "bruno",
      password: "senha-bruno",
    });

    await app.auth.login({ username: "ana", password: "senha-ana" });
    await app.user.updateProfile({
      name: "Ana Atualizada",
      expectedMonthlyIncomeCents: 750_000,
      financialMonthStartDay: 15,
    });
    app.auth.logout();

    const bruno = await app.auth.login({
      username: "bruno",
      password: "senha-bruno",
    });
    expect(bruno.name).toBe("Bruno");
    expect(bruno.expectedMonthlyIncomeCents).toBeNull();
    expect(bruno.financialMonthStartDay).toBe(1);
  });
});

describe("Área do Usuário: password change", () => {
  it("requires authentication to change password", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await expect(
      app.user.changePassword({
        currentPassword: "senha-antiga",
        newPassword: "senha-nova-123",
      }),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("changes password with valid current password, rotates hash/salt, and enforces new password on login", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const ana = await app.auth.register({
      name: "Ana",
      username: "ana",
      password: "senha-antiga",
    });
    await app.auth.register({
      name: "Bruno",
      username: "bruno",
      password: "senha-bruno",
    });

    const [beforeAna] = await db.select<{
      password_hash: string;
      password_salt: string;
    }>("SELECT password_hash, password_salt FROM users WHERE id = $1", [ana.id]);

    await app.auth.login({ username: "ana", password: "senha-antiga" });
    await app.user.changePassword({
      currentPassword: "senha-antiga",
      newPassword: "nova-senha-segura",
    });

    const [afterAna] = await db.select<{
      password_hash: string;
      password_salt: string;
    }>("SELECT password_hash, password_salt FROM users WHERE id = $1", [ana.id]);

    expect(afterAna?.password_hash).toMatch(/^pbkdf2-sha256\$\d+\$[0-9a-f]{64}$/);
    expect(afterAna?.password_salt).toMatch(/^[0-9a-f]{32}$/);
    expect(afterAna?.password_hash).not.toBe(beforeAna?.password_hash);
    expect(afterAna?.password_salt).not.toBe(beforeAna?.password_salt);
    expect(afterAna?.password_hash).not.toContain("nova-senha-segura");

    app.auth.logout();

    await expect(
      app.auth.login({ username: "ana", password: "senha-antiga" }),
    ).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });

    const reloggedAna = await app.auth.login({
      username: "ana",
      password: "nova-senha-segura",
    });
    expect(reloggedAna.id).toBe(ana.id);

    app.auth.logout();
    const bruno = await app.auth.login({
      username: "bruno",
      password: "senha-bruno",
    });
    expect(bruno.username).toBe("bruno");
  });

  it("rejects wrong current password with a clear error without changing stored hash or salt", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const ana = await app.auth.register({
      name: "Ana",
      username: "ana",
      password: "senha-correta",
    });

    const [before] = await db.select<{
      password_hash: string;
      password_salt: string;
    }>("SELECT password_hash, password_salt FROM users WHERE id = $1", [ana.id]);

    await app.auth.login({ username: "ana", password: "senha-correta" });

    await expect(
      app.user.changePassword({
        currentPassword: "senha-incorreta",
        newPassword: "nova-senha-valida",
      }),
    ).rejects.toMatchObject({
      code: "INVALID_CREDENTIALS",
      message: "Senha atual incorreta.",
    });

    const [after] = await db.select<{
      password_hash: string;
      password_salt: string;
    }>("SELECT password_hash, password_salt FROM users WHERE id = $1", [ana.id]);

    expect(after).toEqual(before);

    app.auth.logout();
    const relogged = await app.auth.login({
      username: "ana",
      password: "senha-correta",
    });
    expect(relogged.id).toBe(ana.id);
  });

  it("validates empty current password and short new password without altering stored hash", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    const ana = await app.auth.register({
      name: "Ana",
      username: "ana",
      password: "senha-correta",
    });
    const [before] = await db.select<{
      password_hash: string;
      password_salt: string;
    }>("SELECT password_hash, password_salt FROM users WHERE id = $1", [ana.id]);

    await app.auth.login({ username: "ana", password: "senha-correta" });

    await expect(
      app.user.changePassword({
        currentPassword: "",
        newPassword: "nova-senha-valida",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      app.user.changePassword({
        currentPassword: "senha-correta",
        newPassword: "123",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    const [after] = await db.select<{
      password_hash: string;
      password_salt: string;
    }>("SELECT password_hash, password_salt FROM users WHERE id = $1", [ana.id]);

    expect(after).toEqual(before);
  });
});
