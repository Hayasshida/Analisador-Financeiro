import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InMemorySqlExecutor } from "../packages/database/memory";
import { createMemoryFilePicker } from "../packages/file-picker/memory";
import { createApp } from "../packages/finance-app";
import { AppRoot } from "../ui/AppRoot";

export async function setupUiTest(createTestDb: () => InMemorySqlExecutor) {
  const db = createTestDb();
  const app = await createApp(db);
  const user = userEvent.setup();
  const filePicker = createMemoryFilePicker();
  render(<AppRoot app={app} filePicker={filePicker} />);
  return { app, db, user, filePicker };
}

export async function loginViaUi(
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

export async function loginAndWaitForShell(
  user: ReturnType<typeof userEvent.setup>,
  username: string,
  password: string,
) {
  await loginViaUi(user, username, password);
  await screen.findByRole("navigation", { name: /navegação principal/i });
}
