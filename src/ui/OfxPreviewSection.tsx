import type {
  Category,
  ClassifyEntryInput,
  OfxImportPreview,
  Person,
} from "../packages/finance-app";
import { formatCentsAsBrl } from "./brl";
import { ClassificationSelects } from "./ClassificationSelects";
import { formatIsoDatePtBr } from "./dates";

interface OfxPreviewItemHeaderProps {
  readonly description: string;
  readonly badgeLabel: string;
  readonly badgeClassName: string;
  readonly metaText: string;
  readonly amountCents: number;
}

function OfxPreviewItemHeader({
  description,
  badgeLabel,
  badgeClassName,
  metaText,
  amountCents,
}: OfxPreviewItemHeaderProps) {
  return (
    <div className="entry-card-top">
      <div className="entry-main">
        <div className="entry-title-row">
          <strong className="entry-description">{description}</strong>
          <span className={badgeClassName}>{badgeLabel}</span>
        </div>
        <span className="entry-meta">{metaText}</span>
      </div>

      <strong
        className={
          amountCents < 0
            ? "entry-amount entry-amount--expense"
            : "entry-amount entry-amount--income"
        }
      >
        {formatCentsAsBrl(amountCents)}
      </strong>
    </div>
  );
}

interface OfxPreviewSectionProps {
  readonly fileName: string;
  readonly bankAccountName: string;
  readonly preview: OfxImportPreview;
  readonly people: readonly Person[];
  readonly categories: readonly Category[];
  readonly classifications: Readonly<Record<string, ClassifyEntryInput>>;
  readonly busy: boolean;
  readonly confirming: boolean;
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
  confirming,
  onClassifyItem,
  onConfirm,
  onCancel,
}: OfxPreviewSectionProps) {
  return (
    <section className="panel" aria-labelledby="ofx-preview-heading">
      <div className="panel-header panel-header--spread">
        <div className="panel-header-title">
          <h2 id="ofx-preview-heading">Pré-visualização da Importação OFX</h2>
          <span className="count-pill">{preview.totalItems}</span>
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
              return (
                <li key={item.importKey} className="entry-card">
                  <OfxPreviewItemHeader
                    description={item.description}
                    badgeLabel={
                      item.fitId ? `FITID: ${item.fitId}` : "Sem FITID"
                    }
                    badgeClassName="type-badge"
                    metaText={formatIsoDatePtBr(item.occurredOn)}
                    amountCents={item.amountCents}
                  />

                  <div className="entry-card-controls">
                    <ClassificationSelects
                      description={item.description}
                      personId={currentClassification?.personId ?? null}
                      categoryId={currentClassification?.categoryId ?? null}
                      people={people}
                      categories={categories}
                      disabled={busy}
                      onChange={(patch) =>
                        onClassifyItem(item.importKey, patch)
                      }
                    />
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
                <OfxPreviewItemHeader
                  description={item.description}
                  badgeLabel="Duplicado ignorado"
                  badgeClassName="duplicate-badge"
                  metaText={`${formatIsoDatePtBr(item.occurredOn)} · ${
                    item.duplicateReason === "duplicate_in_file"
                      ? "Repetido neste arquivo"
                      : "Já importado nesta Conta Bancária"
                  }`}
                  amountCents={item.amountCents}
                />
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
          {confirming ? "Importando..." : "Confirmar importação"}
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
