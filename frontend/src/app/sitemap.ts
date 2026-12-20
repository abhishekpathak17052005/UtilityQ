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

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = resolveSiteUrl();
  const now = new Date();

  // Only public, indexable marketing and documentation routes.
  return [
    { url: `${baseUrl}/`, lastModified: now, priority: 1.0 },
    { url: `${baseUrl}/landing`, lastModified: now, priority: 0.9 },
    { url: `${baseUrl}/pricing`, lastModified: now, priority: 0.9 },
    {
      url: `${baseUrl}/services/workspace-portal`,
      lastModified: now,
      priority: 0.7,
    },
    {
      url: `${baseUrl}/services/time-tracking`,
      lastModified: now,
      priority: 0.7,
    },
    {
      url: `${baseUrl}/resources/documentation`,
      lastModified: now,
      priority: 0.6,
    },
    {
      url: `${baseUrl}/resources/security-privacy`,
      lastModified: now,
      priority: 0.6,
    },
  ];
}
