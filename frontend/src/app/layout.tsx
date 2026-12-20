import type { Metadata } from "next";
import { PRODUCT_MARK, PRODUCT_NAME } from "@/lib/brand";
import { DEFAULT_GTM_CONTAINER_ID } from "@/lib/analytics";
import "@/index.css";
import "@/utilityq.css";

const gtmContainerId = (
  process.env.NEXT_PUBLIC_GTM_ID || DEFAULT_GTM_CONTAINER_ID
).trim();
const isGtmEnabled =
  process.env.NODE_ENV === "production" &&
  process.env.NEXT_PUBLIC_ENABLE_ANALYTICS !== "false" &&
  /^GTM-[A-Z0-9]+$/i.test(gtmContainerId);

export const metadata: Metadata = {
  title: `${PRODUCT_NAME} | Consulting Operations Workspace`,
  applicationName: PRODUCT_NAME,
  icons: { icon: { url: PRODUCT_MARK, type: "image/svg+xml" } },
  description:
    "Manage consultant capacity, project delivery, timesheets, approvals, and retainer operations in one workspace.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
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
