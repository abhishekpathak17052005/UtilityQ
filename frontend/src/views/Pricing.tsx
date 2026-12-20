import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowLeft,
  ArrowRight,
  BadgeIndianRupee,
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  FileText,
  IndianRupee,
  Lock,
  Loader2,
  Mail,
  Minus,
  Phone,
  Receipt,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import { BrandMark } from "@/components/BrandMark";
import { useAuth } from "@/contexts/AuthContext";
import { PRODUCT_NAME } from "@/lib/brand";
import {
  clearPendingOrgSetupDraft,
  loadPendingOrgSetupDraft,
  type PendingOrgSetupDraft,
} from "@/lib/pendingOrgSetup";
import { trackOrganizationCreated, trackPurchase } from "@/lib/analytics";
import { trpc } from "@/lib/trpc";
import type { ReportingPeriod } from "@/types";

type PaidPlanId = "starter" | "growth" | "enterprise";
type BillingCycle = "monthly" | "annual";

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayFailedResponse {
  error?: {
    description?: string;
    reason?: string;
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (
    event: "payment.failed",
    handler: (response: RazorpayFailedResponse) => void
  ) => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

let razorpayScriptPromise: Promise<void> | null = null;

function loadRazorpayCheckoutScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Browser environment unavailable."));
  }
  if (window.Razorpay) {
    return Promise.resolve();
  }
  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }

  razorpayScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener(
        "error",
        () => reject(new Error("Failed to load Razorpay Checkout.")),
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      razorpayScriptPromise = null;
      reject(
        new Error(
          "Unable to load Razorpay Checkout script. Check your network connection."
        )
      );
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
}

function formatInr(amount: number, showDecimals = false): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(amount);
}

function formatDateDisplay(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function computeDisplayPricing(
  listMonthlyInr: number,
  billingCycle: BillingCycle
) {
  const effectiveMonthlyInr =
    billingCycle === "annual"
      ? Math.round(listMonthlyInr * 0.8)
      : listMonthlyInr;
  const monthsBilled = billingCycle === "annual" ? 12 : 1;
  const subtotalInr = effectiveMonthlyInr * monthsBilled;
  const annualSavingsInr =
    billingCycle === "annual" ? listMonthlyInr * 12 - subtotalInr : 0;
  const gstInr = Number((subtotalInr * 0.18).toFixed(2));
  const totalInr = Number((subtotalInr + gstInr).toFixed(2));
  return {
    listMonthlyInr,
    effectiveMonthlyInr,
    monthsBilled,
    subtotalInr,
    annualSavingsInr,
    gstInr,
    totalInr,
  };
}

interface PricingProps {
  period?: ReportingPeriod;
  onPeriodChange?: (period: ReportingPeriod) => void;
}

export default function Pricing({ period, onPeriodChange }: PricingProps) {
  const { user, refresh } = useAuth();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();

  const [pendingSetup, setPendingSetup] = useState<PendingOrgSetupDraft | null>(
    () => loadPendingOrgSetupDraft()
  );

  const [billingCycle, setBillingCycle] = useState<BillingCycle>("annual");
  const [checkoutPlanId, setCheckoutPlanId] = useState<PaidPlanId | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);

  const [salesOpen, setSalesOpen] = useState(false);
  const [salesSubmitted, setSalesSubmitted] = useState(false);
  const [contactName, setContactName] = useState(user?.name ?? "");
  const [workEmail, setWorkEmail] = useState(user?.email ?? "");
  const [companyName, setCompanyName] = useState("");
  const [phone, setPhone] = useState("");
  const [expectedSeats, setExpectedSeats] = useState("150");
  const [notes, setNotes] = useState("");

  const isOrgAdmin =
    user?.role === "admin" ||
    (user?.role === "superadmin" && Boolean(user.organizationId));
  const hasActiveWorkspaceSession = Boolean(
    user && (user.role === "superadmin" || user.membershipStatus === "active")
  );

  const catalogQuery = trpc.billing.catalog.useQuery(undefined, {
    staleTime: 5 * 60_000,
  });

  const subscriptionQuery = trpc.billing.currentSubscription.useQuery(
    undefined,
    {
      enabled: Boolean(user?.organizationId),
      staleTime: 120_000,
      retry: false,
    }
  );

  const paymentsQuery = trpc.billing.payments.useQuery(undefined, {
    enabled: Boolean(user?.organizationId && isOrgAdmin),
    retry: false,
  });

  const prepareRegistrationOrderMutation =
    trpc.billing.prepareRegistrationOrder.useMutation();
  const completeRegistrationPaymentMutation =
    trpc.billing.completeRegistrationPayment.useMutation();
  const abortCheckoutMutation = trpc.billing.abortCheckout.useMutation();
  const createOrderMutation = trpc.billing.createOrder.useMutation();
  const verifyPaymentMutation = trpc.billing.verifyPayment.useMutation();
  const contactSalesMutation = trpc.billing.contactSales.useMutation();

  const handleAbortUnpaidSession = async (notice?: string) => {
    clearPendingOrgSetupDraft();
    setPendingSetup(null);
    setCheckoutPlanId(null);
    setCheckoutBusy(false);
    try {
      await abortCheckoutMutation.mutateAsync();
      await Promise.all([
        utils.auth.me.invalidate(),
        utils.billing.currentSubscription.invalidate(),
      ]);
      if (refresh) await refresh();
    } catch {
      // Session cleanup already cleared client state.
    }
    toast.error(
      notice ||
        "Payment was not completed. Session ended and no organization data was saved."
    );
    setLocation("/landing");
  };

  const plans = catalogQuery.data?.plans ?? [];
  const featureLabels = catalogQuery.data?.featureLabels;
  const terms = catalogQuery.data?.terms ?? [];
  const currentSub = subscriptionQuery.data ?? null;

  const selectedPlan = checkoutPlanId
    ? (plans.find(p => p.id === checkoutPlanId) ?? null)
    : null;

  const selectedQuote =
    selectedPlan && selectedPlan.monthlyPriceInr !== null
      ? computeDisplayPricing(selectedPlan.monthlyPriceInr, billingCycle)
      : null;

  const handlePlanSelect = (
    planId: "starter" | "growth" | "enterprise" | "custom"
  ) => {
    if (planId === "custom") {
      setCompanyName(
        pendingSetup?.organizationName ?? currentSub?.organizationName ?? ""
      );
      if (pendingSetup?.adminName) setContactName(pendingSetup.adminName);
      else if (user?.name && !contactName) setContactName(user.name);
      if (pendingSetup?.adminEmail) setWorkEmail(pendingSetup.adminEmail);
      else if (user?.email && !workEmail) setWorkEmail(user.email);
      setSalesSubmitted(false);
      setSalesOpen(true);
      return;
    }

    if (pendingSetup) {
      setCheckoutPlanId(planId);
      return;
    }

    if (!user) {
      setLocation("/landing");
      toast.info(
        "Fill in your organization details first; payment is completed via Razorpay before creation."
      );
      return;
    }

    if (!user.organizationId) {
      setLocation("/onboarding");
      toast.info(
        "Enter your new organization details first to proceed to Razorpay checkout."
      );
      return;
    }

    if (!isOrgAdmin) {
      toast.error(
        "Only organization administrators can purchase or upgrade subscriptions."
      );
      return;
    }

    setCheckoutPlanId(planId);
  };

  const handleLaunchRazorpayCheckout = async () => {
    if (!checkoutPlanId) return;
    setCheckoutBusy(true);
    try {
      await loadRazorpayCheckoutScript();
      if (!window.Razorpay) {
        throw new Error("Razorpay Checkout failed to initialize.");
      }

      if (pendingSetup) {
        const regOrder =
          pendingSetup.mode === "newUser"
            ? await prepareRegistrationOrderMutation.mutateAsync({
                mode: "newUser",
                planId: checkoutPlanId,
                billingCycle,
                organizationName: pendingSetup.organizationName,
                organizationSlug: pendingSetup.organizationSlug,
                description: pendingSetup.description,
                adminName: pendingSetup.adminName,
                adminEmail: pendingSetup.adminEmail,
                password: pendingSetup.password,
              })
            : await prepareRegistrationOrderMutation.mutateAsync({
                mode: "existingUser",
                planId: checkoutPlanId,
                billingCycle,
                organizationName: pendingSetup.organizationName,
                organizationSlug: pendingSetup.organizationSlug,
                description: pendingSetup.description,
              });

        const rzp = new window.Razorpay({
          key: regOrder.keyId,
          amount: regOrder.amountPaise,
          currency: regOrder.currency,
          name: PRODUCT_NAME,
          description: `${regOrder.quote.planName} Plan (${
            regOrder.quote.billingCycle === "annual"
              ? "Annual · 20% Off"
              : "Monthly"
          }) incl. 18% GST`,
          order_id: regOrder.orderId,
          prefill: {
            name: regOrder.prefill.name,
            email: regOrder.prefill.email,
          },
          notes: {
            organization: regOrder.organization.name,
            planId: regOrder.quote.planId,
            billingCycle: regOrder.quote.billingCycle,
          },
          theme: {
            color: "#047857",
          },
          modal: {
            ondismiss: () => {
              void handleAbortUnpaidSession(
                "Checkout cancelled — session ended and no organization data was saved."
              );
            },
          },
          handler: async (response: RazorpayHandlerResponse) => {
            try {
              await completeRegistrationPaymentMutation.mutateAsync({
                checkoutToken: regOrder.checkoutToken,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              });
              trackOrganizationCreated({
                plan_id: regOrder.quote.planId,
                billing_cycle: regOrder.quote.billingCycle,
                setup_mode:
                  pendingSetup.mode === "newUser"
                    ? "new_user"
                    : "existing_user",
              });
              trackPurchase({
                transaction_id: regOrder.orderId,
                currency: "INR",
                value: regOrder.quote.totalInr,
                tax: regOrder.quote.gstInr,
                billing_cycle: regOrder.quote.billingCycle,
                items: [
                  {
                    item_id: regOrder.quote.planId,
                    item_name: regOrder.quote.planName,
                    item_category: "subscription",
                    price: regOrder.quote.subtotalInr,
                    quantity: 1,
                  },
                ],
              });
              clearPendingOrgSetupDraft();
              setPendingSetup(null);
              setCheckoutPlanId(null);
              await Promise.all([
                utils.auth.me.invalidate(),
                utils.billing.currentSubscription.invalidate(),
                utils.organizations.current.invalidate(),
              ]);
              if (refresh) await refresh();
              toast.success(
                `Payment verified! ${regOrder.organization.name} created under ${regOrder.quote.planName}.`
              );
              setLocation("/");
            } catch (err) {
              await handleAbortUnpaidSession(
                err instanceof Error
                  ? err.message
                  : "Payment verification failed — session ended and no data was saved."
              );
            } finally {
              setCheckoutBusy(false);
            }
          },
        });

        rzp.on("payment.failed", (resp: RazorpayFailedResponse) => {
          void handleAbortUnpaidSession(
            resp?.error?.description ||
              "Payment failed in Razorpay Checkout — session ended and no data was saved."
          );
        });

        rzp.open();
        return;
      }

      const order = await createOrderMutation.mutateAsync({
        planId: checkoutPlanId,
        billingCycle,
      });

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        name: PRODUCT_NAME,
        description: `${order.quote.planName} Plan (${
          order.quote.billingCycle === "annual" ? "Annual · 20% Off" : "Monthly"
        }) incl. 18% GST`,
        order_id: order.orderId,
        prefill: {
          name: order.prefill.name,
          email: order.prefill.email,
        },
        notes: {
          organization: order.organization.name,
          planId: order.quote.planId,
          billingCycle: order.quote.billingCycle,
        },
        theme: {
          color: "#047857",
        },
        modal: {
          ondismiss: () => {
            if (currentSub?.isPendingActivation || currentSub?.isExpired) {
              void handleAbortUnpaidSession(
                "Payment required for this workspace — session ended."
              );
            } else {
              setCheckoutBusy(false);
            }
          },
        },
        handler: async (response: RazorpayHandlerResponse) => {
          try {
            const wasPending = Boolean(currentSub?.isPendingActivation);
            await verifyPaymentMutation.mutateAsync({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
            trackPurchase({
              transaction_id: order.orderId,
              currency: "INR",
              value: order.quote.totalInr,
              tax: order.quote.gstInr,
              billing_cycle: order.quote.billingCycle,
              items: [
                {
                  item_id: order.quote.planId,
                  item_name: order.quote.planName,
                  item_category: "subscription",
                  price: order.quote.subtotalInr,
                  quantity: 1,
                },
              ],
            });
            await Promise.all([
              utils.billing.currentSubscription.invalidate(),
              utils.billing.payments.invalidate(),
              utils.organizations.current.invalidate(),
            ]);
            setCheckoutPlanId(null);
            toast.success(
              `${order.quote.planName} plan activated for ${order.organization.name}!`
            );
            if (wasPending) {
              setLocation("/");
            }
          } catch (err) {
            await handleAbortUnpaidSession(
              err instanceof Error
                ? err.message
                : "Payment signature verification failed — session ended."
            );
          } finally {
            setCheckoutBusy(false);
          }
        },
      });

      rzp.on("payment.failed", (resp: RazorpayFailedResponse) => {
        if (currentSub?.isPendingActivation || currentSub?.isExpired) {
          void handleAbortUnpaidSession(
            resp?.error?.description ||
              "Payment failed in Razorpay Checkout — session ended."
          );
        } else {
          setCheckoutBusy(false);
          toast.error(
            resp?.error?.description ||
              "Payment failed in Razorpay Checkout. Please retry."
          );
        }
      });

      rzp.open();
    } catch (err) {
      setCheckoutBusy(false);
      toast.error(
        err instanceof Error
          ? err.message
          : "Unable to initiate Razorpay payment."
      );
    }
  };

  const handleSalesSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const seats = Number.parseInt(expectedSeats, 10);
    if (!Number.isFinite(seats) || seats < 101) {
      toast.error(
        "Custom Enterprise inquiries are for organizations with more than 100 active users."
      );
      return;
    }
    try {
      await contactSalesMutation.mutateAsync({
        contactName: contactName.trim(),
        workEmail: workEmail.trim(),
        companyName: companyName.trim(),
        phone: phone.trim() || null,
        expectedSeats: seats,
        notes: notes.trim() || null,
      });
      setSalesSubmitted(true);
      toast.success(
        "Your Custom Enterprise request has been logged. Our team will contact you shortly."
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to submit sales inquiry."
      );
    }
  };

  const pricingContent = (
    <div
      style={{
        maxWidth: "1220px",
        margin: "0 auto",
        padding: hasActiveWorkspaceSession ? "8px 0 48px" : "36px 24px 72px",
      }}
    >
      {/* Hero Banner */}
      <section
        style={{
          background:
            "linear-gradient(135deg, #064E3B 0%, #047857 60%, #059669 100%)",
          borderRadius: "20px",
          padding: "40px 32px",
          color: "#FFFFFF",
          position: "relative",
          overflow: "hidden",
          boxShadow: "0 20px 45px rgba(4, 120, 87, 0.16)",
          marginBottom: "28px",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "24px",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ maxWidth: "690px" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "6px 14px",
                borderRadius: "999px",
                background: "rgba(236, 253, 245, 0.14)",
                border: "1px solid rgba(167, 243, 208, 0.35)",
                color: "#D1FAE5",
                fontSize: "12px",
                fontWeight: 700,
                letterSpacing: "0.04em",
                marginBottom: "16px",
              }}
            >
              <Sparkles size={14} />
              INR ORGANIZATION LICENSING · RAZORPAY VERIFIED
            </div>
            <h1
              style={{
                margin: "0 0 12px",
                fontSize: "clamp(26px, 4vw, 38px)",
                fontWeight: 800,
                lineHeight: 1.15,
                letterSpacing: "-0.02em",
              }}
            >
              Organization-level INR pricing built for consulting delivery
            </h1>
            <p
              style={{
                margin: 0,
                color: "#ECFDF5",
                fontSize: "15.5px",
                lineHeight: 1.6,
                opacity: 0.94,
              }}
            >
              License your entire practice under one predictable INR
              subscription. Organizations provision immediately in the database
              upon verified Razorpay payment with transparent 18% GST
              itemization.
            </p>
          </div>

          {/* Billing Cycle Toggle */}
          <div
            style={{
              background: "rgba(255, 255, 255, 0.1)",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              borderRadius: "14px",
              padding: "16px",
              minWidth: "270px",
              backdropFilter: "blur(6px)",
            }}
          >
            <div
              style={{
                fontSize: "12px",
                fontWeight: 700,
                color: "#D1FAE5",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                marginBottom: "10px",
              }}
            >
              Billing Schedule
            </div>
            <div
              role="group"
              aria-label="Billing cycle"
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "6px",
                background: "rgba(6, 78, 59, 0.6)",
                padding: "4px",
                borderRadius: "10px",
              }}
            >
              <button
                type="button"
                onClick={() => setBillingCycle("monthly")}
                style={{
                  border: "none",
                  borderRadius: "8px",
                  padding: "9px 12px",
                  fontWeight: 700,
                  fontSize: "13px",
                  cursor: "pointer",
                  background:
                    billingCycle === "monthly" ? "#FFFFFF" : "transparent",
                  color: billingCycle === "monthly" ? "#064E3B" : "#ECFDF5",
                  transition: "all 0.15s ease",
                }}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle("annual")}
                style={{
                  border: "none",
                  borderRadius: "8px",
                  padding: "9px 12px",
                  fontWeight: 700,
                  fontSize: "13px",
                  cursor: "pointer",
                  background:
                    billingCycle === "annual" ? "#FFFFFF" : "transparent",
                  color: billingCycle === "annual" ? "#064E3B" : "#ECFDF5",
                  transition: "all 0.15s ease",
                }}
              >
                Annual · 20% Off
              </button>
            </div>
            <div
              style={{
                marginTop: "10px",
                fontSize: "12px",
                color: "#D1FAE5",
                display: "flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <BadgeIndianRupee size={14} />
              <span>
                {billingCycle === "annual"
                  ? "Annual billing saves 20% across 12 months (+ 18% GST)"
                  : "Flexible monthly billing in INR (+ 18% GST)"}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Pending New Organization Checkout Banner (Zero DB Writes Until Payment) */}
      {pendingSetup && (
        <section
          className="surface-card"
          style={{
            padding: "24px",
            marginBottom: "28px",
            borderRadius: "16px",
            border: "2px solid #047857",
            background: "#ECFDF5",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "18px",
            }}
          >
            <div style={{ maxWidth: "700px" }}>
              <div
                style={{
                  fontSize: "12px",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: "#047857",
                  marginBottom: "6px",
                }}
              >
                Step 2 of 2 · Complete Payment to Create Organization
              </div>
              <h2
                style={{
                  margin: "0 0 8px",
                  fontSize: "20px",
                  fontWeight: 800,
                  color: "#064E3B",
                }}
              >
                Ready to provision {pendingSetup.organizationName} (
                <code>{pendingSetup.organizationSlug}</code>)
              </h2>
              <p
                style={{
                  margin: 0,
                  fontSize: "13.5px",
                  lineHeight: 1.55,
                  color: "#334155",
                }}
              >
                No organization or user data has been saved to the database yet.
                Choose Starter, Growth, or Enterprise below and complete
                Razorpay payment to create your workspace immediately.
                Cancelling checkout ends this session without saving data.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleAbortUnpaidSession(
                  "Setup cancelled — session ended and no organization data was saved."
                )
              }
              className="button button-quiet"
              style={{
                padding: "10px 16px",
                fontSize: "13px",
                fontWeight: 700,
                border: "1px solid #CBD5E1",
              }}
            >
              Cancel &amp; End Session
            </button>
          </div>
        </section>
      )}

      {/* Active Organization Subscription Banner */}
      {currentSub && currentSub.isPendingActivation && (
        <section
          className="surface-card"
          style={{
            padding: "24px",
            marginBottom: "28px",
            borderRadius: "16px",
            border: "2px solid #DC2626",
            background: "#FEF2F2",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "18px",
            }}
          >
            <div style={{ maxWidth: "660px" }}>
              <div
                style={{
                  fontSize: "12px",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: "#B91C1C",
                  marginBottom: "6px",
                }}
              >
                Payment Required · {currentSub.organizationName}
              </div>
              <h2
                style={{
                  margin: "0 0 8px",
                  fontSize: "20px",
                  fontWeight: 800,
                  color: "#7F1D1D",
                }}
              >
                Complete Razorpay payment to unlock your workspace
              </h2>
              <p
                style={{
                  margin: 0,
                  fontSize: "13.5px",
                  lineHeight: 1.55,
                  color: "#7F1D1D",
                }}
              >
                Select Starter, Growth, or Enterprise below to finish payment
                via Razorpay. Exiting checkout without paying ends your admin
                session.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleAbortUnpaidSession(
                  "Payment was not completed — admin session ended."
                )
              }
              className="button button-quiet"
              style={{
                padding: "10px 16px",
                fontSize: "13px",
                fontWeight: 700,
              }}
            >
              Sign Out &amp; Cancel
            </button>
          </div>
        </section>
      )}

      {currentSub && !currentSub.isPendingActivation && (
        <section
          className="surface-card"
          style={{
            padding: "20px 24px",
            marginBottom: "28px",
            borderRadius: "14px",
            border: currentSub.isExpired
              ? "1px solid #FECACA"
              : "1px solid #A7F3D0",
            background: currentSub.isExpired ? "#FEF2F2" : "#F0FDF4",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "16px",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  flexWrap: "wrap",
                  marginBottom: "6px",
                }}
              >
                <span
                  style={{
                    fontSize: "13px",
                    fontWeight: 700,
                    color: "#064E3B",
                  }}
                >
                  {currentSub.organizationName}
                </span>
                <span
                  style={{
                    fontSize: "11.5px",
                    fontWeight: 700,
                    padding: "3px 10px",
                    borderRadius: "999px",
                    background: currentSub.isExpired
                      ? "#DC2626"
                      : currentSub.isTrialing
                        ? "#047857"
                        : "#059669",
                    color: "#FFFFFF",
                  }}
                >
                  {currentSub.planName} ·{" "}
                  {currentSub.status === "trialing"
                    ? `Free Trial (${currentSub.trialDaysRemaining ?? 0}d left)`
                    : currentSub.status === "active"
                      ? `Active (${currentSub.billingCycle})`
                      : "Expired · Read-Only"}
                </span>
                <span
                  style={{
                    fontSize: "11.5px",
                    color: currentSub.razorpayConfigured
                      ? "#047857"
                      : "#B45309",
                    fontWeight: 600,
                  }}
                >
                  {currentSub.razorpayConfigured
                    ? "Razorpay Checkout Ready"
                    : "Razorpay Keys Not Set in Env"}
                </span>
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: "13px",
                  color: "#334155",
                }}
              >
                {currentSub.isTrialing && currentSub.trialEndsAt
                  ? `Your 14-day no-card Growth trial runs through ${formatDateDisplay(currentSub.trialEndsAt)}.`
                  : currentSub.currentPeriodEnd
                    ? `Current billing cycle valid through ${formatDateDisplay(currentSub.currentPeriodEnd)}.`
                    : "Upgrade below to keep uninterrupted team access."}
                {!isOrgAdmin &&
                  " Only organization administrators can change plans."}
              </p>
            </div>

            <div style={{ minWidth: "240px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "12.5px",
                  fontWeight: 700,
                  color: "#0F172A",
                  marginBottom: "6px",
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                >
                  <Users size={14} /> Active Seats Enforced
                </span>
                <span>
                  {currentSub.seatsUsed} / {currentSub.userLimit} users
                </span>
              </div>
              <div
                style={{
                  height: "8px",
                  borderRadius: "999px",
                  background: "#DCFCE7",
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${Math.min(
                      100,
                      Math.round(
                        (currentSub.seatsUsed /
                          Math.max(1, currentSub.userLimit)) *
                          100
                      )
                    )}%`,
                    background:
                      currentSub.seatsUsed >= currentSub.userLimit
                        ? "#DC2626"
                        : "#047857",
                    transition: "width 0.3s ease",
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Plan Cards */}
      <section
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          gap: "20px",
          marginBottom: "40px",
          alignItems: "stretch",
        }}
      >
        {catalogQuery.isLoading ? (
          <div
            style={{
              gridColumn: "1 / -1",
              padding: "48px",
              textAlign: "center",
              color: "#64748B",
            }}
          >
            <Loader2
              size={24}
              className="animate-spin"
              style={{ margin: "0 auto 10px" }}
            />
            Loading INR subscription tiers...
          </div>
        ) : catalogQuery.isError ? (
          <div
            style={{
              gridColumn: "1 / -1",
              padding: "36px 24px",
              textAlign: "center",
              background: "#FEF2F2",
              border: "1px solid #FECACA",
              borderRadius: "14px",
              color: "#991B1B",
            }}
          >
            <p
              style={{ margin: "0 0 12px", fontWeight: 700, fontSize: "15px" }}
            >
              Unable to reach the billing API on port 5000.
            </p>
            <p style={{ margin: "0 0 16px", fontSize: "13.5px" }}>
              Start the backend server (
              <code>npm --prefix backend run dev</code>) and retry.
            </p>
            <button
              type="button"
              onClick={() => catalogQuery.refetch()}
              className="button button-primary"
              style={{ padding: "8px 18px" }}
            >
              Retry Connection
            </button>
          </div>
        ) : (
          plans.map(plan => {
            const isPopular = plan.id === "growth";
            const isCurrentActive =
              currentSub?.planId === plan.id && currentSub.status === "active";
            const pricing =
              plan.monthlyPriceInr !== null
                ? computeDisplayPricing(plan.monthlyPriceInr, billingCycle)
                : null;

            return (
              <article
                key={plan.id}
                style={{
                  background: "#FFFFFF",
                  borderRadius: "16px",
                  padding: "26px 24px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  border: isPopular ? "2px solid #047857" : "1px solid #E2E8F0",
                  boxShadow: isPopular
                    ? "0 16px 38px rgba(4, 120, 87, 0.12)"
                    : "0 4px 14px rgba(15, 23, 42, 0.04)",
                  position: "relative",
                }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      marginBottom: "10px",
                    }}
                  >
                    <h2
                      style={{
                        margin: 0,
                        fontSize: "20px",
                        fontWeight: 800,
                        color: "#0F172A",
                      }}
                    >
                      {plan.name}
                    </h2>
                    {plan.badge && (
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "4px 10px",
                          borderRadius: "999px",
                          background: "#ECFDF5",
                          color: "#047857",
                          border: "1px solid #A7F3D0",
                        }}
                      >
                        {plan.badge}
                      </span>
                    )}
                    {isCurrentActive && !plan.badge && (
                      <span
                        style={{
                          fontSize: "11px",
                          fontWeight: 700,
                          padding: "4px 10px",
                          borderRadius: "999px",
                          background: "#047857",
                          color: "#FFFFFF",
                        }}
                      >
                        Active Plan
                      </span>
                    )}
                  </div>

                  <p
                    style={{
                      margin: "0 0 18px",
                      fontSize: "13.5px",
                      lineHeight: 1.5,
                      color: "#475569",
                      minHeight: "42px",
                    }}
                  >
                    {plan.tagline}
                  </p>

                  {/* Price Block */}
                  <div
                    style={{
                      padding: "14px 0",
                      borderTop: "1px solid #F1F5F9",
                      borderBottom: "1px solid #F1F5F9",
                      marginBottom: "16px",
                    }}
                  >
                    {pricing ? (
                      <>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "baseline",
                            gap: "6px",
                            flexWrap: "wrap",
                          }}
                        >
                          <span
                            style={{
                              fontSize: "30px",
                              fontWeight: 800,
                              color: "#0F172A",
                              letterSpacing: "-0.02em",
                            }}
                          >
                            {formatInr(pricing.effectiveMonthlyInr)}
                          </span>
                          <span style={{ fontSize: "13px", color: "#64748B" }}>
                            / month
                          </span>
                          {billingCycle === "annual" && (
                            <span
                              style={{
                                fontSize: "12.5px",
                                color: "#94A3B8",
                                textDecoration: "line-through",
                                marginLeft: "4px",
                              }}
                            >
                              {formatInr(pricing.listMonthlyInr)}
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            marginTop: "4px",
                            fontSize: "12px",
                            color: "#047857",
                            fontWeight: 600,
                          }}
                        >
                          {billingCycle === "annual"
                            ? `Billed ${formatInr(pricing.subtotalInr)}/yr (Save ${formatInr(pricing.annualSavingsInr)}) + 18% GST`
                            : `Billed ${formatInr(pricing.subtotalInr)}/mo + 18% GST (${formatInr(pricing.totalInr, true)} incl. GST)`}
                        </div>
                      </>
                    ) : (
                      <>
                        <div
                          style={{
                            fontSize: "26px",
                            fontWeight: 800,
                            color: "#0F172A",
                          }}
                        >
                          Custom Quote
                        </div>
                        <div
                          style={{
                            marginTop: "4px",
                            fontSize: "12px",
                            color: "#475569",
                            fontWeight: 600,
                          }}
                        >
                          Annual volume pricing in INR + GST
                        </div>
                      </>
                    )}
                  </div>

                  {/* Seat Limit Pill */}
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      padding: "6px 10px",
                      borderRadius: "8px",
                      background: "#F8FAFC",
                      border: "1px solid #E2E8F0",
                      fontSize: "12.5px",
                      fontWeight: 700,
                      color: "#0F172A",
                      marginBottom: "16px",
                    }}
                  >
                    <Users size={14} color="#047857" />
                    {plan.userLimitLabel}
                  </div>

                  {/* Highlights */}
                  <ul
                    style={{
                      listStyle: "none",
                      padding: 0,
                      margin: "0 0 22px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "9px",
                    }}
                  >
                    {plan.highlights.map(item => (
                      <li
                        key={item}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: "8px",
                          fontSize: "13px",
                          color: "#334155",
                          lineHeight: 1.4,
                        }}
                      >
                        <CheckCircle2
                          size={15}
                          color="#059669"
                          style={{ flexShrink: 0, marginTop: "2px" }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => handlePlanSelect(plan.id)}
                  disabled={
                    isCurrentActive && currentSub?.billingCycle === billingCycle
                  }
                  style={{
                    width: "100%",
                    padding: "11px 16px",
                    borderRadius: "10px",
                    border:
                      plan.id === "custom"
                        ? "1px solid #047857"
                        : "1px solid transparent",
                    background:
                      isCurrentActive &&
                      currentSub?.billingCycle === billingCycle
                        ? "#E2E8F0"
                        : plan.id === "custom"
                          ? "#ECFDF5"
                          : isPopular
                            ? "#047857"
                            : "#0F172A",
                    color:
                      isCurrentActive &&
                      currentSub?.billingCycle === billingCycle
                        ? "#475569"
                        : plan.id === "custom"
                          ? "#064E3B"
                          : "#FFFFFF",
                    fontSize: "13.5px",
                    fontWeight: 700,
                    cursor:
                      isCurrentActive &&
                      currentSub?.billingCycle === billingCycle
                        ? "default"
                        : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "8px",
                  }}
                >
                  {isCurrentActive &&
                  currentSub?.billingCycle === billingCycle ? (
                    <>
                      <Check size={15} /> Current Active Plan
                    </>
                  ) : plan.id === "custom" ? (
                    <>
                      <Building2 size={15} /> Contact Sales
                    </>
                  ) : !user && !pendingSetup ? (
                    <>
                      Get Started &amp; Pay <ArrowRight size={15} />
                    </>
                  ) : pendingSetup ? (
                    <>
                      <CreditCard size={15} /> Pay &amp; Create {plan.name}
                    </>
                  ) : (
                    <>
                      <CreditCard size={15} />{" "}
                      {isCurrentActive
                        ? `Switch to ${billingCycle === "annual" ? "Annual" : "Monthly"}`
                        : plan.ctaLabel}
                    </>
                  )}
                </button>
              </article>
            );
          })
        )}
      </section>

      {/* Feature Comparison Matrix */}
      {plans.length > 0 && featureLabels && (
        <section
          style={{
            background: "#FFFFFF",
            borderRadius: "16px",
            border: "1px solid #E2E8F0",
            padding: "28px 24px",
            marginBottom: "32px",
            overflowX: "auto",
          }}
        >
          <div style={{ marginBottom: "18px" }}>
            <h2
              style={{
                margin: "0 0 6px",
                fontSize: "20px",
                fontWeight: 800,
                color: "#0F172A",
              }}
            >
              Compare Plan Capabilities & Limits
            </h2>
            <p style={{ margin: 0, fontSize: "13.5px", color: "#64748B" }}>
              Seat limits and module entitlements are strictly enforced on the
              server per organization.
            </p>
          </div>

          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "13.5px",
              minWidth: "680px",
            }}
          >
            <thead>
              <tr style={{ borderBottom: "2px solid #E2E8F0" }}>
                <th
                  style={{
                    textAlign: "left",
                    padding: "12px 10px",
                    color: "#475569",
                    fontWeight: 700,
                  }}
                >
                  Capability
                </th>
                {plans.map(plan => (
                  <th
                    key={plan.id}
                    style={{
                      textAlign: "center",
                      padding: "12px 10px",
                      color: plan.id === "growth" ? "#047857" : "#0F172A",
                      fontWeight: 800,
                    }}
                  >
                    {plan.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: "1px solid #F1F5F9" }}>
                <td
                  style={{
                    padding: "12px 10px",
                    fontWeight: 600,
                    color: "#0F172A",
                  }}
                >
                  Active user seat limit
                </td>
                {plans.map(plan => (
                  <td
                    key={plan.id}
                    style={{
                      textAlign: "center",
                      padding: "12px 10px",
                      fontWeight: 700,
                      color: "#047857",
                    }}
                  >
                    {plan.userLimit ? `Up to ${plan.userLimit}` : "100+ Custom"}
                  </td>
                ))}
              </tr>

              {(
                Object.keys(featureLabels) as Array<keyof typeof featureLabels>
              ).map(key => (
                <tr key={key} style={{ borderBottom: "1px solid #F1F5F9" }}>
                  <td style={{ padding: "12px 10px", color: "#334155" }}>
                    {featureLabels[key]}
                  </td>
                  {plans.map(plan => (
                    <td
                      key={plan.id}
                      style={{ textAlign: "center", padding: "12px 10px" }}
                    >
                      {plan.features[key] ? (
                        <Check
                          size={16}
                          color="#059669"
                          style={{ margin: "0 auto" }}
                        />
                      ) : (
                        <Minus
                          size={16}
                          color="#CBD5E1"
                          style={{ margin: "0 auto" }}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Payment Receipts (Org Admins) */}
      {isOrgAdmin && paymentsQuery.data && paymentsQuery.data.length > 0 && (
        <section
          style={{
            background: "#FFFFFF",
            borderRadius: "16px",
            border: "1px solid #E2E8F0",
            padding: "24px",
            marginBottom: "32px",
            overflowX: "auto",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              marginBottom: "14px",
            }}
          >
            <Receipt size={18} color="#047857" />
            <h2
              style={{
                margin: 0,
                fontSize: "18px",
                fontWeight: 800,
                color: "#0F172A",
              }}
            >
              Subscription Payment & GST History
            </h2>
          </div>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: "13px",
              minWidth: "640px",
            }}
          >
            <thead>
              <tr
                style={{ borderBottom: "1px solid #E2E8F0", color: "#64748B" }}
              >
                <th style={{ textAlign: "left", padding: "10px 8px" }}>
                  Receipt
                </th>
                <th style={{ textAlign: "left", padding: "10px 8px" }}>Plan</th>
                <th style={{ textAlign: "right", padding: "10px 8px" }}>
                  Subtotal
                </th>
                <th style={{ textAlign: "right", padding: "10px 8px" }}>
                  18% GST
                </th>
                <th style={{ textAlign: "right", padding: "10px 8px" }}>
                  Total Paid
                </th>
                <th style={{ textAlign: "left", padding: "10px 8px" }}>
                  Razorpay Payment ID
                </th>
                <th style={{ textAlign: "left", padding: "10px 8px" }}>Date</th>
              </tr>
            </thead>
            <tbody>
              {paymentsQuery.data.map(row => (
                <tr key={row.id} style={{ borderBottom: "1px solid #F1F5F9" }}>
                  <td style={{ padding: "10px 8px", fontFamily: "monospace" }}>
                    {row.receipt}
                  </td>
                  <td style={{ padding: "10px 8px", fontWeight: 600 }}>
                    {row.planName} ({row.billingCycle})
                  </td>
                  <td style={{ padding: "10px 8px", textAlign: "right" }}>
                    {formatInr(row.subtotalInr, true)}
                  </td>
                  <td style={{ padding: "10px 8px", textAlign: "right" }}>
                    {formatInr(row.gstInr, true)}
                  </td>
                  <td
                    style={{
                      padding: "10px 8px",
                      textAlign: "right",
                      fontWeight: 700,
                      color: "#047857",
                    }}
                  >
                    {formatInr(row.totalInr, true)}
                  </td>
                  <td style={{ padding: "10px 8px", fontFamily: "monospace" }}>
                    {row.razorpayPaymentId || "—"}
                  </td>
                  <td style={{ padding: "10px 8px", color: "#64748B" }}>
                    {formatDateDisplay(row.paidAt ?? row.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* GST & Subscription Terms */}
      <section
        style={{
          background: "#F8FAFC",
          borderRadius: "16px",
          border: "1px solid #E2E8F0",
          padding: "24px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginBottom: "12px",
          }}
        >
          <FileText size={18} color="#047857" />
          <h2
            style={{
              margin: 0,
              fontSize: "17px",
              fontWeight: 800,
              color: "#0F172A",
            }}
          >
            GST & Subscription Terms
          </h2>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))",
            gap: "12px",
          }}
        >
          {terms.map(term => (
            <div
              key={term}
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "8px",
                fontSize: "13px",
                color: "#475569",
                lineHeight: 1.5,
              }}
            >
              <ShieldCheck
                size={15}
                color="#047857"
                style={{ flexShrink: 0, marginTop: "3px" }}
              />
              <span>{term}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Razorpay Order & GST Summary Modal */}
      {selectedPlan && selectedQuote && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-modal-title"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
            zIndex: 60,
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: "16px",
              maxWidth: "480px",
              width: "100%",
              padding: "24px",
              boxShadow: "0 24px 60px rgba(15, 23, 42, 0.28)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "16px",
              }}
            >
              <div>
                <h3
                  id="checkout-modal-title"
                  style={{
                    margin: 0,
                    fontSize: "18px",
                    fontWeight: 800,
                    color: "#0F172A",
                  }}
                >
                  Confirm {selectedPlan.name} Subscription
                </h3>
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: "12.5px",
                    color: "#64748B",
                  }}
                >
                  {pendingSetup?.organizationName ??
                    currentSub?.organizationName}{" "}
                  · {selectedPlan.userLimitLabel}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close checkout dialog"
                onClick={() => !checkoutBusy && setCheckoutPlanId(null)}
                style={{
                  border: "none",
                  background: "#F1F5F9",
                  borderRadius: "8px",
                  width: "32px",
                  height: "32px",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                background: "#F8FAFC",
                borderRadius: "12px",
                border: "1px solid #E2E8F0",
                padding: "16px",
                marginBottom: "16px",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                fontSize: "13.5px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#475569" }}>
                  {selectedPlan.name} (
                  {billingCycle === "annual" ? "12 months" : "1 month"})
                </span>
                <strong style={{ color: "#0F172A" }}>
                  {formatInr(selectedQuote.subtotalInr, true)}
                </strong>
              </div>
              {selectedQuote.annualSavingsInr > 0 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    color: "#047857",
                  }}
                >
                  <span>Annual 20% discount applied</span>
                  <strong>-{formatInr(selectedQuote.annualSavingsInr)}</strong>
                </div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#475569" }}>Applicable GST (18%)</span>
                <strong style={{ color: "#0F172A" }}>
                  {formatInr(selectedQuote.gstInr, true)}
                </strong>
              </div>
              <div
                style={{
                  borderTop: "1px dashed #CBD5E1",
                  paddingTop: "10px",
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "15.5px",
                }}
              >
                <span style={{ fontWeight: 800, color: "#0F172A" }}>
                  Total Payable (INR)
                </span>
                <strong style={{ color: "#047857" }}>
                  {formatInr(selectedQuote.totalInr, true)}
                </strong>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                color: "#64748B",
                marginBottom: "18px",
              }}
            >
              <Lock size={14} color="#047857" />
              <span>
                Secured via Razorpay Order API & HMAC-SHA256 verification.
              </span>
            </div>

            <div
              style={{
                display: "flex",
                gap: "10px",
                justifyContent: "flex-end",
              }}
            >
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={() => setCheckoutPlanId(null)}
                className="button button-quiet"
                style={{ padding: "10px 16px" }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={checkoutBusy}
                onClick={handleLaunchRazorpayCheckout}
                className="button button-primary"
                style={{
                  padding: "10px 18px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                }}
              >
                {checkoutBusy ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    <IndianRupee size={15} />
                    Pay {formatInr(selectedQuote.totalInr, true)} with Razorpay
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Enterprise Contact Sales Modal */}
      {salesOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sales-modal-title"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.55)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
            zIndex: 60,
          }}
        >
          <div
            style={{
              background: "#FFFFFF",
              borderRadius: "16px",
              maxWidth: "500px",
              width: "100%",
              padding: "24px",
              boxShadow: "0 24px 60px rgba(15, 23, 42, 0.28)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "14px",
              }}
            >
              <div>
                <h3
                  id="sales-modal-title"
                  style={{
                    margin: 0,
                    fontSize: "18px",
                    fontWeight: 800,
                    color: "#0F172A",
                  }}
                >
                  Custom Enterprise Inquiry
                </h3>
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: "12.5px",
                    color: "#64748B",
                  }}
                >
                  For consulting organizations exceeding 100 active users.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close sales inquiry dialog"
                onClick={() => setSalesOpen(false)}
                style={{
                  border: "none",
                  background: "#F1F5F9",
                  borderRadius: "8px",
                  width: "32px",
                  height: "32px",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                <X size={16} />
              </button>
            </div>

            {salesSubmitted ? (
              <div style={{ textAlign: "center", padding: "20px 8px" }}>
                <CheckCircle2
                  size={40}
                  color="#059669"
                  style={{ margin: "0 auto 12px" }}
                />
                <h4
                  style={{
                    margin: "0 0 8px",
                    fontSize: "17px",
                    fontWeight: 700,
                  }}
                >
                  Inquiry Received
                </h4>
                <p
                  style={{
                    margin: "0 0 18px",
                    fontSize: "13.5px",
                    color: "#475569",
                  }}
                >
                  Our enterprise licensing desk has recorded your requirement
                  for <strong>{expectedSeats}+ seats</strong> and will reach out
                  to <strong>{workEmail}</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setSalesOpen(false)}
                  className="button button-primary"
                  style={{ padding: "10px 20px" }}
                >
                  Done
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSalesSubmit}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "10px",
                  }}
                >
                  <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                    Full Name *
                    <input
                      required
                      value={contactName}
                      onChange={e => setContactName(e.target.value)}
                      placeholder="Asha Mehta"
                      style={{
                        width: "100%",
                        marginTop: "4px",
                        padding: "9px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </label>
                  <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                    Work Email *
                    <input
                      type="email"
                      required
                      value={workEmail}
                      onChange={e => setWorkEmail(e.target.value)}
                      placeholder="asha@company.in"
                      style={{
                        width: "100%",
                        marginTop: "4px",
                        padding: "9px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </label>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "10px",
                  }}
                >
                  <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                    Organization Name *
                    <input
                      required
                      value={companyName}
                      onChange={e => setCompanyName(e.target.value)}
                      placeholder="Acme Advisory LLP"
                      style={{
                        width: "100%",
                        marginTop: "4px",
                        padding: "9px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </label>
                  <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                    Expected Active Users *
                    <input
                      type="number"
                      min={101}
                      required
                      value={expectedSeats}
                      onChange={e => setExpectedSeats(e.target.value)}
                      style={{
                        width: "100%",
                        marginTop: "4px",
                        padding: "9px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </label>
                </div>

                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <Phone size={12} /> Phone (Optional)
                  </span>
                  <input
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "9px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  />
                </label>

                <label style={{ fontSize: "12.5px", fontWeight: 600 }}>
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <Mail size={12} /> Deployment / Compliance Notes
                  </span>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    placeholder="Multi-practice rollout, custom PO billing, GSTIN..."
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "9px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  />
                </label>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "10px",
                    marginTop: "6px",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSalesOpen(false)}
                    className="button button-quiet"
                    style={{ padding: "9px 14px" }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={contactSalesMutation.isPending}
                    className="button button-primary"
                    style={{ padding: "9px 18px" }}
                  >
                    {contactSalesMutation.isPending
                      ? "Submitting..."
                      : "Submit Inquiry"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (
    hasActiveWorkspaceSession &&
    period &&
    onPeriodChange &&
    !currentSub?.isPendingActivation
  ) {
    return (
      <AppShell
        period={period}
        onPeriodChange={onPeriodChange}
        showPeriod={false}
      >
        {pricingContent}
      </AppShell>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#F8FAFC" }}>
      <header
        style={{
          background: "#FFFFFF",
          borderBottom: "1px solid #E2E8F0",
          position: "sticky",
          top: 0,
          zIndex: 40,
        }}
      >
        <div
          style={{
            maxWidth: "1220px",
            margin: "0 auto",
            padding: "14px 24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
          }}
        >
          <Link
            href="/landing"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              textDecoration: "none",
              color: "#0F172A",
            }}
          >
            <BrandMark className="brand-logo" />
            <div>
              <div style={{ fontWeight: 800, fontSize: "17px" }}>
                {PRODUCT_NAME}
              </div>
              <div style={{ fontSize: "11.5px", color: "#64748B" }}>
                INR SaaS Plans & Licensing
              </div>
            </div>
          </Link>

          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <Link
              href="/landing"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "13.5px",
                fontWeight: 600,
                color: "#334155",
                textDecoration: "none",
                padding: "8px 12px",
              }}
            >
              <ArrowLeft size={15} /> Back to Home
            </Link>
            {!currentSub?.isPendingActivation && !pendingSetup && (
              <Link
                href={user ? "/" : "/landing"}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  background: "#047857",
                  color: "#FFFFFF",
                  borderRadius: "8px",
                  padding: "9px 16px",
                  fontSize: "13.5px",
                  fontWeight: 700,
                  textDecoration: "none",
                }}
              >
                {user ? "Open Workspace" : "Create Organization"}
                <ArrowRight size={15} />
              </Link>
            )}
          </div>
        </div>
      </header>
      {pricingContent}
    </div>
  );
}
