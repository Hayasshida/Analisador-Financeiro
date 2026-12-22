// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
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

    await user.type(screen.getByLabelText(/^login$/i), "ana");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-forte-123");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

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
    await user.type(screen.getByLabelText(/^login$/i), "ana");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-forte-123");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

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

    await user.type(screen.getByLabelText(/^login$/i), "carlos");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-correta");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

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

    await user.type(screen.getByLabelText(/^login$/i), "marina");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-antiga");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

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

    await user.type(screen.getByLabelText(/^login$/i), "marina");
    await user.type(screen.getByLabelText(/^senha$/i), "senha-antiga");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /login ou senha inválidos/i,
    );

    await user.clear(screen.getByLabelText(/^senha$/i));
    await user.type(screen.getByLabelText(/^senha$/i), "nova-senha-456");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));
    expect(
      await screen.findByRole("heading", { name: /olá, marina souza/i }),
    ).toBeInTheDocument();
  });
});
