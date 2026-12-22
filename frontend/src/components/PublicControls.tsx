import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { PRODUCT_NAME } from "@/lib/brand";
import { BrandMark } from "./BrandMark";

export function PublicHeader({ checkout = false }: { checkout?: boolean }) {
  const { user } = useAuth();
  return (
    <header className="uq-public-header">
      <nav aria-label="Site navigation">
        <Link href="/landing" className="uq-wordmark">
          <BrandMark />
          {PRODUCT_NAME}
        </Link>
        <Link href="/landing">Home</Link>
        {!user && <Link href="/landing?auth=login">Sign in</Link>}
        {!checkout && (
          <Link
            className="uq-action"
            href={user ? "/" : "/landing?auth=registerOrg"}
          >
            {user ? "Workspace" : "Get started"} <ArrowRight size={15} />
          </Link>
        )}
      </nav>
    </header>
  );
}

type Cycle = "monthly" | "annual";
export function BillingCycleControl({
  value,
  onChange,
}: {
  value: Cycle;
  onChange: (cycle: Cycle) => void;
}) {
  return (
    <div className="uq-cycle" role="group" aria-label="Billing cycle">
      <button
        type="button"
        aria-pressed={value === "monthly"}
        onClick={() => onChange("monthly")}
      >
        Monthly
      </button>
      <button
        type="button"
        aria-pressed={value === "annual"}
        onClick={() => onChange("annual")}
      >
        Annual · Save 20%
      </button>
    </div>
  );
}
