import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import {
  createTieredRateLimiter,
  rejectDangerousPayloadKeys,
  securityHeaders,
} from "./securityMiddleware";

function mockReq(overrides: Partial<Request> = {}): Request {
  return {
    method: "POST",
    path: "/api/trpc/auth.login",
    ip: "203.0.113.10",
    body: {},
    query: {},
    headers: {},
    ...overrides,
  } as Request;
}

function mockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: unknown;
  const res = {
    setHeader(name: string, val: string) {
      headers[name.toLowerCase()] = String(val);
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      jsonBody = body;
      return this;
    },
  } as unknown as Response;
  return {
    res,
    headers,
    getStatus: () => statusCode,
    getJson: () => jsonBody,
  };
}

describe("securityMiddleware", () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it("sets hardened security headers including HSTS in production", () => {
    const mw = securityHeaders(true);
    const { res, headers } = mockRes();
    const next = vi.fn();

    mw(mockReq(), res, next);

    expect(next).toHaveBeenCalledOnce();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["strict-transport-security"]).toContain("max-age=31536000");
  });

  it("enforces tiered rate limits and returns 429 with Retry-After", () => {
    process.env.NODE_ENV = "production";
    const limiter = createTieredRateLimiter([
      {
        name: "auth",
        max: 2,
        windowMs: 60_000,
        match: req => req.path.includes("auth.login"),
      },
      {
        name: "global",
        max: 5,
        windowMs: 60_000,
        match: () => true,
      },
    ]);

    const next = vi.fn();
    // 1st and 2nd auth attempts pass
    limiter(mockReq({ path: "/api/trpc/auth.login" }), mockRes().res, next);
    limiter(mockReq({ path: "/api/trpc/auth.login" }), mockRes().res, next);
    expect(next).toHaveBeenCalledTimes(2);

    // 3rd auth attempt blocked with 429
    const blocked = mockRes();
    limiter(mockReq({ path: "/api/trpc/auth.login" }), blocked.res, next);
    expect(blocked.getStatus()).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
    expect(next).toHaveBeenCalledTimes(2);

    // Health checks remain exempt
    limiter(mockReq({ path: "/api/health" }), mockRes().res, next);
    expect(next).toHaveBeenCalledTimes(3);
  });

  it("blocks NoSQL operators and prototype pollution keys in body/query", () => {
    const next = vi.fn();

    // Valid normal tRPC payload passes
    rejectDangerousPayloadKeys(
      mockReq({ body: { "0": { json: { email: "a@b.com" } } } }),
      mockRes().res,
      next
    );
    expect(next).toHaveBeenCalledTimes(1);

    // Mongo operator blocked
    const nosqlRes = mockRes();
    rejectDangerousPayloadKeys(
      mockReq({ body: { email: { $ne: null } } }),
      nosqlRes.res,
      next
    );
    expect(nosqlRes.getStatus()).toBe(400);
    expect(next).toHaveBeenCalledTimes(1);

    // Prototype pollution blocked in query
    const protoRes = mockRes();
    rejectDangerousPayloadKeys(
      mockReq({ query: JSON.parse('{"__proto__":{"isAdmin":true}}') }),
      protoRes.res,
      next
    );
    expect(protoRes.getStatus()).toBe(400);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
