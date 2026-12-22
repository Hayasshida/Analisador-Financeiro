// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createApp } from "../packages/finance-app";
import { useTestDatabase } from "../test/test-db";
import { AppRoot } from "./AppRoot";

const createTestDb = useTestDatabase();

async function setupUiTest() {
  const db = createTestDb();
  const app = await createApp(db);
  const user = userEvent.setup();
  render(<AppRoot app={app} />);
  return { app, db, user };
}

async function loginViaUi(
  user: ReturnType<typeof userEvent.setup>,
  username: string,
  password: string,
) {
  const loginInput = screen.getByLabelText(/^login$/i);
  const passwordInput = screen.getByLabelText(/^senha$/i);
  await user.clear(loginInput);
  await user.type(loginInput, username);
  await user.clear(passwordInput);
  await user.type(passwordInput, password);
  await user.click(screen.getByRole("button", { name: /^entrar$/i }));
}

describe("Auth and authenticated shell UI", () => {
  it("starts on login screen, shows offline password recovery notice on registration, seeds Categorias, and supports logout", async () => {
    const { user } = await setupUiTest();

    expect(
      screen.getByRole("heading", { name: /analisador financeiro/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^entrar$/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /cadastrar usuário/i }));

    expect(
      screen.getByText(/não há recuperação de senha offline/i),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^nome$/i), "Maria Oliveira");
    await user.type(screen.getByLabelText(/^login$/i), "maria");
    await user.type(screen.getByLabelText(/^senha$/i), "segredo123");
    await user.click(screen.getByRole("button", { name: /^cadastrar$/i }));

    expect(
      await screen.findByRole("heading", { name: /olá, maria oliveira/i }),
    ).toBeInTheDocument();

    expect(await screen.findByText("Alimentação")).toBeInTheDocument();
    expect(screen.getByText("Moradia")).toBeInTheDocument();
    expect(screen.getByText("Transporte")).toBeInTheDocument();
    expect(screen.getByText("Salário")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^sair$/i }));

    expect(screen.getByRole("button", { name: /^entrar$/i })).toBeInTheDocument();
    expect(screen.queryByText(/maria oliveira/i)).not.toBeInTheDocument();
  });

  it("shows clear error messages for duplicate login and invalid credentials", async () => {
    const { app, user } = await setupUiTest();

    await app.auth.register({
      name: "Carlos Lima",
      username: "carlos",
      password: "senha-correta",
    });

    await user.type(screen.getByLabelText(/^login$/i), "carlos");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-errada");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /login ou senha inválidos/i,
    );

    await user.click(screen.getByRole("button", { name: /cadastrar usuário/i }));
    await user.type(screen.getByLabelText(/^nome$/i), "Outro Carlos");
    await user.type(screen.getByLabelText(/^login$/i), "carlos");
    await user.type(screen.getByLabelText(/^senha$/i), "outra-senha");
    await user.click(screen.getByRole("button", { name: /^cadastrar$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /já existe um usuário cadastrado com este login/i,
    );
  });

  it("isolates displayed session state when switching between two local Usuários", async () => {
    const { app, user } = await setupUiTest();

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

    await user.type(screen.getByLabelText(/^login$/i), "ana");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-ana");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    expect(
      await screen.findByRole("heading", { name: /olá, ana costa/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/bruno souza/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^sair$/i }));

    await user.type(screen.getByLabelText(/^login$/i), "bruno");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-bruno");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    expect(
      await screen.findByRole("heading", { name: /olá, bruno souza/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/ana costa/i)).not.toBeInTheDocument();
  });
});

describe("Área do Usuário UI", () => {
  it("edits name, expected monthly income (set and clear), and Mês Financeiro start day with persistence across logout/login", async () => {
    const { app, user } = await setupUiTest();

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginViaUi(user, "ana", "senha-forte-123");

    expect(
      await screen.findByRole("heading", { name: /olá, ana silva/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /área do usuário/i }));

    const nameInput = screen.getByLabelText(/^nome$/i);
    const incomeInput = screen.getByLabelText(/renda mensal esperada/i);
    const startDayInput = screen.getByLabelText(/dia de início do mês financeiro/i);

    expect(nameInput).toHaveValue("Ana Silva");
    expect(incomeInput).toHaveValue("");
    expect(startDayInput).toHaveValue(1);

    await user.clear(nameInput);
    await user.type(nameInput, "Ana Carolina");
    await user.type(incomeInput, "5.250,75");
    await user.clear(startDayInput);
    await user.type(startDayInput, "5");
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      /dados do usuário atualizados/i,
    );
    expect(app.auth.getCurrentUser()?.expectedMonthlyIncomeCents).toBe(525_075);

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginViaUi(user, "ana", "senha-forte-123");

    expect(
      await screen.findByRole("heading", { name: /olá, ana carolina/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /área do usuário/i }));
    expect(screen.getByLabelText(/^nome$/i)).toHaveValue("Ana Carolina");
    expect(screen.getByLabelText(/renda mensal esperada/i)).toHaveValue("5.250,75");
    expect(screen.getByLabelText(/dia de início do mês financeiro/i)).toHaveValue(5);

    await user.clear(screen.getByLabelText(/renda mensal esperada/i));
    await user.clear(screen.getByLabelText(/dia de início do mês financeiro/i));
    await user.type(screen.getByLabelText(/dia de início do mês financeiro/i), "28");
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      /dados do usuário atualizados/i,
    );
    expect(app.auth.getCurrentUser()?.expectedMonthlyIncomeCents).toBeNull();
    expect(app.auth.getCurrentUser()?.financialMonthStartDay).toBe(28);
  });

  it("shows validation errors for invalid Mês Financeiro start day and invalid income value", async () => {
    const { app, user } = await setupUiTest();

    await app.auth.register({
      name: "Carlos Lima",
      username: "carlos",
      password: "senha-correta",
    });

    await loginViaUi(user, "carlos", "senha-correta");

    await screen.findByRole("heading", { name: /olá, carlos lima/i });
    await user.click(screen.getByRole("button", { name: /área do usuário/i }));

    const startDayInput = screen.getByLabelText(/dia de início do mês financeiro/i);
    await user.clear(startDayInput);
    await user.type(startDayInput, "29");
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/entre 1 e 28/i);

    await user.clear(startDayInput);
    await user.type(startDayInput, "10");
    await user.type(screen.getByLabelText(/renda mensal esperada/i), "abc");
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/renda mensal/i);
  });

  it("changes password after validating current password and enforces new password on next login", async () => {
    const { app, user } = await setupUiTest();

    await app.auth.register({
      name: "Marina Souza",
      username: "marina",
      password: "senha-antiga",
    });

    await loginViaUi(user, "marina", "senha-antiga");

    await screen.findByRole("heading", { name: /olá, marina souza/i });
    await user.click(screen.getByRole("button", { name: /área do usuário/i }));

    await user.type(screen.getByLabelText(/senha atual/i), "senha-errada");
    await user.type(screen.getByLabelText(/^nova senha$/i), "nova-senha-456");
    await user.type(
      screen.getByLabelText(/confirmar nova senha/i),
      "nova-senha-456",
    );
    await user.click(screen.getByRole("button", { name: /alterar senha/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /senha atual incorreta/i,
    );

    await user.clear(screen.getByLabelText(/senha atual/i));
    await user.type(screen.getByLabelText(/senha atual/i), "senha-antiga");
    await user.clear(screen.getByLabelText(/confirmar nova senha/i));
    await user.type(screen.getByLabelText(/confirmar nova senha/i), "outra-senha");
    await user.click(screen.getByRole("button", { name: /alterar senha/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/não coincidem/i);

    await user.clear(screen.getByLabelText(/confirmar nova senha/i));
    await user.type(
      screen.getByLabelText(/confirmar nova senha/i),
      "nova-senha-456",
    );
    await user.click(screen.getByRole("button", { name: /alterar senha/i }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      /senha alterada com sucesso/i,
    );

    await user.click(screen.getByRole("button", { name: /^sair$/i }));

    await loginViaUi(user, "marina", "senha-antiga");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /login ou senha inválidos/i,
    );

    await loginViaUi(user, "marina", "nova-senha-456");
    expect(
      await screen.findByRole("heading", { name: /olá, marina souza/i }),
    ).toBeInTheDocument();
  });
});

describe("Contas Bancárias UI", () => {
  it("creates Contas Bancárias with BRL formatting, validates required/monetary fields, and displays dynamic current balance", async () => {
    const { app, user } = await setupUiTest();

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginViaUi(user, "ana", "senha-forte-123");
    await screen.findByRole("heading", { name: /olá, ana silva/i });

    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );

    expect(
      await screen.findByRole("heading", { name: /^contas bancárias$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/nenhuma conta bancária ativa cadastrada/i),
    ).toBeInTheDocument();

    // Missing required name shows validation error
    await user.click(
      screen.getByRole("button", { name: /cadastrar conta bancária/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /informe o nome da conta bancária/i,
    );

    // Invalid monetary input shows validation error
    await user.type(screen.getByLabelText(/^nome$/i), "Conta Principal");
    await user.type(screen.getByLabelText(/saldo inicial/i), "abc");
    await user.click(
      screen.getByRole("button", { name: /cadastrar conta bancária/i }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /saldo inicial válido/i,
    );

    // Create checking account with positive BRL balance
    await user.clear(screen.getByLabelText(/saldo inicial/i));
    await user.type(screen.getByLabelText(/instituição/i), "Itaú");
    await user.selectOptions(screen.getByLabelText(/^tipo$/i), "checking");
    await user.type(screen.getByLabelText(/saldo inicial/i), "1.500,50");
    await user.click(
      screen.getByRole("button", { name: /cadastrar conta bancária/i }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      /conta bancária cadastrada/i,
    );

    // Create wallet with blank initial balance (defaults to R$ 0,00)
    await user.type(screen.getByLabelText(/^nome$/i), "Carteira Diária");
    await user.selectOptions(screen.getByLabelText(/^tipo$/i), "wallet");
    await user.click(
      screen.getByRole("button", { name: /cadastrar conta bancária/i }),
    );

    // Create credit card with negative initial balance
    await user.type(screen.getByLabelText(/^nome$/i), "Cartão Nubank");
    await user.type(screen.getByLabelText(/instituição/i), "Nubank");
    await user.selectOptions(screen.getByLabelText(/^tipo$/i), "credit_card");
    await user.type(screen.getByLabelText(/saldo inicial/i), "-250,00");
    await user.click(
      screen.getByRole("button", { name: /cadastrar conta bancária/i }),
    );

    const list = screen.getByRole("list", {
      name: /lista de contas bancárias/i,
    });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);

    expect(within(list).getByText("Conta Principal")).toBeInTheDocument();
    expect(within(list).getByText("Itaú")).toBeInTheDocument();
    expect(within(list).getByText("R$ 1.500,50")).toBeInTheDocument();

    expect(within(list).getByText("Carteira Diária")).toBeInTheDocument();
    expect(within(list).getByText("Carteira")).toBeInTheDocument();
    expect(within(list).getByText("R$ 0,00")).toBeInTheDocument();

    expect(within(list).getByText("Cartão Nubank")).toBeInTheDocument();
    expect(within(list).getByText("Nubank")).toBeInTheDocument();
    expect(within(list).getByText("-R$ 250,00")).toBeInTheDocument();
  });

  it("edits a Conta Bancária and persists updated details and dynamic balance across logout/login", async () => {
    const { app, user } = await setupUiTest();

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginViaUi(user, "ana", "senha-forte-123");
    await screen.findByRole("heading", { name: /olá, ana silva/i });
    await app.bankAccounts.create({
      name: "Conta Antiga",
      institution: "Banco A",
      accountType: "checking",
      initialBalanceCents: 100_000,
    });

    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    expect(await screen.findByText("Conta Antiga")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^editar$/i }));

    expect(screen.getByLabelText(/^nome$/i)).toHaveValue("Conta Antiga");
    expect(screen.getByLabelText(/instituição/i)).toHaveValue("Banco A");
    expect(screen.getByLabelText(/^tipo$/i)).toHaveValue("checking");
    expect(screen.getByLabelText(/saldo inicial/i)).toHaveValue("1.000,00");

    await user.clear(screen.getByLabelText(/^nome$/i));
    await user.type(screen.getByLabelText(/^nome$/i), "Reserva Poupança");
    await user.clear(screen.getByLabelText(/instituição/i));
    await user.type(screen.getByLabelText(/instituição/i), "Banco B");
    await user.selectOptions(screen.getByLabelText(/^tipo$/i), "savings");
    await user.clear(screen.getByLabelText(/saldo inicial/i));
    await user.type(screen.getByLabelText(/saldo inicial/i), "2.345,67");

    await user.click(
      screen.getByRole("button", { name: /salvar alterações/i }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      /conta bancária atualizada/i,
    );

    const list = screen.getByRole("list", {
      name: /lista de contas bancárias/i,
    });
    expect(within(list).getByText("Reserva Poupança")).toBeInTheDocument();
    expect(within(list).getByText("Banco B")).toBeInTheDocument();
    expect(within(list).getByText("Poupança")).toBeInTheDocument();
    expect(within(list).getByText("R$ 2.345,67")).toBeInTheDocument();
    expect(within(list).queryByText("Conta Antiga")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginViaUi(user, "ana", "senha-forte-123");
    await screen.findByRole("heading", { name: /olá, ana silva/i });
    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );

    expect(await screen.findByText("Reserva Poupança")).toBeInTheDocument();
    expect(screen.getByText("R$ 2.345,67")).toBeInTheDocument();
  });

  it("archives a Conta Bancária, toggles to archived view, reactivates it, and permanently deletes an empty Conta Bancária", async () => {
    const { app, user } = await setupUiTest();

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginViaUi(user, "ana", "senha-forte-123");
    await screen.findByRole("heading", { name: /olá, ana silva/i });
    await app.bankAccounts.create({
      name: "Conta Corrente",
      institution: "Itaú",
      accountType: "checking",
      initialBalanceCents: 300_000,
    });
    await app.bankAccounts.create({
      name: "Carteira Extra",
      accountType: "wallet",
      initialBalanceCents: 0,
    });

    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    expect(await screen.findByText("Conta Corrente")).toBeInTheDocument();
    expect(screen.getByText("Carteira Extra")).toBeInTheDocument();

    // Archive "Conta Corrente"
    const activeList = screen.getByRole("list", {
      name: /lista de contas bancárias/i,
    });
    const checkingCard = within(activeList)
      .getByText("Conta Corrente")
      .closest("li")!;
    await user.click(
      within(checkingCard).getByRole("button", { name: /^arquivar$/i }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      /conta bancária arquivada/i,
    );
    expect(
      within(activeList).queryByText("Conta Corrente"),
    ).not.toBeInTheDocument();

    // Switch to Archived view and reactivate
    await user.click(screen.getByRole("button", { name: /^arquivadas/i }));
    const archivedList = await screen.findByRole("list", {
      name: /lista de contas bancárias/i,
    });
    expect(
      within(archivedList).getByText("Conta Corrente"),
    ).toBeInTheDocument();
    expect(
      within(archivedList).queryByText("Carteira Extra"),
    ).not.toBeInTheDocument();

    const archivedCard = within(archivedList)
      .getByText("Conta Corrente")
      .closest("li")!;
    await user.click(
      within(archivedCard).getByRole("button", { name: /^reativar$/i }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      /conta bancária reativada/i,
    );
    expect(
      screen.getByText(/nenhuma conta bancária arquivada/i),
    ).toBeInTheDocument();

    // Switch back to Active view — both accounts are active again
    await user.click(screen.getByRole("button", { name: /^ativas/i }));
    const reactivatedList = await screen.findByRole("list", {
      name: /lista de contas bancárias/i,
    });
    expect(
      within(reactivatedList).getByText("Conta Corrente"),
    ).toBeInTheDocument();
    expect(
      within(reactivatedList).getByText("Carteira Extra"),
    ).toBeInTheDocument();

    // Permanently delete "Carteira Extra" with inline confirmation
    const walletCard = within(reactivatedList)
      .getByText("Carteira Extra")
      .closest("li")!;
    await user.click(
      within(walletCard).getByRole("button", { name: /^excluir$/i }),
    );
    await user.click(
      within(walletCard).getByRole("button", { name: /confirmar exclusão/i }),
    );

    expect(await screen.findByRole("status")).toHaveTextContent(
      /conta bancária excluída/i,
    );
    expect(
      within(reactivatedList).queryByText("Carteira Extra"),
    ).not.toBeInTheDocument();
    expect(
      within(reactivatedList).getByText("Conta Corrente"),
    ).toBeInTheDocument();
  });

  it("isolates Contas Bancárias between two local Usuários in the UI", async () => {
    const { app, user } = await setupUiTest();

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

    await loginViaUi(user, "ana", "senha-ana");
    await screen.findByRole("heading", { name: /olá, ana costa/i });
    await app.bankAccounts.create({
      name: "Conta Secreta da Ana",
      institution: "Itaú",
      accountType: "checking",
      initialBalanceCents: 900_000,
    });
    const anaArchived = await app.bankAccounts.create({
      name: "Poupança Arquivada da Ana",
      accountType: "savings",
      initialBalanceCents: 100_000,
    });
    await app.bankAccounts.archive(anaArchived.id);

    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    expect(
      await screen.findByText("Conta Secreta da Ana"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginViaUi(user, "bruno", "senha-bruno");
    await screen.findByRole("heading", { name: /olá, bruno souza/i });

    await user.click(
      screen.getByRole("button", { name: /^contas bancárias$/i }),
    );
    expect(
      await screen.findByText(/nenhuma conta bancária ativa cadastrada/i),
    ).toBeInTheDocument();
    expect(screen.queryByText("Conta Secreta da Ana")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^arquivadas/i }));
    expect(
      await screen.findByText(/nenhuma conta bancária arquivada/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Poupança Arquivada da Ana"),
    ).not.toBeInTheDocument();
  });
});
