import { useEffect, useState } from "react";
import type { App, Category, User } from "../packages/finance-app";

interface AuthenticatedShellProps {
  readonly app: App;
  readonly user: User;
  readonly onLogout: () => void;
}

export function AuthenticatedShell({
  app,
  user,
  onLogout,
}: AuthenticatedShellProps) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setCategories([]);
    setLoading(true);
    setLoadError(null);

    app.categories
      .list()
      .then((items) => {
        if (active) {
          setCategories(items);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError("Não foi possível carregar as categorias do usuário.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [app, user.id]);

  return (
    <div className="shell-layout">
      <header className="shell-topbar">
        <div className="shell-brand">
          <span className="brand-mark brand-mark--sm" aria-hidden="true">
            AF
          </span>
          <div>
            <strong className="shell-title">Analisador Financeiro</strong>
            <span className="shell-badge">Armazenamento local</span>
          </div>
        </div>

        <div className="shell-user">
          <div className="shell-user-info">
            <span className="shell-user-name">{user.name}</span>
            <span className="shell-user-login">@{user.username}</span>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={onLogout}
          >
            Sair
          </button>
        </div>
      </header>

      <main className="shell-content">
        <section className="panel">
          <h1>Olá, {user.name}</h1>
          <p className="panel-description">
            Sessão local autenticada. Seus dados financeiros estão isolados para o
            Usuário <strong>@{user.username}</strong>.
          </p>
        </section>

        <section className="panel" aria-labelledby="categories-heading">
          <div className="panel-header">
            <h2 id="categories-heading">Categorias iniciais</h2>
            <span className="count-pill">{categories.length}</span>
          </div>

          {loading ? (
            <p className="muted-text">Carregando categorias...</p>
          ) : loadError ? (
            <p className="error-banner" role="alert">
              {loadError}
            </p>
          ) : (
            <ul className="category-grid">
              {categories.map((category) => (
                <li key={category.id} className="category-chip">
                  {category.name}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
