import { describe, expect, it, vi, afterEach } from "vitest";
import {
  isKeepAliveEnabled,
  parseKeepAliveIntervalMinutes,
  pingKeepAliveTargets,
  resolveKeepAliveUrls,
  startKeepAliveScheduler,
  stopKeepAliveScheduler,
} from "./keepAlive";

describe("Keep-Alive Scheduler & URL Resolution", () => {
  afterEach(() => {
    stopKeepAliveScheduler();
    vi.restoreAllMocks();
  });

  it("defaults interval to 10 minutes and clamps out-of-range values", () => {
    expect(parseKeepAliveIntervalMinutes({} as NodeJS.ProcessEnv)).toBe(10);
    expect(
      parseKeepAliveIntervalMinutes({
        KEEP_ALIVE_INTERVAL_MINUTES: "10",
      } as NodeJS.ProcessEnv)
    ).toBe(10);
    expect(
      parseKeepAliveIntervalMinutes({
        KEEP_ALIVE_INTERVAL_MINUTES: "0",
      } as NodeJS.ProcessEnv)
    ).toBe(10);
    expect(
      parseKeepAliveIntervalMinutes({
        KEEP_ALIVE_INTERVAL_MINUTES: "120",
      } as NodeJS.ProcessEnv)
    ).toBe(60);
  });

  it("resolves Render external URL, frontend URL, and explicit KEEP_ALIVE_URLS without duplicates", () => {
    const urls = resolveKeepAliveUrls({
      RENDER_EXTERNAL_URL: "https://nexcore-backend-z808.onrender.com",
      FRONTEND_URL: "https://nexcore-frontend.onrender.com/",
      KEEP_ALIVE_URLS:
        "https://nexcore-backend-z808.onrender.com/api/ping, https://custom.example.com/health",
    } as NodeJS.ProcessEnv);

    expect(urls).toEqual([
      "https://nexcore-backend-z808.onrender.com/api/ping",
      "https://custom.example.com/health",
      "https://nexcore-frontend.onrender.com/api/ping",
    ]);
  });

  it("ignores localhost FRONTEND_URL unless explicitly listed", () => {
    const urls = resolveKeepAliveUrls({
      FRONTEND_URL: "http://localhost:3000",
    } as NodeJS.ProcessEnv);
    expect(urls).toEqual([]);
  });

  it("enables automatically in production on Render and stays disabled in test env", () => {
    expect(
      isKeepAliveEnabled({
        NODE_ENV: "test",
        KEEP_ALIVE_ENABLED: "true",
      } as NodeJS.ProcessEnv)
    ).toBe(false);
    expect(
      isKeepAliveEnabled({
        NODE_ENV: "production",
        RENDER: "true",
      } as NodeJS.ProcessEnv)
    ).toBe(true);
    expect(
      isKeepAliveEnabled({
        NODE_ENV: "production",
        RENDER: "true",
        KEEP_ALIVE_ENABLED: "false",
      } as NodeJS.ProcessEnv)
    ).toBe(false);
    expect(
      isKeepAliveEnabled({ NODE_ENV: "development" } as NodeJS.ProcessEnv)
    ).toBe(false);
  });

  it("records ping success and failure telemetry safely without crashing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200 } as Response)
      .mockRejectedValueOnce(new Error("timeout"));
    vi.stubGlobal("fetch", fetchMock);

    startKeepAliveScheduler({
      NODE_ENV: "production",
      KEEP_ALIVE_ENABLED: "true",
      KEEP_ALIVE_INTERVAL_MINUTES: "12",
      KEEP_ALIVE_URLS:
        "https://svc-a.onrender.com/api/ping,https://svc-b.onrender.com/api/ping",
    } as NodeJS.ProcessEnv);

    const status = await pingKeepAliveTargets();
    expect(status.enabled).toBe(true);
    expect(status.intervalMinutes).toBe(12);
    expect(status.targets).toHaveLength(2);
    expect(status.targets[0]?.lastStatus).toBe(200);
    expect(status.targets[0]?.lastError).toBeNull();
    expect(status.targets[1]?.lastStatus).toBeNull();
    expect(status.targets[1]?.lastError).toContain("timeout");
  });
});
