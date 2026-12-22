import "dotenv/config";
import { createHash } from "node:crypto";
import { describe, expect, it, afterAll } from "vitest";
import type { Request, Response } from "express";
import { COOKIE_NAME } from "@shared/const";
import { appRouter } from "./routers";
import { collection, getMongoDb, type MongoUser } from "./mongo";
import { setEmailVerificationCode } from "./db";
import { resetAllRateLimits } from "./rateLimiter";

function createMockReqRes() {
  const setCookies: Record<string, { value: string; options: unknown }> = {};
  const req = {
    headers: {},
    socket: { remoteAddress: "127.0.0.1" },
  } as unknown as Request;
  const res = {
    cookie: (name: string, value: string, options: unknown) => {
      setCookies[name] = { value, options };
    },
    clearCookie: () => undefined,
  } as unknown as Response;
  return { req, res, setCookies };
}

describe("2-Step Email Verification on Signup", () => {
  const testEmail = `verify-${Date.now()}@example.test`;
  const testPassword = "StrongPassword#2026";
  let createdUserId: string | null = null;

  afterAll(async () => {
    const db = await getMongoDb();
    if (db && testEmail) {
      await collection<MongoUser>(db, "users").deleteMany({ email: testEmail });
    }
    resetAllRateLimits();
  });

  it("requires email verification before issuing a session and blocks unverified login", async () => {
    const db = await getMongoDb();
    if (!db) {
      throw new Error("MongoDB must be available for email verification tests.");
    }

    resetAllRateLimits();
    const signupCtx = createMockReqRes();
    const signupCaller = appRouter.createCaller({
      req: signupCtx.req,
      res: signupCtx.res,
      user: null,
    });

    const signupResult = await signupCaller.auth.signup({
      name: "Verify Test User",
      email: testEmail,
      password: testPassword,
    });

    expect(signupResult.requiresEmailVerification).toBe(true);
    expect(signupResult.email).toBe(testEmail);
    expect(signupResult.user.emailVerified).toBe(false);
    expect(signupCtx.setCookies[COOKIE_NAME]).toBeUndefined();
    createdUserId = signupResult.user.id;

    // Login before verification must be rejected
    const loginCtx = createMockReqRes();
    const loginCaller = appRouter.createCaller({
      req: loginCtx.req,
      res: loginCtx.res,
      user: null,
    });
    await expect(
      loginCaller.auth.login({ email: testEmail, password: testPassword })
    ).rejects.toThrow(/EMAIL_VERIFICATION_REQUIRED/);

    // Invalid code must be rejected
    await expect(
      loginCaller.auth.verifyEmailCode({ email: testEmail, code: "000000" })
    ).rejects.toThrow(/Invalid or expired/i);

    // Set a deterministic known code for test verification
    const knownCode = "482913";
    const knownHash = createHash("sha256").update(knownCode).digest("hex");
    await setEmailVerificationCode(
      createdUserId,
      knownHash,
      new Date(Date.now() + 10 * 60 * 1000)
    );

    // Valid code verifies account and sets session cookie
    const verifyCtx = createMockReqRes();
    const verifyCaller = appRouter.createCaller({
      req: verifyCtx.req,
      res: verifyCtx.res,
      user: null,
    });
    const verifiedUser = await verifyCaller.auth.verifyEmailCode({
      email: testEmail,
      code: knownCode,
    });
    expect(verifiedUser.emailVerified).toBe(true);
    expect(verifyCtx.setCookies[COOKIE_NAME]?.value).toBeTruthy();

    // Resend is uniform and safe even after verification
    const resendRes = await verifyCaller.auth.resendVerificationCode({
      email: testEmail,
    });
    expect(resendRes.success).toBe(true);

    // Login now succeeds
    const afterLoginCtx = createMockReqRes();
    const afterLoginCaller = appRouter.createCaller({
      req: afterLoginCtx.req,
      res: afterLoginCtx.res,
      user: null,
    });
    const loggedIn = await afterLoginCaller.auth.login({
      email: testEmail,
      password: testPassword,
    });
    expect(loggedIn.email).toBe(testEmail);
    expect(afterLoginCtx.setCookies[COOKIE_NAME]?.value).toBeTruthy();
  });
});
