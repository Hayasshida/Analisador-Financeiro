import { useState } from "react";
import type { FilePicker } from "../packages/file-picker";
import type { App, User } from "../packages/finance-app";
import { BankAccountsPanel } from "./BankAccountsPanel";
import {
  DashboardPanel,
  type DashboardPendingNavigationPreset,
} from "./DashboardPanel";
import { EntriesPanel, type EntriesInitialFilter } from "./EntriesPanel";
import { GoalsPanel } from "./GoalsPanel";
import { OfxImportPanel } from "./OfxImportPanel";
import { PeopleCategoriesPanel } from "./PeopleCategoriesPanel";
import { UserAreaPanel } from "./UserAreaPanel";

type ShellSection =
  | "dashboard"
  | "entries"
  | "ofx-import"
  | "goals"
  | "bank-accounts"
  | "people-categories"
  | "user-area";

const NAV_SECTIONS: readonly {
  readonly id: ShellSection;
  readonly label: string;
}[] = [
  { id: "dashboard", label: "Dashboard" },
  { id: "entries", label: "Lançamentos" },
  { id: "ofx-import", label: "Importação OFX" },
  { id: "goals", label: "Metas" },
  { id: "bank-accounts", label: "Contas Bancárias" },
  { id: "people-categories", label: "Pessoas e Categorias" },
  { id: "user-area", label: "Área do Usuário" },
];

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
  const [activeSection, setActiveSection] = useState<ShellSection>("dashboard");
  const [entriesInitialFilter, setEntriesInitialFilter] =
    useState<EntriesInitialFilter | null>(null);
  const [goalsInitialMonth, setGoalsInitialMonth] = useState<
    string | undefined
  >(undefined);

  function handleSelectNavSection(section: ShellSection) {
    setEntriesInitialFilter(null);
    setGoalsInitialMonth(undefined);
    setActiveSection(section);
  }

  function handleOpenPendingEntries(preset: DashboardPendingNavigationPreset) {
    setEntriesInitialFilter(preset);
    setGoalsInitialMonth(undefined);
    setActiveSection("entries");
  }

  function handleOpenGoals(referenceMonth: string) {
    setEntriesInitialFilter(null);
    setGoalsInitialMonth(referenceMonth);
    setActiveSection("goals");
  }

  function handleOpenUserArea() {
    setEntriesInitialFilter(null);
    setGoalsInitialMonth(undefined);
    setActiveSection("user-area");
  }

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
              onClick={() => handleSelectNavSection(section.id)}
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
        {activeSection === "dashboard" ? (
          <DashboardPanel
            app={app}
            user={user}
            onOpenPendingEntries={handleOpenPendingEntries}
            onOpenGoals={handleOpenGoals}
            onOpenUserArea={handleOpenUserArea}
          />
        ) : activeSection === "entries" ? (
          <EntriesPanel
            app={app}
            user={user}
            initialFilter={entriesInitialFilter}
          />
        ) : activeSection === "ofx-import" ? (
          <OfxImportPanel app={app} filePicker={filePicker} />
        ) : activeSection === "goals" ? (
          <GoalsPanel
            app={app}
            user={user}
            initialReferenceMonth={goalsInitialMonth}
          />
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
