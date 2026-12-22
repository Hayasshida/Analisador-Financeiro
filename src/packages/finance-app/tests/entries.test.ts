import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import { AppError, createApp } from "../index";

const createTestDb = useTestDatabase();

async function createAuthenticatedFixture() {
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
  const account = await app.bankAccounts.create({
    name: "Conta Principal",
    institution: "Itaú",
    accountType: "checking",
    initialBalanceCents: 100_000,
  });
  const maria = await app.people.create({ name: "Maria" });
  const categories = await app.categories.list();
  const alimentacao = categories.find((c) => c.name === "Alimentação")!;
  const salario = categories.find((c) => c.name === "Salário")!;

  return { app, db, user, account, maria, alimentacao, salario };
}

describe("Lançamentos: creation, validation, and listing", () => {
  it("requires authentication for listing, creating, updating, classifying, and deleting Lançamentos", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await expect(app.entries.list()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    await expect(
      app.entries.create({
        bankAccountId: "acc-1",
        amountCents: -1000,
        occurredOn: "2026-03-10",
        description: "Café",
      }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(
      app.entries.update("entry-1", {
        bankAccountId: "acc-1",
        amountCents: -1000,
        occurredOn: "2026-03-10",
        description: "Café",
      }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(
      app.entries.classify("entry-1", { personId: null }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(app.entries.delete("entry-1")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("creates manual income and expense Lançamentos (with or without Pessoa/Categoria) and lists newest first", async () => {
    const { app, user, account, maria, alimentacao, salario } =
      await createAuthenticatedFixture();

    const expense = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -45_50,
      occurredOn: "2026-03-10",
      description: "  Almoço no restaurante  ",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    const income = await app.entries.create({
      bankAccountId: account.id,
      amountCents: 350_000,
      occurredOn: "2026-03-15",
      description: "Salário mensal",
      categoryId: salario.id,
    });

    expect(expense).toMatchObject({
      userId: user.id,
      bankAccountId: account.id,
      personId: maria.id,
      categoryId: alimentacao.id,
      amountCents: -4_550,
      occurredOn: "2026-03-10",
      description: "Almoço no restaurante",
      source: "manual",
      importKey: null,
    });
    expect(expense.id).toBeTruthy();
    expect(expense.createdAt).toBeTruthy();
    expect(expense.updatedAt).toBeTruthy();

    expect(income).toMatchObject({
      userId: user.id,
      bankAccountId: account.id,
      personId: null,
      categoryId: salario.id,
      amountCents: 350_000,
      occurredOn: "2026-03-15",
      description: "Salário mensal",
      source: "manual",
      importKey: null,
    });

    const listed = await app.entries.list();
    expect(listed.map((e) => e.id)).toEqual([income.id, expense.id]);
  });

  it("validates amount, date, description, active Conta Bancária, and linked Pessoa/Categoria on creation", async () => {
    const { app, account } = await createAuthenticatedFixture();
    const archivedAccount = await app.bankAccounts.create({
      name: "Conta Antiga",
      accountType: "savings",
    });
    await app.bankAccounts.archive(archivedAccount.id);

    // Zero and non-integer amounts
    for (const invalidAmount of [0, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(
        app.entries.create({
          bankAccountId: account.id,
          amountCents: invalidAmount,
          occurredOn: "2026-03-10",
          description: "Teste",
        }),
      ).rejects.toThrow(AppError);
      await expect(
        app.entries.create({
          bankAccountId: account.id,
          amountCents: invalidAmount,
          occurredOn: "2026-03-10",
          description: "Teste",
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }

    // Invalid ISO dates
    for (const invalidDate of ["2026-02-30", "2026-13-01", "10/03/2026", ""]) {
      await expect(
        app.entries.create({
          bankAccountId: account.id,
          amountCents: -1000,
          occurredOn: invalidDate,
          description: "Teste",
        }),
      ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    }

    // Blank description
    await expect(
      app.entries.create({
        bankAccountId: account.id,
        amountCents: -1000,
        occurredOn: "2026-03-10",
        description: "   ",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Archived Conta Bancária rejected on creation
    await expect(
      app.entries.create({
        bankAccountId: archivedAccount.id,
        amountCents: -1000,
        occurredOn: "2026-03-10",
        description: "Tentativa em arquivada",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Nonexistent Conta Bancária, Pessoa, or Categoria
    await expect(
      app.entries.create({
        bankAccountId: "nonexistent-acc",
        amountCents: -1000,
        occurredOn: "2026-03-10",
        description: "Conta inexistente",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      app.entries.create({
        bankAccountId: account.id,
        amountCents: -1000,
        occurredOn: "2026-03-10",
        description: "Pessoa inexistente",
        personId: "nonexistent-person",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      app.entries.create({
        bankAccountId: account.id,
        amountCents: -1000,
        occurredOn: "2026-03-10",
        description: "Categoria inexistente",
        categoryId: "nonexistent-category",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(await app.entries.list()).toEqual([]);
  });
});

describe("Lançamentos: editing, quick classification, and physical deletion", () => {
  it("edits all fields of a manual Lançamento, persists across reopen, and enforces active target Conta Bancária when moving", async () => {
    const { app, db, account, maria, alimentacao, salario } =
      await createAuthenticatedFixture();
    const joao = await app.people.create({ name: "João" });
    const secondaryAccount = await app.bankAccounts.create({
      name: "Cartão Nubank",
      accountType: "credit_card",
    });
    const archivedAccount = await app.bankAccounts.create({
      name: "Conta Encerrada",
      accountType: "savings",
    });
    await app.bankAccounts.archive(archivedAccount.id);

    const created = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -8_500,
      occurredOn: "2026-03-10",
      description: "Mercado",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    const updated = await app.entries.update(created.id, {
      bankAccountId: secondaryAccount.id,
      amountCents: 12_000,
      occurredOn: "2026-03-14",
      description: "  Estorno e bônus  ",
      personId: joao.id,
      categoryId: salario.id,
    });

    expect(updated).toMatchObject({
      id: created.id,
      bankAccountId: secondaryAccount.id,
      amountCents: 12_000,
      occurredOn: "2026-03-14",
      description: "Estorno e bônus",
      personId: joao.id,
      categoryId: salario.id,
      source: "manual",
      importKey: null,
    });

    // Moving to an archived Conta Bancária is rejected
    await expect(
      app.entries.update(created.id, {
        bankAccountId: archivedAccount.id,
        amountCents: 12_000,
        occurredOn: "2026-03-14",
        description: "Mover para arquivada",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    // Archiving the entry's current account still allows editing its other fields
    await app.bankAccounts.archive(secondaryAccount.id);
    const editedOnArchived = await app.entries.update(created.id, {
      bankAccountId: secondaryAccount.id,
      amountCents: 15_000,
      occurredOn: "2026-03-14",
      description: "Estorno corrigido",
      personId: null,
      categoryId: null,
    });
    expect(editedOnArchived).toMatchObject({
      bankAccountId: secondaryAccount.id,
      amountCents: 15_000,
      description: "Estorno corrigido",
      personId: null,
      categoryId: null,
    });

    // Persists across app reopen
    const reopenedApp = await createApp(db);
    await reopenedApp.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });
    expect(await reopenedApp.entries.list()).toEqual([editedOnArchived]);
  });

  it("preserves source and original importKey immutably when editing or classifying an OFX-originated Lançamento", async () => {
    const { app, db, user, account, maria, alimentacao } =
      await createAuthenticatedFixture();
    const otherAccount = await app.bankAccounts.create({
      name: "Conta Secundária",
      accountType: "checking",
    });

    // Seed an OFX-originated entry (OFX import flow is added in ticket #7)
    await db.execute(
      `INSERT INTO entries (
        id, user_id, bank_account_id, person_id, category_id,
        amount_cents, occurred_on, description, source, import_key,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        "ofx-entry-1",
        user.id,
        account.id,
        null,
        null,
        -7_500,
        "2026-03-12",
        "COMPRA PADARIA",
        "ofx",
        "fitid:202603120001",
        "2026-03-12T10:00:00.000Z",
        "2026-03-12T10:00:00.000Z",
      ],
    );
    await db.execute(
      `INSERT INTO entries (
        id, user_id, bank_account_id, person_id, category_id,
        amount_cents, occurred_on, description, source, import_key,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        "ofx-entry-other",
        user.id,
        otherAccount.id,
        null,
        null,
        -7_500,
        "2026-03-12",
        "OUTRO EXTRATO",
        "ofx",
        "fitid:202603120001",
        "2026-03-12T10:00:00.000Z",
        "2026-03-12T10:00:00.000Z",
      ],
    );

    const edited = await app.entries.update("ofx-entry-1", {
      bankAccountId: account.id,
      amountCents: -7_990,
      occurredOn: "2026-03-13",
      description: "Padaria Central",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    expect(edited).toMatchObject({
      id: "ofx-entry-1",
      source: "ofx",
      importKey: "fitid:202603120001",
      amountCents: -7_990,
      occurredOn: "2026-03-13",
      description: "Padaria Central",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    // Moving an OFX entry to another account with a colliding import_key returns CONFLICT
    await expect(
      app.entries.update("ofx-entry-1", {
        bankAccountId: otherAccount.id,
        amountCents: -7_990,
        occurredOn: "2026-03-13",
        description: "Padaria Central",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("supports quick inline classification of Pessoa and Categoria independently and physical deletion", async () => {
    const { app, account, maria, alimentacao } =
      await createAuthenticatedFixture();

    const entry = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -3_200,
      occurredOn: "2026-03-20",
      description: "Café da tarde",
    });

    // Assign only Pessoa
    const withPerson = await app.entries.classify(entry.id, {
      personId: maria.id,
    });
    expect(withPerson.personId).toBe(maria.id);
    expect(withPerson.categoryId).toBeNull();
    expect(withPerson.description).toBe("Café da tarde");

    // Assign only Categoria (keeps Pessoa)
    const withBoth = await app.entries.classify(entry.id, {
      categoryId: alimentacao.id,
    });
    expect(withBoth.personId).toBe(maria.id);
    expect(withBoth.categoryId).toBe(alimentacao.id);

    // Clear Pessoa (keeps Categoria)
    const clearedPerson = await app.entries.classify(entry.id, {
      personId: null,
    });
    expect(clearedPerson.personId).toBeNull();
    expect(clearedPerson.categoryId).toBe(alimentacao.id);

    // Rejects nonexistent entry or invalid Pessoa/Categoria
    await expect(
      app.entries.classify("nonexistent", { personId: maria.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      app.entries.classify(entry.id, { personId: "nonexistent-person" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      app.entries.classify(entry.id, { categoryId: "nonexistent-category" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Physical deletion
    await app.entries.delete(entry.id);
    expect(await app.entries.list()).toEqual([]);
    await expect(app.entries.delete(entry.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});

describe("Lançamentos: combined filters and Mês Financeiro", () => {
  it("filters by Mês Financeiro respecting financialMonthStartDay, Conta Bancária, Pessoa, Categoria, pt-BR search, and pending classification", async () => {
    const { app, user, account, maria, alimentacao, salario } =
      await createAuthenticatedFixture();
    const joao = await app.people.create({ name: "João" });
    const card = await app.bankAccounts.create({
      name: "Cartão",
      accountType: "credit_card",
    });

    // Configure Mês Financeiro to start on day 10
    // 2026-03 window => 2026-03-10 .. 2026-04-09
    await app.user.updateProfile({
      name: user.name,
      expectedMonthlyIncomeCents: user.expectedMonthlyIncomeCents,
      financialMonthStartDay: 10,
    });

    const beforeWindow = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -2_000,
      occurredOn: "2026-03-09",
      description: "Café anterior",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    const startBoundary = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -3_500,
      occurredOn: "2026-03-10",
      description: "CAFÉ DA MANHÃ",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    const missingCategory = await app.entries.create({
      bankAccountId: card.id,
      amountCents: -8_900,
      occurredOn: "2026-03-22",
      description: "Açougue do bairro",
      personId: joao.id,
      categoryId: null,
    });
    const missingPerson = await app.entries.create({
      bankAccountId: account.id,
      amountCents: 400_000,
      occurredOn: "2026-04-01",
      description: "Salário Empresa",
      personId: null,
      categoryId: salario.id,
    });
    const endBoundary = await app.entries.create({
      bankAccountId: card.id,
      amountCents: -1_500,
      occurredOn: "2026-04-09",
      description: "Café expresso",
      personId: null,
      categoryId: null,
    });
    const afterWindow = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -4_000,
      occurredOn: "2026-04-10",
      description: "Café próximo mês",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    // Mês Financeiro 2026-03 (2026-03-10 to 2026-04-09)
    const marchEntries = await app.entries.list({ referenceMonth: "2026-03" });
    expect(marchEntries.map((e) => e.id)).toEqual([
      endBoundary.id,
      missingPerson.id,
      missingCategory.id,
      startBoundary.id,
    ]);
    expect(marchEntries.map((e) => e.id)).not.toContain(beforeWindow.id);
    expect(marchEntries.map((e) => e.id)).not.toContain(afterWindow.id);

    // Mês Financeiro 2026-02 contains 2026-03-09
    expect(
      (await app.entries.list({ referenceMonth: "2026-02" })).map((e) => e.id),
    ).toEqual([beforeWindow.id]);

    // Mês Financeiro 2026-04 contains 2026-04-10
    expect(
      (await app.entries.list({ referenceMonth: "2026-04" })).map((e) => e.id),
    ).toEqual([afterWindow.id]);

    // Filter by Conta Bancária
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          bankAccountId: card.id,
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id, missingCategory.id]);

    // Filter by Pessoa (specific and unassigned)
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          personId: maria.id,
        })
      ).map((e) => e.id),
    ).toEqual([startBoundary.id]);
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          personId: null,
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id, missingPerson.id]);

    // Filter by Categoria (specific and unassigned)
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          categoryId: null,
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id, missingCategory.id]);

    // Classification pending filters
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          classification: "pending",
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id, missingPerson.id, missingCategory.id]);
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          classification: "missing_person",
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id, missingPerson.id]);
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          classification: "missing_category",
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id, missingCategory.id]);

    // Case-insensitive pt-BR search (accented uppercase/lowercase)
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          search: "café",
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id, startBoundary.id]);
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          search: "AÇOUGUE",
        })
      ).map((e) => e.id),
    ).toEqual([missingCategory.id]);

    // Combined filters
    expect(
      (
        await app.entries.list({
          referenceMonth: "2026-03",
          bankAccountId: card.id,
          classification: "pending",
          search: "café",
        })
      ).map((e) => e.id),
    ).toEqual([endBoundary.id]);
  });
});

describe("Lançamentos: multi-user isolation", () => {
  it("prevents another Usuário from viewing, linking, editing, classifying, or deleting Lançamentos", async () => {
    const { app, account, maria, alimentacao } =
      await createAuthenticatedFixture();

    const anaEntry = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -5_000,
      occurredOn: "2026-03-15",
      description: "Lançamento secreto da Ana",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    app.auth.logout();

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });

    const brunoAccount = await app.bankAccounts.create({
      name: "Conta do Bruno",
      accountType: "checking",
    });

    expect(await app.entries.list()).toEqual([]);

    // Bruno cannot create an entry referencing Ana's Conta Bancária, Pessoa, or Categoria
    await expect(
      app.entries.create({
        bankAccountId: account.id,
        amountCents: -1_000,
        occurredOn: "2026-03-15",
        description: "Invasão conta",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      app.entries.create({
        bankAccountId: brunoAccount.id,
        amountCents: -1_000,
        occurredOn: "2026-03-15",
        description: "Invasão pessoa",
        personId: maria.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      app.entries.create({
        bankAccountId: brunoAccount.id,
        amountCents: -1_000,
        occurredOn: "2026-03-15",
        description: "Invasão categoria",
        categoryId: alimentacao.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Bruno cannot update, classify, or delete Ana's entry
    await expect(
      app.entries.update(anaEntry.id, {
        bankAccountId: brunoAccount.id,
        amountCents: -1_000,
        occurredOn: "2026-03-15",
        description: "Editado",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(
      app.entries.classify(anaEntry.id, { personId: null }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    await expect(app.entries.delete(anaEntry.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    app.auth.logout();
    await app.auth.login({ username: "ana", password: "senha-forte-123" });
    expect(await app.entries.list()).toEqual([anaEntry]);
  });
});
