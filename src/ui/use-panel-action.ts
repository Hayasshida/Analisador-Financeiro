import { useCallback, useState } from "react";
import { getErrorMessage } from "./error-message";

interface RunPanelActionOptions {
  readonly successMessage?: string;
  readonly onSuccess?: () => void;
  readonly onFinally?: () => void;
}

export function usePanelAction<TAction extends string>() {
  const [pendingAction, setPendingAction] = useState<"idle" | TAction>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const clearFeedback = useCallback(() => {
    setErrorMessage(null);
    setSuccessMessage(null);
  }, []);

  const runAction = useCallback(
    async (
      actionKind: TAction,
      action: () => Promise<void>,
      options?: RunPanelActionOptions,
    ): Promise<void> => {
      setErrorMessage(null);
      setSuccessMessage(null);
      setPendingAction(actionKind);
      try {
        await action();
        options?.onSuccess?.();
        if (options?.successMessage !== undefined) {
          setSuccessMessage(options.successMessage);
        }
      } catch (error) {
        setErrorMessage(getErrorMessage(error));
      } finally {
        setPendingAction("idle");
        options?.onFinally?.();
      }
    },
    [],
  );

  return {
    pendingAction,
    isBusy: pendingAction !== "idle",
    errorMessage,
    successMessage,
    setErrorMessage,
    clearFeedback,
    runAction,
  };
}
