export type FieldErrors = Record<string, string[] | undefined>;

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Unauthorized = (msg = "You must be signed in.") => new AppError(401, "UNAUTHORIZED", msg);
export const Forbidden = (msg = "You do not have permission to perform this action.") =>
  new AppError(403, "FORBIDDEN", msg);
export const NotFound = (what = "Record") => new AppError(404, "NOT_FOUND", `${what} not found.`);
export const Conflict = (msg: string, fieldErrors?: FieldErrors) => new AppError(409, "CONFLICT", msg, fieldErrors);
export const BadRequest = (msg: string, fieldErrors?: FieldErrors) =>
  new AppError(400, "VALIDATION_ERROR", msg, fieldErrors);
export const TooManyRequests = (msg = "Too many attempts. Please try again later.") =>
  new AppError(429, "RATE_LIMITED", msg);
