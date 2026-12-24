// @vitest-environment jsdom
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createMemoryFilePicker } from "../packages/file-picker/memory";
import { createApp } from "../packages/finance-app";
import { useTestDatabase } from "../test/test-db";
import { loginAndWaitForShell, setupUiTest } from "../test/ui-helpers";
import { AppRoot } from "./AppRoot";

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
  const salario = categories.find((c) => c.name === "Salário")!;

  return { app, db, user, account, card, maria, joao, alimentacao, salario };
}

describe("Lançamentos UI", () => {
  it("creates manual income and expense Lançamentos, updates Conta Bancária balance, edits, and physically deletes with confirmation", async () => {
    const { user, account, maria, alimentacao } =
      await loginAndSeedBase(createTestDb);

    await user.click(screen.getByRole("button", { name: /^lançamentos$/i }));
    expect(
      await screen.findByRole("heading", { name: /^lançamentos$/i }),
    ).toBeInTheDocument();

    // Wait for Conta Bancária options to load
    const accountSelect = screen.getByLabelText(/^conta bancária$/i);
    await within(accountSelect).findByRole("option", {
      name: /conta principal/i,
    });

    // Invalid amount validation
    await user.type(screen.getByLabelText(/^valor \(r\$\)$/i), "0,00");
    await user.type(screen.getByLabelText(/^descrição$/i), "Teste zero");
    await user.click(
      screen.getByRole("button", { name: /registrar lançamento/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /valor válido maior que r\$ 0,00/i,
    );

    // Create expense of R$ 150,50
    await user.selectOptions(screen.getByLabelText(/^tipo$/i), "expense");
    const amountInput = screen.getByLabelText(/^valor \(r\$\)$/i);
    await user.clear(amountInput);
    await user.type(amountInput, "150,50");
    fireEvent.change(screen.getByLabelText(/^data$/i), {
      target: { value: "2026-03-15" },
    });
    const descriptionInput = screen.getByLabelText(/^descrição$/i);
    await user.clear(descriptionInput);
    await user.type(descriptionInput, "Supermercado Central");
    await user.selectOptions(accountSelect, account.id);
    await user.selectOptions(
      screen.getByLabelText(/^pessoa \(opcional\)$/i),
      maria.id,
    );
    await user.selectOptions(
      screen.getByLabelText(/^categoria \(opcional\)$/i),
      alimentacao.id,
    );

    await user.click(
      screen.getByRole("button", { name: /registrar lançamento/i }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /lançamento registrado/i,
    );
    const list = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    expect(
      await within(list).findByText("Supermercado Central"),
    ).toBeInTheDocument();

    // Create income of R$ 500,00
    await user.selectOptions(screen.getByLabelText(/^tipo$/i), "income");
    await user.type(screen.getByLabelText(/^valor \(r\$\)$/i), "500,00");
    fireEvent.change(screen.getByLabelText(/^data$/i), {
      target: { value: "2026-03-16" },
    });
    await user.type(screen.getByLabelText(/^descrição$/i), "Freela Design");
    await user.selectOptions(accountSelect, account.id);
    await user.click(
      screen.getByRole("button", { name: /registrar lançamento/i }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /lançamento registrado/i,
    );

    expect(await within(list).findByText("Freela Design")).toBeInTheDocument();
    expect(within(list).getByText("Supermercado Central")).toBeInTheDocument();
    expect(within(list).getByText("-R$ 150,50")).toBeInTheDocument();
    expect(within(list).getByText("R$ 500,00")).toBeInTheDocument();

    // Navigate to Contas Bancárias and verify dynamic balance: 1000.00 - 150.50 + 500.00 = 1349.50
    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    const accountsList = await screen.findByRole("list", {
      name: /lista de contas bancárias/i,
    });
    const mainCard = within(accountsList)
      .getByText("Conta Principal")
      .closest("li")!;
    expect(within(mainCard).getByText("R$ 1.349,50")).toBeInTheDocument();

    // Return to Lançamentos, select 2026-03, edit Supermercado Central -> R$ 200,00
    await user.click(screen.getByRole("button", { name: /^lançamentos$/i }));
    const monthFilter = await screen.findByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthFilter, { target: { value: "2026-03" } });

    const entriesList = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    const mercadoItem = (
      await within(entriesList).findByText("Supermercado Central")
    ).closest("li")!;
    await user.click(
      within(mercadoItem).getByRole("button", { name: /^editar$/i }),
    );

    expect(screen.getByLabelText(/^descrição$/i)).toHaveValue(
      "Supermercado Central",
    );
    expect(screen.getByLabelText(/^valor \(r\$\)$/i)).toHaveValue("150,50");
    await user.clear(screen.getByLabelText(/^valor \(r\$\)$/i));
    await user.type(screen.getByLabelText(/^valor \(r\$\)$/i), "200,00");
    await user.clear(screen.getByLabelText(/^descrição$/i));
    await user.type(screen.getByLabelText(/^descrição$/i), "Supermercado Mês");
    await user.click(
      screen.getByRole("button", { name: /salvar alterações/i }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      /lançamento atualizado/i,
    );
    expect(
      await within(entriesList).findByText("Supermercado Mês"),
    ).toBeInTheDocument();
    expect(within(entriesList).getByText("-R$ 200,00")).toBeInTheDocument();

    // Physically delete Freela Design with inline confirmation
    const freelaItem = within(entriesList)
      .getByText("Freela Design")
      .closest("li")!;
    await user.click(
      within(freelaItem).getByRole("button", { name: /^excluir$/i }),
    );
    await user.click(
      within(freelaItem).getByRole("button", { name: /confirmar exclusão/i }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      /lançamento excluído/i,
    );
    await waitFor(() => {
      expect(
        within(entriesList).queryByText("Freela Design"),
      ).not.toBeInTheDocument();
    });

    // Verify dynamic balance recalculated: 1000.00 - 200.00 = 800.00
    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    const updatedAccountsList = await screen.findByRole("list", {
      name: /lista de contas bancárias/i,
    });
    const updatedMainCard = within(updatedAccountsList)
      .getByText("Conta Principal")
      .closest("li")!;
    expect(within(updatedMainCard).getByText("R$ 800,00")).toBeInTheDocument();
  });

  it("filters by Mês Financeiro (respecting custom start day), Conta Bancária, Pessoa, Categoria, pt-BR search, and pending status, and supports quick inline classification", async () => {
    const { app, user, account, card, maria, joao, alimentacao, salario } =
      await loginAndSeedBase(createTestDb);

    // Set financialMonthStartDay = 10 via Área do Usuário so UI user state updates too
    await user.click(
      screen.getByRole("button", { name: /^área do usuário$/i }),
    );
    const startDayInput = await screen.findByLabelText(
      /dia de início do mês financeiro/i,
    );
    await user.clear(startDayInput);
    await user.type(startDayInput, "10");
    await user.click(
      screen.getByRole("button", { name: /salvar alterações/i }),
    );
    const profileSection = screen.getByRole("region", {
      name: /^área do usuário$/i,
    });
    expect(
      await within(profileSection).findByRole("status"),
    ).toHaveTextContent(/dados do usuário atualizados com sucesso/i);

    // Seed entries spanning Mês Financeiro 2026-03 (10/03/2026..09/04/2026) and outside
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -2_000,
      occurredOn: "2026-03-09",
      description: "Fora do mês (dia 9)",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -3_500,
      occurredOn: "2026-03-10",
      description: "CAFÉ DA MANHÃ",
      personId: maria.id,
      categoryId: alimentacao.id,
    });
    await app.entries.create({
      bankAccountId: card.id,
      amountCents: -7_000,
      occurredOn: "2026-04-05",
      description: "Padaria Pendente",
      personId: null,
      categoryId: null,
    });
    await app.entries.create({
      bankAccountId: account.id,
      amountCents: 300_000,
      occurredOn: "2026-04-09",
      description: "Salário Mensal",
      personId: joao.id,
      categoryId: salario.id,
    });

    await user.click(screen.getByRole("button", { name: /^lançamentos$/i }));
    const monthFilter = await screen.findByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthFilter, { target: { value: "2026-03" } });

    expect(
      await screen.findByText(/10\/03\/2026 até 09\/04\/2026/i),
    ).toBeInTheDocument();

    const list = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    expect(await within(list).findByText("CAFÉ DA MANHÃ")).toBeInTheDocument();
    expect(within(list).getByText("Padaria Pendente")).toBeInTheDocument();
    expect(within(list).getByText("Salário Mensal")).toBeInTheDocument();
    expect(
      within(list).queryByText("Fora do mês (dia 9)"),
    ).not.toBeInTheDocument();

    // Search pt-BR case-insensitive
    const searchInput = screen.getByLabelText(/buscar descrição/i);
    await user.type(searchInput, "café");
    await waitFor(() => {
      expect(within(list).getByText("CAFÉ DA MANHÃ")).toBeInTheDocument();
      expect(
        within(list).queryByText("Padaria Pendente"),
      ).not.toBeInTheDocument();
    });

    // Clear filters
    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    expect(
      await within(list).findByText("Padaria Pendente"),
    ).toBeInTheDocument();

    // Filter by Conta Bancária, Pessoa, and Categoria
    await user.selectOptions(
      screen.getByLabelText(/filtrar por conta bancária/i),
      card.id,
    );
    await waitFor(() => {
      expect(within(list).getByText("Padaria Pendente")).toBeInTheDocument();
      expect(within(list).queryByText("CAFÉ DA MANHÃ")).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    await user.selectOptions(
      screen.getByLabelText(/filtrar por pessoa/i),
      joao.id,
    );
    await waitFor(() => {
      expect(within(list).getByText("Salário Mensal")).toBeInTheDocument();
      expect(within(list).queryByText("CAFÉ DA MANHÃ")).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    await user.selectOptions(
      screen.getByLabelText(/filtrar por categoria/i),
      alimentacao.id,
    );
    await waitFor(() => {
      expect(within(list).getByText("CAFÉ DA MANHÃ")).toBeInTheDocument();
      expect(
        within(list).queryByText("Salário Mensal"),
      ).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /limpar filtros/i }));
    expect(
      await within(list).findByText("Padaria Pendente"),
    ).toBeInTheDocument();

    // Filter by pending classification
    await user.selectOptions(
      screen.getByLabelText(/classificação/i),
      "pending",
    );
    await waitFor(() => {
      expect(within(list).getByText("Padaria Pendente")).toBeInTheDocument();
      expect(within(list).queryByText("CAFÉ DA MANHÃ")).not.toBeInTheDocument();
    });

    // Quick inline classification of Pessoa and Categoria removes item from pending list
    await user.selectOptions(
      screen.getByLabelText(/pessoa de padaria pendente/i),
      maria.id,
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /classificação atualizada/i,
    );
    await waitFor(() => {
      expect(
        screen.getByLabelText(/pessoa de padaria pendente/i),
      ).toHaveValue(maria.id);
    });
    // Still pending because Categoria is missing
    expect(within(list).getByText("Padaria Pendente")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText(/categoria de padaria pendente/i),
      alimentacao.id,
    );
    expect(
      await screen.findByText(/nenhum lançamento encontrado/i),
    ).toBeInTheDocument();

    // Verify classification persisted when viewing all entries
    await user.selectOptions(screen.getByLabelText(/classificação/i), "all");
    const reloadedList = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    expect(
      await within(reloadedList).findByText("Padaria Pendente"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/pessoa de padaria pendente/i),
    ).toHaveValue(maria.id);
    expect(
      screen.getByLabelText(/categoria de padaria pendente/i),
    ).toHaveValue(alimentacao.id);

    // Quick-classifying an entry while its edit form is open keeps the edit form in sync
    const padariaCard = within(reloadedList)
      .getByText("Padaria Pendente")
      .closest("li")!;
    await user.click(
      within(padariaCard).getByRole("button", { name: /^editar$/i }),
    );
    await user.selectOptions(
      screen.getByLabelText(/pessoa de padaria pendente/i),
      joao.id,
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /classificação atualizada/i,
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/^pessoa \(opcional\)$/i)).toHaveValue(
        joao.id,
      );
      expect(
        screen.getByLabelText(/pessoa de padaria pendente/i),
      ).toHaveValue(joao.id);
    });
    await user.clear(screen.getByLabelText(/^descrição$/i));
    await user.type(screen.getByLabelText(/^descrição$/i), "Padaria Revisada");
    await user.click(
      screen.getByRole("button", { name: /salvar alterações/i }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /lançamento atualizado/i,
    );
    expect(
      await within(reloadedList).findByText("Padaria Revisada"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/pessoa de padaria revisada/i),
    ).toHaveValue(joao.id);
  });

  it("isolates Lançamentos between two local Usuários in the UI", async () => {
    const { app, user, account } = await loginAndSeedBase(createTestDb);

    await app.auth.register({
      name: "Bruno Souza",
      username: "bruno",
      password: "senha-bruno",
    });

    await app.entries.create({
      bankAccountId: account.id,
      amountCents: -9_900,
      occurredOn: "2026-03-18",
      description: "Gasto Secreto da Ana",
    });

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginAndWaitForShell(user, "bruno", "senha-bruno");

    await user.click(screen.getByRole("button", { name: /^lançamentos$/i }));
    const monthFilter = await screen.findByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthFilter, { target: { value: "2026-03" } });

    expect(
      await screen.findByText(/nenhum lançamento encontrado/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("Gasto Secreto da Ana")).not.toBeInTheDocument();
  });

  it("keeps delete confirmation bar mounted showing 'Excluindo...' with disabled buttons while deleting a Lançamento and closes it in finally on both failure and success", async () => {
    const db = createTestDb();
    const baseApp = await createApp(db);

    let releaseDeleteGate: (() => void) | null = null;
    const gateNextDelete = () =>
      new Promise<void>((resolve) => {
        releaseDeleteGate = resolve;
      });
    let currentGate: Promise<void> | null = null;

    const app = {
      ...baseApp,
      entries: {
        ...baseApp.entries,
        delete: async (id: string) => {
          if (currentGate) {
            await currentGate;
          }
          return baseApp.entries.delete(id);
        },
      },
    };

    const user = userEvent.setup();
    render(<AppRoot app={app} filePicker={createMemoryFilePicker()} />);

    await baseApp.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });
    await loginAndWaitForShell(user, "ana", "senha-forte-123");

    const account = await baseApp.bankAccounts.create({
      name: "Conta Principal",
      accountType: "checking",
    });
    const entryToFail = await baseApp.entries.create({
      bankAccountId: account.id,
      amountCents: -4_500,
      occurredOn: "2026-03-10",
      description: "Lançamento com Erro",
    });
    await baseApp.entries.create({
      bankAccountId: account.id,
      amountCents: -8_000,
      occurredOn: "2026-03-12",
      description: "Lançamento para Excluir",
    });

    await user.click(screen.getByRole("button", { name: /^lançamentos$/i }));
    const monthFilter = await screen.findByLabelText(/^mês financeiro$/i);
    fireEvent.change(monthFilter, { target: { value: "2026-03" } });

    const list = await screen.findByRole("list", {
      name: /lista de lançamentos/i,
    });
    const failCard = (
      await within(list).findByText("Lançamento com Erro")
    ).closest("li")!;
    const okCard = within(list)
      .getByText("Lançamento para Excluir")
      .closest("li")!;

    // 1) Failure path: remove entry in storage so real delete rejects with NOT_FOUND
    await user.click(within(failCard).getByRole("button", { name: /^excluir$/i }));
    await baseApp.entries.delete(entryToFail.id);
    currentGate = gateNextDelete();

    await user.click(
      within(failCard).getByRole("button", { name: /confirmar exclusão/i }),
    );

    const deletingBtnOnFail = await within(failCard).findByRole("button", {
      name: /^excluindo\.\.\.$/i,
    });
    expect(deletingBtnOnFail).toBeDisabled();
    expect(
      within(failCard).getByRole("button", { name: /^cancelar$/i }),
    ).toBeDisabled();

    releaseDeleteGate!();
    currentGate = null;

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /lançamento não encontrado/i,
    );
    await waitFor(() => {
      expect(
        within(failCard).queryByRole("button", {
          name: /confirmar exclusão|excluindo\.\.\./i,
        }),
      ).not.toBeInTheDocument();
      expect(
        within(failCard).queryByRole("button", { name: /^cancelar$/i }),
      ).not.toBeInTheDocument();
    });

    // 2) Success path: confirm bar stays mounted with "Excluindo..." and closes after completion
    await user.click(within(okCard).getByRole("button", { name: /^excluir$/i }));
    currentGate = gateNextDelete();

    await user.click(
      within(okCard).getByRole("button", { name: /confirmar exclusão/i }),
    );

    const deletingBtnOnSuccess = await within(okCard).findByRole("button", {
      name: /^excluindo\.\.\.$/i,
    });
    expect(deletingBtnOnSuccess).toBeDisabled();
    expect(
      within(okCard).getByRole("button", { name: /^cancelar$/i }),
    ).toBeDisabled();

    releaseDeleteGate!();
    currentGate = null;

    expect(await screen.findByRole("status")).toHaveTextContent(
      /lançamento excluído/i,
    );
    await waitFor(() => {
      expect(
        within(list).queryByText("Lançamento para Excluir"),
      ).not.toBeInTheDocument();
    });
  });
});
