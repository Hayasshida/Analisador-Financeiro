import {
  isUniqueConstraintError,
  type SqlExecutor,
  type SqlParam,
} from "../../database";
import { AppError } from "./errors";
import {
  assertValidIsoDate,
  getFinancialMonthWindow,
} from "./financial-month";
import { normalizePtBrText } from "./named-entity-service";
import type {
  App,
  ClassifyEntryInput,
  CreateEntryInput,
  Entry,
  EntrySource,
  ListEntriesFilter,
  UpdateEntryInput,
  User,
} from "./types";

interface EntryRow {
  id: string;
  user_id: string;
  bank_account_id: string;
  person_id: string | null;
  category_id: string | null;
  amount_cents: number;
  occurred_on: string;
  description: string;
  source: EntrySource;
  import_key: string | null;
  created_at: string;
  updated_at: string;
}

const ENTRY_SELECT_COLUMNS = `
  id,
  user_id,
  bank_account_id,
  person_id,
  category_id,
  amount_cents,
  occurred_on,
  description,
  source,
  import_key,
  created_at,
  updated_at
`;

function mapEntryRow(row: EntryRow): Entry {
  return {
    id: row.id,
    userId: row.user_id,
    bankAccountId: row.bank_account_id,
    personId: row.person_id,
    categoryId: row.category_id,
    amountCents: row.amount_cents,
    occurredOn: row.occurred_on,
    description: row.description,
    source: row.source,
    importKey: row.import_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function entryNotFoundError(): AppError {
  return new AppError("NOT_FOUND", "Lançamento não encontrado.");
}

function validateEntryFields(input: CreateEntryInput | UpdateEntryInput): {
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
  async function findByIdForUser(
    executor: SqlExecutor,
    userId: string,
    id: string,
  ): Promise<Entry | null> {
    const rows = await executor.select<EntryRow>(
      `SELECT ${ENTRY_SELECT_COLUMNS}
       FROM entries
       WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    const row = rows[0];
    return row ? mapEntryRow(row) : null;
  }

  async function assertBankAccountForUser(
    executor: SqlExecutor,
    userId: string,
    bankAccountId: string,
    requireActive: boolean,
  ): Promise<void> {
    const rows = await executor.select<{
      id: string;
      archived_at: string | null;
    }>(
      `SELECT id, archived_at
       FROM bank_accounts
       WHERE id = $1 AND user_id = $2`,
      [bankAccountId, userId],
    );
    const account = rows[0];
    if (!account) {
      throw new AppError("NOT_FOUND", "Conta Bancária não encontrada.");
    }
    if (requireActive && account.archived_at !== null) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Não é possível registrar Lançamentos em uma Conta Bancária arquivada.",
      );
    }
  }

  async function assertOptionalLinkedEntityForUser(
    executor: SqlExecutor,
    userId: string,
    entityId: string | null,
    table: "people" | "categories",
    notFoundMessage: string,
  ): Promise<void> {
    if (entityId === null) {
      return;
    }
    const rows = await executor.select<{ id: string }>(
      `SELECT id FROM ${table} WHERE id = $1 AND user_id = $2`,
      [entityId, userId],
    );
    if (rows.length === 0) {
      throw new AppError("NOT_FOUND", notFoundMessage);
    }
  }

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
        await assertBankAccountForUser(tx, user.id, validated.bankAccountId, true);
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

        const created = await findByIdForUser(tx, user.id, id);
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
          const existing = await findByIdForUser(tx, user.id, id);
          if (!existing) {
            throw entryNotFoundError();
          }

          const movingAccount =
            validated.bankAccountId !== existing.bankAccountId;
          await assertBankAccountForUser(
            tx,
            user.id,
            validated.bankAccountId,
            movingAccount,
          );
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

          const updated = await findByIdForUser(tx, user.id, id);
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
        const existing = await findByIdForUser(tx, user.id, id);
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

        const updated = await findByIdForUser(tx, user.id, id);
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
