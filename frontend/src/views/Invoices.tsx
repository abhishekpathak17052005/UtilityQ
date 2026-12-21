import { BrandMark } from "@/components/BrandMark";
import { useEffect, useState, useMemo } from "react";
import {
  FileText,
  Plus,
  Search,
  Printer,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Zap,
  Trash2,
  DollarSign,
  Calendar,
  Layers,
  ChevronDown,
  Building2,
  ExternalLink,
  X,
  IndianRupee,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  EmptyState,
  PageHeader,
  PanelHeader,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { useAuth } from "@/contexts/AuthContext";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import type { Client, Project, ReportingPeriod, CurrencyCode } from "@/types";
import { formatCurrency, formatNumber } from "@/lib/calculations";
import { toast } from "sonner";

type InvoiceRecord = RouterOutputs["invoices"]["list"]["items"][number];
type InvoiceStatus = "Draft" | "Sent" | "Paid" | "Overdue" | "Cancelled";

interface InvoicesProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  clients: Client[];
  projects: Project[];
}

export default function Invoices({
  period,
  onPeriodChange,
  clients,
  projects,
}: InvoicesProps) {
  const { can, user } = useAuth();
  const hasOrgScope = Boolean(user?.organizationId);
  const canManage = can("invoices.manage") && hasOrgScope;
  const canRead = can("invoices.read") && hasOrgScope;

  const [searchQuery, setSearchQuery] = useState("");
  const [selectedClient, setSelectedClient] = useState("All");
  const [selectedStatus, setSelectedStatus] = useState<string>("All");
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>("USD");

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(
    null
  );
  const [paymentInvoice, setPaymentInvoice] = useState<InvoiceRecord | null>(
    null
  );
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [payMethod, setPayMethod] = useState<
    "bank_transfer" | "upi" | "razorpay" | "card" | "cheque" | "cash" | "other"
  >("bank_transfer");
  const [payReference, setPayReference] = useState("");
  const [payNote, setPayNote] = useState("");
  const [payConfirmed, setPayConfirmed] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [dateRepairInvoice, setDateRepairInvoice] =
    useState<InvoiceRecord | null>(null);
  const [repairIssueDate, setRepairIssueDate] = useState("");
  const [repairDueDate, setRepairDueDate] = useState("");
  const [repairReason, setRepairReason] = useState("");
  const [repairError, setRepairError] = useState<string | null>(null);

  const createEmptyInvoiceModel = () => {
    const today = new Date().toISOString().split("T")[0];
    const in30Days = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split("T")[0];
    return {
      clientId: "",
      projectId: "",
      issueDate: today,
      dueDate: in30Days,
      currency: "USD" as CurrencyCode,
      taxPercent: 0,
      terms: "Net 30",
      notes: "",
      items: [
        {
          description: "Consulting & Advisory Services",
          hours: 40,
          rate: 150,
          amount: 6000,
        },
      ],
    };
  };

  const resetCreateForm = () => {
    const defaults = createEmptyInvoiceModel();
    setCreateClientId(defaults.clientId);
    setCreateProjectId(defaults.projectId);
    setCreateIssueDate(defaults.issueDate);
    setCreateDueDate(defaults.dueDate);
    setCreateCurrency(defaults.currency);
    setCreateTaxPercent(defaults.taxPercent);
    setCreateTerms(defaults.terms);
    setCreateNotes(defaults.notes);
    setCreateItems(defaults.items);
    setCreateFormError(null);
  };

  const [createFormError, setCreateFormError] = useState<string | null>(null);

  // Manual create form state
  const [createClientId, setCreateClientId] = useState("");
  const [createProjectId, setCreateProjectId] = useState("");
  const [createIssueDate, setCreateIssueDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [createDueDate, setCreateDueDate] = useState(
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
  );
  const [createCurrency, setCreateCurrency] = useState<CurrencyCode>("USD");
  const [createTaxPercent, setCreateTaxPercent] = useState<number>(0);
  const [createTerms, setCreateTerms] = useState("Net 30");
  const [createNotes, setCreateNotes] = useState("");
  const [createItems, setCreateItems] = useState<
    Array<{
      description: string;
      hours?: number;
      rate?: number;
      amount: number;
    }>
  >([
    {
      description: "Consulting & Advisory Services",
      hours: 40,
      rate: 150,
      amount: 6000,
    },
  ]);

  // Generate from time form state
  const [genClientId, setGenClientId] = useState("");
  const [genProjectId, setGenProjectId] = useState("");
  const [genFromDate, setGenFromDate] = useState(
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
  );
  const [genToDate, setGenToDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [genIssueDate, setGenIssueDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [genDueDate, setGenDueDate] = useState(
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split("T")[0]
  );
  const [genTaxPercent, setGenTaxPercent] = useState<number>(0);
  const [genTerms, setGenTerms] = useState("Net 30");

  const utils = trpc.useUtils();

  const invoicesQuery = trpc.invoices.list.useQuery(
    {
      clientId: selectedClient !== "All" ? selectedClient : undefined,
      status:
        selectedStatus !== "All"
          ? (selectedStatus as InvoiceStatus)
          : undefined,
      query: searchQuery.trim() || undefined,
      page: 1,
      pageSize: 100,
    },
    { enabled: canRead }
  );

  const metricsQuery = trpc.invoices.metrics.useQuery(undefined, {
    enabled: canRead,
  });
  const orgQuery = trpc.organizations.current.useQuery(undefined, {
    enabled: !!user?.organizationId,
  });

  const createMutation = trpc.invoices.create.useMutation({
    onSuccess: data => {
      toast.success(`Invoice ${data.invoiceNumber} created in Draft.`);
      resetCreateForm();
      setShowCreateModal(false);
      utils.invoices.list.invalidate();
      utils.invoices.metrics.invalidate();
    },
    onError: err => {
      setCreateFormError(err.message || "Failed to create invoice.");
      toast.error(err.message || "Failed to create invoice.");
    },
  });

  const generateMutation = trpc.invoices.generateFromTime.useMutation({
    onSuccess: data => {
      toast.success(
        `Invoice ${data.invoiceNumber} generated with ${data.items.length} line items.`
      );
      setShowGenerateModal(false);
      utils.invoices.list.invalidate();
      utils.invoices.metrics.invalidate();
    },
    onError: err => {
      toast.error(err.message || "Failed to generate invoice.");
    },
  });

  const updateStatusMutation = trpc.invoices.updateStatus.useMutation({
    onSuccess: data => {
      toast.success(
        `Invoice ${data.invoiceNumber} status set to ${data.status}.`
      );
      utils.invoices.list.invalidate();
      utils.invoices.metrics.invalidate();
      if (previewInvoice?.id === data.id) {
        setPreviewInvoice(data);
      }
    },
    onError: err => {
      toast.error(err.message || "Failed to update invoice status.");
    },
  });

  const previewPaymentsQuery = trpc.invoices.listPayments.useQuery(
    { invoiceId: previewInvoice?.id ?? "" },
    { enabled: Boolean(canRead && previewInvoice?.id) }
  );
  const previewPaidAmount = previewInvoice
    ? previewInvoice.status === "Paid"
      ? previewInvoice.total
      : Math.round(
          (previewPaymentsQuery.data ?? []).reduce(
            (sum, p) => sum + Number(p.amount || 0),
            0
          ) * 100
        ) / 100
    : 0;
  const previewBalanceDue = previewInvoice
    ? Math.max(
        0,
        Math.round((previewInvoice.total - previewPaidAmount) * 100) / 100
      )
    : 0;

  const paymentsQuery = trpc.invoices.listPayments.useQuery(
    { invoiceId: paymentInvoice?.id ?? "" },
    { enabled: Boolean(canRead && paymentInvoice?.id) }
  );
  const previousPayments = paymentsQuery.data ?? [];
  const alreadyPaidAmount =
    Math.round(
      previousPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0) * 100
    ) / 100;
  const outstandingBalance = paymentInvoice
    ? Math.max(
        0,
        Math.round((paymentInvoice.total - alreadyPaidAmount) * 100) / 100
      )
    : 0;

  // UQ-014: Default payment amount to remaining payable balance after previous payments load
  useEffect(() => {
    if (!paymentInvoice || paymentsQuery.isLoading) return;
    setPayAmount(String(outstandingBalance));
  }, [paymentInvoice?.id, paymentsQuery.isLoading, outstandingBalance]);

  const correctDatesMutation = trpc.invoices.correctDates.useMutation({
    onSuccess: updated => {
      toast.success(
        `Dates corrected and audited for ${updated.invoiceNumber}.`
      );
      setDateRepairInvoice(null);
      setRepairReason("");
      setRepairError(null);
      utils.invoices.list.invalidate();
      utils.invoices.metrics.invalidate();
    },
    onError: err => {
      setRepairError(err.message || "Failed to correct invoice dates.");
      toast.error(err.message || "Failed to correct invoice dates.");
    },
  });

  const openDateRepairModal = (inv: InvoiceRecord) => {
    setDateRepairInvoice(inv);
    setRepairIssueDate(inv.issueDate);
    setRepairDueDate(inv.dueDate >= inv.issueDate ? inv.dueDate : inv.issueDate);
    setRepairReason("");
    setRepairError(null);
  };

  const recordPaymentMutation = trpc.invoices.recordPayment.useMutation({
    onSuccess: result => {
      toast.success(
        `Payment of ${result.payment.amount} ${result.payment.currency} recorded (${result.invoiceStatus}).`
      );
      setPaymentInvoice(null);
      setPayReference("");
      setPayNote("");
      setPayConfirmed(false);
      setPayError(null);
      utils.invoices.list.invalidate();
      utils.invoices.metrics.invalidate();
    },
    onError: err => {
      setPayError(err.message || "Failed to record payment.");
      toast.error(err.message || "Failed to record payment.");
    },
  });

  const openPaymentModal = (inv: InvoiceRecord) => {
    setPaymentInvoice(inv);
    setPayAmount(String(inv.total));
    setPayDate(new Date().toISOString().split("T")[0]);
    setPayMethod("bank_transfer");
    setPayReference("");
    setPayNote("");
    setPayConfirmed(false);
    setPayError(null);
  };

  const deleteMutation = trpc.invoices.delete.useMutation({
    onSuccess: () => {
      toast.success("Draft invoice deleted.");
      utils.invoices.list.invalidate();
      utils.invoices.metrics.invalidate();
      setPreviewInvoice(null);
    },
    onError: err => {
      toast.error(err.message || "Failed to delete invoice.");
    },
  });

  const invoices = invoicesQuery.data?.items ?? [];
  const metrics = metricsQuery.data;
  const currentCurrencyMetrics = metrics?.currencies[selectedCurrency] ?? {
    totalInvoiced: 0,
    totalPaid: 0,
    totalOutstanding: 0,
    totalOverdue: 0,
    counts: { draft: 0, sent: 0, paid: 0, overdue: 0, cancelled: 0 },
  };
  const currentCurrencyCounts = currentCurrencyMetrics.counts ?? {
    draft: 0,
    sent: 0,
    paid: 0,
    overdue: 0,
    cancelled: 0,
  };

  const filteredInvoices = useMemo(() => {
    return invoices.filter(inv => {
      if (selectedClient !== "All" && inv.clientId !== selectedClient)
        return false;
      if (selectedStatus === "Overdue") {
        const today = new Date().toISOString().split("T")[0];
        const isOverdue =
          inv.status === "Overdue" ||
          (inv.status === "Sent" && inv.dueDate < today);
        if (!isOverdue) return false;
      } else if (selectedStatus !== "All" && inv.status !== selectedStatus) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchNum = inv.invoiceNumber.toLowerCase().includes(q);
        const matchClient = (inv.clientName || "").toLowerCase().includes(q);
        const matchProject = (inv.projectName || "").toLowerCase().includes(q);
        if (!matchNum && !matchClient && !matchProject) return false;
      }
      return true;
    });
  }, [invoices, selectedClient, selectedStatus, searchQuery]);

  // Form helper: add item
  const handleAddItem = () => {
    setCreateItems(prev => [
      ...prev,
      { description: "", hours: 1, rate: 100, amount: 100 },
    ]);
  };

  // Form helper: update item
  const handleUpdateItem = (index: number, field: string, val: any) => {
    setCreateItems(prev => {
      const copy = [...prev];
      const item = { ...copy[index], [field]: val };
      if (field === "hours" || field === "rate") {
        const h = field === "hours" ? Number(val) : Number(item.hours || 0);
        const r = field === "rate" ? Number(val) : Number(item.rate || 0);
        item.amount = Math.round(h * r * 100) / 100;
      }
      copy[index] = item;
      return copy;
    });
  };

  const handleRemoveItem = (index: number) => {
    setCreateItems(prev => prev.filter((_, i) => i !== index));
  };

  const createSubtotal = createItems.reduce(
    (sum, item) => sum + (Number(item.amount) || 0),
    0
  );
  const createTaxAmount =
    Math.round(createSubtotal * (Number(createTaxPercent || 0) / 100) * 100) /
    100;
  const createTotal = createSubtotal + createTaxAmount;

  const handlePrint = () => {
    window.print();
  };

  const getStatusBadgeTone = (status: InvoiceStatus) => {
    switch (status) {
      case "Paid":
        return "success";
      case "Sent":
        return "info";
      case "Overdue":
        return "danger";
      case "Draft":
        return "neutral";
      case "Cancelled":
        return "warning";
      default:
        return "neutral";
    }
  };

  return (
    <AppShell period={period} onPeriodChange={onPeriodChange}>
      <div className="dashboard-page">
        <PageHeader
          eyebrow="Financial Operations"
          title="Invoices & Client Billing"
          description="Generate, track, and export invoices with audited rate snapshots, payment status tracking, and multi-currency billing."
          actions={
            canManage ? (
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button button-quiet"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                  onClick={() => setShowGenerateModal(true)}
                >
                  <Zap size={15} color="#047857" />
                  <span>Generate from Approved Time</span>
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                  onClick={() => {
                    resetCreateForm();
                    setShowCreateModal(true);
                  }}
                >
                  <Plus size={15} />
                  <span>Create Invoice</span>
                </button>
              </div>
            ) : undefined
          }
        />

        {/* Currency Switcher & Financial Metrics */}
        <section style={{ marginBottom: "24px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "12px",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <span
              style={{
                fontSize: "12px",
                fontWeight: 700,
                color: "#64748B",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
              }}
            >
              Financial Currency Ledger
            </span>
            <div style={{ display: "flex", gap: "6px" }}>
              {(["USD", "EUR", "GBP", "INR"] as CurrencyCode[]).map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedCurrency(c)}
                  style={{
                    padding: "4px 12px",
                    borderRadius: "20px",
                    fontSize: "12px",
                    fontWeight: 700,
                    border:
                      selectedCurrency === c
                        ? "1.5px solid #047857"
                        : "1px solid #CBD5E1",
                    background: selectedCurrency === c ? "#ECFDF5" : "#FFFFFF",
                    color: selectedCurrency === c ? "#047857" : "#475569",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
              gap: "16px",
            }}
          >
            <div
              className="panel stat-card"
              style={{ borderLeft: "4px solid #047857" }}
            >
              <span className="stat-label">
                Total Invoiced ({selectedCurrency})
              </span>
              <strong className="stat-value" style={{ color: "#0F172A" }}>
                {formatCurrency(
                  currentCurrencyMetrics.totalInvoiced,
                  false,
                  selectedCurrency
                )}
              </strong>
              <small style={{ color: "#64748B", fontSize: "11px" }}>
                {currentCurrencyCounts.paid} paid · {currentCurrencyCounts.sent}{" "}
                open
              </small>
            </div>

            <div
              className="panel stat-card"
              style={{ borderLeft: "4px solid #10B981" }}
            >
              <span className="stat-label">Collected Payments</span>
              <strong className="stat-value" style={{ color: "#047857" }}>
                {formatCurrency(
                  currentCurrencyMetrics.totalPaid,
                  false,
                  selectedCurrency
                )}
              </strong>
              <small
                style={{ color: "#10B981", fontSize: "11px", fontWeight: 700 }}
              >
                {currentCurrencyCounts.paid}{" "}
                {currentCurrencyCounts.paid === 1
                  ? "invoice settled"
                  : "invoices settled"}
              </small>
            </div>

            <div
              className="panel stat-card"
              style={{ borderLeft: "4px solid #2563EB" }}
            >
              <span className="stat-label">Outstanding Balance</span>
              <strong className="stat-value" style={{ color: "#1D4ED8" }}>
                {formatCurrency(
                  currentCurrencyMetrics.totalOutstanding,
                  false,
                  selectedCurrency
                )}
              </strong>
              <small style={{ color: "#64748B", fontSize: "11px" }}>
                Awaiting client remittance
              </small>
            </div>

            <div
              className="panel stat-card"
              style={{ borderLeft: "4px solid #E11D48" }}
            >
              <span className="stat-label">Overdue Invoices</span>
              <strong className="stat-value" style={{ color: "#E11D48" }}>
                {formatCurrency(
                  currentCurrencyMetrics.totalOverdue,
                  false,
                  selectedCurrency
                )}
              </strong>
              <small
                style={{ color: "#E11D48", fontSize: "11px", fontWeight: 700 }}
              >
                {currentCurrencyCounts.overdue} past payment deadline
              </small>
            </div>
          </div>
        </section>

        {/* Filter and Invoices Table Panel */}
        <article className="panel">
          <PanelHeader
            eyebrow="Accounts Receivable"
            title="Invoice Directory"
            detail="Audited invoices with rate locks and printable statements"
          />

          <div
            style={{
              display: "flex",
              gap: "12px",
              padding: "0 20px 18px",
              flexWrap: "wrap",
              alignItems: "center",
              borderBottom: "1px solid #F1F5F9",
            }}
          >
            <label
              className="table-search"
              style={{ flex: 1, minWidth: "200px" }}
            >
              <Search size={15} />
              <input
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search by invoice #, client, or project..."
              />
            </label>

            <select
              value={selectedClient}
              onChange={e => setSelectedClient(e.target.value)}
              style={{
                padding: "8px 12px",
                borderRadius: "8px",
                border: "1px solid #CBD5E1",
                fontSize: "13px",
                background: "#FFFFFF",
              }}
            >
              <option value="All">All Clients</option>
              {clients.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={selectedStatus}
              onChange={e => setSelectedStatus(e.target.value)}
              style={{
                padding: "8px 12px",
                borderRadius: "8px",
                border: "1px solid #CBD5E1",
                fontSize: "13px",
                background: "#FFFFFF",
              }}
            >
              <option value="All">All Statuses</option>
              <option value="Draft">Draft</option>
              <option value="Sent">Sent</option>
              <option value="Paid">Paid</option>
              <option value="Overdue">Overdue</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          {/* Table */}
          {invoicesQuery.isLoading ? (
            <div
              style={{ padding: "40px", textAlign: "center", color: "#64748B" }}
            >
              <RefreshCw
                size={20}
                className="spin"
                style={{ margin: "0 auto 8px" }}
              />
              Loading invoices...
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div style={{ padding: "40px 20px" }}>
              <EmptyState
                title="No invoices found"
                description={
                  invoices.length === 0
                    ? "Get started by creating a new invoice or generating one directly from approved consultant timesheets."
                    : "No invoices match your selected filters."
                }
              />
            </div>
          ) : (
            <div className="table-scroll">
              <table
                className="directory-table"
                style={{ width: "100%", fontSize: "13px" }}
              >
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th>Client / Project</th>
                    <th>Issue Date</th>
                    <th>Due Date</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Total Amount</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.map(inv => (
                    <tr key={inv.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => setPreviewInvoice(inv)}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "#047857",
                            fontWeight: 750,
                            cursor: "pointer",
                            fontSize: "13.5px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                          }}
                        >
                          <FileText size={14} />
                          {inv.invoiceNumber}
                        </button>
                      </td>
                      <td>
                        <strong>{inv.clientName || "Client"}</strong>
                        {inv.projectName && (
                          <span
                            style={{
                              display: "block",
                              fontSize: "11px",
                              color: "#64748B",
                            }}
                          >
                            {inv.projectName}
                          </span>
                        )}
                      </td>
                      <td style={{ color: "#475569" }}>{inv.issueDate}</td>
                      <td style={{ color: "#475569" }}>{inv.dueDate}</td>
                      <td>
                        <div style={{ display: "inline-flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                          <StatusBadge tone={getStatusBadgeTone(inv.status)}>
                            {inv.status}
                          </StatusBadge>
                          {inv.dueDate < inv.issueDate && (
                            <StatusBadge tone="danger">
                              Invalid dates
                            </StatusBadge>
                          )}
                        </div>
                      </td>
                      <td
                        style={{
                          textAlign: "right",
                          fontWeight: 750,
                          color: "#0F172A",
                          fontSize: "14px",
                        }}
                      >
                        {formatCurrency(inv.total, false, inv.currency)}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div
                          style={{
                            display: "inline-flex",
                            gap: "6px",
                            alignItems: "center",
                          }}
                        >
                          <button
                            type="button"
                            className="button button-quiet"
                            style={{ padding: "4px 8px", fontSize: "12px" }}
                            title="View / Print Invoice"
                            onClick={() => setPreviewInvoice(inv)}
                          >
                            <Printer size={13} /> View
                          </button>

                          {canManage &&
                            inv.status !== "Cancelled" &&
                            inv.dueDate < inv.issueDate && (
                              <button
                                type="button"
                                className="button button-quiet"
                                style={{
                                  padding: "4px 8px",
                                  fontSize: "12px",
                                  color: "#B45309",
                                  fontWeight: 700,
                                }}
                                onClick={() => openDateRepairModal(inv)}
                              >
                                Correct Dates
                              </button>
                            )}

                          {canManage &&
                            inv.status === "Draft" &&
                            inv.dueDate >= inv.issueDate && (
                            <button
                              type="button"
                              className="button button-quiet"
                              style={{
                                padding: "4px 8px",
                                fontSize: "12px",
                                color: "#1D4ED8",
                              }}
                              onClick={() =>
                                updateStatusMutation.mutate({
                                  id: inv.id,
                                  status: "Sent",
                                })
                              }
                              disabled={updateStatusMutation.isPending}
                            >
                              Send
                            </button>
                          )}

                          {canManage &&
                            (inv.status === "Sent" ||
                              inv.status === "Overdue") &&
                            inv.dueDate >= inv.issueDate && (
                              <button
                                type="button"
                                className="button button-quiet"
                                style={{
                                  padding: "4px 8px",
                                  fontSize: "12px",
                                  color: "#047857",
                                  fontWeight: 700,
                                }}
                                onClick={() => openPaymentModal(inv)}
                                disabled={recordPaymentMutation.isPending}
                              >
                                <CheckCircle2 size={13} /> Record Payment
                              </button>
                            )}

                          {canManage && inv.status === "Draft" && (
                            <button
                              type="button"
                              className="button button-quiet"
                              style={{
                                padding: "4px 8px",
                                fontSize: "12px",
                                color: "#E11D48",
                              }}
                              title="Delete Draft"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Delete draft ${inv.invoiceNumber}?`
                                  )
                                ) {
                                  deleteMutation.mutate({ id: inv.id });
                                }
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        {showCreateModal && (
          <div
            className="auth-modal-overlay"
            onClick={() => {
              resetCreateForm();
              setShowCreateModal(false);
            }}
          >
            <div
              className="auth-modal-card"
              style={{
                maxWidth: "720px",
                maxHeight: "90vh",
                overflowY: "auto",
              }}
              onClick={e => e.stopPropagation()}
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
                  <h3 style={{ margin: 0, fontSize: "18px", fontWeight: 800 }}>
                    Create New Invoice
                  </h3>
                  <small style={{ color: "#64748B" }}>
                    Create a manual invoice with custom line items
                  </small>
                </div>
                <button
                  type="button"
                  onClick={() => {
              resetCreateForm();
              setShowCreateModal(false);
            }}
                  style={{
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                    color: "#64748B",
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (!createClientId) {
                    setCreateFormError("Please select a client.");
                    toast.error("Please select a client.");
                    return;
                  }
                  if (createIssueDate && createDueDate && createDueDate < createIssueDate) {
                    setCreateFormError(
                      "Due date must be on or after issue date."
                    );
                    toast.error("Due date must be on or after issue date.");
                    return;
                  }
                  setCreateFormError(null);
                  createMutation.mutate({
                    clientId: createClientId,
                    projectId: createProjectId || null,
                    issueDate: createIssueDate,
                    dueDate: createDueDate,
                    currency: createCurrency,
                    taxPercent: createTaxPercent,
                    paymentTerms: createTerms,
                    notes: createNotes,
                    items: createItems,
                  });
                }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "14px",
                    marginBottom: "14px",
                  }}
                >
                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Client *
                    </label>
                    <select
                      value={createClientId}
                      onChange={e => setCreateClientId(e.target.value)}
                      required
                      style={{
                        width: "100%",
                        padding: "9px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    >
                      <option value="">Select client...</option>
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.defaultCurrency})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Project (Optional)
                    </label>
                    <select
                      value={createProjectId}
                      onChange={e => setCreateProjectId(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "9px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    >
                      <option value="">All / General client engagement</option>
                      {projects
                        .filter(
                          p => !createClientId || p.clientId === createClientId
                        )
                        .map(p => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr",
                    gap: "14px",
                    marginBottom: "18px",
                  }}
                >
                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Issue Date
                    </label>
                    <input
                      type="date"
                      value={createIssueDate}
                      onChange={e => setCreateIssueDate(e.target.value)}
                      required
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </div>

                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Due Date
                    </label>
                    <input
                      type="date"
                      value={createDueDate}
                      min={createIssueDate}
                      onChange={e => {
                        setCreateDueDate(e.target.value);
                        setCreateFormError(null);
                      }}
                      required
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border:
                          createIssueDate &&
                          createDueDate &&
                          createDueDate < createIssueDate
                            ? "1px solid #DC2626"
                            : "1px solid #CBD5E1",
                      }}
                    />
                    {((createIssueDate &&
                      createDueDate &&
                      createDueDate < createIssueDate) ||
                      createFormError) && (
                      <div
                        role="alert"
                        style={{
                          marginTop: "6px",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "#B91C1C",
                        }}
                      >
                        {createIssueDate &&
                        createDueDate &&
                        createDueDate < createIssueDate
                          ? "Due date must be on or after issue date."
                          : createFormError}
                      </div>
                    )}
                  </div>

                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Currency
                    </label>
                    <select
                      value={createCurrency}
                      onChange={e =>
                        setCreateCurrency(e.target.value as CurrencyCode)
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    >
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="INR">INR (₹)</option>
                    </select>
                  </div>
                </div>

                {/* Line Items */}
                <div style={{ marginBottom: "16px" }}>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "8px",
                    }}
                  >
                    <span
                      style={{
                        fontSize: "12px",
                        fontWeight: 800,
                        textTransform: "uppercase",
                        color: "#047857",
                      }}
                    >
                      Line Items
                    </span>
                    <button
                      type="button"
                      className="button button-quiet"
                      style={{ fontSize: "11px", padding: "3px 8px" }}
                      onClick={handleAddItem}
                    >
                      + Add Item
                    </button>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                    }}
                  >
                    {createItems.map((item, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "3fr 1fr 1fr 1fr auto",
                          gap: "8px",
                          alignItems: "center",
                          background: "#F8FAFC",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          border: "1px solid #E2E8F0",
                        }}
                      >
                        <input
                          type="text"
                          placeholder="Item Description"
                          value={item.description}
                          onChange={e =>
                            handleUpdateItem(idx, "description", e.target.value)
                          }
                          required
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CBD5E1",
                            fontSize: "12.5px",
                          }}
                        />
                        <input
                          type="number"
                          placeholder="Hours"
                          value={item.hours ?? ""}
                          onChange={e =>
                            handleUpdateItem(idx, "hours", e.target.value)
                          }
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CBD5E1",
                            fontSize: "12.5px",
                          }}
                        />
                        <input
                          type="number"
                          placeholder="Rate"
                          value={item.rate ?? ""}
                          onChange={e =>
                            handleUpdateItem(idx, "rate", e.target.value)
                          }
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CBD5E1",
                            fontSize: "12.5px",
                          }}
                        />
                        <input
                          type="number"
                          placeholder="Amount"
                          value={item.amount}
                          onChange={e =>
                            handleUpdateItem(idx, "amount", e.target.value)
                          }
                          required
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            border: "1px solid #CBD5E1",
                            fontSize: "12.5px",
                            fontWeight: 700,
                          }}
                        />
                        {createItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(idx)}
                            style={{
                              background: "transparent",
                              border: "none",
                              cursor: "pointer",
                              color: "#94A3B8",
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Subtotal & Tax */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    marginBottom: "16px",
                  }}
                >
                  <div
                    style={{
                      width: "260px",
                      background: "#F8FAFC",
                      padding: "12px",
                      borderRadius: "8px",
                      border: "1px solid #E2E8F0",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "12.5px",
                        marginBottom: "6px",
                      }}
                    >
                      <span>Subtotal:</span>
                      <strong>
                        {formatCurrency(createSubtotal, false, createCurrency)}
                      </strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "12.5px",
                        marginBottom: "6px",
                      }}
                    >
                      <span>Tax (%):</span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={createTaxPercent}
                        onChange={e =>
                          setCreateTaxPercent(Number(e.target.value))
                        }
                        style={{
                          width: "60px",
                          padding: "3px 6px",
                          fontSize: "12px",
                          borderRadius: "4px",
                          border: "1px solid #CBD5E1",
                          textAlign: "right",
                        }}
                      />
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "14px",
                        fontWeight: 800,
                        borderTop: "1px solid #E2E8F0",
                        paddingTop: "6px",
                        color: "#047857",
                      }}
                    >
                      <span>Total:</span>
                      <span>
                        {formatCurrency(createTotal, false, createCurrency)}
                      </span>
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "10px",
                  }}
                >
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => {
              resetCreateForm();
              setShowCreateModal(false);
            }}
                    disabled={createMutation.isPending}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={createMutation.isPending}
                  >
                    {createMutation.isPending
                      ? "Creating Invoice..."
                      : "Create Invoice"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {showGenerateModal && (
          <div
            className="auth-modal-overlay"
            onClick={() => setShowGenerateModal(false)}
          >
            <div
              className="auth-modal-card"
              style={{ maxWidth: "560px" }}
              onClick={e => e.stopPropagation()}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "16px",
                }}
              >
                <div
                  style={{ display: "flex", alignItems: "center", gap: "8px" }}
                >
                  <Zap size={20} color="#047857" />
                  <div>
                    <h3
                      style={{ margin: 0, fontSize: "18px", fontWeight: 800 }}
                    >
                      Generate from Approved Time
                    </h3>
                    <small style={{ color: "#64748B" }}>
                      Aggregate approved billable hours into a line-item invoice
                    </small>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close generate invoice dialog"
                  onClick={() => setShowGenerateModal(false)}
                  style={{
                    background: "transparent",
                    border: "none",
                    cursor: "pointer",
                    color: "#64748B",
                  }}
                >
                  <X size={20} />
                </button>
              </div>

              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (!genClientId) {
                    toast.error("Please select a client.");
                    return;
                  }
                  generateMutation.mutate({
                    clientId: genClientId,
                    projectId: genProjectId || null,
                    from: genFromDate,
                    to: genToDate,
                    issueDate: genIssueDate,
                    dueDate: genDueDate,
                    taxPercent: genTaxPercent,
                    paymentTerms: genTerms,
                  });
                }}
              >
                <div className="form-field" style={{ marginBottom: "12px" }}>
                  <label
                    htmlFor="gen-invoice-client"
                    style={{ fontSize: "12px", fontWeight: 700 }}
                  >
                    Client *
                  </label>
                  <select
                    id="gen-invoice-client"
                    value={genClientId}
                    onChange={e => {
                      setGenClientId(e.target.value);
                      setGenProjectId("");
                    }}
                    required
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  >
                    <option value="">Select target client...</option>
                    {clients.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.defaultCurrency})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-field" style={{ marginBottom: "12px" }}>
                  <label
                    htmlFor="gen-invoice-project"
                    style={{ fontSize: "12px", fontWeight: 700 }}
                  >
                    Project (Optional)
                  </label>
                  <select
                    id="gen-invoice-project"
                    value={genProjectId}
                    onChange={e => setGenProjectId(e.target.value)}
                    disabled={!genClientId}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  >
                    <option value="">
                      {genClientId
                        ? "All projects for this client"
                        : "Select a client first"}
                    </option>
                    {(genClientId
                      ? projects.filter(p => p.clientId === genClientId)
                      : []
                    ).map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    marginBottom: "12px",
                  }}
                >
                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      From Date
                    </label>
                    <input
                      type="date"
                      value={genFromDate}
                      onChange={e => setGenFromDate(e.target.value)}
                      required
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </div>
                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      To Date
                    </label>
                    <input
                      type="date"
                      value={genToDate}
                      onChange={e => setGenToDate(e.target.value)}
                      required
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    marginBottom: "16px",
                  }}
                >
                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Issue Date
                    </label>
                    <input
                      type="date"
                      value={genIssueDate}
                      onChange={e => setGenIssueDate(e.target.value)}
                      required
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </div>
                  <div className="form-field">
                    <label style={{ fontSize: "12px", fontWeight: 700 }}>
                      Due Date
                    </label>
                    <input
                      type="date"
                      value={genDueDate}
                      onChange={e => setGenDueDate(e.target.value)}
                      required
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "10px",
                  }}
                >
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setShowGenerateModal(false)}
                    disabled={generateMutation.isPending}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={generateMutation.isPending}
                  >
                    {generateMutation.isPending
                      ? "Scanning Timesheets..."
                      : "Generate Invoice"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* PRINTABLE / DOWNLOADABLE INVOICE STATEMENT MODAL                         */}
        {/* ========================================================================= */}
        {previewInvoice && (
          <div
            className="auth-modal-overlay"
            onClick={() => setPreviewInvoice(null)}
          >
            <div
              className="auth-modal-card invoice-printable-container"
              style={{
                maxWidth: "800px",
                maxHeight: "95vh",
                overflowY: "auto",
                background: "#FFFFFF",
                padding: "36px",
              }}
              onClick={e => e.stopPropagation()}
            >
              {/* Action Toolbar (Hidden during print) */}
              <div
                className="no-print"
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "28px",
                  borderBottom: "1px solid #E2E8F0",
                  paddingBottom: "14px",
                }}
              >
                <div
                  style={{ display: "flex", alignItems: "center", gap: "10px" }}
                >
                  <span style={{ fontSize: "14px", fontWeight: 800 }}>
                    Invoice Status:
                  </span>
                  <StatusBadge tone={getStatusBadgeTone(previewInvoice.status)}>
                    {previewInvoice.status}
                  </StatusBadge>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="button button-primary"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                    onClick={handlePrint}
                  >
                    <Printer size={15} />
                    <span>Print / Save PDF</span>
                  </button>
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setPreviewInvoice(null)}
                  >
                    Close
                  </button>
                </div>
              </div>

              {/* Printable Invoice Document */}
              <div
                className="invoice-print-sheet"
                style={{ fontFamily: "inherit", color: "#0F172A" }}
              >
                {/* Header */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    marginBottom: "32px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <BrandMark className="brand-logo" />
                    <div>
                      <h2
                        style={{
                          fontSize: "22px",
                          fontWeight: 900,
                          margin: 0,
                          letterSpacing: "-0.02em",
                        }}
                      >
                        {orgQuery.data?.name || "UtilityQ Operations"}
                      </h2>
                      <span
                        style={{
                          fontSize: "11px",
                          color: "#64748B",
                          fontWeight: 600,
                        }}
                      >
                        Professional Consultant Services
                      </span>
                    </div>
                  </div>

                  <div style={{ textAlign: "right" }}>
                    <h1
                      style={{
                        fontSize: "26px",
                        fontWeight: 900,
                        color: "#047857",
                        margin: 0,
                      }}
                    >
                      INVOICE
                    </h1>
                    <strong style={{ fontSize: "15px", color: "#334155" }}>
                      {previewInvoice.invoiceNumber}
                    </strong>
                  </div>
                </div>

                {/* Metadata Grid */}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "32px",
                    marginBottom: "28px",
                    borderTop: "2px solid #E2E8F0",
                    borderBottom: "1px solid #E2E8F0",
                    padding: "18px 0",
                  }}
                >
                  <div>
                    <span
                      style={{
                        display: "block",
                        fontSize: "11px",
                        fontWeight: 800,
                        textTransform: "uppercase",
                        color: "#64748B",
                        marginBottom: "6px",
                      }}
                    >
                      Billed To:
                    </span>
                    <strong style={{ fontSize: "16px", color: "#0F172A" }}>
                      {previewInvoice.clientName || "Client"}
                    </strong>
                    {previewInvoice.clientCode && (
                      <span
                        style={{
                          display: "block",
                          fontSize: "12px",
                          color: "#64748B",
                        }}
                      >
                        Code: {previewInvoice.clientCode}
                      </span>
                    )}
                    {previewInvoice.projectName && (
                      <span
                        style={{
                          display: "block",
                          fontSize: "12px",
                          color: "#64748B",
                        }}
                      >
                        Project: {previewInvoice.projectName}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      textAlign: "right",
                      display: "flex",
                      flexDirection: "column",
                      gap: "4px",
                      fontSize: "13px",
                    }}
                  >
                    <div>
                      <span style={{ color: "#64748B" }}>Issue Date: </span>
                      <strong>{previewInvoice.issueDate}</strong>
                    </div>
                    <div>
                      <span style={{ color: "#64748B" }}>Due Date: </span>
                      <strong
                        style={{
                          color:
                            previewInvoice.status === "Overdue"
                              ? "#E11D48"
                              : "#0F172A",
                        }}
                      >
                        {previewInvoice.dueDate}
                      </strong>
                    </div>
                    <div>
                      <span style={{ color: "#64748B" }}>Terms: </span>
                      <span>{previewInvoice.paymentTerms || "Net 30"}</span>
                    </div>
                    <div>
                      <span style={{ color: "#64748B" }}>Currency: </span>
                      <strong>{previewInvoice.currency}</strong>
                    </div>
                  </div>
                </div>

                {/* Line Items Table */}
                <table
                  style={{
                    width: "100%",
                    borderCollapse: "collapse",
                    marginBottom: "28px",
                    fontSize: "13px",
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        borderBottom: "2px solid #047857",
                        textAlign: "left",
                      }}
                    >
                      <th
                        style={{
                          padding: "10px 8px",
                          color: "#047857",
                          fontWeight: 800,
                        }}
                      >
                        #
                      </th>
                      <th
                        style={{
                          padding: "10px 8px",
                          color: "#047857",
                          fontWeight: 800,
                        }}
                      >
                        Description
                      </th>
                      <th
                        style={{
                          padding: "10px 8px",
                          textAlign: "right",
                          color: "#047857",
                          fontWeight: 800,
                        }}
                      >
                        Hours
                      </th>
                      <th
                        style={{
                          padding: "10px 8px",
                          textAlign: "right",
                          color: "#047857",
                          fontWeight: 800,
                        }}
                      >
                        Rate
                      </th>
                      <th
                        style={{
                          padding: "10px 8px",
                          textAlign: "right",
                          color: "#047857",
                          fontWeight: 800,
                        }}
                      >
                        Amount
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewInvoice.items.map((item, idx) => (
                      <tr
                        key={item.id}
                        style={{ borderBottom: "1px solid #F1F5F9" }}
                      >
                        <td style={{ padding: "10px 8px", color: "#94A3B8" }}>
                          {idx + 1}
                        </td>
                        <td style={{ padding: "10px 8px", fontWeight: 600 }}>
                          {item.description}
                        </td>
                        <td
                          style={{
                            padding: "10px 8px",
                            textAlign: "right",
                            color: "#475569",
                          }}
                        >
                          {item.hours != null ? `${item.hours}h` : "—"}
                        </td>
                        <td
                          style={{
                            padding: "10px 8px",
                            textAlign: "right",
                            color: "#475569",
                          }}
                        >
                          {item.rate != null
                            ? formatCurrency(
                                item.rate,
                                false,
                                previewInvoice.currency
                              )
                            : "—"}
                        </td>
                        <td
                          style={{
                            padding: "10px 8px",
                            textAlign: "right",
                            fontWeight: 700,
                          }}
                        >
                          {formatCurrency(
                            item.amount,
                            false,
                            previewInvoice.currency
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Totals Section */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    marginBottom: "28px",
                  }}
                >
                  <div style={{ width: "300px", fontSize: "13.5px" }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "6px 0",
                        borderBottom: "1px solid #F1F5F9",
                      }}
                    >
                      <span style={{ color: "#64748B" }}>Subtotal:</span>
                      <strong>
                        {formatCurrency(
                          previewInvoice.subtotal,
                          false,
                          previewInvoice.currency
                        )}
                      </strong>
                    </div>
                    {previewInvoice.taxPercent > 0 && (
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          padding: "6px 0",
                          borderBottom: "1px solid #F1F5F9",
                        }}
                      >
                        <span style={{ color: "#64748B" }}>
                          Tax ({previewInvoice.taxPercent}%):
                        </span>
                        <span>
                          {formatCurrency(
                            previewInvoice.taxAmount,
                            false,
                            previewInvoice.currency
                          )}
                        </span>
                      </div>
                    )}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "6px 0",
                        borderTop: "1px solid #E2E8F0",
                        fontSize: "14px",
                        fontWeight: 700,
                        color: "#0F172A",
                      }}
                    >
                      <span>Invoice Total:</span>
                      <span>
                        {formatCurrency(
                          previewInvoice.total,
                          false,
                          previewInvoice.currency
                        )}
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "4px 0",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: "#475569",
                      }}
                    >
                      <span>Amount Paid:</span>
                      <span>
                        {formatCurrency(
                          previewPaidAmount,
                          false,
                          previewInvoice.currency
                        )}
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        padding: "10px 0",
                        borderTop: "2px solid #047857",
                        fontSize: "17px",
                        fontWeight: 900,
                        color:
                          previewBalanceDue <= 0 ? "#047857" : "#0F172A",
                      }}
                    >
                      <span>
                        {previewBalanceDue <= 0
                          ? "Balance Due (Paid in Full):"
                          : "Balance Due:"}
                      </span>
                      <span>
                        {formatCurrency(
                          previewBalanceDue,
                          false,
                          previewInvoice.currency
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Notes & Footer */}
                {previewInvoice.notes && (
                  <div
                    style={{
                      background: "#F8FAFC",
                      borderRadius: "8px",
                      padding: "12px 16px",
                      marginBottom: "20px",
                      fontSize: "12.5px",
                      color: "#475569",
                    }}
                  >
                    <strong
                      style={{
                        display: "block",
                        color: "#0F172A",
                        marginBottom: "4px",
                      }}
                    >
                      Engagement Notes:
                    </strong>
                    {previewInvoice.notes}
                  </div>
                )}

                <div
                  style={{
                    borderTop: "1px solid #E2E8F0",
                    paddingTop: "16px",
                    fontSize: "11px",
                    color: "#94A3B8",
                    textAlign: "center",
                  }}
                >
                  Thank you for your business. For wire transfers or queries,
                  please remit according to your enterprise MSA contract terms.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* UQ-006: Immutable Record Payment Modal */}
        {paymentInvoice && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-payment-title"
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 80,
              background: "rgba(15, 23, 42, 0.55)",
              display: "grid",
              placeItems: "center",
              padding: "16px",
            }}
            onClick={() => setPaymentInvoice(null)}
          >
            <div
              style={{
                width: "100%",
                maxWidth: "460px",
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
                  marginBottom: "16px",
                }}
              >
                <div>
                  <h3
                    id="record-payment-title"
                    style={{ margin: 0, fontSize: "17px", fontWeight: 800 }}
                  >
                    Record Payment · {paymentInvoice.invoiceNumber}
                  </h3>
                  <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#64748B" }}>
                    Immutable payment evidence required before marking Paid.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close payment modal"
                  onClick={() => setPaymentInvoice(null)}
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
                  color: "#334155",
                  marginBottom: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Invoice Total</span>
                  <strong>
                    {paymentInvoice.total} {paymentInvoice.currency}
                  </strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Already Paid</span>
                  <strong>
                    {alreadyPaidAmount} {paymentInvoice.currency}
                  </strong>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    color: "#047857",
                    fontWeight: 700,
                    borderTop: "1px solid #E2E8F0",
                    paddingTop: "4px",
                  }}
                >
                  <span>Outstanding Balance</span>
                  <span>
                    {outstandingBalance} {paymentInvoice.currency}
                  </span>
                </div>
                {previousPayments.length > 0 && (
                  <div style={{ marginTop: "6px", fontSize: "11px", color: "#64748B" }}>
                    Previous payments:{" "}
                    {previousPayments
                      .map(
                        p =>
                          `${p.amount} ${p.currency} (${p.reference})`
                      )
                      .join(" · ")}
                  </div>
                )}
              </div>

              <form
                onSubmit={e => {
                  e.preventDefault();
                  const amt = Number(payAmount);
                  if (!Number.isFinite(amt) || amt <= 0) {
                    setPayError("Enter a valid payment amount greater than zero.");
                    return;
                  }
                  if (amt > outstandingBalance + 0.01) {
                    setPayError(
                      `Payment cannot exceed outstanding balance (${outstandingBalance} ${paymentInvoice.currency}).`
                    );
                    return;
                  }
                  if (!payReference.trim()) {
                    setPayError("Transaction / reference number is required.");
                    return;
                  }
                  if (
                    previousPayments.some(
                      p =>
                        p.reference.toLowerCase() ===
                        payReference.trim().toLowerCase()
                    )
                  ) {
                    setPayError(
                      `Reference "${payReference.trim()}" was already recorded for this invoice.`
                    );
                    return;
                  }
                  if (!payConfirmed) {
                    setPayError("Confirm that payment has been verified before saving.");
                    return;
                  }
                  setPayError(null);
                  recordPaymentMutation.mutate({
                    invoiceId: paymentInvoice.id,
                    amount: amt,
                    currency: paymentInvoice.currency,
                    paymentDate: payDate,
                    method: payMethod,
                    reference: payReference.trim(),
                    note: payNote.trim() || null,
                  });
                }}
                style={{ display: "flex", flexDirection: "column", gap: "12px" }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "1fr 110px", gap: "10px" }}>
                  <label style={{ fontSize: "12px", fontWeight: 700 }}>
                    Amount (max {outstandingBalance}) *
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={outstandingBalance || paymentInvoice.total}
                      required
                      value={payAmount}
                      onChange={e => {
                        setPayAmount(e.target.value);
                        setPayError(null);
                      }}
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
                    Currency
                    <input
                      readOnly
                      value={paymentInvoice.currency}
                      style={{
                        width: "100%",
                        marginTop: "4px",
                        padding: "8px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                        background: "#F1F5F9",
                        fontWeight: 700,
                      }}
                    />
                  </label>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <label style={{ fontSize: "12px", fontWeight: 700 }}>
                    Payment Date *
                    <input
                      type="date"
                      required
                      value={payDate}
                      onChange={e => setPayDate(e.target.value)}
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
                    Method *
                    <select
                      value={payMethod}
                      onChange={e =>
                        setPayMethod(e.target.value as typeof payMethod)
                      }
                      style={{
                        width: "100%",
                        marginTop: "4px",
                        padding: "8px 10px",
                        borderRadius: "8px",
                        border: "1px solid #CBD5E1",
                      }}
                    >
                      <option value="bank_transfer">Bank Transfer</option>
                      <option value="upi">UPI</option>
                      <option value="razorpay">Razorpay</option>
                      <option value="card">Card</option>
                      <option value="cheque">Cheque</option>
                      <option value="cash">Cash</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>

                <label style={{ fontSize: "12px", fontWeight: 700 }}>
                  Transaction / Reference Number *
                  <input
                    required
                    value={payReference}
                    onChange={e => {
                      setPayReference(e.target.value);
                      setPayError(null);
                    }}
                    placeholder="UTR / Wire / Razorpay ID"
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                      fontFamily: "monospace",
                    }}
                  />
                </label>

                <label style={{ fontSize: "12px", fontWeight: 700 }}>
                  Notes (Optional)
                  <textarea
                    rows={2}
                    value={payNote}
                    onChange={e => setPayNote(e.target.value)}
                    placeholder="Optional bank memo or verification notes"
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
                    checked={payConfirmed}
                    onChange={e => {
                      setPayConfirmed(e.target.checked);
                      setPayError(null);
                    }}
                    style={{ marginTop: "2px" }}
                  />
                  <span>
                    I confirm this payment of{" "}
                    <strong>
                      {payAmount || "0"} {paymentInvoice.currency}
                    </strong>{" "}
                    has been received and verified. Payment records are
                    immutable.
                  </span>
                </label>

                {payError && (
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
                    {payError}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "8px",
                    marginTop: "4px",
                  }}
                >
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setPaymentInvoice(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={recordPaymentMutation.isPending}
                  >
                    {recordPaymentMutation.isPending
                      ? "Recording…"
                      : "Confirm Payment"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Audited Legacy Invoice Date Correction Modal */}
        {dateRepairInvoice && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="correct-dates-title"
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 80,
              background: "rgba(15, 23, 42, 0.55)",
              display: "grid",
              placeItems: "center",
              padding: "16px",
            }}
            onClick={() => setDateRepairInvoice(null)}
          >
            <div
              style={{
                width: "100%",
                maxWidth: "440px",
                background: "#FFFFFF",
                borderRadius: "16px",
                padding: "24px",
                boxShadow: "0 24px 60px rgba(15, 23, 42, 0.25)",
              }}
              onClick={e => e.stopPropagation()}
            >
              <h3
                id="correct-dates-title"
                style={{ margin: "0 0 6px", fontSize: "17px", fontWeight: 800 }}
              >
                Correct Invoice Dates · {dateRepairInvoice.invoiceNumber}
              </h3>
              <p style={{ margin: "0 0 14px", fontSize: "12px", color: "#64748B" }}>
                Previous dates: <strong>{dateRepairInvoice.issueDate}</strong> →{" "}
                <strong>{dateRepairInvoice.dueDate}</strong>. Both old and new
                dates will be preserved in audit logs.
              </p>
              <form
                onSubmit={e => {
                  e.preventDefault();
                  if (repairDueDate < repairIssueDate) {
                    setRepairError("Due date must be on or after issue date.");
                    return;
                  }
                  if (repairReason.trim().length < 5) {
                    setRepairError("Enter an audit reason (min 5 characters).");
                    return;
                  }
                  setRepairError(null);
                  correctDatesMutation.mutate({
                    invoiceId: dateRepairInvoice.id,
                    issueDate: repairIssueDate,
                    dueDate: repairDueDate,
                    reason: repairReason.trim(),
                  });
                }}
                style={{ display: "flex", flexDirection: "column", gap: "12px" }}
              >
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <label style={{ fontSize: "12px", fontWeight: 700 }}>
                    Issue Date *
                    <input
                      type="date"
                      required
                      value={repairIssueDate}
                      onChange={e => {
                        setRepairIssueDate(e.target.value);
                        setRepairError(null);
                      }}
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
                    Due Date *
                    <input
                      type="date"
                      required
                      min={repairIssueDate}
                      value={repairDueDate}
                      onChange={e => {
                        setRepairDueDate(e.target.value);
                        setRepairError(null);
                      }}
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
                  Audit Reason *
                  <textarea
                    required
                    minLength={5}
                    rows={2}
                    value={repairReason}
                    onChange={e => {
                      setRepairReason(e.target.value);
                      setRepairError(null);
                    }}
                    placeholder="Why are these dates being corrected?"
                    style={{
                      width: "100%",
                      marginTop: "4px",
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: "1px solid #CBD5E1",
                    }}
                  />
                </label>
                {repairError && (
                  <div role="alert" style={{ color: "#B91C1C", fontSize: "12px", fontWeight: 600 }}>
                    {repairError}
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                  <button
                    type="button"
                    className="button button-quiet"
                    onClick={() => setDateRepairInvoice(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="button button-primary"
                    disabled={correctDatesMutation.isPending}
                  >
                    {correctDatesMutation.isPending
                      ? "Saving…"
                      : "Save Audited Dates"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
