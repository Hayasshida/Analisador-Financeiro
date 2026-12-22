import { useState, type FormEvent } from "react";
import { AppError } from "../app/errors";
import type { App, User } from "../app/types";

type AuthMode = "login" | "register";

interface AuthScreenProps {
  readonly app: App;
  readonly onAuthenticated: (user: User) => void;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof AppError) {
    return error.message;
  }
  return "Ocorreu um erro inesperado. Tente novamente.";
}

export function AuthScreen({ app, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setErrorMessage(null);
    setName("");
    setUsername("");
    setPassword("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      if (mode === "register") {
        await app.auth.register({ name, username, password });
        const user = await app.auth.login({ username, password });
        onAuthenticated(user);
      } else {
        const user = await app.auth.login({ username, password });
        onAuthenticated(user);
      }
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-layout">
      <section className="auth-card" aria-label="Autenticação local">
        <header className="auth-header">
          <div className="brand-mark" aria-hidden="true">
            AF
          </div>
          <h1>Analisador Financeiro</h1>
          <p className="auth-subtitle">
            {mode === "login"
              ? "Acesse seus dados financeiros locais com seu login e senha."
              : "Crie um novo Usuário local com dados totalmente isolados."}
          </p>
        </header>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {mode === "register" && (
            <div className="field">
              <label htmlFor="auth-name">Nome</label>
              <input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ex.: Ana Silva"
                disabled={submitting}
                required
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="auth-username">Login</label>
            <input
              id="auth-username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="Ex.: ana.silva"
              disabled={submitting}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password">Senha</label>
            <input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Mínimo de 6 caracteres"
              disabled={submitting}
              required
            />
          </div>

          {mode === "register" && (
            <p className="offline-notice" role="note">
              Aviso: seus dados ficam armazenados apenas neste computador. Não há
              recuperação de senha offline — guarde sua senha em local seguro.
            </p>
          )}

          {errorMessage && (
            <p className="error-banner" role="alert">
              {errorMessage}
            </p>
          )}

          <button className="primary-button" type="submit" disabled={submitting}>
            {submitting
              ? "Aguarde..."
              : mode === "login"
                ? "Entrar"
                : "Cadastrar"}
          </button>
        </form>

        <footer className="auth-footer">
          {mode === "login" ? (
            <>
              <span>Ainda não tem cadastro local?</span>
              <button
                type="button"
                className="link-button"
                onClick={() => switchMode("register")}
                disabled={submitting}
              >
                Cadastrar Usuário
              </button>
            </>
          ) : (
            <>
              <span>Já possui um Usuário local?</span>
              <button
                type="button"
                className="link-button"
                onClick={() => switchMode("login")}
                disabled={submitting}
              >
                Voltar para login
              </button>
            </>
          )}
        </footer>
      </section>
    </main>
  );
}
