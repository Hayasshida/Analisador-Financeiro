import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../../../test/test-db";
import { AppError, createApp } from "../index";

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

describe("Pessoas: creation and listing", () => {
  it("requires authentication for listing and creating Pessoas", async () => {
    const db = createTestDb();
    const app = await createApp(db);

    await expect(app.people.list()).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });

    await expect(
      app.people.create({ name: "Maria" }),
    ).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("creates Pessoas with trimmed names, lists sorted in pt-BR, and rejects blank or duplicate names", async () => {
    const { app, user } = await createAuthenticatedApp();

    const carlos = await app.people.create({ name: "  Carlos  " });
    await app.people.create({ name: "Álvaro" });
    await app.people.create({ name: "Beatriz" });

    expect(carlos).toMatchObject({
      userId: user.id,
      name: "Carlos",
    });
    expect(carlos.id).toBeTruthy();
    expect(carlos.createdAt).toBeTruthy();

    const listed = await app.people.list();
    expect(listed.map((person) => person.name)).toEqual([
      "Álvaro",
      "Beatriz",
      "Carlos",
    ]);

    await expect(app.people.create({ name: "   " })).rejects.toThrow(AppError);
    await expect(app.people.create({ name: "   " })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    await expect(
      app.people.create({ name: "  carlos  " }),
    ).rejects.toMatchObject({
      code: "ALREADY_EXISTS",
    });

    // Unicode pt-BR case-insensitive duplicates (accented characters) are rejected
    await expect(
      app.people.create({ name: "álvaro" }),
    ).rejects.toMatchObject({
      code: "ALREADY_EXISTS",
    });
    await expect(
      app.people.create({ name: "ÁLVARO" }),
    ).rejects.toMatchObject({
      code: "ALREADY_EXISTS",
    });
  });
});

describe("Pessoas: editing, delete impact, deletion, and isolation", () => {
  it("edits a Pessoa (including case-only self-rename), persists across reopen, and rejects blank, duplicate, nonexistent, or unauthenticated edits", async () => {
    const { app, db } = await createAuthenticatedApp();

    const maria = await app.people.create({ name: "Maria" });
    await app.people.create({ name: "João" });

    // Case-only self-rename is allowed
    const upperMaria = await app.people.update(maria.id, {
      name: "  MARIA  ",
    });
    expect(upperMaria).toEqual({
      ...maria,
      name: "MARIA",
    });

    const renamed = await app.people.update(maria.id, {
      name: "Maria Clara",
    });
    expect(renamed).toEqual({
      ...maria,
      name: "Maria Clara",
    });

    await expect(
      app.people.update(maria.id, { name: "   " }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      app.people.update(maria.id, { name: "joão" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });

    await expect(
      app.people.update(maria.id, { name: "JOÃO" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });

    await expect(
      app.people.update("nonexistent-id", { name: "Outro" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Persists across reopening the app on the same SQLite database
    const reopenedApp = await createApp(db);
    await reopenedApp.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });
    expect((await reopenedApp.people.list()).map((p) => p.name)).toEqual([
      "João",
      "Maria Clara",
    ]);

    app.auth.logout();
    await expect(
      app.people.update(maria.id, { name: "Sem Sessão" }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("queries deletion impact before deleting a Pessoa and rejects nonexistent or unauthenticated calls", async () => {
    const { app } = await createAuthenticatedApp();

    const maria = await app.people.create({ name: "Maria" });

    const impact = await app.people.getDeleteImpact(maria.id);
    expect(impact).toEqual({ entriesCount: 0, goalsCount: 0 });

    await app.people.delete(maria.id);
    expect(await app.people.list()).toEqual([]);

    await expect(app.people.getDeleteImpact(maria.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(app.people.delete(maria.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    app.auth.logout();
    await expect(app.people.getDeleteImpact("any-id")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
    await expect(app.people.delete("any-id")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("isolates Pessoas between two local Usuários (same name allowed across users, cross-user access blocked)", async () => {
    const { app } = await createAuthenticatedApp();

    const anaPerson = await app.people.create({ name: "Maria" });
    app.auth.logout();

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });

    // Bruno starts with no Pessoas and can create his own "Maria"
    expect(await app.people.list()).toEqual([]);
    const brunoPerson = await app.people.create({ name: "Maria" });
    expect(await app.people.list()).toEqual([brunoPerson]);

    // Bruno cannot edit, inspect impact, or delete Ana's Pessoa
    await expect(
      app.people.update(anaPerson.id, { name: "Invadida" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      app.people.getDeleteImpact(anaPerson.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(app.people.delete(anaPerson.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    app.auth.logout();
    await app.auth.login({ username: "ana", password: "senha-forte-123" });
    expect(await app.people.list()).toEqual([anaPerson]);
  });
});

describe("Categorias: creation, editing, delete impact, deletion, and isolation", () => {
  it("lists seeded Categorias, creates custom Categorias, and validates blank or duplicate names", async () => {
    const { app, user } = await createAuthenticatedApp();

    const initial = await app.categories.list();
    expect(initial.map((category) => category.name)).toContain("Alimentação");
    expect(initial.length).toBe(9);

    const pets = await app.categories.create({ name: "  Pets  " });
    expect(pets).toMatchObject({
      userId: user.id,
      name: "Pets",
    });
    expect(pets.id).toBeTruthy();
    expect(pets.createdAt).toBeTruthy();

    const afterCreate = await app.categories.list();
    expect(afterCreate.map((c) => c.name)).toContain("Pets");
    expect(afterCreate.length).toBe(10);

    await expect(app.categories.create({ name: "   " })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    // Rejects case-insensitive duplicate (including accented pt-BR characters)
    await expect(
      app.categories.create({ name: "alimentação" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });
    await expect(
      app.categories.create({ name: "ALIMENTAÇÃO" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });
    await expect(
      app.categories.create({ name: "SAÚDE" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });
    await expect(
      app.categories.create({ name: "PETS" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });

    app.auth.logout();
    await expect(
      app.categories.create({ name: "Viagem" }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("edits seeded or custom Categorias, persists across reopen, and rejects invalid/duplicate/nonexistent/unauthenticated updates", async () => {
    const { app, db } = await createAuthenticatedApp();

    const seeded = await app.categories.list();
    const lazer = seeded.find((c) => c.name === "Lazer")!;
    expect(lazer).toBeDefined();

    // Case-only self-rename is allowed
    const upperLazer = await app.categories.update(lazer.id, {
      name: "  LAZER  ",
    });
    expect(upperLazer).toEqual({
      ...lazer,
      name: "LAZER",
    });

    const renamed = await app.categories.update(lazer.id, {
      name: "Entretenimento",
    });
    expect(renamed).toEqual({
      ...lazer,
      name: "Entretenimento",
    });

    await expect(
      app.categories.update(lazer.id, { name: "   " }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    await expect(
      app.categories.update(lazer.id, { name: "moradia" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });

    await expect(
      app.categories.update(lazer.id, { name: "EDUCAÇÃO" }),
    ).rejects.toMatchObject({ code: "ALREADY_EXISTS" });

    // Accented case-only self-rename is allowed
    const saude = seeded.find((c) => c.name === "Saúde")!;
    const upperSaude = await app.categories.update(saude.id, {
      name: "SAÚDE",
    });
    expect(upperSaude.name).toBe("SAÚDE");

    await expect(
      app.categories.update("nonexistent-id", { name: "Outro" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const reopenedApp = await createApp(db);
    await reopenedApp.auth.login({
      username: "ana",
      password: "senha-forte-123",
    });
    const namesAfterReopen = (await reopenedApp.categories.list()).map(
      (c) => c.name,
    );
    expect(namesAfterReopen).toContain("Entretenimento");
    expect(namesAfterReopen).not.toContain("Lazer");

    app.auth.logout();
    await expect(
      app.categories.update(lazer.id, { name: "Sem Sessão" }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("queries deletion impact before deleting a Categoria and rejects nonexistent or unauthenticated calls", async () => {
    const { app } = await createAuthenticatedApp();

    const custom = await app.categories.create({ name: "Viagem" });

    const impact = await app.categories.getDeleteImpact(custom.id);
    expect(impact).toEqual({ entriesCount: 0, goalsCount: 0 });

    await app.categories.delete(custom.id);
    expect((await app.categories.list()).map((c) => c.name)).not.toContain(
      "Viagem",
    );

    await expect(
      app.categories.getDeleteImpact(custom.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(app.categories.delete(custom.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    app.auth.logout();
    await expect(
      app.categories.getDeleteImpact("any-id"),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(app.categories.delete("any-id")).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
    });
  });

  it("isolates Categorias between two local Usuários", async () => {
    const { app } = await createAuthenticatedApp();

    const anaCustom = await app.categories.create({ name: "Investimentos" });
    const anaSeeded = (await app.categories.list()).find(
      (c) => c.name === "Lazer",
    )!;
    app.auth.logout();

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });
    await app.auth.login({ username: "bruno", password: "senha-bruno" });

    const brunoCategories = await app.categories.list();
    expect(brunoCategories.map((c) => c.name)).not.toContain("Investimentos");
    expect(brunoCategories.map((c) => c.name)).toContain("Lazer");

    // Bruno can create a Categoria with the same name as Ana's custom Categoria
    const brunoCustom = await app.categories.create({ name: "Investimentos" });
    expect(brunoCustom.id).not.toBe(anaCustom.id);

    // Bruno cannot edit, inspect impact, or delete Ana's Categorias
    await expect(
      app.categories.update(anaCustom.id, { name: "Invadida" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      app.categories.getDeleteImpact(anaSeeded.id),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(app.categories.delete(anaCustom.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    app.auth.logout();
    await app.auth.login({ username: "ana", password: "senha-forte-123" });
    const anaCategories = await app.categories.list();
    expect(anaCategories.map((c) => c.id)).toContain(anaCustom.id);
    expect(anaCategories.map((c) => c.id)).toContain(anaSeeded.id);
  });

  it("reports exact linked Lançamentos count in delete impact and unlinks (SET NULL) without deleting Lançamentos", async () => {
    const { app } = await createAuthenticatedApp();

    const account = await app.bankAccounts.create({
      name: "Conta Principal",
      accountType: "checking",
    });
    const maria = await app.people.create({ name: "Maria" });
    const joao = await app.people.create({ name: "João" });
    const alimentacao = (await app.categories.list()).find(
      (c) => c.name === "Alimentação",
    )!;
    const lazer = (await app.categories.list()).find((c) => c.name === "Lazer")!;

    const e1 = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -5_000,
      occurredOn: "2026-03-10",
      description: "Mercado",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    const e2 = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -3_000,
      occurredOn: "2026-03-12",
      description: "Padaria",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    const e3 = await app.entries.create({
      bankAccountId: account.id,
      amountCents: -2_000,
      occurredOn: "2026-03-14",
      description: "Cinema",
      personId: joao.id,
      categoryId: lazer.id,
    });

    expect(await app.people.getDeleteImpact(maria.id)).toEqual({
      entriesCount: 2,
      goalsCount: 0,
    });
    expect(await app.people.getDeleteImpact(joao.id)).toEqual({
      entriesCount: 1,
      goalsCount: 0,
    });
    expect(await app.categories.getDeleteImpact(alimentacao.id)).toEqual({
      entriesCount: 2,
      goalsCount: 0,
    });

    // Deleting Maria sets personId = null on e1 & e2 while preserving e3 and all entries
    await app.people.delete(maria.id);
    const afterDeletePerson = await app.entries.list();
    expect(afterDeletePerson).toHaveLength(3);
    expect(afterDeletePerson.find((e) => e.id === e1.id)).toMatchObject({
      personId: null,
      categoryId: alimentacao.id,
    });
    expect(afterDeletePerson.find((e) => e.id === e2.id)).toMatchObject({
      personId: null,
      categoryId: alimentacao.id,
    });
    expect(afterDeletePerson.find((e) => e.id === e3.id)).toMatchObject({
      personId: joao.id,
      categoryId: lazer.id,
    });

    // Deleting Alimentação sets categoryId = null on e1 & e2 while preserving all entries
    await app.categories.delete(alimentacao.id);
    const afterDeleteCategory = await app.entries.list();
    expect(afterDeleteCategory).toHaveLength(3);
    expect(afterDeleteCategory.find((e) => e.id === e1.id)).toMatchObject({
      personId: null,
      categoryId: null,
    });
    expect(afterDeleteCategory.find((e) => e.id === e2.id)).toMatchObject({
      personId: null,
      categoryId: null,
    });
    expect(afterDeleteCategory.find((e) => e.id === e3.id)).toMatchObject({
      personId: joao.id,
      categoryId: lazer.id,
    });
  });

  it("reports exact linked Metas count in delete impact and unlinks (SET NULL) without deleting Metas", async () => {
    const { app } = await createAuthenticatedApp();

    const maria = await app.people.create({ name: "Maria" });
    const joao = await app.people.create({ name: "João" });
    const categories = await app.categories.list();
    const alimentacao = categories.find((c) => c.name === "Alimentação")!;
    const lazer = categories.find((c) => c.name === "Lazer")!;

    const g1 = await app.goals.createMonthlyLimit({
      name: "Alimentação Maria",
      targetCents: 60_000,
      categoryId: alimentacao.id,
      personId: maria.id,
    });
    const g2 = await app.goals.createMonthlyLimit({
      name: "Geral Maria",
      targetCents: 100_000,
      personId: maria.id,
    });
    const g3 = await app.goals.createMonthlyLimit({
      name: "Lazer João",
      targetCents: 40_000,
      categoryId: lazer.id,
      personId: joao.id,
    });

    expect(await app.people.getDeleteImpact(maria.id)).toEqual({
      entriesCount: 0,
      goalsCount: 2,
    });
    expect(await app.people.getDeleteImpact(joao.id)).toEqual({
      entriesCount: 0,
      goalsCount: 1,
    });
    expect(await app.categories.getDeleteImpact(alimentacao.id)).toEqual({
      entriesCount: 0,
      goalsCount: 1,
    });

    // Deleting Maria preserves all Metas and sets personId = null on g1 and g2
    await app.people.delete(maria.id);
    const afterDeleteMaria = await app.goals.listMonthlyLimits({
      referenceMonth: "2026-03",
    });
    expect(afterDeleteMaria).toHaveLength(3);
    expect(afterDeleteMaria.find((g) => g.id === g1.id)).toMatchObject({
      personId: null,
      categoryId: alimentacao.id,
    });
    expect(afterDeleteMaria.find((g) => g.id === g2.id)).toMatchObject({
      personId: null,
      categoryId: null,
    });
    expect(afterDeleteMaria.find((g) => g.id === g3.id)).toMatchObject({
      personId: joao.id,
      categoryId: lazer.id,
    });

    // Deleting Alimentação preserves g1 and clears its categoryId
    await app.categories.delete(alimentacao.id);
    const afterDeleteAlimentacao = await app.goals.listMonthlyLimits({
      referenceMonth: "2026-03",
    });
    expect(afterDeleteAlimentacao).toHaveLength(3);
    expect(afterDeleteAlimentacao.find((g) => g.id === g1.id)).toMatchObject({
      personId: null,
      categoryId: null,
    });
  });
});
