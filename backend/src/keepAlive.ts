export interface KeepAliveTargetStatus {
  url: string;
  lastPingAt: string | null;
  lastStatus: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  totalPings: number;
}

export interface KeepAliveStatus {
  enabled: boolean;
  intervalMinutes: number;
  startedAt: string | null;
  nextPingAt: string | null;
  targets: KeepAliveTargetStatus[];
}

const DEFAULT_INTERVAL_MINUTES = 10;
const PING_TIMEOUT_MS = 10_000;

function normalizePingUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
      return null;
    if (!parsed.pathname || parsed.pathname === "/") {
      parsed.pathname = "/api/ping";
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveKeepAliveUrls(
  env: NodeJS.ProcessEnv = process.env
): string[] {
  const urls = new Set<string>();

  if (env.KEEP_ALIVE_URLS) {
    for (const part of env.KEEP_ALIVE_URLS.split(",")) {
      const normalized = normalizePingUrl(part);
      if (normalized) urls.add(normalized);
    }
  }

  if (env.RENDER_EXTERNAL_URL) {
    const normalized = normalizePingUrl(env.RENDER_EXTERNAL_URL);
    if (normalized) urls.add(normalized);
  }

  // Also keep the deployed frontend warm via Next.js proxy (/api/ping)
  if (
    env.FRONTEND_URL &&
    !env.FRONTEND_URL.includes("localhost") &&
    !env.FRONTEND_URL.includes("127.0.0.1")
  ) {
    const normalized = normalizePingUrl(env.FRONTEND_URL);
    if (normalized) urls.add(normalized);
  }

  return Array.from(urls);
}

export function isKeepAliveEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (env.NODE_ENV === "test") return false;
  if (env.KEEP_ALIVE_ENABLED === "false") return false;
  if (env.KEEP_ALIVE_ENABLED === "true") return true;
  return (
    env.NODE_ENV === "production" &&
    Boolean(env.RENDER || env.RENDER_EXTERNAL_URL)
  );
}

export function parseKeepAliveIntervalMinutes(
  env: NodeJS.ProcessEnv = process.env
): number {
  const parsed = Number(
    env.KEEP_ALIVE_INTERVAL_MINUTES || DEFAULT_INTERVAL_MINUTES
  );
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_INTERVAL_MINUTES;
  return Math.min(60, Math.round(parsed));
}

let timer: NodeJS.Timeout | null = null;
let state: KeepAliveStatus = {
  enabled: false,
  intervalMinutes: DEFAULT_INTERVAL_MINUTES,
  startedAt: null,
  nextPingAt: null,
  targets: [],
};

export function getKeepAliveStatus(): KeepAliveStatus {
  return {
    ...state,
    targets: state.targets.map(t => ({ ...t })),
  };
}

export async function pingKeepAliveTargets(): Promise<KeepAliveStatus> {
  const intervalMs = state.intervalMinutes * 60_000;
  state.nextPingAt = state.enabled
    ? new Date(Date.now() + intervalMs).toISOString()
    : null;

  await Promise.all(
    state.targets.map(async target => {
      const started = Date.now();
      target.totalPings += 1;
      target.lastPingAt = new Date().toISOString();
      try {
        const res = await fetch(target.url, {
          method: "GET",
          headers: { "x-nexcore-keepalive": "1" },
          signal: AbortSignal.timeout(PING_TIMEOUT_MS),
        });
        target.lastStatus = res.status;
        target.lastLatencyMs = Date.now() - started;
        target.lastError = res.ok ? null : `HTTP ${res.status}`;
      } catch (error) {
        target.lastStatus = null;
        target.lastLatencyMs = Date.now() - started;
        target.lastError =
          error instanceof Error
            ? error.message.slice(0, 160)
            : String(error).slice(0, 160);
      }
    })
  );

  return getKeepAliveStatus();
}

export function startKeepAliveScheduler(
  env: NodeJS.ProcessEnv = process.env
): KeepAliveStatus {
  stopKeepAliveScheduler();

  const enabled = isKeepAliveEnabled(env);
  const intervalMinutes = parseKeepAliveIntervalMinutes(env);
  const urls = resolveKeepAliveUrls(env);

  state = {
    enabled: enabled && urls.length > 0,
    intervalMinutes,
    startedAt: enabled && urls.length > 0 ? new Date().toISOString() : null,
    nextPingAt:
      enabled && urls.length > 0
        ? new Date(Date.now() + intervalMinutes * 60_000).toISOString()
        : null,
    targets: urls.map(url => ({
      url,
      lastPingAt: null,
      lastStatus: null,
      lastLatencyMs: null,
      lastError: null,
      totalPings: 0,
    })),
  };

  if (!state.enabled) {
    return getKeepAliveStatus();
  }

  const intervalMs = intervalMinutes * 60_000;
  timer = setInterval(() => {
    void pingKeepAliveTargets();
  }, intervalMs);

  // Do not hold the Node.js event loop open on graceful shutdown
  timer.unref();

  console.log(
    `[Nexcore Keep-Alive] Active every ${intervalMinutes}m for ${state.targets.map(t => t.url).join(", ")}`
  );

  return getKeepAliveStatus();
}

export function stopKeepAliveScheduler(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
