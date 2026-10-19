// Equivalent of Spring's ResponseStatusException / HttpClientErrorException / HttpServerErrorException:
// an error that carries the HTTP status the API should respond with.
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'HttpError';
  }
}
