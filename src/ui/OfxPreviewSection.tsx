import type {
  Category,
  ClassifyEntryInput,
  OfxImportPreview,
  Person,
} from "../packages/finance-app";
import { formatCentsAsBrl } from "./brl";
import { formatIsoDatePtBr } from "./dates";

interface OfxPreviewSectionProps {
  readonly fileName: string;
  readonly bankAccountName: string;
  readonly preview: OfxImportPreview;
  readonly people: readonly Person[];
  readonly categories: readonly Category[];
  readonly classifications: Readonly<Record<string, ClassifyEntryInput>>;
  readonly busy: boolean;
  readonly onClassifyItem: (
    importKey: string,
    patch: ClassifyEntryInput,
  ) => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function OfxPreviewSection({
  fileName,
  bankAccountName,
  preview,
  people,
  categories,
  classifications,
  busy,
  onClassifyItem,
  onConfirm,
  onCancel,
}: OfxPreviewSectionProps) {
  return (
    <section className="panel" aria-labelledby="ofx-preview-heading">
      <div className="panel-header panel-header--spread">
        <div className="panel-header-title">
          <h2 id="ofx-preview-heading">Pré-visualização da Importação OFX</h2>
          <span className="count-pill">{preview.totalTransactions}</span>
        </div>
        <div className="ofx-meta-pills">
          <span className="type-badge">OFX {preview.ofxVersion}</span>
          <span className="type-badge">{preview.detectedEncoding}</span>
        </div>
      </div>

      <p className="window-preview">
        Arquivo <strong>{fileName}</strong> para{" "}
        <strong>{bankAccountName}</strong>:{" "}
        <strong>{preview.newItems.length}</strong>{" "}
        {preview.newItems.length === 1
          ? "novo Lançamento"
          : "novos Lançamentos"}{" "}
        e <strong>{preview.duplicateItems.length}</strong>{" "}
        {preview.duplicateItems.length === 1
          ? "duplicado ignorado"
          : "duplicados ignorados"}
        .
      </p>

      <div className="entity-list-section">
        <div className="panel-header">
          <h3>Novos Lançamentos</h3>
          <span className="count-pill">{preview.newItems.length}</span>
        </div>

        {preview.newItems.length === 0 ? (
          <p className="muted-text">
            Todos os itens deste arquivo já foram importados nesta Conta
            Bancária. Nenhum novo Lançamento será criado.
          </p>
        ) : (
          <ul
            className="entry-list"
            aria-label="Novos Lançamentos para importar"
          >
            {preview.newItems.map((item) => {
              const currentClassification = classifications[item.importKey];
              const personId = currentClassification?.personId ?? "";
              const categoryId = currentClassification?.categoryId ?? "";

              return (
                <li key={item.importKey} className="entry-card">
                  <div className="entry-card-top">
                    <div className="entry-main">
                      <div className="entry-title-row">
                        <strong className="entry-description">
                          {item.description}
                        </strong>
                        <span className="type-badge">
                          {item.fitId ? `FITID: ${item.fitId}` : "Sem FITID"}
                        </span>
                      </div>
                      <span className="entry-meta">
                        {formatIsoDatePtBr(item.occurredOn)}
                      </span>
                    </div>

                    <strong
                      className={
                        item.amountCents < 0
                          ? "entry-amount entry-amount--expense"
                          : "entry-amount entry-amount--income"
                      }
                    >
                      {formatCentsAsBrl(item.amountCents)}
                    </strong>
                  </div>

                  <div className="entry-card-controls">
                    <div className="entry-inline-classify">
                      <select
                        className="inline-select"
                        aria-label={`Pessoa de ${item.description}`}
                        value={personId}
                        onChange={(event) =>
                          onClassifyItem(item.importKey, {
                            personId: event.target.value || null,
                          })
                        }
                        disabled={busy}
                      >
                        <option value="">Não atribuído</option>
                        {people.map((person) => (
                          <option key={person.id} value={person.id}>
                            {person.name}
                          </option>
                        ))}
                      </select>

                      <select
                        className="inline-select"
                        aria-label={`Categoria de ${item.description}`}
                        value={categoryId}
                        onChange={(event) =>
                          onClassifyItem(item.importKey, {
                            categoryId: event.target.value || null,
                          })
                        }
                        disabled={busy}
                      >
                        <option value="">Sem Categoria</option>
                        {categories.map((category) => (
                          <option key={category.id} value={category.id}>
                            {category.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {preview.duplicateItems.length > 0 && (
        <div className="entity-list-section">
          <div className="panel-header">
            <h3>Duplicados ignorados</h3>
            <span className="duplicate-badge">
              {preview.duplicateItems.length}
            </span>
          </div>

          <ul className="entry-list" aria-label="Duplicados ignorados">
            {preview.duplicateItems.map((item, index) => (
              <li
                key={`${item.importKey}-${index}`}
                className="entry-card entry-card--duplicate"
              >
                <div className="entry-card-top">
                  <div className="entry-main">
                    <div className="entry-title-row">
                      <strong className="entry-description">
                        {item.description}
                      </strong>
                      <span className="duplicate-badge">
                        Duplicado ignorado
                      </span>
                    </div>
                    <span className="entry-meta">
                      {formatIsoDatePtBr(item.occurredOn)} ·{" "}
                      {item.duplicateReason === "duplicate_in_file"
                        ? "Repetido neste arquivo"
                        : "Já importado nesta Conta Bancária"}
                    </span>
                  </div>

                  <strong
                    className={
                      item.amountCents < 0
                        ? "entry-amount entry-amount--expense"
                        : "entry-amount entry-amount--income"
                    }
                  >
                    {formatCentsAsBrl(item.amountCents)}
                  </strong>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="form-actions ofx-preview-actions">
        <button
          type="button"
          className="primary-button"
          onClick={onConfirm}
          disabled={busy || preview.newItems.length === 0}
        >
          {busy ? "Importando..." : "Confirmar importação"}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={onCancel}
          disabled={busy}
        >
          Cancelar
        </button>
      </div>
    </section>
  );
}
