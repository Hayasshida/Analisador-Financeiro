import { useEffect, useState } from "react";
import type { App, Category, Person, User } from "../packages/finance-app";
import { MonthlyLimitsSection } from "./MonthlyLimitsSection";
import { SavingsGoalsSection } from "./SavingsGoalsSection";

interface GoalsPanelProps {
  readonly app: App;
  readonly user: User;
  readonly initialReferenceMonth?: string;
}

export function GoalsPanel({
  app,
  user,
  initialReferenceMonth,
}: GoalsPanelProps) {
  const [people, setPeople] = useState<Person[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [referenceLoadError, setReferenceLoadError] = useState<string | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    setReferenceLoadError(null);

    Promise.all([app.people.list(), app.categories.list()])
      .then(([loadedPeople, loadedCategories]) => {
        if (!active) {
          return;
        }
        setPeople(loadedPeople);
        setCategories(loadedCategories);
      })
      .catch(() => {
        if (active) {
          setReferenceLoadError(
            "Não foi possível carregar Pessoas e Categorias para as Metas.",
          );
        }
      });

    return () => {
      active = false;
    };
  }, [app]);

  return (
    <>
      <section className="panel" aria-labelledby="goals-heading">
        <div className="panel-header">
          <h1 id="goals-heading">Metas</h1>
        </div>
        <p className="panel-description">
          Acompanhe seus <strong>Limites de Gasto Mensal</strong> por{" "}
          <strong>Mês Financeiro</strong> e seus{" "}
          <strong>Objetivos de Economia</strong> com registro manual de{" "}
          <strong>Aportes</strong>.
        </p>
        {referenceLoadError && (
          <p className="error-banner entries-notice" role="alert">
            {referenceLoadError}
          </p>
        )}
      </section>

      <MonthlyLimitsSection
        app={app}
        user={user}
        people={people}
        categories={categories}
        initialReferenceMonth={initialReferenceMonth}
      />
      <SavingsGoalsSection app={app} />
    </>
  );
}
