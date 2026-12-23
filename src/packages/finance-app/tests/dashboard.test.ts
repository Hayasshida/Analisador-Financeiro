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

describe("Dashboard domain aggregations", () => {
  it("computes KPIs (total balance, income, expenses, net result, income commitment %) respecting custom Mês Financeiro start day and Conta Bancária filter", async () => {
    const { app } = await createAuthenticatedApp();

    // Configure Mês Financeiro starting on day 10 and expected income of R$ 5.000,00
    // 2026-03 window => 2026-03-10..2026-04-09
    await app.user.updateProfile({
      name: "Ana Silva",
      expectedMonthlyIncomeCents: 500_000,
      financialMonthStartDay: 10,
    });

    const checking = await app.bankAccounts.create({
      name: "Conta Corrente",
      accountType: "checking",
      initialBalanceCents: 100_000,
    });
    const card = await app.bankAccounts.create({
      name: "Cartão Nubank",
      accountType: "credit_card",
      initialBalanceCents: -20_000,
    });
    const archivedAccount = await app.bankAccounts.create({
      name: "Conta Antiga",
      accountType: "savings",
      initialBalanceCents: 90_000,
    });
    // Historical entry in archivedAccount (created before archiving):
    // affects archivedAccount balance (90_000 - 15_000 = 75_000) AND stays in 2026-03 history,
    // while archivedAccount itself is excluded from unfiltered active totalBalanceCents.
    await app.entries.create({
      bankAccountId: archivedAccount.id,
      amountCents: -15_000,
      occurredOn: "2026-03-18",
      description: "Despesa histórica conta arquivada",
    });
    await app.bankAccounts.archive(archivedAccount.id);

    // Before window (2026-03-09): affects checking balance (+500), NOT 2026-03 monthly totals
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 50_000,
      occurredOn: "2026-03-09",
      description: "Entrada mês anterior",
    });
    // Inside 2026-03 window (startDate = 2026-03-10): income R$ 4.000,00 on checking
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 400_000,
      occurredOn: "2026-03-10",
      description: "Salário",
    });
    // Inside 2026-03 window: expense R$ 1.250,00 on checking
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: -125_000,
      occurredOn: "2026-03-20",
      description: "Aluguel",
    });
    // Inside 2026-03 window (endDate = 2026-04-09): expense R$ 400,00 on card
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -40_000,
      occurredOn: "2026-04-09",
      description: "Supermercado",
    });
    // After window (2026-04-10): affects card balance (-100), NOT 2026-03 monthly totals
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -10_000,
      occurredOn: "2026-04-10",
      description: "Compra mês seguinte",
    });

    // Checking current balance = 100_000 + 50_000 + 400_000 - 125_000 = 425_000
    // Card current balance = -20_000 - 40_000 - 10_000 = -70_000
    // Active total balance (excludes archivedAccount 75_000) = 425_000 - 70_000 = 355_000
    // 2026-03 income = 400_000; expenses = 125_000 + 40_000 + 15_000 = 180_000; netResult = 220_000
    // Income commitment = 180_000 / 500_000 = 36%
    const summary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
    });

    expect(summary.window).toEqual({
      referenceMonth: "2026-03",
      startDay: 10,
      startDate: "2026-03-10",
      endDate: "2026-04-09",
    });
    expect(summary.totalBalanceCents).toBe(355_000);
    expect(summary.incomeCents).toBe(400_000);
    expect(summary.expensesCents).toBe(180_000);
    expect(summary.netResultCents).toBe(220_000);
    expect(summary.expectedMonthlyIncomeCents).toBe(500_000);
    expect(summary.incomeCommitmentPercent).toBe(36);

    // Filtered by card only: balance = -70_000, income = 0, expenses = 40_000, net = -40_000, commitment = 8%
    const cardSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
      bankAccountId: card.id,
    });
    expect(cardSummary.totalBalanceCents).toBe(-70_000);
    expect(cardSummary.incomeCents).toBe(0);
    expect(cardSummary.expensesCents).toBe(40_000);
    expect(cardSummary.netResultCents).toBe(-40_000);
    expect(cardSummary.incomeCommitmentPercent).toBe(8);

    // Explicitly filtering an archived account shows its own balance and expenses
    const archivedSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
      bankAccountId: archivedAccount.id,
    });
    expect(archivedSummary.totalBalanceCents).toBe(75_000);
    expect(archivedSummary.expensesCents).toBe(15_000);

    // Zero expectedMonthlyIncomeCents avoids division by zero and returns null percent
    await app.user.updateProfile({
      name: "Ana Silva",
      expectedMonthlyIncomeCents: 0,
      financialMonthStartDay: 10,
    });
    const zeroIncomeSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
    });
    expect(zeroIncomeSummary.expectedMonthlyIncomeCents).toBe(0);
    expect(zeroIncomeSummary.incomeCommitmentPercent).toBeNull();

    // Clearing expectedMonthlyIncomeCents returns null incomeCommitmentPercent
    await app.user.updateProfile({
      name: "Ana Silva",
      expectedMonthlyIncomeCents: null,
      financialMonthStartDay: 10,
    });
    const noIncomeSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
    });
    expect(noIncomeSummary.expectedMonthlyIncomeCents).toBeNull();
    expect(noIncomeSummary.incomeCommitmentPercent).toBeNull();
  });

  it("aggregates expenses by Categoria (including Sem Categoria) and by Pessoa (including Não atribuído), respecting Pessoa and Conta Bancária filters", async () => {
    const { app } = await createAuthenticatedApp();

    const checking = await app.bankAccounts.create({
      name: "Conta Corrente",
      accountType: "checking",
    });
    const card = await app.bankAccounts.create({
      name: "Cartão",
      accountType: "credit_card",
    });
    const maria = await app.people.create({ name: "Maria" });
    const joao = await app.people.create({ name: "João" });
    const categories = await app.categories.list();
    const alimentacao = categories.find((c) => c.name === "Alimentação")!;
    const lazer = categories.find((c) => c.name === "Lazer")!;
    const salario = categories.find((c) => c.name === "Salário")!;

    // Income should NOT appear in expensesByCategory or expensesByPerson
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 500_000,
      occurredOn: "2026-03-05",
      description: "Salário",
      personId: maria.id,
      categoryId: salario.id,
    });

    // Expenses in 2026-03:
    // 1) Maria + Alimentação (checking): R$ 400,00
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: -40_000,
      occurredOn: "2026-03-10",
      description: "Supermercado",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    // 2) João + Alimentação (card): R$ 200,00
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -20_000,
      occurredOn: "2026-03-12",
      description: "Almoço",
      personId: joao.id,
      categoryId: alimentacao.id,
    });
    // 3) Maria + Lazer (card): R$ 150,00
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -15_000,
      occurredOn: "2026-03-15",
      description: "Cinema",
      personId: maria.id,
      categoryId: lazer.id,
    });
    // 4) Unassigned person + no category (checking): R$ 250,00
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: -25_000,
      occurredOn: "2026-03-18",
      description: "Compra sem classificação",
      personId: null,
      categoryId: null,
    });

    // Total expenses = 400 + 200 + 150 + 250 = 1.000,00 (100_000 cents)
    // By Category: Alimentação 60_000 (60%, 2), Sem Categoria 25_000 (25%, 1), Lazer 15_000 (15%, 1)
    // By Person: Maria 55_000 (55%, 2), Não atribuído 25_000 (25%, 1), João 20_000 (20%, 1)
    const summary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
    });

    expect(summary.expensesCents).toBe(100_000);
    expect(summary.expensesByCategory).toEqual([
      {
        categoryId: alimentacao.id,
        categoryName: "Alimentação",
        totalCents: 60_000,
        sharePercent: 60,
        entriesCount: 2,
      },
      {
        categoryId: null,
        categoryName: "Sem Categoria",
        totalCents: 25_000,
        sharePercent: 25,
        entriesCount: 1,
      },
      {
        categoryId: lazer.id,
        categoryName: "Lazer",
        totalCents: 15_000,
        sharePercent: 15,
        entriesCount: 1,
      },
    ]);

    expect(summary.expensesByPerson).toEqual([
      {
        personId: maria.id,
        personName: "Maria",
        totalCents: 55_000,
        sharePercent: 55,
        entriesCount: 2,
      },
      {
        personId: null,
        personName: "Não atribuído",
        totalCents: 25_000,
        sharePercent: 25,
        entriesCount: 1,
      },
      {
        personId: joao.id,
        personName: "João",
        totalCents: 20_000,
        sharePercent: 20,
        entriesCount: 1,
      },
    ]);

    // Filter by Pessoa = Maria + Conta Bancária = card -> only Cinema (R$ 150,00)
    const mariaCardSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
      bankAccountId: card.id,
      personId: maria.id,
    });
    expect(mariaCardSummary.incomeCents).toBe(0);
    expect(mariaCardSummary.expensesCents).toBe(15_000);
    expect(mariaCardSummary.expensesByCategory).toEqual([
      {
        categoryId: lazer.id,
        categoryName: "Lazer",
        totalCents: 15_000,
        sharePercent: 100,
        entriesCount: 1,
      },
    ]);
    expect(mariaCardSummary.expensesByPerson).toEqual([
      {
        personId: maria.id,
        personName: "Maria",
        totalCents: 15_000,
        sharePercent: 100,
        entriesCount: 1,
      },
    ]);

    // Filter by Pessoa = null ("Não atribuído") -> only unassigned entry (R$ 250,00)
    const unassignedSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
      personId: null,
    });
    expect(unassignedSummary.expensesCents).toBe(25_000);
    expect(unassignedSummary.expensesByCategory).toEqual([
      {
        categoryId: null,
        categoryName: "Sem Categoria",
        totalCents: 25_000,
        sharePercent: 100,
        entriesCount: 1,
      },
    ]);
    expect(unassignedSummary.expensesByPerson).toEqual([
      {
        personId: null,
        personName: "Não atribuído",
        totalCents: 25_000,
        sharePercent: 100,
        entriesCount: 1,
      },
    ]);
  });

  it("builds a 6-month Receitas vs Despesas evolution series ending in the selected Mês Financeiro across year boundaries and filters", async () => {
    const { app } = await createAuthenticatedApp();

    // Start day = 15, selected month = 2026-02
    // 6-month series: 2025-09 (09/15..10/14) .. 2026-02 (02/15..03/14)
    await app.user.updateProfile({
      name: "Ana Silva",
      expectedMonthlyIncomeCents: null,
      financialMonthStartDay: 15,
    });

    const checking = await app.bankAccounts.create({
      name: "Conta Corrente",
      accountType: "checking",
    });
    const card = await app.bankAccounts.create({
      name: "Cartão",
      accountType: "credit_card",
    });
    const maria = await app.people.create({ name: "Maria" });
    const joao = await app.people.create({ name: "João" });

    // Outside 6-month window (before 2025-09-15) -> ignored
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 99_900,
      occurredOn: "2025-09-14",
      description: "Antes da janela de 6 meses",
      personId: maria.id,
    });
    // 2025-09 (2025-09-15..2025-10-14): Maria +1000, -300
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 100_000,
      occurredOn: "2025-09-15",
      description: "Entrada set/25",
      personId: maria.id,
    });
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -30_000,
      occurredOn: "2025-10-14",
      description: "Despesa set/25",
      personId: maria.id,
    });
    // 2025-10: no entries -> 0 / 0 / 0
    // 2025-11 (2025-11-15..2025-12-14): João -450
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -45_000,
      occurredOn: "2025-12-01",
      description: "Despesa nov/25 João",
      personId: joao.id,
    });
    // 2025-12 (2025-12-15..2026-01-14): crosses year boundary! Maria +2000 on 2026-01-14
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 200_000,
      occurredOn: "2026-01-14",
      description: "Entrada dez/25 na virada",
      personId: maria.id,
    });
    // 2026-01 (2026-01-15..2026-02-14): Maria -500, João +1500
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: -50_000,
      occurredOn: "2026-01-20",
      description: "Despesa jan/26 Maria",
      personId: maria.id,
    });
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 150_000,
      occurredOn: "2026-02-10",
      description: "Entrada jan/26 João",
      personId: joao.id,
    });
    // 2026-02 (2026-02-15..2026-03-14): Maria +3000, -800 (on endDate 2026-03-14)
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: 300_000,
      occurredOn: "2026-02-15",
      description: "Entrada fev/26",
      personId: maria.id,
    });
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -80_000,
      occurredOn: "2026-03-14",
      description: "Despesa fev/26 no último dia",
      personId: maria.id,
    });
    // Outside 6-month window (after 2026-03-14) -> ignored
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -77_700,
      occurredOn: "2026-03-15",
      description: "Depois da janela de 6 meses",
      personId: maria.id,
    });

    const summary = await app.dashboard.getSummary({
      referenceMonth: "2026-02",
    });

    expect(summary.monthlyEvolution).toEqual([
      {
        referenceMonth: "2025-09",
        startDate: "2025-09-15",
        endDate: "2025-10-14",
        incomeCents: 100_000,
        expensesCents: 30_000,
        netResultCents: 70_000,
      },
      {
        referenceMonth: "2025-10",
        startDate: "2025-10-15",
        endDate: "2025-11-14",
        incomeCents: 0,
        expensesCents: 0,
        netResultCents: 0,
      },
      {
        referenceMonth: "2025-11",
        startDate: "2025-11-15",
        endDate: "2025-12-14",
        incomeCents: 0,
        expensesCents: 45_000,
        netResultCents: -45_000,
      },
      {
        referenceMonth: "2025-12",
        startDate: "2025-12-15",
        endDate: "2026-01-14",
        incomeCents: 200_000,
        expensesCents: 0,
        netResultCents: 200_000,
      },
      {
        referenceMonth: "2026-01",
        startDate: "2026-01-15",
        endDate: "2026-02-14",
        incomeCents: 150_000,
        expensesCents: 50_000,
        netResultCents: 100_000,
      },
      {
        referenceMonth: "2026-02",
        startDate: "2026-02-15",
        endDate: "2026-03-14",
        incomeCents: 300_000,
        expensesCents: 80_000,
        netResultCents: 220_000,
      },
    ]);

    // Filter by Pessoa = Maria & Conta Bancária = card -> only card expenses by Maria
    const filtered = await app.dashboard.getSummary({
      referenceMonth: "2026-02",
      bankAccountId: card.id,
      personId: maria.id,
    });
    expect(
      filtered.monthlyEvolution.map((point) => ({
        month: point.referenceMonth,
        income: point.incomeCents,
        expenses: point.expensesCents,
      })),
    ).toEqual([
      { month: "2025-09", income: 0, expenses: 30_000 },
      { month: "2025-10", income: 0, expenses: 0 },
      { month: "2025-11", income: 0, expenses: 0 },
      { month: "2025-12", income: 0, expenses: 0 },
      { month: "2026-01", income: 0, expenses: 0 },
      { month: "2026-02", income: 0, expenses: 80_000 },
    ]);
  });

  it("includes active Metas progress, filtered & total pending Lançamentos counts, validates input, and isolates data between Usuários", async () => {
    const { app } = await createAuthenticatedApp();

    const checking = await app.bankAccounts.create({
      name: "Conta Ana",
      accountType: "checking",
      initialBalanceCents: 100_000,
    });
    const card = await app.bankAccounts.create({
      name: "Cartão Ana",
      accountType: "credit_card",
    });
    const maria = await app.people.create({ name: "Maria" });
    const categories = await app.categories.list();
    const alimentacao = categories.find((c) => c.name === "Alimentação")!;

    // Classified entry in 2026-03 (not pending)
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: -45_000,
      occurredOn: "2026-03-10",
      description: "Mercado classificado",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    // Pending entry in 2026-03 on checking: has person, missing category
    await app.entries.create({
      bankAccountId: checking.id,
      amountCents: -10_000,
      occurredOn: "2026-03-12",
      description: "Sem categoria",
      personId: maria.id,
      categoryId: null,
    });
    // Pending entry in 2026-03 on card: missing person, has category
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -20_000,
      occurredOn: "2026-03-15",
      description: "Sem pessoa",
      personId: null,
      categoryId: alimentacao.id,
    });
    // Pending entry in another month (2026-02) on card: missing both
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -5_000,
      occurredOn: "2026-02-20",
      description: "Pendente mês anterior",
      personId: null,
      categoryId: null,
    });

    const limit = await app.goals.createMonthlyLimit({
      name: "Limite Alimentação",
      targetCents: 60_000, // 45k + 20k = 65k -> exceeded
      categoryId: alimentacao.id,
    });
    const savings = await app.goals.createSavingsGoal({
      name: "Reserva de Emergência",
      targetCents: 1_000_000,
      deadlineOn: "2026-12-31",
    });
    await app.goals.addContribution(savings.id, {
      amountCents: 250_000,
      contributedOn: "2026-03-05",
      note: "Aporte inicial",
    });

    const summary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
    });

    expect(summary.pendingEntriesCount).toBe(2);
    expect(summary.totalPendingEntriesCount).toBe(3);

    expect(summary.goals.monthlyLimits).toHaveLength(1);
    expect(summary.goals.monthlyLimits[0]).toMatchObject({
      id: limit.id,
      name: "Limite Alimentação",
      referenceMonth: "2026-03",
      spentCents: 65_000,
      remainingCents: -5_000,
      utilizationPercent: 108.3,
      status: "exceeded",
    });

    expect(summary.goals.savingsGoals).toHaveLength(1);
    expect(summary.goals.savingsGoals[0]).toMatchObject({
      id: savings.id,
      name: "Reserva de Emergência",
      accumulatedCents: 250_000,
      remainingCents: 750_000,
      progressPercent: 25,
      contributionsCount: 1,
    });

    // Filtering by person = Maria -> only 1 pending entry in 2026-03 (missing category), totalPending stays 3
    const mariaSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
      personId: maria.id,
    });
    expect(mariaSummary.pendingEntriesCount).toBe(1);
    expect(mariaSummary.totalPendingEntriesCount).toBe(3);

    // Invalid referenceMonth rejected
    await expect(
      app.dashboard.getSummary({ referenceMonth: "2026-13" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Unauthenticated guard
    app.auth.logout();
    await expect(
      app.dashboard.getSummary({ referenceMonth: "2026-03" }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });

    // Multi-user isolation: Bruno sees zeroed dashboard even if passing Ana's IDs
    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });

    const brunoSummary = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
    });
    expect(brunoSummary.totalBalanceCents).toBe(0);
    expect(brunoSummary.incomeCents).toBe(0);
    expect(brunoSummary.expensesCents).toBe(0);
    expect(brunoSummary.netResultCents).toBe(0);
    expect(brunoSummary.expensesByCategory).toEqual([]);
    expect(brunoSummary.expensesByPerson).toEqual([]);
    expect(brunoSummary.goals.monthlyLimits).toEqual([]);
    expect(brunoSummary.goals.savingsGoals).toEqual([]);
    expect(brunoSummary.pendingEntriesCount).toBe(0);
    expect(brunoSummary.totalPendingEntriesCount).toBe(0);

    const brunoCrossAccount = await app.dashboard.getSummary({
      referenceMonth: "2026-03",
      bankAccountId: checking.id,
      personId: maria.id,
    });
    expect(brunoCrossAccount.totalBalanceCents).toBe(0);
    expect(brunoCrossAccount.expensesCents).toBe(0);
    expect(brunoCrossAccount.pendingEntriesCount).toBe(0);
  });
});
