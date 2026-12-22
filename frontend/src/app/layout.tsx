import type { Metadata } from "next";
import { PRODUCT_MARK, PRODUCT_NAME } from "@/lib/brand";
import { DEFAULT_GTM_CONTAINER_ID } from "@/lib/analytics";
import "@/index.css";
import "@/utilityq.css";
import "@/frontend.css";

const gtmContainerId = (
  process.env.NEXT_PUBLIC_GTM_ID || DEFAULT_GTM_CONTAINER_ID
).trim();
const isGtmEnabled =
  process.env.NODE_ENV === "production" &&
  process.env.NEXT_PUBLIC_ENABLE_ANALYTICS !== "false" &&
  /^GTM-[A-Z0-9]+$/i.test(gtmContainerId);

async function fetchServerGscToken(): Promise<string> {
  const envToken = (
    process.env.GSC_VERIFICATION_TOKEN ||
    process.env.NEXT_PUBLIC_GSC_VERIFICATION ||
    ""
  ).trim();
  if (envToken) return envToken;

  const backendUrl = (
    process.env.BACKEND_URL ||
    process.env.NEXT_PUBLIC_BACKEND_URL ||
    ""
  )
    .trim()
    .replace(/\/+$/, "");

  if (!backendUrl) return "";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${backendUrl}/api/trpc/telemetry.publicConfig`, {
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    if (!res.ok) return "";
    const payload = (await res.json()) as {
      result?: { data?: { json?: { gscVerificationToken?: string } } };
    };
    return (payload?.result?.data?.json?.gscVerificationToken || "").trim();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const siteUrl = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.SITE_URL ||
    "https://utilityq.cv"
  )
    .trim()
    .replace(/\/+$/, "");
  const gscToken = await fetchServerGscToken();

  return {
    metadataBase: new URL(
      /^https?:\/\//i.test(siteUrl) ? siteUrl : "https://utilityq.cv"
    ),
    title: `${PRODUCT_NAME} | Consulting Operations Workspace`,
    applicationName: PRODUCT_NAME,
    icons: { icon: { url: PRODUCT_MARK, type: "image/svg+xml" } },
    description:
      "Manage consultant capacity, project delivery, timesheets, approvals, and retainer operations in one workspace.",
    ...(gscToken
      ? {
          verification: {
            google: gscToken,
          },
        }
      : {}),
  };
}

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link
          rel="preload"
          as="image"
          href={PRODUCT_MARK}
          type="image/svg+xml"
        />
        {isGtmEnabled && (
          <>
            <script
              async
              src={`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmContainerId)}`}
            />
            <script
              dangerouslySetInnerHTML={{
                __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
if (!window.__uqGtmInit) {
  window.__uqGtmInit = true;
  window.gtag = gtag;
  gtag('js', new Date());
}`,
              }}
            />
          </>
        )}
      </head>
      <body>{children}</body>
    </html>
  );
}
