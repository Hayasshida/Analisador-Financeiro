import { afterEach, describe, expect, it, vi } from "vitest";
import { AppError, type BankAccountType } from "../packages/finance-app";
import { createBrowserPreviewApp } from "./browser-preview-app";

afterEach(() => {
  vi.useRealTimers();
});

describe("browser preview app (dev memory mode)", () => {
  it("uses the canonical unauthenticated error message and validates Usuário profile updates", async () => {
    const app = createBrowserPreviewApp();

    app.auth.logout();
    await expect(app.user.get()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      message: "É necessário fazer login para acessar este recurso.",
    });
    await expect(app.bankAccounts.list()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      message: "É necessário fazer login para acessar este recurso.",
    });

    await app.auth.login({ username: "demo", password: "any-password" });

    // Blank name
    await expect(
      app.user.updateProfile({
        name: "   ",
        expectedMonthlyIncomeCents: 500_000,
        financialMonthStartDay: 1,
      }),
    ).rejects.toThrow(AppError);
    await expect(
      app.user.updateProfile({
        name: "   ",
        expectedMonthlyIncomeCents: 500_000,
        financialMonthStartDay: 1,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe o nome do Usuário.",
    });

    // Invalid expectedMonthlyIncomeCents (negative, fractional, NaN, unsafe integer)
    for (const invalidIncome of [
      -1,
      -10_000,
      123.45,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      await expect(
        app.user.updateProfile({
          name: "Ana Silva",
          expectedMonthlyIncomeCents: invalidIncome,
          financialMonthStartDay: 1,
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message:
          "Informe uma renda mensal esperada válida (maior ou igual a R$ 0,00).",
      });
    }

    // Invalid financialMonthStartDay (outside 1..28 or non-integer)
    for (const invalidDay of [0, -5, 29, 31, 10.5, Number.NaN]) {
      await expect(
        app.user.updateProfile({
          name: "Ana Silva",
          expectedMonthlyIncomeCents: 500_000,
          financialMonthStartDay: invalidDay,
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "O dia de início do Mês Financeiro deve estar entre 1 e 28.",
      });
    }

    // Valid updates (0, null, boundaries 1 and 28)
    const zeroIncome = await app.user.updateProfile({
      name: "  Ana Atualizada  ",
      expectedMonthlyIncomeCents: 0,
      financialMonthStartDay: 28,
    });
    expect(zeroIncome).toMatchObject({
      name: "Ana Atualizada",
      expectedMonthlyIncomeCents: 0,
      financialMonthStartDay: 28,
    });

    const nullIncome = await app.user.updateProfile({
      name: "Ana Silva",
      expectedMonthlyIncomeCents: null,
      financialMonthStartDay: 1,
    });
    expect(nullIncome).toMatchObject({
      name: "Ana Silva",
      expectedMonthlyIncomeCents: null,
      financialMonthStartDay: 1,
    });
  });

  it("validates Conta Bancária type and safe integer initial balance, and preserves archivedAt on re-archive", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-04-10T12:00:00.000Z"));

    const app = createBrowserPreviewApp();
    const invalidType = "crypto" as unknown as BankAccountType;

    // Invalid accountType on create
    await expect(
      app.bankAccounts.create({
        name: "Conta Inválida",
        accountType: invalidType,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Selecione um tipo de Conta Bancária válido.",
    });

    // Invalid initialBalanceCents on create
    for (const invalidBalance of [
      10.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      await expect(
        app.bankAccounts.create({
          name: "Conta Saldo Inválido",
          accountType: "checking",
          initialBalanceCents: invalidBalance,
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Informe um saldo inicial válido em R$.",
      });
    }

    // Create with -0 normalizes to 0
    const account = await app.bankAccounts.create({
      name: "Conta Reserva",
      institution: "  Banco Inter  ",
      accountType: "savings",
      initialBalanceCents: -0,
    });
    expect(Object.is(account.initialBalanceCents, 0)).toBe(true);
    expect(account.institution).toBe("Banco Inter");

    // Invalid accountType & initialBalanceCents on update
    await expect(
      app.bankAccounts.update(account.id, {
        name: "Conta Reserva",
        accountType: invalidType,
        initialBalanceCents: 1_000,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Selecione um tipo de Conta Bancária válido.",
    });
    await expect(
      app.bankAccounts.update(account.id, {
        name: "Conta Reserva",
        accountType: "savings",
        initialBalanceCents: 99.9,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe um saldo inicial válido em R$.",
    });

    // Update with -0 normalizes to 0
    const updated = await app.bankAccounts.update(account.id, {
      name: "Conta Reserva Atualizada",
      accountType: "wallet",
      initialBalanceCents: -0,
    });
    expect(Object.is(updated.initialBalanceCents, 0)).toBe(true);

    // Archive preserves original timestamp when archived again later
    vi.setSystemTime(new Date("2026-04-10T12:05:00.000Z"));
    const firstArchive = await app.bankAccounts.archive(account.id);
    expect(firstArchive.archivedAt).toBe("2026-04-10T12:05:00.000Z");

    vi.setSystemTime(new Date("2026-04-10T12:30:00.000Z"));
    const secondArchive = await app.bankAccounts.archive(account.id);
    expect(secondArchive.archivedAt).toBe("2026-04-10T12:05:00.000Z");
  });

  it("validates Lançamentos, blocks archived Conta Bancária creation/moves, and sorts with createdAt DESC tie-breaker", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-10T10:00:00.000Z"));

    const app = createBrowserPreviewApp();
    const activeAccount = await app.bankAccounts.create({
      name: "Conta Ativa",
      accountType: "checking",
    });
    const toArchiveAccount = await app.bankAccounts.create({
      name: "Conta Arquivada",
      accountType: "savings",
    });

    // Create an entry before archiving so we can verify in-place edit on archived account
    const existingOnArchived = await app.entries.create({
      bankAccountId: toArchiveAccount.id,
      amountCents: -5_000,
      occurredOn: "2026-05-01",
      description: "Lançamento antes de arquivar",
    });
    await app.bankAccounts.archive(toArchiveAccount.id);

    // Blank bankAccountId
    await expect(
      app.entries.create({
        bankAccountId: "   ",
        amountCents: -1_000,
        occurredOn: "2026-05-10",
        description: "Teste",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Selecione uma Conta Bancária.",
    });

    // Zero or non-safe-integer amountCents
    for (const invalidAmount of [
      0,
      12.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      await expect(
        app.entries.create({
          bankAccountId: activeAccount.id,
          amountCents: invalidAmount,
          occurredOn: "2026-05-10",
          description: "Teste",
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Informe um valor válido diferente de R$ 0,00.",
      });
    }

    // Invalid ISO dates
    for (const invalidDate of ["2026-02-30", "2026-13-01", "10/05/2026", ""]) {
      await expect(
        app.entries.create({
          bankAccountId: activeAccount.id,
          amountCents: -1_000,
          occurredOn: invalidDate,
          description: "Teste",
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Informe uma data válida no formato AAAA-MM-DD.",
      });
    }

    // Blank description
    await expect(
      app.entries.create({
        bankAccountId: activeAccount.id,
        amountCents: -1_000,
        occurredOn: "2026-05-10",
        description: "   ",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe a descrição do Lançamento.",
    });

    // Blocked on archived Conta Bancária during create
    await expect(
      app.entries.create({
        bankAccountId: toArchiveAccount.id,
        amountCents: -2_000,
        occurredOn: "2026-05-10",
        description: "Em conta arquivada",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message:
        "Não é possível registrar Lançamentos em uma Conta Bancária arquivada.",
    });

    // Editing an existing Lançamento while staying on its own archived account is allowed
    const editedInArchived = await app.entries.update(existingOnArchived.id, {
      bankAccountId: toArchiveAccount.id,
      amountCents: -6_500,
      occurredOn: "2026-05-02",
      description: "Lançamento editado na conta arquivada",
    });
    expect(editedInArchived).toMatchObject({
      id: existingOnArchived.id,
      bankAccountId: toArchiveAccount.id,
      amountCents: -6_500,
      occurredOn: "2026-05-02",
      description: "Lançamento editado na conta arquivada",
    });

    // Validation & moving to archived account blocked on update
    const entryOnActive = await app.entries.create({
      bankAccountId: activeAccount.id,
      amountCents: -3_000,
      occurredOn: "2026-05-03",
      description: "Lançamento na conta ativa",
    });
    await expect(
      app.entries.update(entryOnActive.id, {
        bankAccountId: toArchiveAccount.id,
        amountCents: -3_000,
        occurredOn: "2026-05-03",
        description: "Movido para arquivada",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message:
        "Não é possível registrar Lançamentos em uma Conta Bancária arquivada.",
    });
    await expect(
      app.entries.update(entryOnActive.id, {
        bankAccountId: activeAccount.id,
        amountCents: 0,
        occurredOn: "2026-05-03",
        description: "Valor zero",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe um valor válido diferente de R$ 0,00.",
    });
    await expect(
      app.entries.update(entryOnActive.id, {
        bankAccountId: activeAccount.id,
        amountCents: -3_000,
        occurredOn: "2026-02-29",
        description: "Data inválida",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe uma data válida no formato AAAA-MM-DD.",
    });
    await expect(
      app.entries.update(entryOnActive.id, {
        bankAccountId: activeAccount.id,
        amountCents: -3_000,
        occurredOn: "2026-05-03",
        description: "   ",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe a descrição do Lançamento.",
    });

    // Ordering: occurredOn DESC, createdAt DESC, id DESC
    const createdChronologically: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      vi.setSystemTime(new Date(`2026-05-10T10:01:0${i}.000Z`));
      const created = await app.entries.create({
        bankAccountId: activeAccount.id,
        amountCents: -(1_000 + i * 100),
        occurredOn: "2026-05-15",
        description: `Mesmo dia ${i}`,
      });
      createdChronologically.push(created.id);
    }

    // Same occurredOn and same createdAt -> tie-break by id DESC
    vi.setSystemTime(new Date("2026-05-10T10:05:00.000Z"));
    const sameTsA = await app.entries.create({
      bankAccountId: activeAccount.id,
      amountCents: -500,
      occurredOn: "2026-05-16",
      description: "Empate A",
    });
    const sameTsB = await app.entries.create({
      bankAccountId: activeAccount.id,
      amountCents: -600,
      occurredOn: "2026-05-16",
      description: "Empate B",
    });

    const listed = await app.entries.list({ bankAccountId: activeAccount.id });
    const expectedSameTsIds = [sameTsA.id, sameTsB.id].sort((a, b) =>
      b.localeCompare(a),
    );
    expect(listed.map((entry) => entry.id)).toEqual([
      ...expectedSameTsIds,
      ...[...createdChronologically].reverse(),
      entryOnActive.id,
    ]);
  });

  it("validates Metas and Aportes, enforces goal-type errors, and sorts Aportes by contributedOn, createdAt, and id DESC", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-10T10:00:00.000Z"));

    const app = createBrowserPreviewApp();

    // MonthlyLimitGoal validations on create
    await expect(
      app.goals.createMonthlyLimit({ name: "   ", targetCents: 10_000 }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe o nome da Meta.",
    });
    for (const invalidTarget of [
      0,
      -5_000,
      10.5,
      Number.NaN,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      await expect(
        app.goals.createMonthlyLimit({
          name: "Limite Inválido",
          targetCents: invalidTarget,
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Informe um valor limite válido maior que R$ 0,00.",
      });
    }

    const monthlyLimit = await app.goals.createMonthlyLimit({
      name: "Limite Transporte",
      targetCents: 50_000,
    });

    // MonthlyLimitGoal validations on update
    await expect(
      app.goals.updateMonthlyLimit(monthlyLimit.id, {
        name: "  ",
        targetCents: 50_000,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe o nome da Meta.",
    });
    await expect(
      app.goals.updateMonthlyLimit(monthlyLimit.id, {
        name: "Limite Transporte",
        targetCents: 0,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe um valor limite válido maior que R$ 0,00.",
    });

    // SavingsGoal validations on create
    await expect(
      app.goals.createSavingsGoal({ name: "  ", targetCents: 100_000 }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe o nome da Meta.",
    });
    for (const invalidTarget of [0, -100, 1.5, Number.NaN]) {
      await expect(
        app.goals.createSavingsGoal({
          name: "Objetivo Inválido",
          targetCents: invalidTarget,
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Informe um valor-alvo válido maior que R$ 0,00.",
      });
    }
    await expect(
      app.goals.createSavingsGoal({
        name: "Prazo Inválido",
        targetCents: 100_000,
        deadlineOn: "2026-02-30",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe uma data válida no formato AAAA-MM-DD.",
    });

    // Whitespace deadlineOn normalizes to null; valid deadline trims cleanly
    const savingsGoal = await app.goals.createSavingsGoal({
      name: "Viagem",
      targetCents: 500_000,
      deadlineOn: "   ",
    });
    expect(savingsGoal.deadlineOn).toBeNull();

    // SavingsGoal validations on update
    await expect(
      app.goals.updateSavingsGoal(savingsGoal.id, {
        name: "   ",
        targetCents: 500_000,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe o nome da Meta.",
    });
    await expect(
      app.goals.updateSavingsGoal(savingsGoal.id, {
        name: "Viagem",
        targetCents: -1,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe um valor-alvo válido maior que R$ 0,00.",
    });
    await expect(
      app.goals.updateSavingsGoal(savingsGoal.id, {
        name: "Viagem",
        targetCents: 500_000,
        deadlineOn: "31/12/2027",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Informe uma data válida no formato AAAA-MM-DD.",
    });
    const updatedSavings = await app.goals.updateSavingsGoal(savingsGoal.id, {
      name: "Viagem Atualizada",
      targetCents: 600_000,
      deadlineOn: " 2027-12-31 ",
    });
    expect(updatedSavings.deadlineOn).toBe("2027-12-31");

    // Cross-type goal errors
    await expect(
      app.goals.updateMonthlyLimit(savingsGoal.id, {
        name: "Tipo Errado",
        targetCents: 10_000,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "A Meta informada não é um Limite de Gasto Mensal.",
    });
    await expect(
      app.goals.updateSavingsGoal(monthlyLimit.id, {
        name: "Tipo Errado",
        targetCents: 10_000,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "A Meta informada não é um Objetivo de Economia.",
    });
    await expect(
      app.goals.listContributions(monthlyLimit.id),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Aportes existem apenas para Objetivos de Economia.",
    });
    await expect(
      app.goals.addContribution(monthlyLimit.id, {
        amountCents: 5_000,
        contributedOn: "2026-06-10",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      message: "Aportes só podem ser registrados em Objetivos de Economia.",
    });

    // Contribution validations
    for (const invalidAmount of [0, -500, 12.3, Number.NaN]) {
      await expect(
        app.goals.addContribution(savingsGoal.id, {
          amountCents: invalidAmount,
          contributedOn: "2026-06-10",
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Informe um valor de Aporte válido maior que R$ 0,00.",
      });
    }
    for (const invalidDate of ["2026-04-31", "10/06/2026", ""]) {
      await expect(
        app.goals.addContribution(savingsGoal.id, {
          amountCents: 10_000,
          contributedOn: invalidDate,
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Informe uma data válida no formato AAAA-MM-DD.",
      });
    }

    // Contribution ordering: contributedOn DESC, createdAt DESC, id DESC
    vi.setSystemTime(new Date("2026-06-10T10:01:00.000Z"));
    const oldestDate = await app.goals.addContribution(savingsGoal.id, {
      amountCents: 10_000,
      contributedOn: "2026-06-01",
    });
    vi.setSystemTime(new Date("2026-06-10T10:02:00.000Z"));
    const newestDate = await app.goals.addContribution(savingsGoal.id, {
      amountCents: 20_000,
      contributedOn: " 2026-06-20 ",
    });
    expect(newestDate.contributedOn).toBe("2026-06-20");

    // Multiple contributions on same contributedOn with increasing createdAt
    const sameDateChronological: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      vi.setSystemTime(new Date(`2026-06-10T10:03:0${i}.000Z`));
      const created = await app.goals.addContribution(savingsGoal.id, {
        amountCents: 1_000 + i * 100,
        contributedOn: "2026-06-10",
      });
      sameDateChronological.push(created.id);
    }

    // Same contributedOn and same createdAt -> tie-break by id DESC
    vi.setSystemTime(new Date("2026-06-10T10:04:00.000Z"));
    const sameTsA = await app.goals.addContribution(savingsGoal.id, {
      amountCents: 3_000,
      contributedOn: "2026-06-15",
    });
    const sameTsB = await app.goals.addContribution(savingsGoal.id, {
      amountCents: 4_000,
      contributedOn: "2026-06-15",
    });

    const listedContributions = await app.goals.listContributions(
      savingsGoal.id,
    );
    const expectedSameTsIds = [sameTsA.id, sameTsB.id].sort((a, b) =>
      b.localeCompare(a),
    );
    expect(listedContributions.map((c) => c.id)).toEqual([
      newestDate.id,
      ...expectedSameTsIds,
      ...[...sameDateChronological].reverse(),
      oldestDate.id,
    ]);
  });

  it("returns zeroed Dashboard summary for foreign Conta Bancária or Pessoa filters instead of NOT_FOUND", async () => {
    const app = createBrowserPreviewApp();

    const demoAccounts = await app.bankAccounts.list();
    const demoPeople = await app.people.list();
    const demoAccountId = demoAccounts[0]!.id;
    const demoPersonId = demoPeople[0]!.id;
    const referenceMonth = "2026-03";

    // Create a second user with its own Conta Bancária and Pessoa
    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });

    const brunoAccount = await app.bankAccounts.create({
      name: "Conta Bruno",
      accountType: "checking",
      initialBalanceCents: 100_000,
    });
    const brunoPerson = await app.people.create({ name: "Carlos" });
    await app.entries.create({
      bankAccountId: brunoAccount.id,
      personId: brunoPerson.id,
      amountCents: -25_000,
      occurredOn: "2026-03-10",
      description: "Compra Bruno",
    });

    // Foreign bankAccountId + foreign personId (belonging to demo user)
    const crossBoth = await app.dashboard.getSummary({
      referenceMonth,
      bankAccountId: demoAccountId,
      personId: demoPersonId,
    });
    expect(crossBoth.totalBalanceCents).toBe(0);
    expect(crossBoth.incomeCents).toBe(0);
    expect(crossBoth.expensesCents).toBe(0);
    expect(crossBoth.netResultCents).toBe(0);
    expect(crossBoth.expensesByCategory).toEqual([]);
    expect(crossBoth.expensesByPerson).toEqual([]);
    expect(crossBoth.pendingEntriesCount).toBe(0);
    expect(crossBoth.monthlyEvolution).toHaveLength(6);
    for (const point of crossBoth.monthlyEvolution) {
      expect(point.incomeCents).toBe(0);
      expect(point.expensesCents).toBe(0);
      expect(point.netResultCents).toBe(0);
    }

    // Foreign bankAccountId alone -> zeroed balance and entries
    const crossAccountOnly = await app.dashboard.getSummary({
      referenceMonth,
      bankAccountId: demoAccountId,
    });
    expect(crossAccountOnly.totalBalanceCents).toBe(0);
    expect(crossAccountOnly.incomeCents).toBe(0);
    expect(crossAccountOnly.expensesCents).toBe(0);
    expect(crossAccountOnly.expensesByCategory).toEqual([]);
    expect(crossAccountOnly.expensesByPerson).toEqual([]);
    expect(crossAccountOnly.pendingEntriesCount).toBe(0);

    // Foreign personId alone -> zeroed entries while active account balance matches main dashboard service
    const crossPersonOnly = await app.dashboard.getSummary({
      referenceMonth,
      personId: demoPersonId,
    });
    expect(crossPersonOnly.totalBalanceCents).toBe(75_000);
    expect(crossPersonOnly.incomeCents).toBe(0);
    expect(crossPersonOnly.expensesCents).toBe(0);
    expect(crossPersonOnly.netResultCents).toBe(0);
    expect(crossPersonOnly.expensesByCategory).toEqual([]);
    expect(crossPersonOnly.expensesByPerson).toEqual([]);
    expect(crossPersonOnly.pendingEntriesCount).toBe(0);
    for (const point of crossPersonOnly.monthlyEvolution) {
      expect(point.incomeCents).toBe(0);
      expect(point.expensesCents).toBe(0);
      expect(point.netResultCents).toBe(0);
    }

    // Logged out -> canonical UNAUTHENTICATED message
    app.auth.logout();
    await expect(
      app.dashboard.getSummary({ referenceMonth }),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      message: "É necessário fazer login para acessar este recurso.",
    });
  });

  it("validates referenceMonth in entries.list before filtering even when the Usuário has zero Lançamentos", async () => {
    const app = createBrowserPreviewApp();

    // User with existing entries rejects empty and malformed referenceMonth
    for (const invalidMonth of ["", "   ", "invalido", "2026-13", "2026-00"]) {
      await expect(
        app.entries.list({ referenceMonth: invalidMonth }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Mês de referência inválido. Use o formato AAAA-MM.",
      });
    }

    // Fresh user with 0 entries still validates referenceMonth identically to entry-service
    await app.auth.register({
      name: "Carla Dias",
      username: "carla",
      password: "senha-carla",
    });
    await app.auth.login({ username: "carla", password: "senha-carla" });

    expect(await app.entries.list()).toEqual([]);
    expect(await app.entries.list({ referenceMonth: undefined })).toEqual([]);

    for (const invalidMonth of ["", "   ", "invalido", "2026-13"]) {
      await expect(
        app.entries.list({ referenceMonth: invalidMonth }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Mês de referência inválido. Use o formato AAAA-MM.",
      });
    }
  });
});
