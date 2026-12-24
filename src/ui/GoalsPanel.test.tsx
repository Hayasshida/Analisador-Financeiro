// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../test/test-db";
import { loginAndWaitForShell, setupUiTest } from "../test/ui-helpers";

const createTestDb = useTestDatabase();

async function loginAndSeedBase(
  createDb: ReturnType<typeof useTestDatabase>,
) {
  const { app, db, user } = await setupUiTest(createDb);
  await app.auth.register({
    name: "Ana Silva",
    username: "ana",
    password: "senha-forte-123",
  });
  await loginAndWaitForShell(user, "ana", "senha-forte-123");

  const account = await app.bankAccounts.create({
    name: "Conta Principal",
    institution: "Itaú",
    accountType: "checking",
    initialBalanceCents: 100_000,
  });
  const maria = await app.people.create({ name: "Maria" });
  const joao = await app.people.create({ name: "João" });
  const categories = await app.categories.list();
  const alimentacao = categories.find((c) => c.name === "Alimentação")!;
  const lazer = categories.find((c) => c.name === "Lazer")!;

  return { app, db, user, account, maria, joao, alimentacao, lazer };
}

describe("Metas UI", () => {
  it("creates, evaluates (ok / near_limit / exceeded), edits, and deletes Limites de Gasto Mensal across Mês Financeiro filters", async () => {
    const { app, user, account, maria, joao, alimentacao, lazer } =
      await loginAndSeedBase(createTestDb);

    // Expenses in 2026-03:
    // Maria + Alimentação: R$ 450,00
    // João + Alimentação: R$ 200,00
    // Maria + Lazer: R$ 150,00
    // Income (must be ignored): R$ 500,00
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -45_000,
      occurredOn: "2026-03-10",
      description: "Supermercado",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -20_000,
      occurredOn: "2026-03-12",
      description: "Almoço",
      personId: joao.id,
      categoryId: alimentacao.id,
    });
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -15_000,
      occurredOn: "2026-03-15",
      description: "Cinema",
      personId: maria.id,
      categoryId: lazer.id,
    });
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: 50_000,
      occurredOn: "2026-03-16",
      description: "Reembolso",
      personId: maria.id,
      categoryId: alimentacao.id,
    });

    await user.click(screen.getByRole("button", { name: /^metas$/i }));
    expect(
      await screen.findByRole("heading", { name: /^metas$/i }),
    ).toBeInTheDocument();

    const limitsSection = screen.getByRole("region", {
      name: /limites de gasto mensal/i,
    });

    // Switch Mês Financeiro to 2026-03
    const monthInput = within(limitsSection).getByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthInput, { target: { value: "2026-03" } });

    // Wait for options to load
    const categorySelect = within(limitsSection).getByLabelText(
      /categoria \(opcional\)/i,
    );
    await within(categorySelect).findByRole("option", { name: "Alimentação" });

    // Validation: zero limit rejected
    await user.type(
      within(limitsSection).getByLabelText(/nome do limite/i),
      "Inválido",
    );
    await user.type(
      within(limitsSection).getByLabelText(/valor limite \(r\$\)/i),
      "0,00",
    );
    await user.click(
      within(limitsSection).getByRole("button", { name: /criar limite/i }),
    );
    expect(await within(limitsSection).findByRole("alert")).toHaveTextContent(
      /valor limite válido maior que r\$ 0,00/i,
    );

    // 1) Create exceeded limit for Alimentação (R$ 600,00 limit vs R$ 650,00 spent)
    const nameInput = within(limitsSection).getByLabelText(/nome do limite/i);
    const targetInput =
      within(limitsSection).getByLabelText(/valor limite \(r\$\)/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Limite Alimentação");
    await user.clear(targetInput);
    await user.type(targetInput, "600,00");
    await user.selectOptions(categorySelect, alimentacao.id);
    await user.click(
      within(limitsSection).getByRole("button", { name: /criar limite/i }),
    );
    expect(await within(limitsSection).findByRole("status")).toHaveTextContent(
      /limite de gasto mensal criado/i,
    );
    const limitsList = await within(limitsSection).findByRole("list", {
      name: /lista de limites de gasto mensal/i,
    });
    expect(
      await within(limitsList).findByText("Limite Alimentação"),
    ).toBeInTheDocument();

    // 2) Create near_limit for Maria + Alimentação (R$ 500,00 limit vs R$ 450,00 spent = 90%)
    await user.type(nameInput, "Alimentação da Maria");
    await user.type(targetInput, "500,00");
    await user.selectOptions(categorySelect, alimentacao.id);
    await user.selectOptions(
      within(limitsSection).getByLabelText(/pessoa \(opcional\)/i),
      maria.id,
    );
    await user.click(
      within(limitsSection).getByRole("button", { name: /criar limite/i }),
    );
    expect(await within(limitsSection).findByRole("status")).toHaveTextContent(
      /limite de gasto mensal criado/i,
    );

    const mariaFoodCard = (
      await within(limitsList).findByText("Alimentação da Maria")
    ).closest("li")!;
    const foodCard = within(limitsList)
      .getByText("Limite Alimentação")
      .closest("li")!;
    expect(within(foodCard).getByText(/estourado/i)).toBeInTheDocument();
    expect(within(foodCard).getByText("R$ 650,00")).toBeInTheDocument();
    expect(within(foodCard).getByText("-R$ 50,00")).toBeInTheDocument();
    expect(within(foodCard).getByText("108,3%")).toBeInTheDocument();

    expect(
      within(mariaFoodCard).getByText(/próximo do limite/i),
    ).toBeInTheDocument();
    expect(within(mariaFoodCard).getByText("R$ 450,00")).toBeInTheDocument();
    expect(within(mariaFoodCard).getByText("R$ 50,00")).toBeInTheDocument();
    expect(within(mariaFoodCard).getByText("90%")).toBeInTheDocument();

    // Edit "Limite Alimentação" -> increase limit to R$ 1.000,00 (65% -> Dentro do limite)
    await user.click(
      within(foodCard).getByRole("button", { name: /^editar$/i }),
    );
    expect(nameInput).toHaveValue("Limite Alimentação");
    await user.clear(targetInput);
    await user.type(targetInput, "1.000,00");
    await user.click(
      within(limitsSection).getByRole("button", { name: /salvar alterações/i }),
    );
    expect(await within(limitsSection).findByRole("status")).toHaveTextContent(
      /limite de gasto mensal atualizado/i,
    );

    await waitFor(() => {
      const updatedFoodCard = within(limitsList)
        .getByText("Limite Alimentação")
        .closest("li")!;
      expect(
        within(updatedFoodCard).getByText(/dentro do limite/i),
      ).toBeInTheDocument();
      expect(within(updatedFoodCard).getByText("R$ 350,00")).toBeInTheDocument();
      expect(within(updatedFoodCard).getByText("65%")).toBeInTheDocument();
    });

    // Delete "Alimentação da Maria" with confirmation
    const mariaCardForDelete = within(limitsList)
      .getByText("Alimentação da Maria")
      .closest("li")!;
    await user.click(
      within(mariaCardForDelete).getByRole("button", { name: /^excluir$/i }),
    );
    await user.click(
      within(mariaCardForDelete).getByRole("button", {
        name: /confirmar exclusão/i,
      }),
    );
    expect(await within(limitsSection).findByRole("status")).toHaveTextContent(
      /meta excluída/i,
    );
    await waitFor(() => {
      expect(
        within(limitsList).queryByText("Alimentação da Maria"),
      ).not.toBeInTheDocument();
    });
  });

  it("creates, edits, and deletes Objetivos de Economia and registers/deletes Aportes without altering Conta Bancária balance", async () => {
    const { user } = await loginAndSeedBase(createTestDb);

    await user.click(screen.getByRole("button", { name: /^metas$/i }));
    const savingsSection = await screen.findByRole("region", {
      name: /objetivos de economia/i,
    });

    // Create Objetivo de Economia
    await user.type(
      within(savingsSection).getByLabelText(/nome do objetivo/i),
      "Viagem Japão",
    );
    await user.type(
      within(savingsSection).getByLabelText(/valor-alvo \(r\$\)/i),
      "10.000,00",
    );
    fireEvent.change(
      within(savingsSection).getByLabelText(/prazo \(opcional\)/i),
      { target: { value: "2027-06-30" } },
    );
    await user.click(
      within(savingsSection).getByRole("button", { name: /criar objetivo/i }),
    );
    expect(
      await within(savingsSection).findByText(/objetivo de economia criado/i),
    ).toBeInTheDocument();

    const savingsList = await within(savingsSection).findByRole("list", {
      name: /lista de objetivos de economia/i,
    });
    const goalCard = (
      await within(savingsList).findByText("Viagem Japão")
    ).closest("li")!;
    expect(within(goalCard).getByText(/30\/06\/2027/i)).toBeInTheDocument();
    expect(within(goalCard).getByText("R$ 0,00")).toBeInTheDocument();
    expect(within(goalCard).getByText("0%")).toBeInTheDocument();

    // Open Aportes drawer/panel and register two Aportes
    await user.click(
      within(goalCard).getByRole("button", { name: /aportes \(0\)/i }),
    );
    expect(
      within(goalCard).getByText(/não alteram o saldo das suas contas bancárias/i),
    ).toBeInTheDocument();

    await user.type(
      within(goalCard).getByLabelText(/valor do aporte \(r\$\)/i),
      "2.500,00",
    );
    fireEvent.change(within(goalCard).getByLabelText(/data do aporte/i), {
      target: { value: "2026-03-10" },
    });
    await user.type(
      within(goalCard).getByLabelText(/observação \(opcional\)/i),
      "Bônus trimestral",
    );
    await user.click(
      within(goalCard).getByRole("button", { name: /registrar aporte/i }),
    );
    expect(
      await within(goalCard).findByText(/aporte registrado/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      const updatedGoalCard = within(savingsList)
        .getByText("Viagem Japão")
        .closest("li")!;
      expect(within(updatedGoalCard).getByText("25%")).toBeInTheDocument();
      expect(
        within(updatedGoalCard).getByText("R$ 7.500,00"),
      ).toBeInTheDocument();
      const contributionsList = within(updatedGoalCard).getByRole("list", {
        name: /aportes de viagem japão/i,
      });
      expect(
        within(contributionsList).getByText(/10\/03\/2026 · Bônus trimestral/),
      ).toBeInTheDocument();
      expect(
        within(updatedGoalCard).getAllByText("R$ 2.500,00"),
      ).toHaveLength(2);
    });

    // Verify Conta Bancária balance remains untouched at R$ 1.000,00
    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    const accountsList = await screen.findByRole("list", {
      name: /lista de contas bancárias/i,
    });
    const mainCard = within(accountsList)
      .getByText("Conta Principal")
      .closest("li")!;
    expect(within(mainCard).getByText("R$ 1.000,00")).toBeInTheDocument();

    // Return to Metas, edit Objetivo de Economia, delete Aporte, then delete Objetivo
    await user.click(screen.getByRole("button", { name: /^metas$/i }));
    const reloadedSavings = await screen.findByRole("region", {
      name: /objetivos de economia/i,
    });
    const reloadedList = await within(reloadedSavings).findByRole("list", {
      name: /lista de objetivos de economia/i,
    });
    const cardAgain = (
      await within(reloadedList).findByText("Viagem Japão")
    ).closest("li")!;

    // Delete the Aporte
    await user.click(
      within(cardAgain).getByRole("button", { name: /aportes \(1\)/i }),
    );
    const contribItem = (
      await within(cardAgain).findByText(/Bônus trimestral/)
    ).closest("li")!;
    await user.click(
      within(contribItem).getByRole("button", { name: /^excluir$/i }),
    );
    await user.click(
      within(contribItem).getByRole("button", { name: /confirmar exclusão/i }),
    );
    expect(
      await within(cardAgain).findByText(/aporte excluído/i),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(within(cardAgain).getByText("0%")).toBeInTheDocument();
      expect(
        within(cardAgain).getByText(
          /nenhum aporte registrado neste objetivo de economia/i,
        ),
      ).toBeInTheDocument();
    });

    // Edit Objetivo
    await user.click(
      within(cardAgain).getByRole("button", { name: /^editar$/i }),
    );
    const goalNameInput = within(reloadedSavings).getByLabelText(
      /nome do objetivo/i,
    );
    await user.clear(goalNameInput);
    await user.type(goalNameInput, "Viagem Europa");
    await user.click(
      within(reloadedSavings).getByRole("button", {
        name: /salvar alterações/i,
      }),
    );
    expect(
      await within(reloadedSavings).findByText(
        /objetivo de economia atualizado/i,
      ),
    ).toBeInTheDocument();
    expect(
      await within(reloadedList).findByText("Viagem Europa"),
    ).toBeInTheDocument();

    // Delete Objetivo
    const renamedCard = within(reloadedList)
      .getByText("Viagem Europa")
      .closest("li")!;
    await user.click(
      within(renamedCard).getByRole("button", { name: /^excluir$/i }),
    );
    await user.click(
      within(renamedCard).getByRole("button", { name: /confirmar exclusão/i }),
    );
    expect(
      await within(reloadedSavings).findByText(/meta excluída/i),
    ).toBeInTheDocument();
    expect(
      await within(reloadedSavings).findByText(
        /nenhum objetivo de economia cadastrado/i,
      ),
    ).toBeInTheDocument();
  });

  it("isolates Metas and Aportes between two local Usuários in the UI", async () => {
    const { app, user } = await loginAndSeedBase(createTestDb);

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });

    await app.goals.createMonthlyLimit({
      name: "Limite Secreto da Ana",
      targetCents: 100_000,
    });
    const anaSavings = await app.goals.createSavingsGoal({
      name: "Objetivo Secreto da Ana",
      targetCents: 500_000,
    });
    await app.goals.addContribution(anaSavings.id, {
      amountCents: 50_000,
      contributedOn: "2026-03-10",
      note: "Aporte Secreto",
    });

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginAndWaitForShell(user, "bruno", "senha-bruno");

    await user.click(screen.getByRole("button", { name: /^metas$/i }));
    expect(
      await screen.findByText(/nenhum limite de gasto mensal cadastrado/i),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/nenhum objetivo de economia cadastrado/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Limite Secreto da Ana"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Objetivo Secreto da Ana"),
    ).not.toBeInTheDocument();
  });

  it("uses glossary capitalization and correct singular vs plural Aportes copy in Objetivo de Economia delete confirmation", async () => {
    const { app, user } = await loginAndSeedBase(createTestDb);

    const singleGoal = await app.goals.createSavingsGoal({
      name: "Reserva Única",
      targetCents: 200_000,
    });
    await app.goals.addContribution(singleGoal.id, {
      amountCents: 50_000,
      contributedOn: "2026-03-10",
    });

    const multiGoal = await app.goals.createSavingsGoal({
      name: "Viagem em Família",
      targetCents: 500_000,
    });
    await app.goals.addContribution(multiGoal.id, {
      amountCents: 100_000,
      contributedOn: "2026-03-10",
    });
    await app.goals.addContribution(multiGoal.id, {
      amountCents: 150_000,
      contributedOn: "2026-03-12",
    });

    await user.click(screen.getByRole("button", { name: /^metas$/i }));
    const savingsSection = await screen.findByRole("region", {
      name: /objetivos de economia/i,
    });

    expect(
      within(savingsSection).getByText(
        (_, node) =>
          node?.tagName === "P" &&
          node.textContent?.includes("Acompanhe Metas de médio e longo prazo") ===
            true,
      ),
    ).toBeInTheDocument();
    expect(
      within(savingsSection).getByLabelText("Nome do Objetivo de Economia"),
    ).toBeInTheDocument();
    expect(
      within(savingsSection).getByRole("button", {
        name: "Criar Objetivo de Economia",
      }),
    ).toBeInTheDocument();

    const savingsList = await within(savingsSection).findByRole("list", {
      name: /lista de objetivos de economia/i,
    });

    const singleCard = (
      await within(savingsList).findByText("Reserva Única")
    ).closest("li")!;
    await user.click(
      within(singleCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      within(singleCard).getByText(
        /1 Aporte registrado neste Objetivo de Economia também será removido\./,
      ),
    ).toBeInTheDocument();
    await user.click(
      within(singleCard).getByRole("button", { name: /^cancelar$/i }),
    );

    const multiCard = within(savingsList)
      .getByText("Viagem em Família")
      .closest("li")!;
    await user.click(
      within(multiCard).getByRole("button", { name: /^excluir$/i }),
    );
    expect(
      within(multiCard).getByText(
        /Os 2 Aportes registrados neste Objetivo de Economia também serão removidos\./,
      ),
    ).toBeInTheDocument();
  });
});
