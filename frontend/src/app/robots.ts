import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://utilityq.onrender.com"
  ).replace(/\/+$/, "");

  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/landing", "/pricing", "/services/", "/resources/"],
      disallow: ["/api/", "/admin", "/superadmin", "/settings"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
