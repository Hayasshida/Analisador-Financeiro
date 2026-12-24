import {
  isUniqueConstraintError,
  type SqlExecutor,
  type SqlParam,
} from "../../database";
import {
  assertBankAccountForUser,
  ENTRY_SELECT_COLUMNS,
  type EntryRow,
  findEntryByIdForUser,
  mapEntryRow,
} from "./entry-helpers";
import { AppError } from "./errors";
import {
  assertValidIsoDate,
  getFinancialMonthWindow,
} from "./financial-month";
import { assertOptionalLinkedEntityForUser } from "./linked-entity-helpers";
import { normalizePtBrText } from "./pt-br-text";
import type {
  App,
  ClassifyEntryInput,
  CreateEntryInput,
  Entry,
  ListEntriesFilter,
  UpdateEntryInput,
  User,
} from "./types";

export const ARCHIVED_ENTRY_ACCOUNT_MESSAGE =
  "Não é possível registrar Lançamentos em uma Conta Bancária arquivada.";

function entryNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Lançamento não encontrado.");
}

export function validateEntryFields(input: CreateEntryInput | UpdateEntryInput): {
  readonly bankAccountId: string;
  readonly amountCents: number;
  readonly occurredOn: string;
  readonly description: string;
  readonly personId: string | null;
  readonly categoryId: string | null;
} {
  const bankAccountId = input.bankAccountId.trim();
  if (!bankAccountId) {
    throw new AppError("VALIDATION_ERROR", "Selecione uma Conta Bancária.");
  }

  if (!Number.isSafeInteger(input.amountCents) || input.amountCents === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe um valor válido diferente de R$ 0,00.",
    );
  }

  const occurredOn = assertValidIsoDate(input.occurredOn.trim());

  const description = input.description.trim();
  if (!description) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Informe a descrição do Lançamento.",
    );
  }

  return {
    bankAccountId,
    amountCents: input.amountCents,
    occurredOn,
    description,
    personId: input.personId ?? null,
    categoryId: input.categoryId ?? null,
  };
}

export function createEntryService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["entries"] {
  return {
    async list(filter?: ListEntriesFilter): Promise<Entry[]> {
      const user = requireCurrentUser();
      const conditions: string[] = ["user_id = $1"];
      const params: SqlParam[] = [user.id];

      const pushParam = (value: SqlParam): string => {
        params.push(value);
        return `$${params.length}`;
      };

      if (filter?.referenceMonth !== undefined) {
        const window = getFinancialMonthWindow(
          filter.referenceMonth,
          user.financialMonthStartDay,
        );
        const startPlaceholder = pushParam(window.startDate);
        const endPlaceholder = pushParam(window.endDate);
        conditions.push(
          `occurred_on >= ${startPlaceholder} AND occurred_on <= ${endPlaceholder}`,
        );
      }

      if (filter?.bankAccountId !== undefined) {
        const placeholder = pushParam(filter.bankAccountId);
        conditions.push(`bank_account_id = ${placeholder}`);
      }

      if (filter?.personId === null) {
        conditions.push("person_id IS NULL");
      } else if (filter?.personId !== undefined) {
        const placeholder = pushParam(filter.personId);
        conditions.push(`person_id = ${placeholder}`);
      }

      if (filter?.categoryId === null) {
        conditions.push("category_id IS NULL");
      } else if (filter?.categoryId !== undefined) {
        const placeholder = pushParam(filter.categoryId);
        conditions.push(`category_id = ${placeholder}`);
      }

      switch (filter?.classification) {
        case "pending":
          conditions.push("(person_id IS NULL OR category_id IS NULL)");
          break;
        case "missing_person":
          conditions.push("person_id IS NULL");
          break;
        case "missing_category":
          conditions.push("category_id IS NULL");
          break;
        case "all":
        case undefined:
          break;
      }

      const rows = await db.select<EntryRow>(
        `SELECT ${ENTRY_SELECT_COLUMNS}
         FROM entries
         WHERE ${conditions.join(" AND ")}
         ORDER BY occurred_on DESC, created_at DESC, id DESC`,
        params,
      );

      const entries = rows.map(mapEntryRow);
      const trimmedSearch = filter?.search?.trim() ?? "";
      if (!trimmedSearch) {
        return entries;
      }

      const needle = normalizePtBrText(trimmedSearch);
      return entries.filter((entry) =>
        normalizePtBrText(entry.description).includes(needle),
      );
    },

    async create(input: CreateEntryInput): Promise<Entry> {
      const user = requireCurrentUser();
      const validated = validateEntryFields(input);

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        await assertBankAccountForUser(tx, user.id, validated.bankAccountId, {
          requireActive: true,
          archivedMessage: ARCHIVED_ENTRY_ACCOUNT_MESSAGE,
        });
        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          validated.personId,
          "people",
          "Pessoa não encontrada.",
        );
        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          validated.categoryId,
          "categories",
          "Categoria não encontrada.",
        );

        await tx.execute(
          `INSERT INTO entries (
            id, user_id, bank_account_id, person_id, category_id,
            amount_cents, occurred_on, description, source, import_key,
            created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            id,
            user.id,
            validated.bankAccountId,
            validated.personId,
            validated.categoryId,
            validated.amountCents,
            validated.occurredOn,
            validated.description,
            "manual",
            null,
            now,
            now,
          ],
        );

        const created = await findEntryByIdForUser(tx, user.id, id);
        if (!created) {
          throw new Error("Failed to read created entry.");
        }
        return created;
      });
    },

    async update(id: string, input: UpdateEntryInput): Promise<Entry> {
      const user = requireCurrentUser();
      const validated = validateEntryFields(input);
      const now = new Date().toISOString();

      try {
        return await db.transaction(async (tx) => {
          const existing = await findEntryByIdForUser(tx, user.id, id);
          if (!existing) {
            throw entryNotFoundError();
          }

          const movingAccount =
            validated.bankAccountId !== existing.bankAccountId;
          await assertBankAccountForUser(tx, user.id, validated.bankAccountId, {
            requireActive: movingAccount,
            archivedMessage: ARCHIVED_ENTRY_ACCOUNT_MESSAGE,
          });
          await assertOptionalLinkedEntityForUser(
            tx,
            user.id,
            validated.personId,
            "people",
            "Pessoa não encontrada.",
          );
          await assertOptionalLinkedEntityForUser(
            tx,
            user.id,
            validated.categoryId,
            "categories",
            "Categoria não encontrada.",
          );

          await tx.execute(
            `UPDATE entries
             SET bank_account_id = $1,
                 person_id = $2,
                 category_id = $3,
                 amount_cents = $4,
                 occurred_on = $5,
                 description = $6,
                 updated_at = $7
             WHERE id = $8 AND user_id = $9`,
            [
              validated.bankAccountId,
              validated.personId,
              validated.categoryId,
              validated.amountCents,
              validated.occurredOn,
              validated.description,
              now,
              id,
              user.id,
            ],
          );

          const updated = await findEntryByIdForUser(tx, user.id, id);
          if (!updated) {
            throw entryNotFoundError();
          }
          return updated;
        });
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          throw new AppError(
            "CONFLICT",
            "Já existe um Lançamento importado com a mesma chave na Conta Bancária de destino.",
          );
        }
        throw error;
      }
    },

    async classify(id: string, input: ClassifyEntryInput): Promise<Entry> {
      const user = requireCurrentUser();
      const now = new Date().toISOString();

      return db.transaction(async (tx) => {
        const existing = await findEntryByIdForUser(tx, user.id, id);
        if (!existing) {
          throw entryNotFoundError();
        }

        const nextPersonId =
          input.personId !== undefined ? input.personId : existing.personId;
        const nextCategoryId =
          input.categoryId !== undefined
            ? input.categoryId
            : existing.categoryId;

        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          nextPersonId,
          "people",
          "Pessoa não encontrada.",
        );
        await assertOptionalLinkedEntityForUser(
          tx,
          user.id,
          nextCategoryId,
          "categories",
          "Categoria não encontrada.",
        );

        await tx.execute(
          `UPDATE entries
           SET person_id = $1,
               category_id = $2,
               updated_at = $3
           WHERE id = $4 AND user_id = $5`,
          [nextPersonId, nextCategoryId, now, id, user.id],
        );

        const updated = await findEntryByIdForUser(tx, user.id, id);
        if (!updated) {
          throw entryNotFoundError();
        }
        return updated;
      });
    },

    async delete(id: string): Promise<void> {
      const user = requireCurrentUser();
      const result = await db.execute(
        `DELETE FROM entries
         WHERE id = $1 AND user_id = $2`,
        [id, user.id],
      );
      if (result.rowsAffected === 0) {
        throw entryNotFoundError();
      }
    },
  };
}
