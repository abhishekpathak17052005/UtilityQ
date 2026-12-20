import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://utilityq.onrender.com"
  ).replace(/\/+$/, "");
  const now = new Date();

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
