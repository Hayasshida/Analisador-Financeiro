// @vitest-environment jsdom
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../test/test-db";
import { loginAndWaitForShell, setupUiTest } from "../test/ui-helpers";

const createTestDb = useTestDatabase();

async function loginAndSeedDashboardData(
  createDb: ReturnType<typeof useTestDatabase>,
) {
  const { app, db, user } = await setupUiTest(createDb);
  await app.auth.register({
    name: "Ana Silva",
    username: "ana",
    password: "senha-forte-123",
  });
  await app.auth.login({ username: "ana", password: "senha-forte-123" });
  await app.user.updateProfile({
    name: "Ana Silva",
    expectedMonthlyIncomeCents: 500_000, // R$ 5.000,00
    financialMonthStartDay: 10, // 2026-03 => 2026-03-10..2026-04-09
  });

  const checking = await app.bankAccounts.create({
    name: "Conta Principal",
    institution: "Itaú",
    accountType: "checking",
    initialBalanceCents: 100_000,
  });
  const card = await app.bankAccounts.create({
    name: "Cartão Nubank",
    institution: "Nubank",
    accountType: "credit_card",
    initialBalanceCents: 0,
  });
  const maria = await app.people.create({ name: "Maria" });
  const joao = await app.people.create({ name: "João" });
  const categories = await app.categories.list();
  const alimentacao = categories.find((c) => c.name === "Alimentação")!;
  const lazer = categories.find((c) => c.name === "Lazer")!;
  const salario = categories.find((c) => c.name === "Salário")!;

  // Previous Mês Financeiro (2026-02: 2026-02-10..2026-03-09)
  await app.entries.create({
    bankAccountId: checking.id,
    amountCents: 300_000,
    occurredOn: "2026-02-15",
    description: "Salário Fevereiro",
    personId: maria.id,
    categoryId: salario.id,
  });
  await app.entries.create({
    bankAccountId: card.id,
    amountCents: -50_000,
    occurredOn: "2026-03-09",
    description: "Mercado dia 9 (mês anterior)",
    personId: joao.id,
    categoryId: alimentacao.id,
  });

  // Target Mês Financeiro (2026-03: 2026-03-10..2026-04-09)
  // Income: R$ 4.000,00 (checking, Maria, Salário)
  await app.entries.create({
    bankAccountId: checking.id,
    amountCents: 400_000,
    occurredOn: "2026-03-10",
    description: "Salário Março",
    personId: maria.id,
    categoryId: salario.id,
  });
  // Expense 1: R$ 600,00 (checking, Maria, Alimentação)
  await app.entries.create({
    bankAccountId: checking.id,
    amountCents: -60_000,
    occurredOn: "2026-03-15",
    description: "Supermercado",
    personId: maria.id,
    categoryId: alimentacao.id,
  });
  // Expense 2: R$ 250,00 (card, João, Lazer)
  await app.entries.create({
    bankAccountId: card.id,
    amountCents: -25_000,
    occurredOn: "2026-03-22",
    description: "Show",
    personId: joao.id,
    categoryId: lazer.id,
  });
  // Expense 3: R$ 150,00 (card, unassigned person, uncategorized -> pending!)
  await app.entries.create({
    bankAccountId: card.id,
    amountCents: -15_000,
    occurredOn: "2026-04-09",
    description: "Compra sem classificação",
    personId: null,
    categoryId: null,
  });

  // Active Metas
  await app.goals.createMonthlyLimit({
    name: "Limite Alimentação",
    targetCents: 50_000, // 60k spent in 2026-03 -> 120% Estourado
    categoryId: alimentacao.id,
  });
  const savings = await app.goals.createSavingsGoal({
    name: "Reserva de Emergência",
    targetCents: 1_000_000,
    deadlineOn: "2027-06-30",
  });
  await app.goals.addContribution(savings.id, {
    amountCents: 250_000,
    contributedOn: "2026-03-12",
    note: "Aporte março",
  });

  app.auth.logout();
  await loginAndWaitForShell(user, "ana", "senha-forte-123");

  return { app, db, user, checking, card, maria, joao, alimentacao, lazer };
}

describe("Dashboard UI", () => {
  it("renders KPIs, Category/Person breakdowns, 6-month evolution, and Metas summary, and updates dynamically across global filters", async () => {
    const { user, card, maria } =
      await loginAndSeedDashboardData(createTestDb);

    // Select Mês Financeiro 2026-03 (custom startDay 10 -> 10/03/2026 até 09/04/2026)
    const monthInput = screen.getByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthInput, { target: { value: "2026-03" } });

    expect(
      await screen.findByText(/10\/03\/2026 até 09\/04\/2026/i),
    ).toBeInTheDocument();

    // Wait for KPIs to reflect 2026-03:
    // Total balance = checking (100k + 300k + 400k - 60k = 740k) + card (-50k - 25k - 15k = -90k) = 650k (R$ 6.500,00)
    // Income = R$ 4.000,00, Expenses = R$ 1.000,00, Net = R$ 3.000,00, Commitment = 100k / 500k = 20%
    const kpiSection = await screen.findByLabelText(
      /indicadores financeiros do mês financeiro/i,
    );
    expect(
      await within(kpiSection).findByText("Entradas em 2026-03"),
    ).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 6.500,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 4.000,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 1.000,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 3.000,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("20%")).toBeInTheDocument();
    expect(within(kpiSection).getByText(/de R\$ 5\.000,00/i)).toBeInTheDocument();

    // Category breakdown includes Alimentação (60%), Lazer (25%), Sem Categoria (15%)
    const categoryList = screen.getByRole("list", {
      name: /gastos por categoria/i,
    });
    expect(within(categoryList).getByText("Alimentação")).toBeInTheDocument();
    expect(within(categoryList).getByText("R$ 600,00")).toBeInTheDocument();
    expect(within(categoryList).getByText("60%")).toBeInTheDocument();
    expect(within(categoryList).getByText("Lazer")).toBeInTheDocument();
    expect(within(categoryList).getByText("R$ 250,00")).toBeInTheDocument();
    expect(within(categoryList).getByText("Sem Categoria")).toBeInTheDocument();
    expect(within(categoryList).getByText("R$ 150,00")).toBeInTheDocument();
    expect(within(categoryList).getByText("15%")).toBeInTheDocument();

    // Person breakdown includes Maria (60%), João (25%), Não atribuído (15%)
    const personList = screen.getByRole("list", { name: /gastos por pessoa/i });
    expect(within(personList).getByText("Maria")).toBeInTheDocument();
    expect(within(personList).getByText("João")).toBeInTheDocument();
    expect(within(personList).getByText("Não atribuído")).toBeInTheDocument();

    // 6-month evolution renders 6 months ending in mar/26 (out/25..mar/26)
    const evolutionList = screen.getByRole("list", {
      name: /série dos últimos 6 meses financeiros/i,
    });
    expect(within(evolutionList).getAllByRole("listitem")).toHaveLength(6);
    expect(within(evolutionList).getByText("out/25")).toBeInTheDocument();
    expect(within(evolutionList).getByText("fev/26")).toBeInTheDocument();
    expect(within(evolutionList).getByText("mar/26")).toBeInTheDocument();

    // Active Metas summary shows Limite de Gasto Mensal and Objetivo de Economia
    const limitsSummary = screen.getByRole("list", {
      name: /resumo de limites de gasto mensal/i,
    });
    expect(within(limitsSummary).getByText("Limite Alimentação")).toBeInTheDocument();
    expect(within(limitsSummary).getByText(/estourado/i)).toBeInTheDocument();
    expect(within(limitsSummary).getByText("120%")).toBeInTheDocument();

    const savingsSummary = screen.getByRole("list", {
      name: /resumo de objetivos de economia/i,
    });
    expect(
      within(savingsSummary).getByText("Reserva de Emergência"),
    ).toBeInTheDocument();
    expect(within(savingsSummary).getByText("25%")).toBeInTheDocument();

    // Filter by Conta Bancária = Cartão Nubank -> balance -R$ 900,00, expenses R$ 400,00, income R$ 0,00, commitment 8%
    const accountSelect = screen.getByLabelText(/filtrar por conta bancária/i);
    await within(accountSelect).findByRole("option", { name: /cartão nubank/i });
    await user.selectOptions(accountSelect, card.id);

    expect(await within(kpiSection).findByText("-R$ 900,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 400,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("-R$ 400,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("8%")).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: /gastos por categoria/i })).queryByText(
        "Alimentação",
      ),
    ).not.toBeInTheDocument();

    // Clear filters, then filter by Pessoa = Maria -> income R$ 4.000,00, expenses R$ 600,00
    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    expect(await within(kpiSection).findByText("R$ 6.500,00")).toBeInTheDocument();

    const personSelect = screen.getByLabelText(/filtrar por pessoa/i);
    await user.selectOptions(personSelect, maria.id);
    expect(await within(kpiSection).findByText("R$ 600,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 3.400,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("12%")).toBeInTheDocument();

    // Filter by Pessoa = "Não atribuído" -> only unassigned entry (R$ 150,00, 3%)
    await user.selectOptions(personSelect, "__unassigned__");
    expect(await within(kpiSection).findByText("R$ 150,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("3%")).toBeInTheDocument();
    const unassignedPersonList = screen.getByRole("list", {
      name: /gastos por pessoa/i,
    });
    expect(
      within(unassignedPersonList).getByText("Não atribuído"),
    ).toBeInTheDocument();
    expect(
      within(unassignedPersonList).queryByText("Maria"),
    ).not.toBeInTheDocument();

    // Clear and navigate to previous Mês Financeiro (2026-02) via "Mês anterior", then back via "Próximo mês" and again to 2026-02
    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    await user.click(screen.getByRole("button", { name: /mês anterior/i }));
    expect(
      await screen.findByText(/10\/02\/2026 até 09\/03\/2026/i),
    ).toBeInTheDocument();
    expect(
      await within(kpiSection).findByText("Entradas em 2026-02"),
    ).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 3.000,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 500,00")).toBeInTheDocument();
    expect(within(kpiSection).getByText("R$ 2.500,00")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /próximo mês/i }));
    expect(
      await within(kpiSection).findByText("Entradas em 2026-03"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /mês anterior/i }));
    expect(
      await within(kpiSection).findByText("Entradas em 2026-02"),
    ).toBeInTheDocument();

    // Quick link to Metas opens Metas on the same Mês Financeiro (2026-02)
    await user.click(screen.getByRole("button", { name: /gerenciar metas/i }));
    expect(
      await screen.findByRole("heading", { name: /^metas$/i }),
    ).toBeInTheDocument();
    const limitsRegion = screen.getByRole("region", {
      name: /limites de gasto mensal/i,
    });
    expect(
      within(limitsRegion).getByLabelText(/^mês financeiro$/i),
    ).toHaveValue("2026-02");
  });

  it("navigates directly from the pending classification indicator to Lançamentos pre-filtered by pending status", async () => {
    const { app, user, card } = await loginAndSeedDashboardData(createTestDb);

    // Add a second pending entry in 2026-03 (on checking) and one in 2026-01
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -8_000,
      occurredOn: "2026-01-15",
      description: "Pendente antigo janeiro",
      personId: null,
      categoryId: null,
    });

    const monthInput = screen.getByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthInput, { target: { value: "2026-03" } });

    const pendingCallout = await screen.findByLabelText(
      /lançamentos pendentes de classificação/i,
    );
    expect(
      await within(pendingCallout).findByText(
        /1 lançamento pendente de classificação/i,
      ),
    ).toBeInTheDocument();
    expect(
      within(pendingCallout).getByText(/2 pendentes no total/i),
    ).toBeInTheDocument();

    // Clicking the shortcut navigates to Lançamentos filtered by 2026-03 + pending
    await user.click(
      within(pendingCallout).getByRole("button", {
        name: /classificar pendentes \(1\)/i,
      }),
    );

    expect(
      await screen.findByRole("heading", { name: /^lançamentos$/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^mês financeiro$/i)).toHaveValue("2026-03");
    expect(screen.getByLabelText(/^classificação$/i)).toHaveValue("pending");

    const entriesList = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    expect(
      await within(entriesList).findByText("Compra sem classificação"),
    ).toBeInTheDocument();
    expect(
      within(entriesList).queryByText("Supermercado"),
    ).not.toBeInTheDocument();

    // Return to Dashboard, switch to a month with 0 pending (2026-02), and open all pending across periods
    await user.click(screen.getByRole("button", { name: /^dashboard$/i }));
    const dashMonth = await screen.findByLabelText(/^mês financeiro$/i);
    fireEvent.change(dashMonth, { target: { value: "2026-02" } });

    const updatedCallout = await screen.findByLabelText(
      /lançamentos pendentes de classificação/i,
    );
    expect(
      await within(updatedCallout).findByText(/ver todos os pendentes \(2\)/i),
    ).toBeInTheDocument();

    await user.click(
      within(updatedCallout).getByRole("button", {
        name: /ver todos os pendentes \(2\)/i,
      }),
    );

    expect(
      await screen.findByRole("heading", { name: /^lançamentos$/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/^classificação$/i)).toHaveValue("pending");
    expect(
      screen.getByText(/para voltar ao mês atual/i),
    ).toBeInTheDocument();
    const allPendingList = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    expect(
      await within(allPendingList).findByText("Compra sem classificação"),
    ).toBeInTheDocument();
    expect(
      within(allPendingList).getByText("Pendente antigo janeiro"),
    ).toBeInTheDocument();

    // Clicking "Limpar filtros" restores the current Mês Financeiro and re-enables month navigation
    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    expect(screen.getByLabelText(/^mês financeiro$/i)).not.toHaveValue("");
    expect(
      screen.getByRole("button", { name: /mês anterior/i }),
    ).toBeEnabled();
  });

  it("shows clear empty income state with shortcut to Área do Usuário and isolates Dashboard data between Usuários", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-ana",
    });
    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });

    await loginAndWaitForShell(user, "ana", "senha-ana");

    // Create an expense without configuring expected monthly income
    const account = await app.bankAccounts.create({
      name: "Conta Ana",
      accountType: "checking",
      initialBalanceCents: 200_000,
    });
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -50_000,
      occurredOn: "2026-03-15",
      description: "Despesa Secreta Ana",
    });

    fireEvent.change(screen.getByLabelText(/^mês financeiro$/i), {
      target: { value: "2026-03" },
    });

    const kpiSection = await screen.findByLabelText(
      /indicadores financeiros do mês financeiro/i,
    );
    expect(
      await within(kpiSection).findByText("Entradas em 2026-03"),
    ).toBeInTheDocument();
    expect(within(kpiSection).getByText(/renda não informada/i)).toBeInTheDocument();

    // Follow shortcut to Área do Usuário, configure income R$ 2.000,00, return to Dashboard -> 25% committed
    await user.click(
      within(kpiSection).getByRole("button", {
        name: /informar na área do usuário/i,
      }),
    );
    const incomeInput = await screen.findByLabelText(/renda mensal esperada/i);
    await user.type(incomeInput, "2.000,00");
    await user.click(
      screen.getByRole("button", { name: /salvar alterações/i }),
    );
    await screen.findByText(/dados do usuário atualizados com sucesso/i);

    await user.click(screen.getByRole("button", { name: /^dashboard$/i }));
    fireEvent.change(await screen.findByLabelText(/^mês financeiro$/i), {
      target: { value: "2026-03" },
    });
    const reloadedKpis = await screen.findByLabelText(
      /indicadores financeiros do mês financeiro/i,
    );
    expect(
      await within(reloadedKpis).findByText("Entradas em 2026-03"),
    ).toBeInTheDocument();
    expect(await within(reloadedKpis).findByText("25%")).toBeInTheDocument();

    // Logout and login as Bruno -> zeroed Dashboard, no data from Ana
    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginAndWaitForShell(user, "bruno", "senha-bruno");

    fireEvent.change(screen.getByLabelText(/^mês financeiro$/i), {
      target: { value: "2026-03" },
    });
    const brunoKpis = await screen.findByLabelText(
      /indicadores financeiros do mês financeiro/i,
    );
    expect(
      await within(brunoKpis).findByText("Entradas em 2026-03"),
    ).toBeInTheDocument();
    expect(
      within(brunoKpis).getByText(/renda não informada/i),
    ).toBeInTheDocument();
    expect(within(brunoKpis).getAllByText("R$ 0,00")).toHaveLength(4);
    expect(
      screen.getByText(/0 lançamentos pendentes de classificação/i),
    ).toBeInTheDocument();
  });
});
