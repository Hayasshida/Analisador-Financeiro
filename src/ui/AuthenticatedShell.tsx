import { useEffect, useState } from "react";
import type { FilePicker } from "../packages/file-picker";
import type { App, Category, User } from "../packages/finance-app";
import { BankAccountsPanel } from "./BankAccountsPanel";
import { formatCentsAsBrl } from "./brl";
import { EntriesPanel } from "./EntriesPanel";
import { GoalsPanel } from "./GoalsPanel";
import { OfxImportPanel } from "./OfxImportPanel";
import { PeopleCategoriesPanel } from "./PeopleCategoriesPanel";
import { UserAreaPanel } from "./UserAreaPanel";

type ShellSection =
  | "overview"
  | "entries"
  | "ofx-import"
  | "goals"
  | "bank-accounts"
  | "people-categories"
  | "user-area";

const NAV_SECTIONS: readonly { readonly id: ShellSection; readonly label: string }[] = [
  { id: "overview", label: "Início" },
  { id: "entries", label: "Lançamentos" },
  { id: "ofx-import", label: "Importação OFX" },
  { id: "goals", label: "Metas" },
  { id: "bank-accounts", label: "Contas Bancárias" },
  { id: "people-categories", label: "Pessoas e Categorias" },
  { id: "user-area", label: "Área do Usuário" },
];

interface OverviewPanelProps {
  readonly app: App;
  readonly user: User;
}

function OverviewPanel({ app, user }: OverviewPanelProps) {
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
  }, [app]);

  return (
    <>
      <section className="panel">
        <h1>Olá, {user.name}</h1>
        <p className="panel-description">
          Sessão local autenticada. Seus dados financeiros estão isolados para o
          Usuário <strong>@{user.username}</strong>.
        </p>
        <dl className="user-meta-summary">
          <div>
            <dt>Renda mensal esperada</dt>
            <dd>
              {user.expectedMonthlyIncomeCents !== null
                ? formatCentsAsBrl(user.expectedMonthlyIncomeCents)
                : "Não informada"}
            </dd>
          </div>
          <div>
            <dt>Início do Mês Financeiro</dt>
            <dd>Dia {user.financialMonthStartDay}</dd>
          </div>
        </dl>
      </section>

      <section className="panel" aria-labelledby="categories-heading">
        <div className="panel-header">
          <h2 id="categories-heading">Categorias</h2>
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
    </>
  );
}

interface AuthenticatedShellProps {
  readonly app: App;
  readonly filePicker: FilePicker;
  readonly user: User;
  readonly onUserUpdated: (user: User) => void;
  readonly onLogout: () => void;
}

export function AuthenticatedShell({
  app,
  filePicker,
  user,
  onUserUpdated,
  onLogout,
}: AuthenticatedShellProps) {
  const [activeSection, setActiveSection] = useState<ShellSection>("overview");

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

        <nav className="shell-nav" aria-label="Navegação principal">
          {NAV_SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              className={
                activeSection === section.id
                  ? "nav-button nav-button--active"
                  : "nav-button"
              }
              aria-current={activeSection === section.id ? "page" : undefined}
              onClick={() => setActiveSection(section.id)}
            >
              {section.label}
            </button>
          ))}
        </nav>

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
        {activeSection === "overview" ? (
          <OverviewPanel app={app} user={user} />
        ) : activeSection === "entries" ? (
          <EntriesPanel app={app} user={user} />
        ) : activeSection === "ofx-import" ? (
          <OfxImportPanel app={app} filePicker={filePicker} />
        ) : activeSection === "goals" ? (
          <GoalsPanel app={app} user={user} />
        ) : activeSection === "bank-accounts" ? (
          <BankAccountsPanel app={app} />
        ) : activeSection === "people-categories" ? (
          <PeopleCategoriesPanel app={app} />
        ) : (
          <UserAreaPanel
            app={app}
            user={user}
            onUserUpdated={onUserUpdated}
          />
        )}
      </main>
    </div>
  );
}
