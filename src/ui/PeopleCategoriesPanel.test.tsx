// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../test/test-db";
import { loginAndWaitForShell, setupUiTest } from "../test/ui-helpers";

const createTestDb = useTestDatabase();

describe("Pessoas e Categorias UI", () => {
  it("creates, lists, validates, and edits Pessoas with persistence across logout/login", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginAndWaitForShell(user, "ana", "senha-forte-123");

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    expect(
      await screen.findByRole("heading", { name: /^pessoas e categorias$/i }),
    ).toBeInTheDocument();

    const peopleSection = screen.getByRole("region", { name: /^pessoas$/i });
    expect(
      await within(peopleSection).findByText(/nenhuma pessoa cadastrada/i),
    ).toBeInTheDocument();

    // Missing required name shows validation error
    await user.click(
      within(peopleSection).getByRole("button", { name: /cadastrar pessoa/i }),
    );
    expect(await within(peopleSection).findByRole("alert")).toHaveTextContent(
      /informe o nome da pessoa/i,
    );

    // Create two Pessoas
    const personInput = within(peopleSection).getByLabelText(/nome da pessoa/i);
    await user.type(personInput, "Carlos");
    await user.click(
      within(peopleSection).getByRole("button", { name: /cadastrar pessoa/i }),
    );
    expect(await within(peopleSection).findByRole("status")).toHaveTextContent(
      /pessoa cadastrada/i,
    );

    await user.type(personInput, "Ana Clara");
    await user.click(
      within(peopleSection).getByRole("button", { name: /cadastrar pessoa/i }),
    );

    // Duplicate name rejected
    await user.type(personInput, "carlos");
    await user.click(
      within(peopleSection).getByRole("button", { name: /cadastrar pessoa/i }),
    );
    expect(await within(peopleSection).findByRole("alert")).toHaveTextContent(
      /já existe uma pessoa cadastrada com este nome/i,
    );

    const peopleList = within(peopleSection).getByRole("list", {
      name: /lista de pessoas/i,
    });
    expect(within(peopleList).getAllByRole("listitem")).toHaveLength(2);
    expect(within(peopleList).getByText("Ana Clara")).toBeInTheDocument();
    expect(within(peopleList).getByText("Carlos")).toBeInTheDocument();

    // Edit "Carlos" -> "Carlos Eduardo"
    const carlosItem = within(peopleList).getByText("Carlos").closest("li")!;
    await user.click(
      within(carlosItem).getByRole("button", { name: /^editar$/i }),
    );
    expect(personInput).toHaveValue("Carlos");

    await user.clear(personInput);
    await user.type(personInput, "Carlos Eduardo");
    await user.click(
      within(peopleSection).getByRole("button", { name: /salvar alterações/i }),
    );
    expect(await within(peopleSection).findByRole("status")).toHaveTextContent(
      /pessoa atualizada/i,
    );

    expect(
      await within(peopleList).findByText("Carlos Eduardo"),
    ).toBeInTheDocument();
    expect(within(peopleList).queryByText("Carlos")).not.toBeInTheDocument();

    // Persists across logout/login
    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginAndWaitForShell(user, "ana", "senha-forte-123");
    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    const reloadedPeople = screen.getByRole("region", { name: /^pessoas$/i });
    expect(
      await within(reloadedPeople).findByText("Carlos Eduardo"),
    ).toBeInTheDocument();
    expect(within(reloadedPeople).getByText("Ana Clara")).toBeInTheDocument();
  });

  it("displays seeded Categorias, creates and edits Categorias with validation, and persists updates across navigation", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginAndWaitForShell(user, "ana", "senha-forte-123");

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    const categoriesSection = await screen.findByRole("region", {
      name: /^categorias$/i,
    });
    const categoriesList = await within(categoriesSection).findByRole("list", {
      name: /lista de categorias/i,
    });

    // Seeded Categorias are visible
    expect(within(categoriesList).getByText("Alimentação")).toBeInTheDocument();
    expect(within(categoriesList).getByText("Lazer")).toBeInTheDocument();
    expect(within(categoriesList).getByText("Salário")).toBeInTheDocument();

    // Blank name rejected
    await user.click(
      within(categoriesSection).getByRole("button", {
        name: /cadastrar categoria/i,
      }),
    );
    expect(
      await within(categoriesSection).findByRole("alert"),
    ).toHaveTextContent(/informe o nome da categoria/i);

    // Duplicate of seeded Categoria rejected
    const categoryInput =
      within(categoriesSection).getByLabelText(/nome da categoria/i);
    await user.type(categoryInput, "alimentação");
    await user.click(
      within(categoriesSection).getByRole("button", {
        name: /cadastrar categoria/i,
      }),
    );
    expect(
      await within(categoriesSection).findByRole("alert"),
    ).toHaveTextContent(/já existe uma categoria cadastrada com este nome/i);

    // Create custom Categoria
    await user.clear(categoryInput);
    await user.type(categoryInput, "Pets");
    await user.click(
      within(categoriesSection).getByRole("button", {
        name: /cadastrar categoria/i,
      }),
    );
    expect(
      await within(categoriesSection).findByRole("status"),
    ).toHaveTextContent(/categoria cadastrada/i);
    expect(await within(categoriesList).findByText("Pets")).toBeInTheDocument();

    // Edit seeded "Lazer" -> "Entretenimento"
    const lazerItem = within(categoriesList).getByText("Lazer").closest("li")!;
    await user.click(
      within(lazerItem).getByRole("button", { name: /^editar$/i }),
    );
    expect(categoryInput).toHaveValue("Lazer");

    await user.clear(categoryInput);
    await user.type(categoryInput, "Entretenimento");
    await user.click(
      within(categoriesSection).getByRole("button", {
        name: /salvar alterações/i,
      }),
    );
    expect(
      await within(categoriesSection).findByRole("status"),
    ).toHaveTextContent(/categoria atualizada/i);
    expect(
      await within(categoriesList).findByText("Entretenimento"),
    ).toBeInTheDocument();
    expect(within(categoriesList).queryByText("Lazer")).not.toBeInTheDocument();

    // Navigating away to Dashboard and returning preserves updated Categorias
    await user.click(screen.getByRole("button", { name: /^dashboard$/i }));
    await screen.findByLabelText(/navegar mês financeiro do dashboard/i);
    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );
    const reloadedCategoriesSection = await screen.findByRole("region", {
      name: /^categorias$/i,
    });
    expect(
      await within(reloadedCategoriesSection).findByText("Pets"),
    ).toBeInTheDocument();
    expect(
      within(reloadedCategoriesSection).getByText("Entretenimento"),
    ).toBeInTheDocument();
    expect(
      within(reloadedCategoriesSection).queryByText("Lazer"),
    ).not.toBeInTheDocument();
  });

  it("shows impact confirmation before deleting a Pessoa or Categoria and supports cancelling or confirming", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginAndWaitForShell(user, "ana", "senha-forte-123");
    await app.people.create({ name: "João" });
    await app.categories.create({ name: "Viagem" });

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    // Pessoa: request delete -> inspect impact -> cancel -> request again -> confirm
    const peopleSection = await screen.findByRole("region", {
      name: /^pessoas$/i,
    });
    const peopleList = await within(peopleSection).findByRole("list", {
      name: /lista de pessoas/i,
    });
    const joaoCard = within(peopleList).getByText("João").closest("li")!;

    await user.click(
      within(joaoCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(joaoCard).findByText(/0 lançamentos e 0 metas/i),
    ).toBeInTheDocument();

    await user.click(
      within(joaoCard).getByRole("button", { name: /^cancelar$/i }),
    );
    expect(
      within(joaoCard).queryByRole("button", { name: /confirmar exclusão/i }),
    ).not.toBeInTheDocument();
    expect(within(peopleList).getByText("João")).toBeInTheDocument();

    await user.click(
      within(joaoCard).getByRole("button", { name: /^excluir$/i }),
    );
    await user.click(
      await within(joaoCard).findByRole("button", {
        name: /confirmar exclusão/i,
      }),
    );

    expect(await within(peopleSection).findByRole("status")).toHaveTextContent(
      /pessoa excluída/i,
    );
    expect(
      await within(peopleSection).findByText(/nenhuma pessoa cadastrada/i),
    ).toBeInTheDocument();

    // Categoria: request delete -> inspect impact -> confirm
    const categoriesSection = screen.getByRole("region", {
      name: /^categorias$/i,
    });
    const categoriesList = within(categoriesSection).getByRole("list", {
      name: /lista de categorias/i,
    });
    const viagemCard = within(categoriesList)
      .getByText("Viagem")
      .closest("li")!;

    await user.click(
      within(viagemCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(viagemCard).findByText(/0 lançamentos e 0 metas/i),
    ).toBeInTheDocument();
    await user.click(
      within(viagemCard).getByRole("button", { name: /confirmar exclusão/i }),
    );

    expect(
      await within(categoriesSection).findByRole("status"),
    ).toHaveTextContent(/categoria excluída/i);
    await waitFor(() => {
      expect(
        within(categoriesList).queryByText("Viagem"),
      ).not.toBeInTheDocument();
    });
  });

  it("isolates Pessoas and Categorias between two local Usuários in the UI", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Costa",
      username: "ana",
      password: "senha-ana",
    });
    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });

    await loginAndWaitForShell(user, "ana", "senha-ana");
    await app.people.create({ name: "Pessoa Secreta da Ana" });
    await app.categories.create({ name: "Categoria Secreta da Ana" });
    const anaLazer = (await app.categories.list()).find(
      (c) => c.name === "Lazer",
    )!;
    await app.categories.delete(anaLazer.id);

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );
    expect(
      await screen.findByText("Pessoa Secreta da Ana"),
    ).toBeInTheDocument();
    expect(screen.getByText("Categoria Secreta da Ana")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginAndWaitForShell(user, "bruno", "senha-bruno");

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    const peopleSection = await screen.findByRole("region", {
      name: /^pessoas$/i,
    });
    expect(
      await within(peopleSection).findByText(/nenhuma pessoa cadastrada/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Pessoa Secreta da Ana"),
    ).not.toBeInTheDocument();

    const categoriesSection = screen.getByRole("region", {
      name: /^categorias$/i,
    });
    expect(await within(categoriesSection).findByText("Lazer")).toBeInTheDocument();
    expect(
      within(categoriesSection).queryByText("Categoria Secreta da Ana"),
    ).not.toBeInTheDocument();
  });

  it("shows exact linked Lançamentos count before deleting a Pessoa or Categoria and preserves unlinked Lançamentos after confirmation", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginAndWaitForShell(user, "ana", "senha-forte-123");
    const account = await app.bankAccounts.create({
      name: "Conta Principal",
      accountType: "checking",
    });
    const maria = await app.people.create({ name: "Maria" });
    const viagem = await app.categories.create({ name: "Viagem" });

    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -40_000,
      occurredOn: "2026-03-10",
      description: "Passagem aérea",
      personId: maria.id,
      categoryId: viagem.id,
    });
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -15_000,
      occurredOn: "2026-03-12",
      description: "Hotel",
      personId: maria.id,
      categoryId: viagem.id,
    });

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    const peopleSection = await screen.findByRole("region", {
      name: /^pessoas$/i,
    });
    const mariaCard = (
      await within(peopleSection).findByText("Maria")
    ).closest("li")!;
    await user.click(
      within(mariaCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(mariaCard).findByText(/2 lançamentos e 0 metas/i),
    ).toBeInTheDocument();
    await user.click(
      within(mariaCard).getByRole("button", { name: /confirmar exclusão/i }),
    );
    await within(peopleSection).findByRole("status");

    const categoriesSection = screen.getByRole("region", {
      name: /^categorias$/i,
    });
    const viagemCard = within(categoriesSection)
      .getByText("Viagem")
      .closest("li")!;
    await user.click(
      within(viagemCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(viagemCard).findByText(/2 lançamentos e 0 metas/i),
    ).toBeInTheDocument();
    await user.click(
      within(viagemCard).getByRole("button", { name: /confirmar exclusão/i }),
    );
    await within(categoriesSection).findByRole("status");

    // Both Lançamentos remain preserved with null personId and categoryId
    const preserved = await app.entries.list();
    expect(preserved).toHaveLength(2);
    expect(preserved.every((e) => e.personId === null && e.categoryId === null)).toBe(true);
  });

  it("shows exact linked Metas count before deleting a Pessoa or Categoria and unlinks them safely", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginAndWaitForShell(user, "ana", "senha-forte-123");

    const maria = await app.people.create({ name: "Maria" });
    const viagem = await app.categories.create({ name: "Viagem" });

    await app.goals.createMonthlyLimit({
      name: "Limite Viagem Maria",
      targetCents: 100_000,
      personId: maria.id,
      categoryId: viagem.id,
    });
    await app.goals.createMonthlyLimit({
      name: "Limite Geral Maria",
      targetCents: 150_000,
      personId: maria.id,
    });

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    const peopleSection = await screen.findByRole("region", {
      name: /^pessoas$/i,
    });
    const mariaCard = (
      await within(peopleSection).findByText("Maria")
    ).closest("li")!;
    await user.click(
      within(mariaCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(mariaCard).findByText(/0 lançamentos e 2 metas/i),
    ).toBeInTheDocument();
    await user.click(
      within(mariaCard).getByRole("button", { name: /confirmar exclusão/i }),
    );
    await within(peopleSection).findByRole("status");

    const categoriesSection = screen.getByRole("region", {
      name: /^categorias$/i,
    });
    const viagemCard = within(categoriesSection)
      .getByText("Viagem")
      .closest("li")!;
    await user.click(
      within(viagemCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(viagemCard).findByText(/0 lançamentos e 1 meta/i),
    ).toBeInTheDocument();
    await user.click(
      within(viagemCard).getByRole("button", { name: /confirmar exclusão/i }),
    );
    await within(categoriesSection).findByRole("status");

    // Both Metas remain preserved with unlinked personId/categoryId
    const preservedGoals = await app.goals.listMonthlyLimits({
      referenceMonth: "2026-03",
    });
    expect(preservedGoals).toHaveLength(2);
    expect(
      preservedGoals.every((g) => g.personId === null && g.categoryId === null),
    ).toBe(true);
  });

  it("clears the previous delete impact confirmation when requesting delete for another item, even if the next impact lookup fails", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginAndWaitForShell(user, "ana", "senha-forte-123");
    await app.people.create({ name: "Maria" });
    await app.people.create({ name: "João" });
    const pedro = await app.people.create({ name: "Pedro" });

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    const peopleSection = await screen.findByRole("region", {
      name: /^pessoas$/i,
    });
    const peopleList = await within(peopleSection).findByRole("list", {
      name: /lista de pessoas/i,
    });

    const mariaCard = within(peopleList).getByText("Maria").closest("li")!;
    const joaoCard = within(peopleList).getByText("João").closest("li")!;
    const pedroCard = within(peopleList).getByText("Pedro").closest("li")!;

    // Open delete impact confirmation for item A (Maria)
    await user.click(
      within(mariaCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(mariaCard).findByRole("button", {
        name: /confirmar exclusão/i,
      }),
    ).toBeInTheDocument();

    // Request delete for item B (João) -> item A confirmation is cleared and item B opens
    await user.click(
      within(joaoCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(joaoCard).findByRole("button", {
        name: /confirmar exclusão/i,
      }),
    ).toBeInTheDocument();
    expect(
      within(mariaCard).queryByRole("button", { name: /confirmar exclusão/i }),
    ).not.toBeInTheDocument();

    // Remove item C (Pedro) in storage so getDeleteImpact(pedro.id) fails with NOT_FOUND
    await app.people.delete(pedro.id);

    // Request delete for item C (Pedro) -> item B confirmation disappears and is not left stale
    await user.click(
      within(pedroCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(await within(peopleSection).findByRole("alert")).toHaveTextContent(
      /pessoa não encontrada/i,
    );
    expect(
      within(joaoCard).queryByRole("button", { name: /confirmar exclusão/i }),
    ).not.toBeInTheDocument();
    expect(
      within(pedroCard).queryByRole("button", { name: /confirmar exclusão/i }),
    ).not.toBeInTheDocument();
  });

  it("clears delete impact confirmation in finally when deleting a Pessoa or Categoria fails", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginAndWaitForShell(user, "ana", "senha-forte-123");
    const maria = await app.people.create({ name: "Maria" });
    const viagem = await app.categories.create({ name: "Viagem" });

    await user.click(
      screen.getByRole("button", { name: /^pessoas e categorias$/i }),
    );

    // 1) Pessoa delete failure closes stale impact confirmation
    const peopleSection = await screen.findByRole("region", {
      name: /^pessoas$/i,
    });
    const mariaCard = (
      await within(peopleSection).findByText("Maria")
    ).closest("li")!;

    await user.click(
      within(mariaCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(mariaCard).findByText(/0 lançamentos e 0 metas/i),
    ).toBeInTheDocument();

    await app.people.delete(maria.id);

    await user.click(
      within(mariaCard).getByRole("button", { name: /confirmar exclusão/i }),
    );
    expect(await within(peopleSection).findByRole("alert")).toHaveTextContent(
      /pessoa não encontrada/i,
    );
    expect(
      within(mariaCard).queryByRole("button", { name: /confirmar exclusão/i }),
    ).not.toBeInTheDocument();
    expect(
      within(mariaCard).queryByText(/0 lançamentos e 0 metas/i),
    ).not.toBeInTheDocument();

    // 2) Categoria delete failure closes stale impact confirmation
    const categoriesSection = screen.getByRole("region", {
      name: /^categorias$/i,
    });
    const viagemCard = (
      await within(categoriesSection).findByText("Viagem")
    ).closest("li")!;

    await user.click(
      within(viagemCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      await within(viagemCard).findByText(/0 lançamentos e 0 metas/i),
    ).toBeInTheDocument();

    await app.categories.delete(viagem.id);

    await user.click(
      within(viagemCard).getByRole("button", { name: /confirmar exclusão/i }),
    );
    expect(
      await within(categoriesSection).findByRole("alert"),
    ).toHaveTextContent(/categoria não encontrada/i);
    expect(
      within(viagemCard).queryByRole("button", { name: /confirmar exclusão/i }),
    ).not.toBeInTheDocument();
    expect(
      within(viagemCard).queryByText(/0 lançamentos e 0 metas/i),
    ).not.toBeInTheDocument();
  });
});
