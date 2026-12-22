import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FilePicker } from "../packages/file-picker";
import {
  createMemoryFilePicker,
  type MemoryFilePicker,
} from "../packages/file-picker/memory";
import { createApp } from "../packages/finance-app";
import type { InMemorySqlExecutor } from "../packages/database/memory";
import { AppRoot } from "../ui/AppRoot";

export interface SetupUiTestOptions {
  readonly filePicker?: FilePicker;
}

export async function setupUiTest(
  createTestDb: () => InMemorySqlExecutor,
  options?: SetupUiTestOptions,
) {
  const db = createTestDb();
  const app = await createApp(db);
  const user = userEvent.setup();
  const memoryFilePicker: MemoryFilePicker = createMemoryFilePicker();
  const filePicker = options?.filePicker ?? memoryFilePicker;
  render(<AppRoot app={app} filePicker={filePicker} />);
  return { app, db, user, filePicker: memoryFilePicker };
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
