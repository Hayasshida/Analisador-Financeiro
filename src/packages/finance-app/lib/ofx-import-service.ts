import type { SqlExecutor } from "../../database";
import { AppError } from "./errors";
import { parseOfxDocument } from "./ofx-parser";
import type {
  App,
  ConfirmOfxImportInput,
  Entry,
  EntrySource,
  OfxImportPreview,
  OfxImportResult,
  OfxPreviewItem,
  PreviewOfxImportInput,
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

export function createOfxImportService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["ofxImport"] {
  async function assertActiveBankAccountForUser(
    executor: SqlExecutor,
    userId: string,
    bankAccountId: string,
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
    if (account.archived_at !== null) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Não é possível realizar Importação OFX em uma Conta Bancária arquivada.",
      );
    }
    return trimmed;
  }

  async function assertOptionalLinkedEntityForUser(
    executor: SqlExecutor,
    userId: string,
    entityId: string | null,
    table: "people" | "categories",
    notFoundMessage: string,
    verifiedIds: Set<string>,
  ): Promise<void> {
    if (entityId === null || verifiedIds.has(entityId)) {
      return;
    }
    const rows = await executor.select<{ id: string }>(
      `SELECT id FROM ${table} WHERE id = $1 AND user_id = $2`,
      [entityId, userId],
    );
    if (rows.length === 0) {
      throw new AppError("NOT_FOUND", notFoundMessage);
    }
    verifiedIds.add(entityId);
  }

  async function loadExistingImportKeys(
    executor: SqlExecutor,
    userId: string,
    bankAccountId: string,
  ): Promise<Set<string>> {
    const rows = await executor.select<{ import_key: string }>(
      `SELECT import_key
       FROM entries
       WHERE user_id = $1
         AND bank_account_id = $2
         AND import_key IS NOT NULL`,
      [userId, bankAccountId],
    );
    return new Set(rows.map((row) => row.import_key));
  }

  return {
    async preview(input: PreviewOfxImportInput): Promise<OfxImportPreview> {
      const user = requireCurrentUser();
      const bankAccountId = await assertActiveBankAccountForUser(
        db,
        user.id,
        input.bankAccountId,
      );

      const parsed = await parseOfxDocument(input.bytes);
      const existingKeys = await loadExistingImportKeys(
        db,
        user.id,
        bankAccountId,
      );
      const seenNewKeys = new Set<string>();
      const newItems: OfxPreviewItem[] = [];
      const duplicateItems: OfxPreviewItem[] = [];

      for (const tx of parsed.transactions) {
        if (existingKeys.has(tx.importKey)) {
          duplicateItems.push({
            importKey: tx.importKey,
            fitId: tx.fitId,
            occurredOn: tx.occurredOn,
            amountCents: tx.amountCents,
            description: tx.description,
            status: "duplicate",
            duplicateReason: "already_imported",
          });
          continue;
        }
        if (seenNewKeys.has(tx.importKey)) {
          duplicateItems.push({
            importKey: tx.importKey,
            fitId: tx.fitId,
            occurredOn: tx.occurredOn,
            amountCents: tx.amountCents,
            description: tx.description,
            status: "duplicate",
            duplicateReason: "duplicate_in_file",
          });
          continue;
        }

        seenNewKeys.add(tx.importKey);
        newItems.push({
          importKey: tx.importKey,
          fitId: tx.fitId,
          occurredOn: tx.occurredOn,
          amountCents: tx.amountCents,
          description: tx.description,
          status: "new",
          duplicateReason: null,
        });
      }

      return {
        bankAccountId,
        ofxVersion: parsed.ofxVersion,
        detectedEncoding: parsed.detectedEncoding,
        totalTransactions: parsed.transactions.length,
        newItems,
        duplicateItems,
      };
    },

    async confirm(input: ConfirmOfxImportInput): Promise<OfxImportResult> {
      const user = requireCurrentUser();
      const parsed = await parseOfxDocument(input.bytes);
      const now = new Date().toISOString();
      const classifications = input.classifications ?? {};

      return db.transaction(async (tx) => {
        const bankAccountId = await assertActiveBankAccountForUser(
          tx,
          user.id,
          input.bankAccountId,
        );

        const existingKeys = await loadExistingImportKeys(
          tx,
          user.id,
          bankAccountId,
        );
        const seenKeys = new Set<string>(existingKeys);
        const verifiedPeople = new Set<string>();
        const verifiedCategories = new Set<string>();

        const importedEntries: Entry[] = [];
        let skippedDuplicatesCount = 0;

        for (const item of parsed.transactions) {
          if (seenKeys.has(item.importKey)) {
            skippedDuplicatesCount += 1;
            continue;
          }
          seenKeys.add(item.importKey);

          const classification = classifications[item.importKey];
          const personId = classification?.personId ?? null;
          const categoryId = classification?.categoryId ?? null;

          await assertOptionalLinkedEntityForUser(
            tx,
            user.id,
            personId,
            "people",
            "Pessoa não encontrada.",
            verifiedPeople,
          );
          await assertOptionalLinkedEntityForUser(
            tx,
            user.id,
            categoryId,
            "categories",
            "Categoria não encontrada.",
            verifiedCategories,
          );

          const id = crypto.randomUUID();
          await tx.execute(
            `INSERT INTO entries (
              id, user_id, bank_account_id, person_id, category_id,
              amount_cents, occurred_on, description, source, import_key,
              created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
            [
              id,
              user.id,
              bankAccountId,
              personId,
              categoryId,
              item.amountCents,
              item.occurredOn,
              item.description,
              "ofx",
              item.importKey,
              now,
              now,
            ],
          );

          const rows = await tx.select<EntryRow>(
            `SELECT id, user_id, bank_account_id, person_id, category_id,
                    amount_cents, occurred_on, description, source, import_key,
                    created_at, updated_at
             FROM entries
             WHERE id = $1 AND user_id = $2`,
            [id, user.id],
          );
          if (rows[0]) {
            importedEntries.push(mapEntryRow(rows[0]));
          }
        }

        return {
          bankAccountId,
          importedEntries,
          skippedDuplicatesCount,
        };
      });
    },
  };
}
