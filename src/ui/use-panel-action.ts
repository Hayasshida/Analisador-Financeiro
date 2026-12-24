import { useCallback, useState } from "react";
import { getErrorMessage } from "./error-message";

interface RunPanelActionOptions<TResult = void> {
  readonly successMessage?: string;
  readonly onSuccess?: (result: TResult) => void;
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
    async <TResult = void>(
      actionKind: TAction,
      action: () => Promise<TResult>,
      options?: RunPanelActionOptions<TResult>,
    ): Promise<void> => {
      setErrorMessage(null);
      setSuccessMessage(null);
      setPendingAction(actionKind);
      try {
        const result = await action();
        options?.onSuccess?.(result);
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
