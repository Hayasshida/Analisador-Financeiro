export type AppErrorCode =
  | "VALIDATION_ERROR"
  | "USERNAME_ALREADY_EXISTS"
  | "ALREADY_EXISTS"
  | "CONFLICT"
  | "INVALID_CREDENTIALS"
  | "UNAUTHENTICATED"
  | "NOT_FOUND";

export class AppError extends Error {
  readonly code: AppErrorCode;

  constructor(code: AppErrorCode, message: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}
