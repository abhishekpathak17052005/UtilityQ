import { PRODUCT_MARK } from "@/lib/brand";

export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      className={className ? `utilityq-mark ${className}` : "utilityq-mark"}
      src={PRODUCT_MARK}
      alt=""
      aria-hidden="true"
      width={296}
      height={296}
      loading="eager"
      decoding="async"
      fetchPriority="high"
    />
  );
}
