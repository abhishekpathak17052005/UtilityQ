import type { MetadataRoute } from "next";

const DEFAULT_SITE_URL = "https://utilityq.cv";

function resolveSiteUrl(): string {
  const raw = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.SITE_URL ||
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    DEFAULT_SITE_URL
  )
    .trim()
    .replace(/\/+$/, "");

  try {
    const parsed = new URL(raw);
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(parsed.hostname)) {
      return DEFAULT_SITE_URL;
    }
    return parsed.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

export default function robots(): MetadataRoute.Robots {
  const baseUrl = resolveSiteUrl();

  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/landing", "/pricing", "/services/", "/resources/"],
      disallow: [
        "/api/",
        "/admin",
        "/superadmin",
        "/settings",
        "/consultants",
        "/clients",
        "/retainers",
        "/invoices",
        "/expenses",
        "/time-tracking",
        "/utilization",
        "/revenue",
        "/reports",
        "/alerts",
        "/onboarding",
        "/pending",
      ],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
