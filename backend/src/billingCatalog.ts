export type PaidPlanId = "starter" | "growth" | "enterprise";
export type SubscriptionPlanId = PaidPlanId | "custom";
export type BillingCycle = "monthly" | "annual";
export type SubscriptionStatus =
  | "pending_activation"
  | "trialing"
  | "active"
  | "expired"
  | "canceled";

export type PlanFeatureKey =
  | "coreOperations"
  | "timesheets"
  | "retainers"
  | "invoices"
  | "expenses"
  | "revenueAnalytics"
  | "prioritySupport";

export interface PlanDefinition {
  id: SubscriptionPlanId;
  name: string;
  tagline: string;
  badge?: string;
  monthlyPriceInr: number | null;
  userLimit: number | null;
  userLimitLabel: string;
  ctaLabel: string;
  features: Record<PlanFeatureKey, boolean>;
  highlights: string[];
}

export interface PlanQuote {
  planId: PaidPlanId;
  planName: string;
  billingCycle: BillingCycle;
  currency: "INR";
  userLimit: number;
  listMonthlyInr: number;
  effectiveMonthlyInr: number;
  monthsBilled: number;
  annualDiscountPercent: number;
  annualSavingsInr: number;
  subtotalInr: number;
  gstRatePercent: number;
  gstInr: number;
  totalInr: number;
  subtotalPaise: number;
  gstPaise: number;
  totalPaise: number;
}

export const TRIAL_DAYS = 14;
export const TRIAL_USER_LIMIT = 10;
export const ANNUAL_DISCOUNT_PERCENT = 20;
export const GST_RATE_PERCENT = 18;

export const FEATURE_LABELS: Record<PlanFeatureKey, string> = {
  coreOperations: "Consultants, clients, projects & attendance",
  timesheets: "Weekly timesheets & manager approvals",
  retainers: "Client retainers & burn threshold alerts",
  invoices: "Invoicing workflow & GST invoice export",
  expenses: "Consultant expense claims & finance sign-off",
  revenueAnalytics: "Revenue intelligence & margin reporting",
  prioritySupport: "Priority SLA & dedicated account support",
};

export const SAAS_PLANS: PlanDefinition[] = [
  {
    id: "starter",
    name: "Starter",
    tagline:
      "Core staffing, utilization, and timesheet operations for growing teams.",
    monthlyPriceInr: 1499,
    userLimit: 10,
    userLimitLabel: "Up to 10 active users",
    ctaLabel: "Choose Starter",
    features: {
      coreOperations: true,
      timesheets: true,
      retainers: false,
      invoices: false,
      expenses: false,
      revenueAnalytics: false,
      prioritySupport: false,
    },
    highlights: [
      "Up to 10 active organization users",
      "Consultants, clients & project staffing",
      "Weekly timesheets & manager approvals",
      "Live attendance & team presence board",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    tagline:
      "Full financial operations with retainers, invoicing, expenses, and analytics.",
    badge: "Most Popular",
    monthlyPriceInr: 3999,
    userLimit: 30,
    userLimitLabel: "Up to 30 active users",
    ctaLabel: "Choose Growth",
    features: {
      coreOperations: true,
      timesheets: true,
      retainers: true,
      invoices: true,
      expenses: true,
      revenueAnalytics: true,
      prioritySupport: false,
    },
    highlights: [
      "Up to 30 active organization users",
      "Everything in Starter workspace",
      "Retainer budgets & automated burn alerts",
      "Client invoicing & expense reimbursements",
      "Organization revenue analytics",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    tagline:
      "High-capacity multi-practice delivery with full financial governance.",
    monthlyPriceInr: 9999,
    userLimit: 100,
    userLimitLabel: "Up to 100 active users",
    ctaLabel: "Choose Enterprise",
    features: {
      coreOperations: true,
      timesheets: true,
      retainers: true,
      invoices: true,
      expenses: true,
      revenueAnalytics: true,
      prioritySupport: true,
    },
    highlights: [
      "Up to 100 active organization users",
      "Everything in Growth workspace",
      "Priority onboarding & SLA support",
      "Quarterly utilization & billing review",
    ],
  },
  {
    id: "custom",
    name: "Custom Enterprise",
    tagline:
      "Tailored deployment, volume seating above 100 users, and custom terms.",
    monthlyPriceInr: null,
    userLimit: null,
    userLimitLabel: "100+ users (custom capacity)",
    ctaLabel: "Contact Sales",
    features: {
      coreOperations: true,
      timesheets: true,
      retainers: true,
      invoices: true,
      expenses: true,
      revenueAnalytics: true,
      prioritySupport: true,
    },
    highlights: [
      "Organizations exceeding 100 active users",
      "Custom invoicing, PO & procurement terms",
      "Dedicated implementation architect",
      "Custom data retention & security review",
    ],
  },
];

const PLAN_MAP = new Map<SubscriptionPlanId, PlanDefinition>(
  SAAS_PLANS.map(plan => [plan.id, plan])
);

export function getPlanDefinition(planId: SubscriptionPlanId): PlanDefinition {
  const plan = PLAN_MAP.get(planId);
  if (!plan) {
    throw new Error(`Unknown subscription plan: ${planId}`);
  }
  return plan;
}

export function isPaidPlanId(value: string): value is PaidPlanId {
  return value === "starter" || value === "growth" || value === "enterprise";
}

export function hasPlanFeature(
  planId: SubscriptionPlanId,
  feature: PlanFeatureKey
): boolean {
  return getPlanDefinition(planId).features[feature];
}

export function getEffectiveMonthlyInr(
  listMonthlyInr: number,
  billingCycle: BillingCycle
): number {
  if (billingCycle === "annual") {
    return Math.round(listMonthlyInr * (1 - ANNUAL_DISCOUNT_PERCENT / 100));
  }
  return listMonthlyInr;
}

export function calculatePlanQuote(
  planId: PaidPlanId,
  billingCycle: BillingCycle
): PlanQuote {
  const plan = getPlanDefinition(planId);
  if (plan.monthlyPriceInr === null || plan.userLimit === null) {
    throw new Error("Custom Enterprise pricing requires a sales quote.");
  }

  const listMonthlyInr = plan.monthlyPriceInr;
  const effectiveMonthlyInr = getEffectiveMonthlyInr(
    listMonthlyInr,
    billingCycle
  );
  const monthsBilled = billingCycle === "annual" ? 12 : 1;
  const subtotalInr = effectiveMonthlyInr * monthsBilled;
  const annualSavingsInr =
    billingCycle === "annual" ? listMonthlyInr * 12 - subtotalInr : 0;

  const subtotalPaise = subtotalInr * 100;
  const gstPaise = Math.round((subtotalPaise * GST_RATE_PERCENT) / 100);
  const totalPaise = subtotalPaise + gstPaise;

  return {
    planId,
    planName: plan.name,
    billingCycle,
    currency: "INR",
    userLimit: plan.userLimit,
    listMonthlyInr,
    effectiveMonthlyInr,
    monthsBilled,
    annualDiscountPercent:
      billingCycle === "annual" ? ANNUAL_DISCOUNT_PERCENT : 0,
    annualSavingsInr,
    subtotalInr,
    gstRatePercent: GST_RATE_PERCENT,
    gstInr: Number((gstPaise / 100).toFixed(2)),
    totalInr: Number((totalPaise / 100).toFixed(2)),
    subtotalPaise,
    gstPaise,
    totalPaise,
  };
}

export function getSubscriptionTerms(): string[] {
  return [
    "All prices are billed at the organization level in Indian Rupees (INR).",
    `Applicable Goods and Services Tax (GST) at ${GST_RATE_PERCENT}% is added at checkout and itemized on payment confirmation.`,
    "New organizations are provisioned in the database only after Razorpay payment and HMAC-SHA256 verification succeed.",
    "Annual billing applies a 20% discount across all 12 months upfront compared against monthly billing.",
    "Seat limits enforce total active organization members; disabled accounts do not consume active user seats.",
    "Expired subscriptions enter read-only mode (all workspace data is preserved) until a paid INR plan is renewed.",
    "Organizations requiring more than 100 active users must request a Custom Enterprise agreement via Contact Sales.",
  ];
}
