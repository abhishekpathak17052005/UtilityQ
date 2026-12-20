import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { sanitizePagePath, trackPageView } from "@/lib/analytics";
import { trpc } from "@/lib/trpc";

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

  // Track route page views once via GTM dataLayer (no duplicate standalone GA4 tag)
  // and record anonymous internal page-view telemetry in MongoDB.
  useEffect(() => {
    const cleanPath = sanitizePagePath(location);
    if (lastTrackedPathRef.current === cleanPath) return;
    lastTrackedPathRef.current = cleanPath;

    trackPageView(cleanPath);

    const visitorId = getAnonymousVisitorId();
    trackPageViewMutation.mutate({
      path: cleanPath,
      referrer:
        typeof document !== "undefined" && document.referrer
          ? sanitizePagePath(
              (() => {
                try {
                  return new URL(document.referrer).pathname;
                } catch {
                  return document.referrer;
                }
              })()
            )
          : null,
      visitorId,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location]);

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
