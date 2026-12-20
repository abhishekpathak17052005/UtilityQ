import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const VISITOR_KEY = "uq_visitor_id";

function getAnonymousVisitorId(): string {
  if (typeof window === "undefined") return "server";
  try {
    let id = window.localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return `v_${Date.now().toString(36)}`;
  }
}

export function AnalyticsTracker() {
  const [location] = useLocation();
  const lastTrackedPathRef = useRef<string | null>(null);
  const errorCountRef = useRef(0);

  const configQuery = trpc.telemetry.publicConfig.useQuery(undefined, {
    staleTime: 5 * 60_000,
    retry: false,
  });
  const trackPageViewMutation = trpc.telemetry.trackPageView.useMutation();
  const reportErrorMutation = trpc.telemetry.reportClientError.useMutation();

  const ga4Id = configQuery.data?.ga4MeasurementId?.trim() || "";
  const gscToken = configQuery.data?.gscVerificationToken?.trim() || "";

  // Inject Google Search Console verification meta tag
  useEffect(() => {
    if (!gscToken || typeof document === "undefined") return;
    let meta = document.querySelector<HTMLMetaElement>(
      'meta[name="google-site-verification"]'
    );
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "google-site-verification";
      document.head.appendChild(meta);
    }
    meta.content = gscToken;
  }, [gscToken]);

  // Configure GA4 Measurement ID using the existing Google tag when present
  useEffect(() => {
    if (!ga4Id || typeof document === "undefined") return;
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== "function") {
      window.gtag = function gtag(...args: unknown[]) {
        window.dataLayer?.push(args);
      };
      window.gtag("js", new Date());
    }
    window.gtag("config", ga4Id, { send_page_view: false });
  }, [ga4Id]);

  // Track route page views in GA4 and MongoDB traffic monitoring
  useEffect(() => {
    const cleanPath = (location || "/").split("?")[0] || "/";
    if (lastTrackedPathRef.current === cleanPath) return;
    lastTrackedPathRef.current = cleanPath;

    if (ga4Id && typeof window !== "undefined" && window.gtag) {
      window.gtag("event", "page_view", {
        page_path: cleanPath,
        page_location: window.location.href,
      });
    }

    const visitorId = getAnonymousVisitorId();
    trackPageViewMutation.mutate({
      path: cleanPath,
      referrer:
        typeof document !== "undefined" && document.referrer
          ? document.referrer.slice(0, 300)
          : null,
      visitorId,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location, ga4Id]);

  // Capture unhandled client errors for Superadmin Error & Uptime Monitoring
  useEffect(() => {
    if (typeof window === "undefined") return;

    const sendError = (message: string, stack?: string | null) => {
      if (errorCountRef.current >= 5) return;
      errorCountRef.current += 1;
      reportErrorMutation.mutate({
        message: message.slice(0, 500),
        stack: stack ? stack.slice(0, 2000) : null,
        path: window.location.pathname.slice(0, 200),
      });
    };

    const onWindowError = (event: ErrorEvent) => {
      if (!event.message) return;
      sendError(event.message, event.error?.stack ?? null);
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === "string"
            ? reason
            : "Unhandled promise rejection";
      sendError(msg, reason instanceof Error ? (reason.stack ?? null) : null);
    };

    window.addEventListener("error", onWindowError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onWindowError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
