import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { App, DeletionImpact } from "../packages/finance-app";
import { getErrorMessage } from "./error-message";

interface NamedEntity {
  readonly id: string;
  readonly name: string;
}

interface NamedEntityService {
  list(): Promise<NamedEntity[]>;
  create(input: { readonly name: string }): Promise<NamedEntity>;
  update(id: string, input: { readonly name: string }): Promise<NamedEntity>;
  getDeleteImpact(id: string): Promise<DeletionImpact>;
  delete(id: string): Promise<void>;
}

interface NamedEntityCopy {
  readonly headingId: string;
  readonly title: string;
  readonly description: string;
  readonly inputId: string;
  readonly inputLabel: string;
  readonly inputPlaceholder: string;
  readonly createButtonLabel: string;
  readonly listAriaLabel: string;
  readonly loadingMessage: string;
  readonly loadErrorMessage: string;
  readonly emptyMessage: string;
  readonly createdMessage: string;
  readonly updatedMessage: string;
  readonly deletedMessage: string;
  readonly unlinkedDescription: string;
}

interface PendingDelete {
  readonly itemId: string;
  readonly impact: DeletionImpact;
}

type PendingAction = "idle" | "saving" | "loading-impact" | "deleting";

const PEOPLE_COPY: NamedEntityCopy = {
  headingId: "people-section-heading",
  title: "Pessoas",
  description:
    "Cadastre Pessoas para atribuir Lançamentos e acompanhar entradas e saídas por Pessoa.",
  inputId: "person-name-input",
  inputLabel: "Nome da Pessoa",
  inputPlaceholder: "Ex.: Maria, João",
  createButtonLabel: "Cadastrar Pessoa",
  listAriaLabel: "Lista de Pessoas",
  loadingMessage: "Carregando Pessoas...",
  loadErrorMessage: "Não foi possível carregar as Pessoas do Usuário.",
  emptyMessage: "Nenhuma Pessoa cadastrada.",
  createdMessage: "Pessoa cadastrada com sucesso.",
  updatedMessage: "Pessoa atualizada com sucesso.",
  deletedMessage: "Pessoa excluída com sucesso.",
  unlinkedDescription:
    'Lançamentos e Metas vinculados ficarão sem Pessoa ("Não atribuído"), preservando o histórico.',
};

const CATEGORIES_COPY: NamedEntityCopy = {
  headingId: "categories-section-heading",
  title: "Categorias",
  description:
    "Gerencie suas Categorias pré-cadastradas e crie novas classificações para seus Lançamentos e Metas.",
  inputId: "category-name-input",
  inputLabel: "Nome da Categoria",
  inputPlaceholder: "Ex.: Pets, Viagem, Investimentos",
  createButtonLabel: "Cadastrar Categoria",
  listAriaLabel: "Lista de Categorias",
  loadingMessage: "Carregando Categorias...",
  loadErrorMessage: "Não foi possível carregar as Categorias do Usuário.",
  emptyMessage: "Nenhuma Categoria cadastrada.",
  createdMessage: "Categoria cadastrada com sucesso.",
  updatedMessage: "Categoria atualizada com sucesso.",
  deletedMessage: "Categoria excluída com sucesso.",
  unlinkedDescription:
    "Lançamentos e Metas vinculados ficarão sem Categoria, preservando o histórico.",
};

function formatImpactCounts(impact: DeletionImpact): string {
  const entriesLabel = impact.entriesCount === 1 ? "Lançamento" : "Lançamentos";
  const goalsLabel = impact.goalsCount === 1 ? "Meta" : "Metas";
  return `${impact.entriesCount} ${entriesLabel} e ${impact.goalsCount} ${goalsLabel}`;
}

interface NamedEntitySectionProps {
  readonly service: NamedEntityService;
  readonly copy: NamedEntityCopy;
}

function NamedEntitySection({ service, copy }: NamedEntitySectionProps) {
  const [items, setItems] = useState<NamedEntity[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(
    null,
  );
  const impactRequestIdRef = useRef(0);
  const [pendingAction, setPendingAction] = useState<PendingAction>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isBusy = pendingAction !== "idle";

  const resetForm = useCallback(() => {
    setEditingId(null);
    setNameInput("");
  }, []);

  useEffect(() => {
    void service;
    setItems([]);
    setHasLoaded(false);
    resetForm();
    impactRequestIdRef.current += 1;
    setPendingDelete(null);
    setErrorMessage(null);
    setSuccessMessage(null);

    return () => {
      impactRequestIdRef.current += 1;
    };
  }, [service, resetForm]);

  useEffect(() => {
    let active = true;
    setLoadError(null);
    void reloadTick;

    service
      .list()
      .then((loaded) => {
        if (active) {
          setItems(loaded);
          setHasLoaded(true);
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(copy.loadErrorMessage);
          setHasLoaded(true);
        }
      });

    return () => {
      active = false;
    };
  }, [service, copy.loadErrorMessage, reloadTick]);

  function startEditing(item: NamedEntity) {
    setEditingId(item.id);
    setNameInput(item.name);
    impactRequestIdRef.current += 1;
    setPendingDelete(null);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleCancelEdit() {
    resetForm();
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function runAction(
    actionKind: Exclude<PendingAction, "idle">,
    action: () => Promise<void>,
  ) {
    setErrorMessage(null);
    setSuccessMessage(null);
    setPendingAction(actionKind);
    try {
      await action();
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setPendingAction("idle");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const isEditing = editingId !== null;
    await runAction("saving", async () => {
      if (isEditing) {
        await service.update(editingId, { name: nameInput });
      } else {
        await service.create({ name: nameInput });
      }
      setReloadTick((current) => current + 1);
      resetForm();
      impactRequestIdRef.current += 1;
      setPendingDelete(null);
      setSuccessMessage(isEditing ? copy.updatedMessage : copy.createdMessage);
    });
  }

  async function handleRequestDelete(item: NamedEntity) {
    impactRequestIdRef.current += 1;
    const requestId = impactRequestIdRef.current;
    setPendingDelete(null);
    await runAction("loading-impact", async () => {
      const impact = await service.getDeleteImpact(item.id);
      if (impactRequestIdRef.current === requestId) {
        setPendingDelete({ itemId: item.id, impact });
      }
    });
  }

  async function handleConfirmDelete(item: NamedEntity) {
    await runAction("deleting", async () => {
      await service.delete(item.id);
      setReloadTick((current) => current + 1);
      impactRequestIdRef.current += 1;
      setPendingDelete(null);
      if (editingId === item.id) {
        resetForm();
      }
      setSuccessMessage(copy.deletedMessage);
    });
  }

  return (
    <section className="panel" aria-labelledby={copy.headingId}>
      <div className="panel-header">
        <h2 id={copy.headingId}>{copy.title}</h2>
        <span className="count-pill">{items.length}</span>
      </div>
      <p className="panel-description">{copy.description}</p>

      <form className="settings-form" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor={copy.inputId}>{copy.inputLabel}</label>
          <input
            id={copy.inputId}
            name={copy.inputId}
            type="text"
            placeholder={copy.inputPlaceholder}
            value={nameInput}
            onChange={(event) => setNameInput(event.target.value)}
            disabled={isBusy}
            required
          />
        </div>

        {errorMessage && (
          <p className="error-banner" role="alert">
            {errorMessage}
          </p>
        )}

        {successMessage && (
          <p className="success-banner" role="status">
            {successMessage}
          </p>
        )}

        <div className="form-actions">
          <button type="submit" className="primary-button" disabled={isBusy}>
            {pendingAction === "saving"
              ? "Salvando..."
              : editingId !== null
                ? "Salvar alterações"
                : copy.createButtonLabel}
          </button>
          {editingId !== null && (
            <button
              type="button"
              className="secondary-button"
              onClick={handleCancelEdit}
              disabled={isBusy}
            >
              Cancelar edição
            </button>
          )}
        </div>
      </form>

      <div className="entity-list-section">
        {!hasLoaded ? (
          <p className="muted-text">{copy.loadingMessage}</p>
        ) : loadError ? (
          <p className="error-banner" role="alert">
            {loadError}
          </p>
        ) : items.length === 0 ? (
          <p className="muted-text">{copy.emptyMessage}</p>
        ) : (
          <ul className="entity-list" aria-label={copy.listAriaLabel}>
            {items.map((item) => {
              const deleteState =
                pendingDelete?.itemId === item.id ? pendingDelete : null;
              const hasLinkedRecords =
                deleteState !== null &&
                (deleteState.impact.entriesCount > 0 ||
                  deleteState.impact.goalsCount > 0);

              return (
                <li key={item.id} className="entity-card">
                  <strong className="entity-name">{item.name}</strong>

                  <div className="entity-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => startEditing(item)}
                      disabled={isBusy}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() => handleRequestDelete(item)}
                      disabled={isBusy}
                    >
                      Excluir
                    </button>
                  </div>

                  {deleteState && (
                    <div className="confirm-delete-bar">
                      <span>
                        Excluir <strong>{item.name}</strong>? Impacto:{" "}
                        <strong>
                          {formatImpactCounts(deleteState.impact)}
                        </strong>{" "}
                        vinculados.{" "}
                        {hasLinkedRecords
                          ? copy.unlinkedDescription
                          : "Nenhum Lançamento ou Meta será afetado."}
                      </span>
                      <div className="entity-actions">
                        <button
                          type="button"
                          className="danger-button"
                          onClick={() => handleConfirmDelete(item)}
                          disabled={isBusy}
                        >
                          {pendingAction === "deleting"
                            ? "Excluindo..."
                            : "Confirmar exclusão"}
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => {
                            impactRequestIdRef.current += 1;
                            setPendingDelete(null);
                          }}
                          disabled={isBusy}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

interface PeopleCategoriesPanelProps {
  readonly app: App;
}

export function PeopleCategoriesPanel({ app }: PeopleCategoriesPanelProps) {
  return (
    <>
      <section className="panel" aria-labelledby="people-categories-heading">
        <div className="panel-header">
          <h1 id="people-categories-heading">Pessoas e Categorias</h1>
        </div>
        <p className="panel-description">
          Organize as <strong>Pessoas</strong> e <strong>Categorias</strong> do
          seu controle financeiro local. Antes de excluir qualquer item,
          exibimos o impacto nos seus <strong>Lançamentos</strong> e{" "}
          <strong>Metas</strong>.
        </p>
      </section>

      <NamedEntitySection service={app.people} copy={PEOPLE_COPY} />
      <NamedEntitySection service={app.categories} copy={CATEGORIES_COPY} />
    </>
  );
}
