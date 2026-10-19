import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

interface StubResponse {
  status: number;
  body?: unknown;
  delayMs?: number;
  headers?: Record<string, string>;
}

export interface RecordedRequest {
  url: string;
  headers: IncomingHttpHeaders;
}

// Minimal stand-in for WireMock: exact match on path + query string.
export class StubBackend {
  private readonly stubs = new Map<string, StubResponse>();
  readonly requests: RecordedRequest[] = [];
  private server?: Server;

  stub(pathAndQuery: string, response: StubResponse): void {
    this.stubs.set(pathAndQuery, response);
  }

  reset(): void {
    this.stubs.clear();
    this.requests.length = 0;
  }

  async start(): Promise<string> {
    this.server = createServer((req, res) => {
      this.requests.push({ url: req.url ?? '', headers: req.headers });
      const stub = this.stubs.get(req.url ?? '');
      if (!stub) {
        res.writeHead(404).end();
        return;
      }
      const send = () => {
        res.writeHead(stub.status, { 'Content-Type': 'application/json', ...stub.headers });
        res.end(
          stub.body === undefined ? undefined : typeof stub.body === 'string' ? stub.body : JSON.stringify(stub.body),
        );
      };
      if (stub.delayMs) setTimeout(send, stub.delayMs).unref();
      else send();
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }
}
