// Equivalent of application.yaml + AppPropertiesBackend in the Java service.
// Same env var names so the existing Helm/Flux config can be reused unchanged.

export interface BackendConfig {
  url: string;
  path: string;
  cjscppuid: string;
  timeoutMs: number;
}

export interface Config {
  port: number;
  host: string;
  applicationName: string;
  logLevel: string;
  backend: BackendConfig;
}

const DEFAULT_CJSCPPUID = '00000000-0000-0000-0000-000000000000';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const config: Config = {
    port: Number(env.SERVER_PORT ?? env.PORT ?? 4550),
    host: env.HOST ?? '0.0.0.0',
    applicationName: env.APPLICATION_NAME ?? 'service-cp-caseadmin-case-urn-mapper',
    logLevel: env.LOG_LEVEL ?? 'info',
    backend: {
      url: env.CP_BACKEND_URL ?? 'http://localhost:8081',
      path: env.CASE_URN_MAPPER_PATH ?? '/system-id-mapper-api/rest/systemid/mappings',
      cjscppuid: env.CJSCPPUID ?? DEFAULT_CJSCPPUID,
      // RestTemplate in the Java service had no timeout at all; bound it here.
      timeoutMs: Number(env.CP_BACKEND_TIMEOUT_MS ?? 30_000),
    },
  };

  // The Java service only logged an error for blank values and then failed on every request.
  // Fail at startup instead.
  for (const [name, value] of [
    ['CP_BACKEND_URL', config.backend.url],
    ['CASE_URN_MAPPER_PATH', config.backend.path],
    ['CJSCPPUID', config.backend.cjscppuid],
  ] as const) {
    if (!value.trim()) {
      throw new Error(`${name} must not be blank`);
    }
  }
  // An empty SERVER_PORT would otherwise become port 0, a random free port.
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new Error(`Invalid port: ${env.SERVER_PORT ?? env.PORT}`);
  }
  if (!Number.isFinite(config.backend.timeoutMs) || config.backend.timeoutMs <= 0) {
    throw new Error(`Invalid CP_BACKEND_TIMEOUT_MS: ${env.CP_BACKEND_TIMEOUT_MS}`);
  }
  new URL(config.backend.url); // throws on a malformed URL

  return config;
}
