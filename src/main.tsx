import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { FilePicker } from "./packages/file-picker";
import { createTauriFilePicker } from "./packages/file-picker/tauri";
import { createTauriSqlExecutor } from "./packages/database/tauri";
import { createApp, type App } from "./packages/finance-app";
import { AppRoot } from "./ui/AppRoot";
import "./ui/styles.css";

interface BootState {
  readonly app: App;
  readonly filePicker: FilePicker;
  readonly isMemoryPreview: boolean;
}

function shouldUseMemoryPreview(): boolean {
  if (!import.meta.env.DEV) {
    return false;
  }
  const hasTauriRuntime = "__TAURI_INTERNALS__" in window;
  const requestedPreview =
    new URLSearchParams(window.location.search).get("preview") === "memory";
  return !hasTauriRuntime || requestedPreview;
}

let bootPromise: Promise<BootState> | null = null;

async function initializeApp(): Promise<BootState> {
  if (shouldUseMemoryPreview()) {
    const [{ createBrowserPreviewApp }, { createMemoryFilePicker }] =
      await Promise.all([
        import("./dev/browser-preview-app"),
        import("./packages/file-picker/memory"),
      ]);
    return {
      app: createBrowserPreviewApp(),
      filePicker: createMemoryFilePicker(),
      isMemoryPreview: true,
    };
  }

  const sqlExecutor = await createTauriSqlExecutor();
  const app = await createApp(sqlExecutor);
  return {
    app,
    filePicker: createTauriFilePicker(),
    isMemoryPreview: false,
  };
}

function getOrInitializeApp(): Promise<BootState> {
  if (!bootPromise) {
    bootPromise = initializeApp().catch((error) => {
      bootPromise = null;
      throw error;
    });
  }
  return bootPromise;
}

function BootstrapApp() {
  const [bootState, setBootState] = useState<BootState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    getOrInitializeApp()
      .then((state) => {
        if (active) {
          setBootState(state);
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

  if (!bootState) {
    return (
      <main className="boot-screen">
        <section className="boot-card">
          <h1>Analisador Financeiro</h1>
          <p className="muted-text">Inicializando banco de dados local...</p>
        </section>
      </main>
    );
  }

  return (
    <>
      {bootState.isMemoryPreview && (
        <div className="dev-preview-banner" role="status">
          Pré-visualização em memória — dados não persistidos em disco
        </div>
      )}
      <AppRoot app={bootState.app} filePicker={bootState.filePicker} />
    </>
  );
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
