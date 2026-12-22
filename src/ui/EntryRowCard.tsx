import type {
  Category,
  ClassifyEntryInput,
  Entry,
  Person,
} from "../packages/finance-app";
import { formatCentsAsBrl } from "./brl";
import { formatIsoDatePtBr } from "./dates";

interface EntryRowCardProps {
  readonly entry: Entry;
  readonly bankAccountName: string;
  readonly people: readonly Person[];
  readonly categories: readonly Category[];
  readonly busy: boolean;
  readonly isConfirmingDelete: boolean;
  readonly onQuickClassify: (entry: Entry, patch: ClassifyEntryInput) => void;
  readonly onEdit: (entry: Entry) => void;
  readonly onRequestDelete: (id: string) => void;
  readonly onConfirmDelete: (entry: Entry) => void;
  readonly onCancelDelete: () => void;
}

export function EntryRowCard({
  entry,
  bankAccountName,
  people,
  categories,
  busy,
  isConfirmingDelete,
  onQuickClassify,
  onEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}: EntryRowCardProps) {
  const isPending = entry.personId === null || entry.categoryId === null;

  return (
    <li className="entry-card">
      <div className="entry-card-top">
        <div className="entry-main">
          <div className="entry-title-row">
            <strong className="entry-description">{entry.description}</strong>
            <span className="type-badge">
              {entry.source === "ofx" ? "OFX" : "Manual"}
            </span>
            {isPending && <span className="pending-badge">Pendente</span>}
          </div>
          <span className="entry-meta">
            {formatIsoDatePtBr(entry.occurredOn)} · {bankAccountName}
          </span>
        </div>

        <strong
          className={
            entry.amountCents < 0
              ? "entry-amount entry-amount--expense"
              : "entry-amount entry-amount--income"
          }
        >
          {formatCentsAsBrl(entry.amountCents)}
        </strong>
      </div>

      <div className="entry-card-controls">
        <div className="entry-inline-classify">
          <select
            className="inline-select"
            aria-label={`Pessoa de ${entry.description}`}
            value={entry.personId ?? ""}
            onChange={(event) =>
              onQuickClassify(entry, {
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
            aria-label={`Categoria de ${entry.description}`}
            value={entry.categoryId ?? ""}
            onChange={(event) =>
              onQuickClassify(entry, {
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

        <div className="entity-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => onEdit(entry)}
            disabled={busy}
          >
            Editar
          </button>
          <button
            type="button"
            className="danger-button"
            onClick={() => onRequestDelete(entry.id)}
            disabled={busy}
          >
            Excluir
          </button>
        </div>
      </div>

      {isConfirmingDelete && (
        <div className="confirm-delete-bar">
          <span>
            Excluir definitivamente <strong>{entry.description}</strong>? O
            saldo da Conta Bancária será recalculado imediatamente.
            {entry.source === "ofx"
              ? " Lançamentos importados excluídos poderão retornar em futuras importações OFX."
              : ""}
          </span>
          <div className="entity-actions">
            <button
              type="button"
              className="danger-button"
              onClick={() => onConfirmDelete(entry)}
              disabled={busy}
            >
              Confirmar exclusão
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={onCancelDelete}
              disabled={busy}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
