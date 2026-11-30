// Equivalent of Spring's ResponseStatusException / HttpClientErrorException / HttpServerErrorException:
// an error that carries the HTTP status the API should respond with. `expose` says whether the
// message is written for the caller; by default only 4xx messages are, and errors that describe the
// backend set it to false.
export class HttpError extends Error {
  readonly expose: boolean;

  constructor(
    readonly statusCode: number,
    message: string,
    options?: ErrorOptions & { expose?: boolean },
  ) {
    super(message, options);
    this.name = 'HttpError';
    this.expose = options?.expose ?? statusCode < 500;
  }
}
