import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";
import type { Entry, EntrySource } from "./types";

export interface EntryRow {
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

export const ENTRY_SELECT_COLUMNS = `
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

export function mapEntryRow(row: EntryRow): Entry {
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

export async function findEntryByIdForUser(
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

export async function assertBankAccountForUser(
  executor: SqlExecutor,
  userId: string,
  bankAccountId: string,
  options: {
    readonly requireActive: boolean;
    readonly archivedMessage: string;
  },
): Promise<string> {
  const trimmed = bankAccountId.trim();
  if (!trimmed) {
    throw new AppError("VALIDATION_ERROR", "Selecione uma Conta Bancária.");
  }

  const rows = await executor.select<{
    id: string;
    archived_at: string | null;
  }>(
    `SELECT id, archived_at
     FROM bank_accounts
     WHERE id = $1 AND user_id = $2`,
    [trimmed, userId],
  );
  const account = rows[0];
  if (!account) {
    throw new AppError("NOT_FOUND", "Conta Bancária não encontrada.");
  }
  if (options.requireActive && account.archived_at !== null) {
    throw new AppError("VALIDATION_ERROR", options.archivedMessage);
  }
  return trimmed;
}

export async function assertOptionalLinkedEntityForUser(
  executor: SqlExecutor,
  userId: string,
  entityId: string | null,
  table: "people" | "categories",
  notFoundMessage: string,
  verifiedIds?: Set<string>,
): Promise<void> {
  if (entityId === null || verifiedIds?.has(entityId)) {
    return;
  }
  const rows = await executor.select<{ id: string }>(
    `SELECT id FROM ${table} WHERE id = $1 AND user_id = $2`,
    [entityId, userId],
  );
  if (rows.length === 0) {
    throw new AppError("NOT_FOUND", notFoundMessage);
  }
  verifiedIds?.add(entityId);
}
