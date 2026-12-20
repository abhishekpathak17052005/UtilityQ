import type { Metadata } from "next";
import { PRODUCT_MARK, PRODUCT_NAME } from "@/lib/brand";
import "@/index.css";
import "@/utilityq.css";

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
        <script
          async
          src="https://www.googletagmanager.com/gtm.js?id=GTM-WKZ6FXM5"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
