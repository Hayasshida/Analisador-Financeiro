import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { createTauriSqlExecutor } from "./packages/database/tauri";
import { createTauriFilePicker } from "./packages/file-picker/tauri";
import { createApp, type App } from "./packages/finance-app";
import { AppRoot } from "./ui/AppRoot";
import "./ui/styles.css";

const tauriFilePicker = createTauriFilePicker();

let appPromise: Promise<App> | null = null;

function getOrInitializeApp(): Promise<App> {
  if (!appPromise) {
    appPromise = createTauriSqlExecutor()
      .then((sqlExecutor) => createApp(sqlExecutor))
      .catch((error) => {
        appPromise = null;
        throw error;
      });
  }
  return appPromise;
}

function BootstrapApp() {
  const [app, setApp] = useState<App | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    getOrInitializeApp()
      .then((instance) => {
        if (active) {
          setApp(instance);
        }
      })
      .catch((error) => {
        if (active) {
          const details =
            error instanceof Error ? error.message : String(error);
          setErrorMessage(
            `Não foi possível inicializar o banco de dados local SQLite (${details}). Execute a aplicação pelo runtime desktop Tauri.`,
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  if (errorMessage) {
    return (
      <main className="boot-screen">
        <section className="boot-card">
          <h1>Analisador Financeiro</h1>
          <p className="error-banner" role="alert">
            {errorMessage}
          </p>
        </section>
      </main>
    );
  }

  if (!app) {
    return (
      <main className="boot-screen">
        <section className="boot-card">
          <h1>Analisador Financeiro</h1>
          <p className="muted-text">Inicializando banco de dados local...</p>
        </section>
      </main>
    );
  }

  return <AppRoot app={app} filePicker={tauriFilePicker} />;
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found");
}

createRoot(rootElement).render(
  <StrictMode>
    <BootstrapApp />
  </StrictMode>,
);
