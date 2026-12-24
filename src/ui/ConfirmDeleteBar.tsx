import type { ReactNode } from "react";

interface ConfirmDeleteBarProps {
  readonly disabled: boolean;
  readonly deleting: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly children: ReactNode;
}

export function ConfirmDeleteBar({
  disabled,
  deleting,
  onConfirm,
  onCancel,
  children,
}: ConfirmDeleteBarProps) {
  return (
    <div className="confirm-delete-bar">
      <span>{children}</span>
      <div className="entity-actions">
        <button
          type="button"
          className="danger-button"
          onClick={onConfirm}
          disabled={disabled}
        >
          {deleting ? "Excluindo..." : "Confirmar exclusão"}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={onCancel}
          disabled={disabled}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
