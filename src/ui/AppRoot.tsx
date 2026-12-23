import { useState } from "react";
import type { FilePicker } from "../packages/file-picker";
import type { App, User } from "../packages/finance-app";
import { AuthenticatedShell } from "./AuthenticatedShell";
import { AuthScreen } from "./AuthScreen";

interface AppRootProps {
  readonly app: App;
  readonly filePicker: FilePicker;
}

export function AppRoot({ app, filePicker }: AppRootProps) {
  const [currentUser, setCurrentUser] = useState<User | null>(() =>
    app.auth.getCurrentUser(),
  );

  function handleLogout() {
    app.auth.logout();
    setCurrentUser(null);
  }

  if (!currentUser) {
    return <AuthScreen app={app} onAuthenticated={setCurrentUser} />;
  }

  return (
    <AuthenticatedShell
      key={currentUser.id}
      app={app}
      filePicker={filePicker}
      user={currentUser}
      onUserUpdated={setCurrentUser}
      onLogout={handleLogout}
    />
  );
}
