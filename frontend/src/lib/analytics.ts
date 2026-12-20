/**
 * Centralized, TypeScript-safe Google Tag Manager (GTM) dataLayer utility.
 *
 * Security & privacy guarantees:
 * - Never sends names, emails, passwords, tokens, signatures, phone numbers,
 *   or confidential tenant identifiers to Google Analytics.
 * - Sanitizes page paths (strips query strings and URL fragments).
 * - Automatically disabled in local development and test environments.
 * - Fails silently so analytics errors never interrupt application workflows.
 */

export const DEFAULT_GTM_CONTAINER_ID = "GTM-5JMQDPS6";
export const ANALYTICS_CONSENT_STORAGE_KEY = "uq_analytics_consent";

declare global {
  interface Window {
    dataLayer?: Array<Record<string, unknown> | unknown[]>;
    gtag?: (...args: unknown[]) => void;
    __uqGtmInit?: boolean;
  }
}

export type AnalyticsConsentState = "granted" | "denied";

export interface AnalyticsItem {
  item_id: string;
  item_name: string;
  item_category?: string;
  price?: number;
  quantity?: number;
}

export interface AnalyticsEventMap {
  page_view: {
    page_path: string;
    page_location: string;
    page_title?: string;
  };
  sign_up: {
    method: "employee_signup" | "initial_admin_setup";
  };
  login: {
    method: "password";
  };
  organization_created: {
    plan_id: string;
    billing_cycle: "monthly" | "annual";
    setup_mode: "new_user" | "existing_user";
  };
  demo_requested: {
    inquiry_type: "demo";
  };
  trial_started: {
    plan_id: string;
  };
  purchase: {
    transaction_id: string;
    currency: "INR";
    value: number;
    tax?: number;
    billing_cycle: "monthly" | "annual";
    items: AnalyticsItem[];
  };
  feedback_submitted: {
    feedback_category: "bug" | "feature" | "billing" | "general";
    rating: number;
    page_path: string;
  };
}

export type AnalyticsEventName = keyof AnalyticsEventMap;

const BLOCKED_PARAM_KEY_PATTERN =
  /(email|name|password|secret|token|signature|phone|mobile|address|cookie|auth|jwt|bearer|tenant|org_name|organization_name|card|cvv|upi|bank)/i;

const LOCAL_HOST_PATTERN =
  /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|.*\.local)$/i;

let lastTrackedPagePath: string | null = null;

function isTestOrDevEnv(): boolean {
  if (typeof process !== "undefined") {
    if (process.env.NODE_ENV !== "production") return true;
    if (process.env.NEXT_PUBLIC_ENABLE_ANALYTICS === "false") return true;
  }
  return false;
}

function isLocalHostname(): boolean {
  if (typeof window === "undefined") return true;
  const host = window.location.hostname;
  return LOCAL_HOST_PATTERN.test(host);
}

/**
 * Returns true when analytics events should be pushed to the GTM dataLayer.
 * Localhost and non-production builds are disabled unless explicitly opted in.
 */
export function isAnalyticsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  if (isTestOrDevEnv()) return false;
  if (
    isLocalHostname() &&
    process.env.NEXT_PUBLIC_ENABLE_ANALYTICS !== "true"
  ) {
    return false;
  }
  return getAnalyticsConsent() !== "denied";
}

export function getAnalyticsConsent(): AnalyticsConsentState {
  if (typeof window === "undefined") return "granted";
  try {
    const raw = window.localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY);
    if (raw === "denied" || raw === "false") return "denied";
  } catch {
    // Ignore storage access errors (private browsing / restricted iframes)
  }
  return "granted";
}

export function setAnalyticsConsent(state: AnalyticsConsentState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, state);
    if (typeof window.gtag === "function") {
      window.gtag("consent", "update", {
        analytics_storage: state,
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });
    }
  } catch {
    // Never interrupt app behavior
  }
}

/**
 * Strips query parameters, hashes, and control characters from a route path
 * so tokens or search terms are never sent to GA4.
 */
export function sanitizePagePath(rawPath: string | null | undefined): string {
  const input = (rawPath || "/").trim();
  const withoutHash = input.split("#")[0] || "/";
  const withoutQuery = withoutHash.split("?")[0] || "/";
  const normalized = withoutQuery.startsWith("/")
    ? withoutQuery
    : `/${withoutQuery}`;
  return normalized.slice(0, 200);
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/[\r\n\t]+/g, " ").trim().slice(0, 120);
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 10).map(item => sanitizeValue(item));
  }
  if (value && typeof value === "object") {
    const cleanObj: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (BLOCKED_PARAM_KEY_PATTERN.test(key)) continue;
      if (entry === undefined) continue;
      cleanObj[key] = sanitizeValue(entry);
    }
    return cleanObj;
  }
  return undefined;
}

function sanitizeParams(
  params: Record<string, unknown>
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (BLOCKED_PARAM_KEY_PATTERN.test(key)) continue;
    if (value === undefined) continue;
    clean[key] = sanitizeValue(value);
  }
  return clean;
}

export function trackEvent<E extends AnalyticsEventName>(
  eventName: E,
  params: AnalyticsEventMap[E]
): boolean {
  try {
    if (!isAnalyticsEnabled()) return false;
    window.dataLayer = window.dataLayer || [];
    const safeParams = sanitizeParams(params as Record<string, unknown>);
    window.dataLayer.push({
      event: eventName,
      ...safeParams,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Tracks a client-side route navigation once per distinct sanitized path.
 */
export function trackPageView(rawPath: string): boolean {
  const safePath = sanitizePagePath(rawPath);
  if (lastTrackedPagePath === safePath) return false;

  if (!isAnalyticsEnabled()) {
    lastTrackedPagePath = safePath;
    return false;
  }

  lastTrackedPagePath = safePath;
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://utilityq.cv";
  const pageTitle =
    typeof document !== "undefined" ? document.title.slice(0, 120) : undefined;

  return trackEvent("page_view", {
    page_path: safePath,
    page_location: `${origin}${safePath}`,
    ...(pageTitle ? { page_title: pageTitle } : {}),
  });
}

export function resetPageViewDeduplicationForTest(): void {
  lastTrackedPagePath = null;
}

export function trackSignUp(
  method: AnalyticsEventMap["sign_up"]["method"]
): boolean {
  return trackEvent("sign_up", { method });
}

export function trackLogin(): boolean {
  return trackEvent("login", { method: "password" });
}

export function trackOrganizationCreated(
  params: AnalyticsEventMap["organization_created"]
): boolean {
  return trackEvent("organization_created", params);
}

export function trackPurchase(params: AnalyticsEventMap["purchase"]): boolean {
  return trackEvent("purchase", params);
}

export function trackFeedbackSubmitted(
  params: Omit<AnalyticsEventMap["feedback_submitted"], "page_path"> & {
    page_path: string;
  }
): boolean {
  return trackEvent("feedback_submitted", {
    ...params,
    page_path: sanitizePagePath(params.page_path),
  });
}
