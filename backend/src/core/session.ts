import { COOKIE_NAME, ONE_DAY_MS } from "@shared/const";
import { ForbiddenError } from "@shared/_core/errors";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";
import * as db from "../db";
import type { User } from "../types";
import { ENV } from "./env";

export type SessionPayload = {
  openId: string;
  appId: string;
  name: string;
  sessionVersion?: number;
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

const LAST_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1000;
const lastSeenWriteCache = new Map<string, number>();

function touchLastSignedInThrottled(openId: string): void {
  const now = Date.now();
  const prev = lastSeenWriteCache.get(openId);
  if (prev !== undefined && now - prev < LAST_SEEN_WRITE_INTERVAL_MS) {
    return;
  }
  if (lastSeenWriteCache.size > 10_000) {
    lastSeenWriteCache.clear();
  }
  lastSeenWriteCache.set(openId, now);
  void db
    .upsertUser({
      openId,
      lastSignedIn: new Date(now),
    })
    .catch(() => undefined);
}

class SessionService {
  private parseCookies(cookieHeader: string | undefined): Map<string, string> {
    if (!cookieHeader) return new Map();
    const entries = Object.entries(parseCookieHeader(cookieHeader)).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string"
    );
    return new Map(entries);
  }

  private getSessionSecret() {
    const secret = ENV.cookieSecret;
    if (!secret) {
      throw new Error(
        "SESSION_SECRET is required to sign and verify session tokens."
      );
    }
    return new TextEncoder().encode(secret);
  }

  async createSessionToken(
    openId: string,
    options: {
      expiresInMs?: number;
      name?: string;
      sessionVersion?: number;
    } = {}
  ): Promise<string> {
    return this.signSession(
      {
        openId,
        appId: ENV.appId,
        name: options.name || "",
        sessionVersion: options.sessionVersion ?? 0,
      },
      options
    );
  }

  async signSession(
    payload: SessionPayload,
    options: { expiresInMs?: number } = {}
  ): Promise<string> {
    const issuedAt = Date.now();
    const expiresInMs = options.expiresInMs ?? ONE_DAY_MS;
    const expirationSeconds = Math.floor((issuedAt + expiresInMs) / 1000);

    return new SignJWT({
      openId: payload.openId,
      appId: payload.appId,
      name: payload.name,
      sessionVersion: payload.sessionVersion ?? 0,
    })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setExpirationTime(expirationSeconds)
      .sign(this.getSessionSecret());
  }

  async verifySession(
    cookieValue: string | undefined | null
  ): Promise<SessionPayload | null> {
    if (!cookieValue) return null;

    try {
      const { payload } = await jwtVerify(
        cookieValue,
        this.getSessionSecret(),
        {
          algorithms: ["HS256"],
        }
      );
      const { openId, appId, name, sessionVersion } = payload as Record<
        string,
        unknown
      >;

      if (
        !isNonEmptyString(openId) ||
        !isNonEmptyString(appId) ||
        appId !== ENV.appId ||
        typeof name !== "string"
      ) {
        return null;
      }

      return {
        openId,
        appId,
        name,
        sessionVersion:
          typeof sessionVersion === "number" ? sessionVersion : undefined,
      };
    } catch {
      return null;
    }
  }

  async authenticateRequest(req: Request): Promise<User> {
    const cookies = this.parseCookies(req.headers.cookie);
    let sessionToken = cookies.get(COOKIE_NAME);

    if (!sessionToken) {
      const authHeader = req.headers.authorization;
      if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
        sessionToken = authHeader.slice(7);
      }
    }

    const session = await this.verifySession(sessionToken);
    if (!session) {
      throw ForbiddenError("Invalid session cookie");
    }

    const user = await db.getUserByOpenId(session.openId);
    if (!user) {
      throw ForbiddenError("User not found");
    }
    if (user.status === "disabled") {
      throw ForbiddenError(
        "Account is disabled. Please contact your administrator."
      );
    }
    if (
      session.sessionVersion !== undefined &&
      (user.sessionVersion ?? 0) !== session.sessionVersion
    ) {
      throw ForbiddenError("Session invalidated. Please log in again.");
    }

    touchLastSignedInThrottled(user.openId);

    return user;
  }
}

export const session = new SessionService();
