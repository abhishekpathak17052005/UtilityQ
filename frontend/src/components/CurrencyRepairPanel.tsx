import { useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/DashboardPrimitives";
import { useAuth } from "@/contexts/AuthContext";
import { trpc } from "@/lib/trpc";

type CurrencyCode = "USD" | "EUR" | "GBP" | "INR";
type Resolution =
  | "confirm_original"
  | "explicit_conversion"
  | "keep_quarantined"
  | "return_to_draft";

export function CurrencyRepairPanel() {
  const { can } = useAuth();
  const canRepair = can("billing.approve");
  const utils = trpc.useUtils();

  const listQuery = trpc.timeEntries.quarantinedCurrency.useQuery(undefined, {
    enabled: canRepair,
    retry: false,
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resolution, setResolution] = useState<Resolution>("keep_quarantined");
  const [authoritativeCurrency, setAuthoritativeCurrency] =
    useState<CurrencyCode>("USD");
  const [sourceCurrency, setSourceCurrency] = useState<CurrencyCode>("USD");
  const [targetCurrency, setTargetCurrency] = useState<CurrencyCode>("INR");
  const [exchangeRate, setExchangeRate] = useState("");
  const [exchangeRateSource, setExchangeRateSource] = useState("");
  const [effectiveDate, setEffectiveDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const repairMutation = trpc.timeEntries.repairCurrency.useMutation({
    onSuccess: result => {
      toast.success(
        `Currency resolution "${result.resolution}" recorded with audit log.`
      );
      setSelectedId(null);
      setFormError(null);
      setReason("");
      setConfirmed(false);
      void utils.timeEntries.quarantinedCurrency.invalidate();
      void utils.timeEntries.list.invalidate();
    },
    onError: err => {
      setFormError(err.message || "Failed to repair currency entry.");
      toast.error(err.message || "Failed to repair currency entry.");
    },
  });

  if (!canRepair) return null;
  const items = listQuery.data ?? [];
  if (items.length === 0) return null;

  const selected = items.find(i => i.id === selectedId) ?? null;

  const openModal = (entry: (typeof items)[number]) => {
    setSelectedId(entry.id);
    setResolution("keep_quarantined");
    setAuthoritativeCurrency(entry.entryCurrency ?? entry.consultantCurrency ?? "USD");
    setSourceCurrency(entry.consultantCurrency ?? entry.entryCurrency ?? "USD");
    setTargetCurrency(entry.projectCurrency ?? "INR");
    setExchangeRate("");
    setExchangeRateSource("");
    setEffectiveDate(new Date().toISOString().slice(0, 10));
    setReason("");
    setConfirmed(false);
    setFormError(null);
  };

  return (
    <section
      className="panel"
      style={{
        marginBottom: "18px",
        border: "1px solid #FCD34D",
        background: "#FFFBEB",
        padding: "16px 18px",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
          marginBottom: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <ShieldAlert size={18} color="#B45309" />
          <div>
            <strong style={{ color: "#78350F", fontSize: "14px" }}>
              Quarantined Currency Integrity Queue ({items.length})
            </strong>
            <div style={{ fontSize: "12px", color: "#92400E" }}>
              These entries are blocked from approval and invoicing until
              Finance records an explicit audited resolution.
            </div>
          </div>
        </div>
      </div>

      <div style={{ overflowX: "auto" }}>
        <table className="data-table" style={{ width: "100%", background: "#FFFFFF" }}>
          <thead>
            <tr>
              <th>Consultant</th>
              <th>Project</th>
              <th>Date / Hours</th>
              <th>Rate Snapshot</th>
              <th>Currencies (Entry / Cons / Proj)</th>
              <th>Status</th>
              <th>Reason</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map(item => (
              <tr key={item.id}>
                <td>{item.consultantName}</td>
                <td>{item.projectName}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {item.workDate} · {item.hours}h
                </td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {item.billingRateSnapshot ?? "—"}
                </td>
                <td style={{ whiteSpace: "nowrap", fontFamily: "monospace", fontSize: "12px" }}>
                  {item.entryCurrency ?? "NONE"} /{" "}
                  {item.consultantCurrency ?? "—"} /{" "}
                  {item.projectCurrency ?? "—"}
                </td>
                <td>
                  <StatusBadge tone="warning">{item.status}</StatusBadge>
                </td>
                <td style={{ maxWidth: "240px", fontSize: "12px" }}>
                  {item.reason}
                </td>
                <td style={{ textAlign: "right" }}>
                  <button
                    type="button"
                    className="button button-quiet"
                    style={{
                      padding: "4px 10px",
                      fontSize: "12px",
                      color: "#B45309",
                      fontWeight: 700,
                    }}
                    onClick={() => openModal(item)}
                  >
                    <AlertTriangle size={13} /> Repair
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="currency-repair-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 85,
            background: "rgba(15, 23, 42, 0.55)",
            display: "grid",
            placeItems: "center",
            padding: "16px",
          }}
          onClick={() => setSelectedId(null)}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "480px",
              background: "#FFFFFF",
              borderRadius: "16px",
              padding: "24px",
              boxShadow: "0 24px 60px rgba(15, 23, 42, 0.25)",
            }}
            onClick={e => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
              }}
            >
              <h3
                id="currency-repair-title"
                style={{ margin: 0, fontSize: "17px", fontWeight: 800 }}
              >
                Audited Currency Repair
              </h3>
              <button
                type="button"
                aria-label="Close currency repair modal"
                onClick={() => setSelectedId(null)}
                style={{
                  border: "none",
                  background: "#F1F5F9",
                  borderRadius: "8px",
                  width: "30px",
                  height: "30px",
                  cursor: "pointer",
                }}
              >
                <X size={15} />
              </button>
            </div>

            <div
              style={{
                padding: "10px 12px",
                borderRadius: "10px",
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
                fontSize: "12px",
                marginBottom: "14px",
              }}
            >
              <strong>{selected.consultantName}</strong> · {selected.projectName}{" "}
              ({selected.workDate}, {selected.hours}h)
              <div style={{ marginTop: "4px", color: "#475569" }}>
                Entry: <strong>{selected.entryCurrency ?? "MISSING"}</strong> ·
                Consultant: <strong>{selected.consultantCurrency ?? "—"}</strong>{" "}
                · Project: <strong>{selected.projectCurrency ?? "—"}</strong> ·
                Snapshot Rate: <strong>{selected.billingRateSnapshot ?? "—"}</strong>
              </div>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                if (reason.trim().length < 5) {
                  setFormError("Enter an audit reason (min 5 characters).");
                  return;
                }
                if (resolution === "explicit_conversion") {
                  const rateNum = Number(exchangeRate);
                  if (!Number.isFinite(rateNum) || rateNum <= 0) {
                    setFormError("Enter a valid positive exchange rate.");
                    return;
                  }
                  if (sourceCurrency !== targetCurrency && Math.abs(rateNum - 1) < 1e-9) {
                    setFormError(
                      "Refusing 1:1 exchange rate between different currencies."
                    );
                    return;
                  }
                  if (!exchangeRateSource.trim()) {
                    setFormError("Exchange-rate source is required.");
                    return;
                  }
                }
                if (!confirmed) {
                  setFormError(
                    "Confirm this financial resolution before saving."
                  );
                  return;
                }
                setFormError(null);
                repairMutation.mutate({
                  timeEntryId: selected.id,
                  resolution,
                  ...(resolution === "confirm_original"
                    ? { authoritativeCurrency }
                    : {}),
                  ...(resolution === "explicit_conversion"
                    ? {
                        sourceCurrency,
                        targetCurrency,
                        exchangeRate: Number(exchangeRate),
                        exchangeRateSource: exchangeRateSource.trim(),
                        effectiveDate,
                      }
                    : {}),
                  reason: reason.trim(),
                  confirmed: true,
                });
              }}
              style={{ display: "flex", flexDirection: "column", gap: "12px" }}
            >
              <label style={{ fontSize: "12px", fontWeight: 700 }}>
                Resolution Option
                <select
                  value={resolution}
                  onChange={e => {
                    setResolution(e.target.value as Resolution);
                    setFormError(null);
                  }}
                  style={{
                    width: "100%",
                    marginTop: "4px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #CBD5E1",
                  }}
                >
                  <option value="keep_quarantined">Keep quarantined</option>
                  <option value="confirm_original">
                    Confirm original currency (no conversion)
                  </option>
                  <option value="explicit_conversion">
                    Explicit currency conversion (requires rate &amp; source)
                  </option>
                  <option value="return_to_draft">
                    Return Submitted entry to Draft
                  </option>
                </select>
              </label>

              {resolution === "confirm_original" && (
                <label style={{ fontSize: "12px", fontWeight: 700 }}>
                  Authoritative ISO Currency
                  <select
                    value={authoritativeCurrency}
                    onChange={e =>
                      setAuthoritativeCurrency(e.target.value as CurrencyCode)
                    }
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  >
                    <option value="USD">USD</option>
                    <option value="INR">INR</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </label>
              )}

              {resolution === "explicit_conversion" && (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "10px",
                    }}
                  >
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Source Currency
                      <select
                        value={sourceCurrency}
                        onChange={e =>
                          setSourceCurrency(e.target.value as CurrencyCode)
                        }
                        style={{
                          width: "100%",
                          marginTop: "4px",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "1px solid #CBD5E1",
                        }}
                      >
                        <option value="USD">USD</option>
                        <option value="INR">INR</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                      </select>
                    </label>
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Target Currency
                      <select
                        value={targetCurrency}
                        onChange={e =>
                          setTargetCurrency(e.target.value as CurrencyCode)
                        }
                        style={{
                          width: "100%",
                          marginTop: "4px",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "1px solid #CBD5E1",
                        }}
                      >
                        <option value="USD">USD</option>
                        <option value="INR">INR</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                      </select>
                    </label>
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "10px",
                    }}
                  >
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Exchange Rate *
                      <input
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        required
                        value={exchangeRate}
                        onChange={e => {
                          setExchangeRate(e.target.value);
                          setFormError(null);
                        }}
                        placeholder="e.g. 84.50"
                        style={{
                          width: "100%",
                          marginTop: "4px",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "1px solid #CBD5E1",
                        }}
                      />
                    </label>
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Effective Date *
                      <input
                        type="date"
                        required
                        value={effectiveDate}
                        onChange={e => setEffectiveDate(e.target.value)}
                        style={{
                          width: "100%",
                          marginTop: "4px",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "1px solid #CBD5E1",
                        }}
                      />
                    </label>
                  </div>
                  <label style={{ fontSize: "12px", fontWeight: 700 }}>
                    Exchange Rate Source *
                    <input
                      required
                      value={exchangeRateSource}
                      onChange={e => {
                        setExchangeRateSource(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="e.g. RBI Reference Rate / ECB"
                      style={{
                        width: "100%",
                        marginTop: "4px",
                        padding: "8px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </label>
                </>
              )}

              <label style={{ fontSize: "12px", fontWeight: 700 }}>
                Audit Reason *
                <textarea
                  required
                  minLength={5}
                  rows={2}
                  value={reason}
                  onChange={e => {
                    setReason(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="Document why this resolution was chosen..."
                  style={{
                    width: "100%",
                    marginTop: "4px",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #CBD5E1",
                  }}
                />
              </label>

              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "8px",
                  fontSize: "12px",
                  color: "#334155",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={e => {
                    setConfirmed(e.target.checked);
                    setFormError(null);
                  }}
                  style={{ marginTop: "2px" }}
                />
                <span>
                  I confirm this audited Finance resolution. Old and new values
                  will be permanently recorded in <code>auditLogs</code>.
                </span>
              </label>

              {formError && (
                <div
                  role="alert"
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    background: "#FEF2F2",
                    border: "1px solid #FECACA",
                    color: "#B91C1C",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  {formError}
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => setSelectedId(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button button-primary"
                  disabled={repairMutation.isPending}
                >
                  <CheckCircle2 size={14} />{" "}
                  {repairMutation.isPending ? "Saving…" : "Save Resolution"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
