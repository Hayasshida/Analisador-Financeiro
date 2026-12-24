import type { SqlExecutor } from "../../database";
import {
  assertBankAccountForUser,
  findEntryByIdForUser,
} from "./entry-helpers";
import { assertOptionalLinkedEntityForUser } from "./linked-entity-helpers";
import { parseOfxDocument } from "./ofx-parser";
import type {
  App,
  ConfirmOfxImportInput,
  Entry,
  OfxImportPreview,
  OfxImportResult,
  OfxPreviewDuplicateItem,
  OfxPreviewItem,
  PreviewOfxImportInput,
  User,
} from "./types";

const ARCHIVED_OFX_ACCOUNT_MESSAGE =
  "Não é possível realizar Importação OFX em uma Conta Bancária arquivada.";

export function createOfxImportService(
  db: SqlExecutor,
  requireCurrentUser: () => User,
): App["ofxImport"] {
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
      const bankAccountId = await assertBankAccountForUser(
        db,
        user.id,
        input.bankAccountId,
        {
          requireActive: true,
          archivedMessage: ARCHIVED_OFX_ACCOUNT_MESSAGE,
        },
      );

      const parsed = await parseOfxDocument(input.bytes);
      const existingKeys = await loadExistingImportKeys(
        db,
        user.id,
        bankAccountId,
      );
      const seenNewKeys = new Set<string>();
      const newItems: OfxPreviewItem[] = [];
      const duplicateItems: OfxPreviewDuplicateItem[] = [];

      for (const item of parsed.entries) {
        if (existingKeys.has(item.importKey)) {
          duplicateItems.push({
            ...item,
            duplicateReason: "already_imported",
          });
          continue;
        }
        if (seenNewKeys.has(item.importKey)) {
          duplicateItems.push({
            ...item,
            duplicateReason: "duplicate_in_file",
          });
          continue;
        }

        seenNewKeys.add(item.importKey);
        newItems.push({ ...item });
      }

      return {
        bankAccountId,
        ofxVersion: parsed.ofxVersion,
        detectedEncoding: parsed.detectedEncoding,
        totalItems: parsed.entries.length,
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
        const bankAccountId = await assertBankAccountForUser(
          tx,
          user.id,
          input.bankAccountId,
          {
            requireActive: true,
            archivedMessage: ARCHIVED_OFX_ACCOUNT_MESSAGE,
          },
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

        for (const item of parsed.entries) {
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

          const created = await findEntryByIdForUser(tx, user.id, id);
          if (created) {
            importedEntries.push(created);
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
