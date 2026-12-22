// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../app/create-app";
import {
  createInMemorySqlExecutor,
  type InMemorySqlExecutor,
} from "../db/in-memory-sql-executor";
import { AppRoot } from "./AppRoot";

const openDatabases: InMemorySqlExecutor[] = [];

async function setupUiTest() {
  const db = createInMemorySqlExecutor();
  openDatabases.push(db);
  const app = await createApp(db);
  const user = userEvent.setup();
  render(<AppRoot app={app} />);
  return { app, db, user };
}

afterEach(() => {
  while (openDatabases.length > 0) {
    openDatabases.pop()?.close();
  }
});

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
