import { useCallback, useEffect, useMemo, useState } from "react";
import type { FilePicker, PickedFile } from "../packages/file-picker";
import type {
  App,
  BankAccount,
  Category,
  ClassifyEntryInput,
  OfxImportPreview,
  OfxImportResult,
  Person,
} from "../packages/finance-app";
import { formatBankAccountLabel } from "./bank-account-label";
import { getErrorMessage } from "./error-message";
import { OfxPreviewSection } from "./OfxPreviewSection";

interface OfxImportPanelProps {
  readonly app: App;
  readonly filePicker: FilePicker;
}

const OFX_FILE_PICK_OPTIONS = {
  title: "Selecionar extrato OFX",
  filters: [{ name: "Extratos OFX", extensions: ["ofx", "OFX"] }],
} as const;

function formatImportSuccessMessage(result: OfxImportResult): string {
  const importedCount = result.importedEntries.length;
  const skippedCount = result.skippedDuplicatesCount;
  const importedText =
    importedCount === 1
      ? "1 novo Lançamento gravado"
      : `${importedCount} novos Lançamentos gravados`;

  if (skippedCount === 0) {
    return `Importação OFX concluída: ${importedText}.`;
  }

  const skippedText =
    skippedCount === 1
      ? "1 duplicado ignorado"
      : `${skippedCount} duplicados ignorados`;
  return `Importação OFX concluída: ${importedText} e ${skippedText}.`;
}

function getFilePickErrorMessage(error: unknown): string {
  const details =
    error instanceof Error
      ? error.message.trim()
      : typeof error === "string"
        ? error.trim()
        : "";
  if (details) {
    return `Não foi possível ler o arquivo OFX selecionado: ${details}`;
  }
  return "Não foi possível ler o arquivo OFX selecionado.";
}

export function OfxImportPanel({ app, filePicker }: OfxImportPanelProps) {
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedBankAccountId, setSelectedBankAccountId] = useState("");
  const [selectedFile, setSelectedFile] = useState<PickedFile | null>(null);
  const [preview, setPreview] = useState<OfxImportPreview | null>(null);
  const [classifications, setClassifications] = useState<
    Record<string, ClassifyEntryInput>
  >({});

  const [picking, setPicking] = useState(false);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const selectedAccountName = useMemo(() => {
    const account = accounts.find((item) => item.id === selectedBankAccountId);
    return account ? formatBankAccountLabel(account) : "Conta Bancária";
  }, [accounts, selectedBankAccountId]);

  const resetImportSession = useCallback(() => {
    setSelectedFile(null);
    setPreview(null);
    setClassifications({});
  }, []);

  // Single cancellation-safe load of active Contas Bancárias, Pessoas, and Categorias
  useEffect(() => {
    let active = true;
    setLoadError(null);
    void reloadTick;

    Promise.all([
      app.bankAccounts.list({ status: "active" }),
      app.people.list(),
      app.categories.list(),
    ])
      .then(([loadedAccounts, loadedPeople, loadedCategories]) => {
        if (!active) {
          return;
        }
        setAccounts(loadedAccounts);
        setPeople(loadedPeople);
        setCategories(loadedCategories);
        setSelectedBankAccountId((current) => {
          if (
            current &&
            loadedAccounts.some((account) => account.id === current)
          ) {
            return current;
          }
          return loadedAccounts[0]?.id ?? "";
        });
        setHasLoaded(true);
      })
      .catch((error) => {
        if (active) {
          setLoadError(getErrorMessage(error));
          setHasLoaded(true);
        }
      });

    return () => {
      active = false;
    };
  }, [app, reloadTick]);

  // Cancellation-safe OFX preview whenever selectedFile or selectedBankAccountId changes
  useEffect(() => {
    if (!selectedFile || !selectedBankAccountId) {
      setPreview(null);
      setLoadingPreview(false);
      return;
    }

    let active = true;
    setLoadingPreview(true);
    setErrorMessage(null);
    setClassifications({});

    app.ofxImport
      .preview({
        bankAccountId: selectedBankAccountId,
        bytes: selectedFile.bytes,
      })
      .then((result) => {
        if (active) {
          setPreview(result);
        }
      })
      .catch((error) => {
        if (active) {
          resetImportSession();
          setErrorMessage(getErrorMessage(error));
        }
      })
      .finally(() => {
        if (active) {
          setLoadingPreview(false);
        }
      });

    return () => {
      active = false;
    };
  }, [app, selectedFile, selectedBankAccountId, resetImportSession]);

  const busy = picking || loadingPreview || confirming;
  const activePreview =
    selectedFile &&
    preview &&
    !loadingPreview &&
    preview.bankAccountId === selectedBankAccountId
      ? preview
      : null;

  async function handleSelectFile() {
    if (!selectedBankAccountId) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setPicking(true);
    try {
      const picked = await filePicker.pickFile(OFX_FILE_PICK_OPTIONS);
      if (picked === null) {
        return;
      }
      setPreview(null);
      setClassifications({});
      setSelectedFile(picked);
    } catch (error) {
      resetImportSession();
      setErrorMessage(getFilePickErrorMessage(error));
    } finally {
      setPicking(false);
    }
  }

  function handleBankAccountChange(nextBankAccountId: string) {
    setSelectedBankAccountId(nextBankAccountId);
    setPreview(null);
    setClassifications({});
    setSuccessMessage(null);
  }

  function handleClassifyItem(importKey: string, patch: ClassifyEntryInput) {
    setClassifications((current) => {
      const existing = current[importKey] ?? {};
      return {
        ...current,
        [importKey]: {
          personId:
            patch.personId !== undefined ? patch.personId : existing.personId,
          categoryId:
            patch.categoryId !== undefined
              ? patch.categoryId
              : existing.categoryId,
        },
      };
    });
  }

  function handleCancelPreview() {
    resetImportSession();
    setErrorMessage(null);
  }

  async function handleConfirmImport() {
    if (!selectedFile || !activePreview) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setConfirming(true);
    try {
      const result = await app.ofxImport.confirm({
        bankAccountId: activePreview.bankAccountId,
        bytes: selectedFile.bytes,
        classifications,
      });
      resetImportSession();
      setReloadTick((current) => current + 1);
      setSuccessMessage(formatImportSuccessMessage(result));
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setConfirming(false);
    }
  }

  return (
    <>
      <section className="panel" aria-labelledby="ofx-import-heading">
        <div className="panel-header">
          <h1 id="ofx-import-heading">Importação OFX</h1>
        </div>
        <p className="panel-description">
          Selecione uma <strong>Conta Bancária</strong> ativa e escolha um
          extrato <code>.ofx</code> (OFX 1.x ou 2.x) para pré-visualizar novos{" "}
          <strong>Lançamentos</strong>, ignorar duplicados e classificar{" "}
          <strong>Pessoa</strong> e <strong>Categoria</strong> antes de gravar.
        </p>

        {!hasLoaded ? (
          <p className="muted-text entries-notice">
            Carregando Contas Bancárias...
          </p>
        ) : loadError ? (
          <p className="error-banner entries-notice" role="alert">
            {loadError}
          </p>
        ) : accounts.length === 0 ? (
          <p className="offline-notice entries-notice">
            Cadastre ao menos uma <strong>Conta Bancária</strong> ativa antes de
            realizar uma <strong>Importação OFX</strong>.
          </p>
        ) : (
          <div className="settings-form">
            <div className="form-grid entries-filters-row">
              <div className="field">
                <label htmlFor="ofx-bank-account">Conta Bancária</label>
                <select
                  id="ofx-bank-account"
                  value={selectedBankAccountId}
                  onChange={(event) =>
                    handleBankAccountChange(event.target.value)
                  }
                  disabled={busy}
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {formatBankAccountLabel(account)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field field--align-end">
                <button
                  type="button"
                  className="primary-button"
                  onClick={handleSelectFile}
                  disabled={busy || !selectedBankAccountId}
                >
                  {picking
                    ? "Abrindo seletor..."
                    : loadingPreview
                      ? "Lendo arquivo OFX..."
                      : "Selecionar arquivo OFX"}
                </button>
              </div>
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
          </div>
        )}
      </section>

      {selectedFile && activePreview && (
        <OfxPreviewSection
          fileName={selectedFile.name}
          bankAccountName={selectedAccountName}
          preview={activePreview}
          people={people}
          categories={categories}
          classifications={classifications}
          busy={busy}
          confirming={confirming}
          onClassifyItem={handleClassifyItem}
          onConfirm={handleConfirmImport}
          onCancel={handleCancelPreview}
        />
      )}
    </>
  );
}
