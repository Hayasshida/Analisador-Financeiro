import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import { AppError, createApp, type BankAccountType } from "../index";

const createTestDb = useTestDatabase();

async function createAuthenticatedApp() {
  const db = createTestDb();
  const app = await createApp(db);
  await app.auth.register({
    name: "Ana Silva",
    username: "ana",
    password: "senha-forte-123",
  });
  const user = await app.auth.login({
    username: "ana",
    password: "senha-forte-123",
  });
  return { app, db, user };
}

describe("Contas Bancárias: creation, dynamic balance, and listing", () => {
  it("requires authentication for listing and creating Contas Bancárias", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await expect(app.bankAccounts.list()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });

    await expect(
      app.bankAccounts.create({
        name: "Conta Principal",
        accountType: "checking",
      }),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("creates Contas Bancárias across all supported types with default zero or signed centavos and lists active ones sorted in pt-BR", async () => {
    const { app, user } = await createAuthenticatedApp();

    const wallet = await app.bankAccounts.create({
      name: "  Carteira Diária  ",
      accountType: "wallet",
    });
    const credit = await app.bankAccounts.create({
      name: "Cartão Nubank",
      institution: "  Nubank  ",
      accountType: "credit_card",
      initialBalanceCents: -45_025,
    });
    const checking = await app.bankAccounts.create({
      name: "Ágil Corrente",
      institution: "   ",
      accountType: "checking",
      initialBalanceCents: 150_000,
    });
    const savings = await app.bankAccounts.create({
      name: "Reserva Poupança",
      institution: "Itaú",
      accountType: "savings",
      initialBalanceCents: 500_000,
    });

    expect(wallet).toMatchObject({
      userId: user.id,
      name: "Carteira Diária",
      institution: null,
      accountType: "wallet",
      initialBalanceCents: 0,
      currentBalanceCents: 0,
      archivedAt: null,
    });

    expect(credit).toMatchObject({
      userId: user.id,
      name: "Cartão Nubank",
      institution: "Nubank",
      accountType: "credit_card",
      initialBalanceCents: -45_025,
      currentBalanceCents: -45_025,
      archivedAt: null,
    });

    expect(checking.institution).toBeNull();
    expect(checking.currentBalanceCents).toBe(150_000);
    expect(savings.currentBalanceCents).toBe(500_000);

    const listed = await app.bankAccounts.list();
    expect(listed.map((account) => account.name)).toEqual([
      "Ágil Corrente",
      "Cartão Nubank",
      "Carteira Diária",
      "Reserva Poupança",
    ]);
    expect(listed.map((account) => account.currentBalanceCents)).toEqual([
      150_000,
      -45_025,
      0,
      500_000,
    ]);
  });

  it("validates required name, accountType, and safe integer initialBalanceCents on creation", async () => {
    const { app } = await createAuthenticatedApp();

    await expect(
      app.bankAccounts.create({
        name: "   ",
        accountType: "checking",
      }),
    ).rejects.toThrow(AppError);
    await expect(
      app.bankAccounts.create({
        name: "   ",
        accountType: "checking",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      app.bankAccounts.create({
        name: "Conta Inválida",
        accountType: "invalid_type" as BankAccountType,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    for (const invalidBalance of [12.34, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      await expect(
        app.bankAccounts.create({
          name: "Conta Inválida",
          accountType: "checking",
          initialBalanceCents: invalidBalance,
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }

    expect(await app.bankAccounts.list({ status: "all" })).toEqual([]);
  });
});

describe("Contas Bancárias: editing", () => {
  it("edits name, institution (set and clear), accountType, and initialBalanceCents while updating dynamic currentBalanceCents", async () => {
    const { app, db } = await createAuthenticatedApp();

    const created = await app.bankAccounts.create({
      name: "Conta Salário",
      institution: "Banco do Brasil",
      accountType: "checking",
      initialBalanceCents: 100_000,
    });

    const updated = await app.bankAccounts.update(created.id, {
      name: "  Conta Salário Principal  ",
      institution: "  Itaú  ",
      accountType: "savings",
      initialBalanceCents: 275_550,
    });

    expect(updated).toEqual({
      ...created,
      name: "Conta Salário Principal",
      institution: "Itaú",
      accountType: "savings",
      initialBalanceCents: 275_550,
      currentBalanceCents: 275_550,
    });

    const clearedInstitution = await app.bankAccounts.update(created.id, {
      name: "Conta Salário Principal",
      institution: null,
      accountType: "wallet",
      initialBalanceCents: -15_000,
    });

    expect(clearedInstitution.institution).toBeNull();
    expect(clearedInstitution.accountType).toBe("wallet");
    expect(clearedInstitution.initialBalanceCents).toBe(-15_000);
    expect(clearedInstitution.currentBalanceCents).toBe(-15_000);

    // Persists across reopening the app on the same SQLite database
    const reopenedApp = await createApp(db);
    await reopenedApp.auth.login({ username: "ana", password: "senha-forte-123" });
    expect(await reopenedApp.bankAccounts.list()).toEqual([clearedInstitution]);
  });

  it("rejects unauthenticated, invalid, or nonexistent Conta Bancária updates without mutating stored data", async () => {
    const { app } = await createAuthenticatedApp();

    const created = await app.bankAccounts.create({
      name: "Nubank",
      institution: "Nubank",
      accountType: "checking",
      initialBalanceCents: 50_000,
    });

    await expect(
      app.bankAccounts.update(created.id, {
        name: "   ",
        institution: "Nubank",
        accountType: "checking",
        initialBalanceCents: 50_000,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      app.bankAccounts.update("nonexistent-id", {
        name: "Outro Nome",
        institution: null,
        accountType: "checking",
        initialBalanceCents: 0,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(await app.bankAccounts.list()).toEqual([created]);

    app.auth.logout();
    await expect(
      app.bankAccounts.update(created.id, {
        name: "Outro Nome",
        institution: null,
        accountType: "checking",
        initialBalanceCents: 0,
      }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});

describe("Contas Bancárias: archiving and reactivation", () => {
  it("archives an active Conta Bancária, lists active/archived/all views, and reactivates it", async () => {
    const { app } = await createAuthenticatedApp();

    const checking = await app.bankAccounts.create({
      name: "Conta Corrente",
      institution: "Itaú",
      accountType: "checking",
      initialBalanceCents: 120_000,
    });
    const savings = await app.bankAccounts.create({
      name: "Poupança Antiga",
      institution: "Caixa",
      accountType: "savings",
      initialBalanceCents: 30_000,
    });

    const archived = await app.bankAccounts.archive(savings.id);
    expect(archived.id).toBe(savings.id);
    expect(archived.archivedAt).not.toBeNull();

    // Archiving again preserves original archivedAt
    const archivedAgain = await app.bankAccounts.archive(savings.id);
    expect(archivedAgain.archivedAt).toBe(archived.archivedAt);

    expect((await app.bankAccounts.list()).map((a) => a.id)).toEqual([
      checking.id,
    ]);
    expect(
      (await app.bankAccounts.list({ status: "active" })).map((a) => a.id),
    ).toEqual([checking.id]);
    expect(
      (await app.bankAccounts.list({ status: "archived" })).map((a) => a.id),
    ).toEqual([savings.id]);
    expect(
      (await app.bankAccounts.list({ status: "all" })).map((a) => a.id),
    ).toEqual([checking.id, savings.id]);

    const reactivated = await app.bankAccounts.reactivate(savings.id);
    expect(reactivated.archivedAt).toBeNull();
    expect((await app.bankAccounts.list()).map((a) => a.id)).toEqual([
      checking.id,
      savings.id,
    ]);
    expect(await app.bankAccounts.list({ status: "archived" })).toEqual([]);
  });

  it("rejects archiving or reactivating nonexistent or unauthenticated Contas Bancárias", async () => {
    const { app } = await createAuthenticatedApp();

    await expect(app.bankAccounts.archive("nonexistent")).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );
    await expect(
      app.bankAccounts.reactivate("nonexistent"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    app.auth.logout();
    await expect(app.bankAccounts.archive("any-id")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    await expect(app.bankAccounts.reactivate("any-id")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });
});

describe("Contas Bancárias: permanent deletion of empty Contas Bancárias", () => {
  it("permanently deletes an active or archived empty Conta Bancária and rejects nonexistent or unauthenticated deletes", async () => {
    const { app } = await createAuthenticatedApp();

    const activeAccount = await app.bankAccounts.create({
      name: "Carteira Temporária",
      accountType: "wallet",
      initialBalanceCents: 0,
    });
    const archivedAccount = await app.bankAccounts.create({
      name: "Poupança Encerrada",
      accountType: "savings",
      initialBalanceCents: 10_000,
    });
    await app.bankAccounts.archive(archivedAccount.id);

    await app.bankAccounts.delete(activeAccount.id);
    await app.bankAccounts.delete(archivedAccount.id);

    expect(await app.bankAccounts.list({ status: "all" })).toEqual([]);

    await expect(
      app.bankAccounts.delete(activeAccount.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    app.auth.logout();
    await expect(app.bankAccounts.delete("any-id")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("recalculates dynamic currentBalanceCents immediately on Lançamento create, edit, move, and delete, and blocks permanent deletion of a Conta Bancária with Lançamentos", async () => {
    const { app } = await createAuthenticatedApp();

    const accountA = await app.bankAccounts.create({
      name: "Conta A",
      accountType: "checking",
      initialBalanceCents: 100_000,
    });
    const accountB = await app.bankAccounts.create({
      name: "Conta B",
      accountType: "savings",
      initialBalanceCents: 50_000,
    });

    // Create income and expense on Account A: 1000.00 + 250.00 - 40.50 = 1209.50
    const income = await app.entries.create({
      bankAccountId: accountA.id,
      amountCents: 25_000,
      occurredOn: "2026-03-10",
      description: "Freela",
    });
    const expense = await app.entries.create({
      bankAccountId: accountA.id,
      amountCents: -4_050,
      occurredOn: "2026-03-11",
      description: "Lanche",
    });

    const afterCreate = await app.bankAccounts.list();
    expect(
      afterCreate.find((a) => a.id === accountA.id)?.currentBalanceCents,
    ).toBe(120_950);
    expect(
      afterCreate.find((a) => a.id === accountB.id)?.currentBalanceCents,
    ).toBe(50_000);

    // Updating initialBalanceCents preserves entries sum
    const updatedInitial = await app.bankAccounts.update(accountA.id, {
      name: "Conta A",
      institution: null,
      accountType: "checking",
      initialBalanceCents: 200_000,
    });
    expect(updatedInitial.currentBalanceCents).toBe(220_950);

    // Moving expense from Account A to Account B updates both balances
    await app.entries.update(expense.id, {
      bankAccountId: accountB.id,
      amountCents: -10_000,
      occurredOn: "2026-03-11",
      description: "Lanche ajustado",
    });

    const afterMove = await app.bankAccounts.list();
    expect(
      afterMove.find((a) => a.id === accountA.id)?.currentBalanceCents,
    ).toBe(225_000);
    expect(
      afterMove.find((a) => a.id === accountB.id)?.currentBalanceCents,
    ).toBe(40_000);

    // Permanent deletion of Account A is blocked with guidance to archive
    await expect(app.bankAccounts.delete(accountA.id)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(app.bankAccounts.delete(accountA.id)).rejects.toThrow(
      /arquiv/i,
    );

    // Deleting the entry recalculates Account A balance and unblocks permanent deletion
    await app.entries.delete(income.id);
    const afterDeleteEntry = await app.bankAccounts.list();
    expect(
      afterDeleteEntry.find((a) => a.id === accountA.id)?.currentBalanceCents,
    ).toBe(200_000);

    await app.bankAccounts.delete(accountA.id);
    expect((await app.bankAccounts.list({ status: "all" })).map((a) => a.id)).toEqual([
      accountB.id,
    ]);
  });
});

describe("Contas Bancárias: multi-user isolation", () => {
  it("prevents another Usuário from viewing, editing, archiving, reactivating, or deleting Contas Bancárias", async () => {
    const { app } = await createAuthenticatedApp();

    const anaActive = await app.bankAccounts.create({
      name: "Conta da Ana",
      institution: "Itaú",
      accountType: "checking",
      initialBalanceCents: 200_000,
    });
    const anaArchived = await app.bankAccounts.create({
      name: "Poupança da Ana",
      institution: "Caixa",
      accountType: "savings",
      initialBalanceCents: 50_000,
    });
    await app.bankAccounts.archive(anaArchived.id);

    app.auth.logout();

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({
      username: "bruno",
      password: "senha-bruno",
    });

    const brunoAccount = await app.bankAccounts.create({
      name: "Conta do Bruno",
      institution: "Nubank",
      accountType: "checking",
      initialBalanceCents: 10_000,
    });

    expect(await app.bankAccounts.list({ status: "active" })).toEqual([
      brunoAccount,
    ]);
    expect(await app.bankAccounts.list({ status: "archived" })).toEqual([]);
    expect(await app.bankAccounts.list({ status: "all" })).toEqual([
      brunoAccount,
    ]);

    await expect(
      app.bankAccounts.update(anaActive.id, {
        name: "Invadida",
        institution: null,
        accountType: "wallet",
        initialBalanceCents: 0,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(app.bankAccounts.archive(anaActive.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    await expect(
      app.bankAccounts.reactivate(anaArchived.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(app.bankAccounts.delete(anaActive.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    await expect(app.bankAccounts.delete(anaArchived.id)).rejects.toMatchObject(
      { code: "NOT_FOUND" },
    );

    app.auth.logout();
    await app.auth.login({ username: "ana", password: "senha-forte-123" });

    expect(await app.bankAccounts.list({ status: "active" })).toEqual([
      anaActive,
    ]);
    expect(
      (await app.bankAccounts.list({ status: "archived" })).map((a) => a.id),
    ).toEqual([anaArchived.id]);
  });
});
