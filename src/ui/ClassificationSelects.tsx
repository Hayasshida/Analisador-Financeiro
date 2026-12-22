import type {
  Category,
  ClassifyEntryInput,
  Person,
} from "../packages/finance-app";

interface ClassificationSelectsProps {
  readonly description: string;
  readonly personId: string | null;
  readonly categoryId: string | null;
  readonly people: readonly Person[];
  readonly categories: readonly Category[];
  readonly disabled: boolean;
  readonly onChange: (patch: ClassifyEntryInput) => void;
}

export function ClassificationSelects({
  description,
  personId,
  categoryId,
  people,
  categories,
  disabled,
  onChange,
}: ClassificationSelectsProps) {
  return (
    <div className="entry-inline-classify">
      <select
        className="inline-select"
        aria-label={`Pessoa de ${description}`}
        value={personId ?? ""}
        onChange={(event) =>
          onChange({ personId: event.target.value || null })
        }
        disabled={disabled}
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
        aria-label={`Categoria de ${description}`}
        value={categoryId ?? ""}
        onChange={(event) =>
          onChange({ categoryId: event.target.value || null })
        }
        disabled={disabled}
      >
        <option value="">Sem Categoria</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
    </div>
  );
}
