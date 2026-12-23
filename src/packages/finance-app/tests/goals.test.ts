import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import { createApp } from "../index";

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

describe("Limites de Gasto Mensal", () => {
  it("calculates spent, remaining, utilization percent, and visual status across filter combinations and Mês Financeiro window", async () => {
    const { app } = await createAuthenticatedApp();

    // Configure Mês Financeiro starting on day 10: 2026-03 => 2026-03-10..2026-04-09
    await app.user.updateProfile({
      name: "Ana Silva",
      expectedMonthlyIncomeCents: 600_000,
      financialMonthStartDay: 10,
    });

    const account = await app.bankAccounts.create({
      name: "Conta Principal",
      accountType: "checking",
    });
    const maria = await app.people.create({ name: "Maria" });
    const joao = await app.people.create({ name: "João" });
    const categories = await app.categories.list();
    const alimentacao = categories.find((c) => c.name === "Alimentação")!;
    const lazer = categories.find((c) => c.name === "Lazer")!;

    // Outside window (before startDate) -> must be ignored
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -90_000,
      occurredOn: "2026-03-09",
      description: "Compra mês anterior",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    // Outside window (after endDate) -> must be ignored
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -80_000,
      occurredOn: "2026-04-10",
      description: "Compra mês seguinte",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    // Income inside window -> must NOT count toward expense limit
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: 200_000,
      occurredOn: "2026-03-15",
      description: "Reembolso Alimentação",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    // Expenses inside window (2026-03-10..2026-04-09):
    // Maria + Alimentação: R$ 400,00 (on startDate)
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -40_000,
      occurredOn: "2026-03-10",
      description: "Supermercado",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    // João + Alimentação: R$ 250,00
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -25_000,
      occurredOn: "2026-03-20",
      description: "Restaurante",
      personId: joao.id,
      categoryId: alimentacao.id,
    });
    // Maria + Lazer: R$ 150,00 (on endDate)
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -15_000,
      occurredOn: "2026-04-09",
      description: "Cinema",
      personId: maria.id,
      categoryId: lazer.id,
    });
    // Unclassified expense: R$ 100,00
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -10_000,
      occurredOn: "2026-03-25",
      description: "Despesa avulsa",
    });

    // Total expenses in 2026-03 window = 400 + 250 + 150 + 100 = R$ 900,00 (90_000 cents)
    // Alimentação total = 400 + 250 = R$ 650,00 (65_000 cents)
    // Maria total = 400 + 150 = R$ 550,00 (55_000 cents)
    // Maria + Alimentação = R$ 400,00 (40_000 cents)
    const generalLimit = await app.goals.createMonthlyLimit({
      name: "Gasto Geral",
      targetCents: 150_000, // 90k / 150k = 60% -> ok
    });
    const categoryLimit = await app.goals.createMonthlyLimit({
      name: "Limite Alimentação",
      targetCents: 60_000, // 65k / 60k = 108.3% -> exceeded (-5_000 remaining)
      categoryId: alimentacao.id,
    });
    const personLimit = await app.goals.createMonthlyLimit({
      name: "Limite Maria",
      targetCents: 65_000, // 55k / 65k = 84.6% -> near_limit
      personId: maria.id,
    });
    const combinedLimit = await app.goals.createMonthlyLimit({
      name: "Alimentação da Maria",
      targetCents: 50_000, // 40k / 50k = 80.0% -> near_limit (boundary)
      categoryId: alimentacao.id,
      personId: maria.id,
    });

    const limits = await app.goals.listMonthlyLimits({
      referenceMonth: "2026-03",
    });
    expect(limits).toHaveLength(4);

    expect(limits.find((g) => g.id === generalLimit.id)).toMatchObject({
      name: "Gasto Geral",
      type: "monthly_limit",
      targetCents: 150_000,
      categoryId: null,
      personId: null,
      referenceMonth: "2026-03",
      spentCents: 90_000,
      remainingCents: 60_000,
      utilizationPercent: 60,
      status: "ok",
    });

    expect(limits.find((g) => g.id === categoryLimit.id)).toMatchObject({
      categoryId: alimentacao.id,
      personId: null,
      spentCents: 65_000,
      remainingCents: -5_000,
      utilizationPercent: 108.3,
      status: "exceeded",
    });

    expect(limits.find((g) => g.id === personLimit.id)).toMatchObject({
      categoryId: null,
      personId: maria.id,
      spentCents: 55_000,
      remainingCents: 10_000,
      utilizationPercent: 84.6,
      status: "near_limit",
    });

    expect(limits.find((g) => g.id === combinedLimit.id)).toMatchObject({
      categoryId: alimentacao.id,
      personId: maria.id,
      spentCents: 40_000,
      remainingCents: 10_000,
      utilizationPercent: 80,
      status: "near_limit",
    });

    // Another Mês Financeiro without expenses shows zero spent
    const aprilLimits = await app.goals.listMonthlyLimits({
      referenceMonth: "2026-04",
    });
    expect(aprilLimits.find((g) => g.id === generalLimit.id)).toMatchObject({
      referenceMonth: "2026-04",
      spentCents: 80_000,
      remainingCents: 70_000,
      utilizationPercent: 53.3,
      status: "ok",
    });
  });

  it("edits, deletes, validates, persists across reopen, and isolates Limites de Gasto Mensal between Usuários", async () => {
    const { app, db } = await createAuthenticatedApp();

    const account = await app.bankAccounts.create({
      name: "Conta Ana",
      accountType: "checking",
    });
    const maria = await app.people.create({ name: "Maria" });
    const categories = await app.categories.list();
    const alimentacao = categories.find((c) => c.name === "Alimentação")!;
    const lazer = categories.find((c) => c.name === "Lazer")!;

    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -20_000,
      occurredOn: "2026-03-15",
      description: "Cinema",
      personId: maria.id,
      categoryId: lazer.id,
    });

    const created = await app.goals.createMonthlyLimit({
      name: "  Limite Inicial  ",
      targetCents: 50_000,
      categoryId: alimentacao.id,
      personId: null,
    });
    expect(created.name).toBe("Limite Inicial");

    // Validation errors
    await expect(
      app.goals.createMonthlyLimit({ name: "   ", targetCents: 10_000 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.goals.createMonthlyLimit({ name: "Zero", targetCents: 0 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.goals.createMonthlyLimit({ name: "Negativo", targetCents: -100 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.goals.createMonthlyLimit({
        name: "Categoria inválida",
        targetCents: 10_000,
        categoryId: "nonexistent-cat",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      app.goals.createMonthlyLimit({
        name: "Pessoa inválida",
        targetCents: 10_000,
        personId: "nonexistent-person",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Edit name, target, and filters (Alimentação -> Lazer + Maria)
    const updated = await app.goals.updateMonthlyLimit(created.id, {
      name: "Lazer da Maria",
      targetCents: 25_000,
      categoryId: lazer.id,
      personId: maria.id,
    });
    expect(updated).toMatchObject({
      id: created.id,
      name: "Lazer da Maria",
      targetCents: 25_000,
      categoryId: lazer.id,
      personId: maria.id,
    });

    // Persists across reopening the database
    const reopenedApp = await createApp(db);
    await reopenedApp.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });
    const persisted = await reopenedApp.goals.listMonthlyLimits({
      referenceMonth: "2026-03",
    });
    expect(persisted).toHaveLength(1);
    expect(persisted[0]).toMatchObject({
      id: created.id,
      name: "Lazer da Maria",
      spentCents: 20_000,
      remainingCents: 5_000,
      utilizationPercent: 80,
      status: "near_limit",
    });

    // Multi-user isolation
    app.auth.logout();
    await expect(
      app.goals.listMonthlyLimits({ referenceMonth: "2026-03" }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });

    expect(
      await app.goals.listMonthlyLimits({ referenceMonth: "2026-03" }),
    ).toEqual([]);

    // Bruno's expenses do not leak into Ana's limit and Bruno cannot link Ana's entities or edit/delete Ana's goal
    const brunoAccount = await app.bankAccounts.create({
      name: "Conta Bruno",
      accountType: "checking",
    });
    await app.entries.create({
      bankAccountId: brunoAccount.id,
      amountCents: -999_900,
      occurredOn: "2026-03-16",
      description: "Despesa Bruno",
    });
    await expect(
      app.goals.createMonthlyLimit({
        name: "Invasão",
        targetCents: 10_000,
        personId: maria.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      app.goals.updateMonthlyLimit(created.id, {
        name: "Editado por Bruno",
        targetCents: 10_000,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(app.goals.delete(created.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    // Ana still sees only her own spent amount and can delete her limit
    app.auth.logout();
    await app.auth.login({ username: "ana", password: "senha-forte-123" });
    const anaLimits = await app.goals.listMonthlyLimits({
      referenceMonth: "2026-03",
    });
    expect(anaLimits[0]?.spentCents).toBe(20_000);

    await app.goals.delete(created.id);
    expect(
      await app.goals.listMonthlyLimits({ referenceMonth: "2026-03" }),
    ).toEqual([]);
    await expect(app.goals.delete(created.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("Objetivos de Economia e Aportes", () => {
  it("creates, edits, lists, and deletes Objetivos de Economia and manages Aportes without affecting Contas Bancárias", async () => {
    const { app, db } = await createAuthenticatedApp();

    const account = await app.bankAccounts.create({
      name: "Conta Poupança",
      accountType: "savings",
      initialBalanceCents: 200_000,
    });

    const goal = await app.goals.createSavingsGoal({
      name: "  Reserva de Emergência  ",
      targetCents: 1_000_000,
      deadlineOn: "2026-12-31",
    });
    expect(goal).toMatchObject({
      type: "savings_goal",
      name: "Reserva de Emergência",
      targetCents: 1_000_000,
      deadlineOn: "2026-12-31",
    });

    // Validation errors
    await expect(
      app.goals.createSavingsGoal({ name: "   ", targetCents: 100_000 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.goals.createSavingsGoal({ name: "Meta Zero", targetCents: 0 }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.goals.createSavingsGoal({
        name: "Prazo Inválido",
        targetCents: 100_000,
        deadlineOn: "2026-02-30",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Initial progress is 0
    let savingsGoals = await app.goals.listSavingsGoals();
    expect(savingsGoals).toHaveLength(1);
    expect(savingsGoals[0]).toMatchObject({
      id: goal.id,
      accumulatedCents: 0,
      remainingCents: 1_000_000,
      progressPercent: 0,
      contributionsCount: 0,
    });

    // Register two Aportes
    const c1 = await app.goals.addContribution(goal.id, {
      amountCents: 350_000,
      contributedOn: "2026-03-05",
      note: "  Aporte março  ",
    });
    expect(c1).toMatchObject({
      goalId: goal.id,
      amountCents: 350_000,
      contributedOn: "2026-03-05",
      note: "Aporte março",
    });

    const c2 = await app.goals.addContribution(goal.id, {
      amountCents: 250_000,
      contributedOn: "2026-03-20",
      note: "   ",
    });
    expect(c2.note).toBeNull();

    // Validation on Aporte
    await expect(
      app.goals.addContribution(goal.id, {
        amountCents: 0,
        contributedOn: "2026-03-21",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.goals.addContribution(goal.id, {
        amountCents: 10_000,
        contributedOn: "invalid-date",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Contributions listed newest first
    const contributions = await app.goals.listContributions(goal.id);
    expect(contributions.map((c) => c.id)).toEqual([c2.id, c1.id]);

    // Progress updated: 600_000 / 1_000_000 = 60%, remaining = 400_000
    savingsGoals = await app.goals.listSavingsGoals();
    expect(savingsGoals[0]).toMatchObject({
      accumulatedCents: 600_000,
      remainingCents: 400_000,
      progressPercent: 60,
      contributionsCount: 2,
    });

    // Independence from Contas Bancárias and Lançamentos
    const accountsAfter = await app.bankAccounts.list();
    expect(accountsAfter.find((a) => a.id === account.id)?.currentBalanceCents).toBe(
      200_000,
    );
    expect(await app.entries.list()).toEqual([]);

    // Edit Objetivo de Economia: lower target below accumulated so remaining clamps to 0
    const updated = await app.goals.updateSavingsGoal(goal.id, {
      name: "Reserva Curto Prazo",
      targetCents: 500_000,
      deadlineOn: null,
    });
    expect(updated).toMatchObject({
      name: "Reserva Curto Prazo",
      targetCents: 500_000,
      deadlineOn: null,
    });

    savingsGoals = await app.goals.listSavingsGoals();
    expect(savingsGoals[0]).toMatchObject({
      accumulatedCents: 600_000,
      remainingCents: 0,
      progressPercent: 120,
      contributionsCount: 2,
    });

    // Delete one Aporte and verify progress recalculates without touching Conta Bancária
    await app.goals.deleteContribution(c1.id);
    savingsGoals = await app.goals.listSavingsGoals();
    expect(savingsGoals[0]).toMatchObject({
      accumulatedCents: 250_000,
      remainingCents: 250_000,
      progressPercent: 50,
      contributionsCount: 1,
    });
    expect(
      (await app.bankAccounts.list()).find((a) => a.id === account.id)
        ?.currentBalanceCents,
    ).toBe(200_000);

    // Persists across reopening the database
    const reopenedApp = await createApp(db);
    await reopenedApp.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });
    expect(await reopenedApp.goals.listContributions(goal.id)).toHaveLength(1);

    // Deleting the Objetivo de Economia cascades to its Aportes
    await app.goals.delete(goal.id);
    expect(await app.goals.listSavingsGoals()).toEqual([]);
    await expect(app.goals.listContributions(goal.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(app.goals.deleteContribution(c2.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("enforces goal type boundaries and isolates Objetivos de Economia and Aportes between Usuários", async () => {
    const { app } = await createAuthenticatedApp();

    const limit = await app.goals.createMonthlyLimit({
      name: "Limite Geral",
      targetCents: 100_000,
    });
    const savings = await app.goals.createSavingsGoal({
      name: "Viagem",
      targetCents: 500_000,
    });
    const contribution = await app.goals.addContribution(savings.id, {
      amountCents: 50_000,
      contributedOn: "2026-03-10",
    });

    // Cross-type operations rejected
    await expect(
      app.goals.addContribution(limit.id, {
        amountCents: 10_000,
        contributedOn: "2026-03-10",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(app.goals.listContributions(limit.id)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    await expect(
      app.goals.updateSavingsGoal(limit.id, {
        name: "Errado",
        targetCents: 100_000,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(
      app.goals.updateMonthlyLimit(savings.id, {
        name: "Errado",
        targetCents: 100_000,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Multi-user isolation
    app.auth.logout();
    await expect(app.goals.listSavingsGoals()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });

    expect(await app.goals.listSavingsGoals()).toEqual([]);
    await expect(
      app.goals.updateSavingsGoal(savings.id, {
        name: "Invasão",
        targetCents: 1_000,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(app.goals.listContributions(savings.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      app.goals.addContribution(savings.id, {
        amountCents: 1_000,
        contributedOn: "2026-03-12",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      app.goals.deleteContribution(contribution.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
