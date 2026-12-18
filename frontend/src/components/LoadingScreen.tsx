import { BrandMark } from "@/components/BrandMark";
import { PRODUCT_NAME } from "@/lib/brand";

export function LoadingScreen({
  message = "Preparing your workspace",
}: {
  message?: string;
}) {
  return (
    <main className="workspace-loading" role="status" aria-live="polite">
      <div className="workspace-loading-glow workspace-loading-glow-one" />
      <div className="workspace-loading-glow workspace-loading-glow-two" />
      <div className="workspace-loading-content">
        <div className="workspace-loading-mark" aria-hidden="true">
          <span className="workspace-loading-orbit workspace-loading-orbit-one" />
          <span className="workspace-loading-orbit workspace-loading-orbit-two" />
          <span className="workspace-loading-mark-core">
            <BrandMark className="workspace-loading-logo" />
          </span>
          <span className="workspace-loading-spark workspace-loading-spark-one" />
          <span className="workspace-loading-spark workspace-loading-spark-two" />
        </div>
        <p className="workspace-loading-brand">{PRODUCT_NAME}</p>
        <p className="workspace-loading-message">{message}</p>
        <div className="workspace-loading-progress" aria-hidden="true">
          <span />
        </div>
        <span className="sr-only">{message}…</span>
      </div>
    </main>
  );
}
