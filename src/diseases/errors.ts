/**
 * Errors a disease prediction can raise on purpose.
 *
 * Both carry an HTTP status and a stable `code` so the API can answer
 * honestly instead of returning a made-up result: bad input is a 400, a model
 * that cannot be served is a 503.
 */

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
