import { useMemo, type ReactNode } from "react";
import { shiftReferenceMonth } from "../packages/finance-app";
import { formatIsoDatePtBr, tryGetFinancialMonthWindow } from "./dates";

interface FinancialMonthNavigatorProps {
  readonly header: ReactNode;
  readonly description?: ReactNode;
  readonly referenceMonth: string;
  readonly financialMonthStartDay: number;
  readonly onChangeReferenceMonth: (referenceMonth: string) => void;
  readonly allowEmpty?: boolean;
  readonly disabled?: boolean;
  readonly navAriaLabel: string;
  readonly inputId: string;
  readonly previewClassName?: string;
  readonly emptyPreview?: ReactNode;
}

export function FinancialMonthNavigator({
  header,
  description,
  referenceMonth,
  financialMonthStartDay,
  onChangeReferenceMonth,
  allowEmpty = false,
  disabled = false,
  navAriaLabel,
  inputId,
  previewClassName,
  emptyPreview,
}: FinancialMonthNavigatorProps) {
  const activeWindow = useMemo(
    () => tryGetFinancialMonthWindow(referenceMonth, financialMonthStartDay),
    [referenceMonth, financialMonthStartDay],
  );

  function handleShiftMonth(delta: number) {
    if (!activeWindow) {
      return;
    }
    onChangeReferenceMonth(
      shiftReferenceMonth(activeWindow.referenceMonth, delta),
    );
  }

  const previewClasses = previewClassName
    ? `window-preview ${previewClassName}`
    : "window-preview";

  return (
    <>
      <div className="panel-header panel-header--spread">
        {header}

        <div className="month-nav" role="group" aria-label={navAriaLabel}>
          <button
            type="button"
            className="secondary-button"
            onClick={() => handleShiftMonth(-1)}
            disabled={disabled || !activeWindow}
          >
            Mês anterior
          </button>
          <div className="field field--inline">
            <label htmlFor={inputId} className="sr-only">
              Mês Financeiro
            </label>
            <input
              id={inputId}
              type="month"
              value={referenceMonth}
              onChange={(event) => {
                if (allowEmpty || event.target.value) {
                  onChangeReferenceMonth(event.target.value);
                }
              }}
              disabled={disabled}
            />
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => handleShiftMonth(1)}
            disabled={disabled || !activeWindow}
          >
            Próximo mês
          </button>
        </div>
      </div>

      {description}

      {activeWindow ? (
        <p className={previewClasses}>
          <strong>Mês Financeiro</strong> ({activeWindow.referenceMonth}, início
          dia {activeWindow.startDay}):{" "}
          <strong>
            {formatIsoDatePtBr(activeWindow.startDate)} até{" "}
            {formatIsoDatePtBr(activeWindow.endDate)}
          </strong>
          .
        </p>
      ) : emptyPreview ? (
        <p className={previewClasses}>{emptyPreview}</p>
      ) : null}
    </>
  );
}
