import { AppError } from "../packages/finance-app";

export function getErrorMessage(error: unknown): string {
  if (error instanceof AppError) {
    return error.message;
  }
  return "Ocorreu um erro inesperado. Tente novamente.";
}
