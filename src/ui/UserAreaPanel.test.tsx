// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTestDatabase } from "../test/test-db";
import {
  loginAndWaitForShell,
  loginViaUi,
  setupUiTest,
} from "../test/ui-helpers";

const createTestDb = useTestDatabase();

describe("Área do Usuário UI", () => {
  it("edits name, expected monthly income (set and clear), and Mês Financeiro start day with persistence across logout/login", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Ana Silva",
      username: "ana",
      password: "senha-forte-123",
    });

    await loginViaUi(user, "ana", "senha-forte-123");

    expect(
      await screen.findByRole("heading", { name: /olá, ana silva/i }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /^área do usuário$/i }),
    );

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

    const profileSection = screen.getByRole("region", {
      name: /^área do usuário$/i,
    });
    expect(await within(profileSection).findByRole("status")).toHaveTextContent(
      "Dados do Usuário atualizados com sucesso.",
    );
    expect(app.auth.getCurrentUser()?.expectedMonthlyIncomeCents).toBe(525_075);

    await user.click(screen.getByRole("button", { name: /^sair$/i }));
    await loginViaUi(user, "ana", "senha-forte-123");

    expect(
      await screen.findByRole("heading", { name: /olá, ana carolina/i }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /^área do usuário$/i }),
    );
    expect(screen.getByLabelText(/^nome$/i)).toHaveValue("Ana Carolina");
    expect(screen.getByLabelText(/renda mensal esperada/i)).toHaveValue("5.250,75");
    expect(screen.getByLabelText(/dia de início do mês financeiro/i)).toHaveValue(5);

    await user.clear(screen.getByLabelText(/renda mensal esperada/i));
    await user.clear(screen.getByLabelText(/dia de início do mês financeiro/i));
    await user.type(screen.getByLabelText(/dia de início do mês financeiro/i), "28");
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    const reloadedProfileSection = screen.getByRole("region", {
      name: /^área do usuário$/i,
    });
    expect(
      await within(reloadedProfileSection).findByRole("status"),
    ).toHaveTextContent("Dados do Usuário atualizados com sucesso.");
    expect(app.auth.getCurrentUser()?.expectedMonthlyIncomeCents).toBeNull();
    expect(app.auth.getCurrentUser()?.financialMonthStartDay).toBe(28);
  });

  it("shows validation errors for invalid Mês Financeiro start day and invalid income value", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Carlos Lima",
      username: "carlos",
      password: "senha-correta",
    });

    await loginAndWaitForShell(user, "carlos", "senha-correta");
    await user.click(
      screen.getByRole("button", { name: /^área do usuário$/i }),
    );

    const startDayInput = screen.getByLabelText(/dia de início do mês financeiro/i);
    expect(screen.getByText(/exemplo de/i)).toBeInTheDocument();

    await user.clear(startDayInput);
    await user.type(startDayInput, "29");
    expect(screen.queryByText(/exemplo de/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/entre 1 e 28/i);

    await user.clear(startDayInput);
    await user.type(startDayInput, "10");
    expect(screen.getByText(/exemplo de/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/renda mensal esperada/i), "abc");
    await user.click(screen.getByRole("button", { name: /salvar alterações/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/renda mensal/i);
  });

  it("changes password after validating current password and enforces new password on next login", async () => {
    const { app, user } = await setupUiTest(createTestDb);

    await app.auth.register({
      name: "Marina Souza",
      username: "marina",
      password: "senha-antiga",
    });

    await loginAndWaitForShell(user, "marina", "senha-antiga");
    await user.click(
      screen.getByRole("button", { name: /^área do usuário$/i }),
    );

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

    const passwordSection = screen.getByRole("region", {
      name: /^alterar senha$/i,
    });
    expect(
      await within(passwordSection).findByRole("status"),
    ).toHaveTextContent(/senha alterada com sucesso/i);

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
