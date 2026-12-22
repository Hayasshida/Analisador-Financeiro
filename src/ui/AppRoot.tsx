import { useState } from "react";
import type { App, User } from "../packages/finance-app";
import { AuthenticatedShell } from "./AuthenticatedShell";
import { AuthScreen } from "./AuthScreen";

interface AppRootProps {
  readonly app: App;
}

export function AppRoot({ app }: AppRootProps) {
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
      user={currentUser}
      onUserUpdated={setCurrentUser}
      onLogout={handleLogout}
    />
  );
}
