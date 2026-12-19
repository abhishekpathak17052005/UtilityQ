import { createHmac, timingSafeEqual } from "crypto";
import { TRPCError } from "@trpc/server";

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
}

export interface RazorpayOrderResponse {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  status: string;
  created_at: number;
}

function readEnvTrimmed(...names: string[]): string {
  for (const name of names) {
    const val = process.env[name]?.trim();
    if (val) return val;
  }
  return "";
}

export function getRazorpayConfig(): RazorpayConfig | null {
  const keyId = readEnvTrimmed(
    "RAZORPAY_KEY_ID",
    "RAZORPAY_API_KEY",
    "NEXT_PUBLIC_RAZORPAY_KEY_ID"
  );
  const keySecret = readEnvTrimmed(
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_SECRET_KEY",
    "RAZORPAY_SECRET"
  );
  if (!keyId || !keySecret) return null;
  return { keyId, keySecret };
}

export function isRazorpayConfigured(): boolean {
  return getRazorpayConfig() !== null;
}

export async function createRazorpayOrder(params: {
  amountPaise: number;
  currency?: "INR";
  receipt: string;
  notes?: Record<string, string>;
}): Promise<RazorpayOrderResponse> {
  const config = getRazorpayConfig();
  if (!config) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Razorpay API credentials are not configured on this server (missing RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET).",
    });
  }

  const trimmedReceipt = params.receipt.slice(0, 40);
  const basicAuth = Buffer.from(
    `${config.keyId}:${config.keySecret}`,
    "utf8"
  ).toString("base64");

  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amountPaise,
      currency: params.currency ?? "INR",
      receipt: trimmedReceipt,
      notes: params.notes ?? {},
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | (RazorpayOrderResponse & {
        error?: { description?: string; reason?: string };
      })
    | null;

  if (!response.ok || !payload?.id) {
    const gatewayMsg =
      payload?.error?.description ||
      payload?.error?.reason ||
      `Razorpay responded with HTTP ${response.status}`;
    throw new TRPCError({
      code: "BAD_GATEWAY",
      message: `Unable to initiate Razorpay payment order: ${gatewayMsg}`,
    });
  }

  return payload;
}

export function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret?: string;
}): boolean {
  const secret =
    params.keySecret?.trim() || getRazorpayConfig()?.keySecret || "";
  if (!secret) return false;

  const expectedHex = createHmac("sha256", secret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "utf8");
  const receivedBuf = Buffer.from(
    params.signature.trim().toLowerCase(),
    "utf8"
  );
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, receivedBuf);
}
