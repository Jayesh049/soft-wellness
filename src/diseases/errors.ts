/**
 * Errors a disease prediction or an upload can raise on purpose.
 *
 * Each carries an HTTP status and a stable `code` so the API can answer
 * honestly instead of returning a made-up result: bad input is a 400, a file
 * of the wrong type is a 415, a file that is too long to process is a 422, a
 * model that cannot be served is a 503.
 */

/** Something with a status and a code the API may show the caller as is. */
export function isClientFacingError(e: unknown): e is Error & { status: number; code: string } {
  return e instanceof Error && typeof (e as { status?: unknown }).status === "number" && typeof (e as { code?: unknown }).code === "string";
}

export class UnsupportedMediaTypeError extends Error {
  readonly code = "unsupported_media_type";
  readonly status = 415;
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedMediaTypeError";
  }
}

export class UnprocessableInputError extends Error {
  readonly code = "unprocessable_input";
  readonly status = 422;
  constructor(message: string) {
    super(message);
    this.name = "UnprocessableInputError";
  }
}

export class ValidationError extends Error {
  readonly code = "invalid_input";
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export class ModelUnavailableError extends Error {
  readonly code = "model_unavailable";
  readonly status = 503;
  constructor(
    readonly slug: string,
    message: string
  ) {
    super(message);
    this.name = "ModelUnavailableError";
  }
}
