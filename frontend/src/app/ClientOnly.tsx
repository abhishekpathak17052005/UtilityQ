"use client";

import dynamic from "next/dynamic";
import { LoadingScreen } from "@/components/LoadingScreen";

const ClientApp = dynamic(() => import("./ClientApp"), {
  ssr: false,
  loading: () => <LoadingScreen />,
});

export default function ClientOnly() {
  return <ClientApp />;
}
