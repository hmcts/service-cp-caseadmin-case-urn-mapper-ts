// Runs src/server.ts as a process, as the container does, to check startup and shutdown logging.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { describe, expect, it } from 'vitest';

interface Run {
  code: number | null;
  lines: Record<string, unknown>[];
}

function startServer(env: Record<string, string>, whenListening?: (pid: number) => void): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/server.ts'], {
      env: { PATH: process.env.PATH, OTEL_SDK_DISABLED: 'true', HOST: '127.0.0.1', ...env },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString();
      if (whenListening && out.includes(' listening on ')) {
        whenListening(child.pid!);
        whenListening = undefined;
      }
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      const lines = out
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      resolve({ code, lines });
    });
  });
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

describe('server process', () => {
  it.each([
    ['an invalid port', { SERVER_PORT: 'abc' }, 'Invalid port: abc'],
    ['a blank CJSCPPUID', { CJSCPPUID: ' ' }, 'CJSCPPUID must not be blank'],
    ['an invalid LOG_LEVEL', { LOG_LEVEL: 'chatty' }, 'default level:chatty'],
  ])('logs a config failure (%s) as FATAL, flushed, and exits 1', async (_name, env, message) => {
    const { code, lines } = await startServer(env);
    expect(code).toBe(1);
    const fatal = lines.find((line) => line.level === 'FATAL');
    expect(fatal).toMatchObject({ logger_name: 'Application', message: 'Failed to start' });
    expect((fatal!.err as { message: string }).message).toContain(message);
  });

  it('logs a failure to listen as FATAL and exits 1', async () => {
    const port = await freePort();
    const blocker = createServer().listen(port, '127.0.0.1');
    try {
      const { code, lines } = await startServer({ SERVER_PORT: String(port) });
      expect(code).toBe(1);
      expect(lines.find((line) => line.level === 'FATAL')).toMatchObject({ message: 'Failed to start' });
    } finally {
      blocker.close();
    }
  });

  it('starts, then shuts down cleanly on SIGTERM', async () => {
    const port = await freePort();
    const { code, lines } = await startServer({ SERVER_PORT: String(port) }, (pid) => process.kill(pid, 'SIGTERM'));
    expect(code).toBe(0);
    expect(lines.map((line) => line.message)).toEqual([
      `Server listening at http://127.0.0.1:${port}`,
      `service-cp-caseadmin-case-urn-mapper listening on 127.0.0.1:${port}`,
      'Received SIGTERM, shutting down',
    ]);
    expect(lines.some((line) => line.level === 'FATAL' || line.level === 'ERROR')).toBe(false);
  });
});
