import type { NextFunction, Request, Response } from "express";

interface BucketEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitTier {
  name: string;
  max: number;
  windowMs: number;
  /** Return true if this request falls into this tier. */
  match: (req: Request) => boolean;
}

const MAX_BUCKETS = 25_000;
const PRUNE_INTERVAL_OPS = 250;

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_INSPECT_DEPTH = 10;
const MAX_INSPECT_NODES = 1_500;

function extractClientIp(req: Request): string {
  // Express handles X-Forwarded-For safely when app.set("trust proxy", 1) is enabled.
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  return ip.slice(0, 80);
}

/**
 * Resolves tRPC procedure path(s) from either single or batched requests,
 * e.g. /api/trpc/auth.login,telemetry.trackPageView -> ["auth.login", "telemetry.trackPageView"].
 */
function getTrpcProcedures(req: Request): string[] {
  const path = req.path || "";
  if (!path.startsWith("/api/trpc/")) return [];
  const raw = path.slice("/api/trpc/".length).split("?")[0];
  if (!raw) return [];
  return raw
    .split(",")
    .map(p => p.trim())
    .filter(Boolean);
}

function hasAnyProcedure(req: Request, targets: string[]): boolean {
  const procs = getTrpcProcedures(req);
  if (procs.length === 0) return false;
  return procs.some(proc => targets.includes(proc));
}

export const DEFAULT_RATE_LIMIT_TIERS: RateLimitTier[] = [
  {
    name: "auth",
    max: 15,
    windowMs: 5 * 60 * 1000, // 15 attempts / 5 min / IP (plus stricter 5/5m Mongo limiter per IP+email)
    match: req =>
      hasAnyProcedure(req, [
        "auth.login",
        "auth.signup",
        "auth.setupAdmin",
        "auth.requestPasswordReset",
        "auth.resetPassword",
      ]),
  },
  {
    name: "feedback",
    max: 8,
    windowMs: 10 * 60 * 1000, // 8 submissions / 10 min / IP
    match: req => hasAnyProcedure(req, ["telemetry.submitFeedback"]),
  },
  {
    name: "newsletter",
    max: 5,
    windowMs: 10 * 60 * 1000, // 5 newsletter signups / 10 min / IP
    match: req => hasAnyProcedure(req, ["system.subscribeUpdates"]),
  },
  {
    name: "billing",
    max: 20,
    windowMs: 5 * 60 * 1000, // 20 checkout / sales requests / 5 min / IP
    match: req =>
      hasAnyProcedure(req, [
        "billing.prepareRegistrationOrder",
        "billing.completeRegistrationPayment",
        "billing.createOrder",
        "billing.verifyPayment",
        "billing.contactSales",
      ]),
  },
  {
    name: "client_error",
    max: 30,
    windowMs: 5 * 60 * 1000, // 30 error logs / 5 min / IP
    match: req => hasAnyProcedure(req, ["telemetry.reportClientError"]),
  },
  {
    name: "page_view",
    max: 120,
    windowMs: 60 * 1000, // 120 tracked views / min / IP
    match: req => hasAnyProcedure(req, ["telemetry.trackPageView"]),
  },
  {
    name: "api_global",
    max: 300,
    windowMs: 60 * 1000, // 300 general requests / min / IP
    match: () => true,
  },
];

function isExemptPath(req: Request): boolean {
  if (req.method === "OPTIONS") return true;
  const p = req.path || "";
  return (
    p === "/" || p === "/health" || p === "/api/health" || p === "/api/ping"
  );
}

export function createTieredRateLimiter(
  tiers: RateLimitTier[] = DEFAULT_RATE_LIMIT_TIERS
) {
  const buckets = new Map<string, BucketEntry>();
  let ops = 0;

  function prune(now: number) {
    for (const [key, entry] of buckets) {
      if (entry.resetAt <= now) buckets.delete(key);
    }
    while (buckets.size > MAX_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }

  return function tieredRateLimiter(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    if (process.env.NODE_ENV === "test" || isExemptPath(req)) {
      next();
      return;
    }

    const tier =
      tiers.find(t => t.match(req)) ?? tiers[tiers.length - 1];
    if (!tier) {
      next();
      return;
    }

    const now = Date.now();
    if (++ops % PRUNE_INTERVAL_OPS === 0 || buckets.size >= MAX_BUCKETS) {
      prune(now);
    }

    const ip = extractClientIp(req);
    const key = `${tier.name}:${ip}`;
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + tier.windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, tier.max - entry.count);
    const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));

    res.setHeader("RateLimit-Limit", String(tier.max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(retryAfterSec));

    if (entry.count > tier.max) {
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: "TOO_MANY_REQUESTS",
        message: `Too many requests. Please try again in ${retryAfterSec} seconds.`,
      });
      return;
    }

    next();
  };
}

/**
 * Applies defensive HTTP security headers on every API response.
 */
export function securityHeaders(isProduction: boolean) {
  return function applySecurityHeaders(
    _req: Request,
    res: Response,
    next: NextFunction
  ) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=(), payment=(), usb=()"
    );
    if (isProduction) {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains; preload"
      );
    }
    next();
  };
}

function findDangerousKey(
  value: unknown,
  state: { nodes: number },
  depth = 0
): string | null {
  if (value === null || typeof value !== "object") return null;
  if (depth > MAX_INSPECT_DEPTH) return "MAX_DEPTH_EXCEEDED";

  state.nodes += 1;
  if (state.nodes > MAX_INSPECT_NODES) return "MAX_NODES_EXCEEDED";

  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findDangerousKey(item, state, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key) || key.startsWith("$")) {
      return key;
    }
    const hit = findDangerousKey(
      (value as Record<string, unknown>)[key],
      state,
      depth + 1
    );
    if (hit) return hit;
  }
  return null;
}

/**
 * Blocks prototype-pollution keys (__proto__, constructor, prototype)
 * and MongoDB operator keys ($where, $ne, $gt, etc.) in request payloads.
 */
export function rejectDangerousPayloadKeys(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const bodyHit = findDangerousKey(req.body, { nodes: 0 });
  if (bodyHit) {
    res.status(400).json({
      error: "BAD_REQUEST",
      message: "Invalid payload structure rejected for security.",
    });
    return;
  }

  const queryHit = findDangerousKey(req.query, { nodes: 0 });
  if (queryHit) {
    res.status(400).json({
      error: "BAD_REQUEST",
      message: "Invalid query parameter rejected for security.",
    });
    return;
  }

  next();
}
