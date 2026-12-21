import { useMemo, useState } from "react";
import {
  CreditCard,
  Plus,
  Search,
  Filter,
  CheckCircle,
  XCircle,
  Send,
  Trash2,
  Edit2,
  ExternalLink,
  DollarSign,
  Receipt,
  FileCheck,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  EmptyState,
  KpiCard,
  PageHeader,
  PanelHeader,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { useAuth } from "@/contexts/AuthContext";
import type {
  Client,
  Consultant,
  CurrencyCode,
  Expense,
  ExpenseCategory,
  ExpenseFormValues,
  ExpenseStatus,
  Project,
  ReportingPeriod,
} from "@/types";
import { formatCurrency, formatNumber } from "@/lib/calculations";
import { backendErrorMessage } from "@/lib/backendService";
import { trpc } from "@/lib/trpc";

interface ExpensesProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
  consultants: Consultant[];
  clients: Client[];
  projects: Project[];
}

const CATEGORIES: ExpenseCategory[] = [
  "Travel",
  "Meals",
  "Software",
  "Equipment",
  "Lodging",
  "Other",
];

export default function Expenses({
  period,
  onPeriodChange,
  consultants,
  clients,
  projects,
}: ExpensesProps) {
  const { user, can } = useAuth();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [rejectModalOpen, setRejectModalOpen] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const needsConsultantSelection =
    user?.role !== "consultant" || !user?.consultantId;

  const safeReceiptHref = (raw?: string | null): string | null => {
    if (!raw) return null;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "https:" || parsed.protocol === "http:"
        ? parsed.toString()
        : null;
    } catch {
      return null;
    }
  };

  const [form, setForm] = useState<ExpenseFormValues>({
    consultantId: user?.consultantId ?? "",
    clientId: clients[0]?.id ?? "",
    projectId: projects[0]?.id ?? "",
    expenseDate: new Date().toISOString().slice(0, 10),
    category: "Travel",
    description: "",
    amount: "",
    currency: "USD",
    isBillable: true,
    isReimbursable: true,
    receiptUrl: "",
  });

  const expensesQuery = trpc.expenses.list.useQuery(
    { pageSize: 100 },
    { refetchInterval: 60_000 }
  );
  const metricsQuery = trpc.expenses.metrics.useQuery(undefined, {
    refetchInterval: 60_000,
  });

  const createMutation = trpc.expenses.create.useMutation();
  const updateMutation = trpc.expenses.update.useMutation();
  const submitMutation = trpc.expenses.submit.useMutation();
  const approveMutation = trpc.expenses.approve.useMutation();
  const rejectMutation = trpc.expenses.reject.useMutation();
  const deleteMutation = trpc.expenses.delete.useMutation();

  const expenses = expensesQuery.data?.items ?? [];
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>("INR");
  const metrics = metricsQuery.data;
  const currencyMetrics = metrics?.currencies?.[selectedCurrency] ?? {
    totalCount: 0,
    pendingReview: 0,
    approvedTotal: 0,
    reimbursableTotal: 0,
    billableTotal: 0,
  };

  const canApprove = can("expenses.approve");

  const filteredExpenses = useMemo(() => {
    return expenses.filter(exp => {
      const q = query.trim().toLowerCase();
      const client = clients.find(c => c.id === exp.clientId);
      const project = projects.find(p => p.id === exp.projectId);
      const consultant = consultants.find(c => c.id === exp.consultantId);

      const matchesQuery =
        !q ||
        exp.description.toLowerCase().includes(q) ||
        (client?.name.toLowerCase().includes(q) ?? false) ||
        (project?.name.toLowerCase().includes(q) ?? false) ||
        (consultant?.name.toLowerCase().includes(q) ?? false);

      const matchesStatus =
        statusFilter === "All" || exp.status === statusFilter;
      const matchesCategory =
        categoryFilter === "All" || exp.category === categoryFilter;

      return matchesQuery && matchesStatus && matchesCategory;
    });
  }, [
    expenses,
    query,
    statusFilter,
    categoryFilter,
    clients,
    projects,
    consultants,
  ]);

  const openAddModal = () => {
    setEditingExpense(null);
    const defaultClient =
      clients.find(c => projects.some(p => p.clientId === c.id)) ?? clients[0];
    const defaultProject = projects.find(p => p.clientId === defaultClient?.id);
    setForm({
      consultantId: user?.consultantId ?? "",
      clientId: defaultClient?.id ?? "",
      projectId: defaultProject?.id ?? "",
      expenseDate: new Date().toISOString().slice(0, 10),
      category: "Travel",
      description: "",
      amount: "",
      currency: defaultClient?.defaultCurrency ?? "USD",
      isBillable: true,
      isReimbursable: true,
      receiptUrl: "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (exp: Expense) => {
    setEditingExpense(exp);
    setForm({
      consultantId: exp.consultantId,
      clientId: exp.clientId,
      projectId: exp.projectId,
      expenseDate: exp.expenseDate,
      category: exp.category,
      description: exp.description,
      amount: String(exp.amount),
      currency: exp.currency,
      isBillable: exp.isBillable,
      isReimbursable: exp.isReimbursable,
      receiptUrl: exp.receiptUrl ?? "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const amt = Number(form.amount);
    if (needsConsultantSelection && !form.consultantId) {
      setFormError("Please select a consultant.");
      return;
    }
    if (!form.description.trim()) {
      setFormError("Description is required.");
      return;
    }
    if (!amt || amt <= 0) {
      setFormError("Please enter a valid amount greater than 0.");
      return;
    }
    const trimmedReceipt = form.receiptUrl?.trim();
    if (trimmedReceipt && !safeReceiptHref(trimmedReceipt)) {
      setFormError("Receipt URL must start with https:// or http://.");
      return;
    }

    try {
      const payload = {
        consultantId: form.consultantId || undefined,
        clientId: form.clientId,
        projectId: form.projectId,
        expenseDate: form.expenseDate,
        category: form.category,
        description: form.description.trim(),
        amount: amt,
        currency: form.currency,
        isBillable: form.isBillable,
        isReimbursable: form.isReimbursable,
        receiptUrl: form.receiptUrl?.trim() || null,
      };

      if (editingExpense) {
        await updateMutation.mutateAsync({
          id: editingExpense.id,
          data: payload,
        });
      } else {
        await createMutation.mutateAsync(payload);
      }

      await expensesQuery.refetch();
      await metricsQuery.refetch();
      setModalOpen(false);
    } catch (err) {
      setFormError(backendErrorMessage(err));
    }
  };

  const handleSubmit = async (id: string) => {
    try {
      await submitMutation.mutateAsync({ id });
      await expensesQuery.refetch();
      await metricsQuery.refetch();
    } catch (err) {
      alert(backendErrorMessage(err));
    }
  };

  const handleApprove = async (id: string) => {
    try {
      await approveMutation.mutateAsync({ id });
      await expensesQuery.refetch();
      await metricsQuery.refetch();
    } catch (err) {
      alert(backendErrorMessage(err));
    }
  };

  const handleReject = async () => {
    if (!rejectModalOpen || !rejectionReason.trim()) return;
    try {
      await rejectMutation.mutateAsync({
        id: rejectModalOpen,
        reason: rejectionReason.trim(),
      });
      await expensesQuery.refetch();
      await metricsQuery.refetch();
      setRejectModalOpen(null);
      setRejectionReason("");
    } catch (err) {
      alert(backendErrorMessage(err));
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this expense record?"))
      return;
    try {
      await deleteMutation.mutateAsync({ id });
      await expensesQuery.refetch();
      await metricsQuery.refetch();
    } catch (err) {
      alert(backendErrorMessage(err));
    }
  };

  return (
    <AppShell period={period} onPeriodChange={onPeriodChange}>
      <div className="dashboard-page">
        <PageHeader
          eyebrow="Delivery Spend & Governance"
          title="Project Expenses & Reimbursements"
          description="Track project disbursements, client-billable expenses, and practitioner reimbursement audit trails."
          actions={
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="button button-quiet"
                onClick={() => {
                  void expensesQuery.refetch();
                  void metricsQuery.refetch();
                }}
              >
                <RefreshCw size={14} /> Refresh
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={openAddModal}
              >
                <Plus size={16} /> Record Expense
              </button>
            </div>
          }
        />

        {/* Currency Ledger Selector (UQ-021: never combine mixed currencies) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
            marginBottom: "14px",
          }}
        >
          <span
            style={{
              fontSize: "12px",
              fontWeight: 700,
              color: "#64748B",
              textTransform: "uppercase",
              letterSpacing: "0.06em",
            }}
          >
            Expense Ledger Currency
          </span>
          <div
            role="group"
            aria-label="Expense ledger currency"
            style={{
              display: "inline-flex",
              gap: "6px",
              padding: "4px",
              borderRadius: "10px",
              background: "#F1F5F9",
              border: "1px solid #E2E8F0",
            }}
          >
            {(["INR", "USD", "EUR", "GBP"] as CurrencyCode[]).map(curr => {
              const active = selectedCurrency === curr;
              return (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setSelectedCurrency(curr)}
                  style={{
                    padding: "5px 12px",
                    borderRadius: "7px",
                    border: "none",
                    cursor: "pointer",
                    fontSize: "12px",
                    fontWeight: 700,
                    background: active ? "#047857" : "transparent",
                    color: active ? "#FFFFFF" : "#475569",
                  }}
                >
                  {curr}
                </button>
              );
            })}
          </div>
        </div>

        {/* Expense KPI Summary Cards */}
        <section
          className="kpi-grid"
          aria-label="Expense summary metrics"
          style={{
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            marginBottom: "24px",
          }}
        >
          <KpiCard
            label="Total Expenses"
            value={metrics ? String(metrics.totalCount) : "—"}
            detail={`${currencyMetrics.totalCount} in ${selectedCurrency}`}
            icon={<Receipt size={17} />}
            accent="teal"
          />
          <KpiCard
            label="Pending Review"
            value={metrics ? String(metrics.pendingReview) : "—"}
            detail={`${currencyMetrics.pendingReview} submitted in ${selectedCurrency}`}
            icon={<AlertCircle size={17} />}
            accent={metrics && metrics.pendingReview > 0 ? "amber" : "teal"}
          />
          <KpiCard
            label={`Approved Reimbursable (${selectedCurrency})`}
            value={
              metrics
                ? formatCurrency(
                    currencyMetrics.reimbursableTotal,
                    false,
                    selectedCurrency
                  )
                : "—"
            }
            detail={`Consultant out-of-pocket (${selectedCurrency} only)`}
            icon={<DollarSign size={17} />}
            accent="blue"
          />
          <KpiCard
            label={`Approved Billable (${selectedCurrency})`}
            value={
              metrics
                ? formatCurrency(
                    currencyMetrics.billableTotal,
                    false,
                    selectedCurrency
                  )
                : "—"
            }
            detail={`Eligible to invoice (${selectedCurrency} only)`}
            icon={<FileCheck size={17} />}
            accent="navy"
          />
        </section>

        {/* Expenses Table Panel */}
        <article className="panel">
          <PanelHeader
            eyebrow="Disbursement Ledger"
            title="Expense Entries"
            detail={`Showing ${filteredExpenses.length} of ${expenses.length} records`}
          />

          <div
            style={{
              display: "flex",
              gap: "12px",
              padding: "16px 20px",
              borderBottom: "1px solid #E2E8F0",
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <label
              className="table-search"
              style={{ flex: 1, minWidth: "200px" }}
            >
              <Search size={14} />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search description, project, client..."
              />
            </label>
            <label className="select-control">
              <Filter size={14} />
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
              >
                <option value="All">All Statuses</option>
                <option value="Draft">Draft</option>
                <option value="Submitted">Submitted</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
              </select>
            </label>
            <label className="select-control">
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
              >
                <option value="All">All Categories</option>
                {CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {expensesQuery.isLoading ? (
            <div
              style={{ padding: "40px", textAlign: "center", color: "#64748B" }}
            >
              Loading expenses...
            </div>
          ) : filteredExpenses.length === 0 ? (
            <EmptyState
              title={
                expenses.length
                  ? "No expenses match your filters"
                  : "No expenses recorded"
              }
              description={
                expenses.length
                  ? "Try clearing search or filters."
                  : "Record your first project expense to begin disbursement tracking."
              }
            />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Consultant</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th>Client / Project</th>
                    <th>Amount</th>
                    <th>Billing & Reimbursement</th>
                    <th>Status</th>
                    <th style={{ textAlign: "right" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredExpenses.map(exp => {
                    const client = clients.find(c => c.id === exp.clientId);
                    const project = projects.find(p => p.id === exp.projectId);
                    const consultant = consultants.find(
                      c => c.id === exp.consultantId
                    );
                    const isOwner = user?.consultantId === exp.consultantId;
                    const canEdit =
                      (exp.status === "Draft" || exp.status === "Rejected") &&
                      (isOwner || user?.role === "admin");
                    const canReviewExpense =
                      canApprove && exp.status === "Submitted" && !isOwner;

                    return (
                      <tr key={exp.id}>
                        <td style={{ fontSize: "13px", whiteSpace: "nowrap" }}>
                          {exp.expenseDate}
                        </td>
                        <td>
                          <strong>{consultant?.name ?? "Unknown"}</strong>
                        </td>
                        <td>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: "4px",
                              fontSize: "11px",
                              fontWeight: 650,
                              background: "#F1F5F9",
                              color: "#334155",
                            }}
                          >
                            {exp.category}
                          </span>
                        </td>
                        <td>
                          <div
                            style={{
                              maxWidth: 220,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            <strong>{exp.description}</strong>
                          </div>
                          {(() => {
                            const href = safeReceiptHref(exp.receiptUrl);
                            if (!href) return null;
                            return (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  fontSize: "11px",
                                  color: "#059669",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 3,
                                  marginTop: 2,
                                }}
                              >
                                <ExternalLink size={10} /> View receipt
                              </a>
                            );
                          })()}
                          {exp.rejectionReason && (
                            <div
                              style={{
                                fontSize: "11px",
                                color: "#EF4444",
                                marginTop: 2,
                              }}
                            >
                              Reason: {exp.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td>
                          <div>
                            <strong>{client?.name ?? "—"}</strong>
                          </div>
                          <div style={{ fontSize: "11px", color: "#64748B" }}>
                            {project?.name ?? "—"}
                          </div>
                        </td>
                        <td
                          className="revenue-cell"
                          style={{ fontWeight: 700 }}
                        >
                          {formatCurrency(exp.amount, false, exp.currency)}
                        </td>
                        <td>
                          <div
                            style={{
                              display: "flex",
                              gap: "4px",
                              flexWrap: "wrap",
                            }}
                          >
                            {exp.isBillable && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  padding: "1px 6px",
                                  borderRadius: 3,
                                  background: "#ECFDF5",
                                  color: "#065F46",
                                  fontWeight: 650,
                                }}
                              >
                                Billable
                              </span>
                            )}
                            {exp.isReimbursable && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  padding: "1px 6px",
                                  borderRadius: 3,
                                  background: "#EFF6FF",
                                  color: "#1E40AF",
                                  fontWeight: 650,
                                }}
                              >
                                Reimbursable
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          <StatusBadge
                            tone={
                              exp.status === "Approved"
                                ? "success"
                                : exp.status === "Submitted"
                                  ? "warning"
                                  : exp.status === "Rejected"
                                    ? "danger"
                                    : "neutral"
                            }
                          >
                            {exp.status}
                          </StatusBadge>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div
                            style={{
                              display: "flex",
                              gap: "6px",
                              justifyContent: "flex-end",
                            }}
                          >
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  className="button button-quiet"
                                  onClick={() => handleSubmit(exp.id)}
                                  title="Submit for review"
                                  aria-label={`Submit ${exp.description} for review`}
                                  style={{ padding: "4px 8px" }}
                                >
                                  <Send size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="button button-quiet"
                                  onClick={() => openEditModal(exp)}
                                  title="Edit"
                                  aria-label={`Edit ${exp.description}`}
                                  style={{ padding: "4px 8px" }}
                                >
                                  <Edit2 size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="button button-quiet"
                                  onClick={() => handleDelete(exp.id)}
                                  title="Delete"
                                  aria-label={`Delete ${exp.description}`}
                                  style={{
                                    padding: "4px 8px",
                                    color: "#EF4444",
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                            {canReviewExpense && (
                              <>
                                <button
                                  type="button"
                                  className="button button-quiet"
                                  onClick={() => handleApprove(exp.id)}
                                  title="Approve expense"
                                  style={{
                                    color: "#059669",
                                    padding: "4px 8px",
                                  }}
                                >
                                  <CheckCircle size={15} /> Approve
                                </button>
                                <button
                                  type="button"
                                  className="button button-quiet"
                                  onClick={() => setRejectModalOpen(exp.id)}
                                  title="Reject expense"
                                  style={{
                                    color: "#EF4444",
                                    padding: "4px 8px",
                                  }}
                                >
                                  <XCircle size={15} /> Reject
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </article>

        {/* Expense Create/Edit Modal */}
        {modalOpen && (
          <div className="drawer-scrim" onClick={() => setModalOpen(false)}>
            <div
              className="panel"
              style={{
                width: "520px",
                maxWidth: "90%",
                margin: "auto",
                padding: "24px",
                background: "#FFFFFF",
                borderRadius: "12px",
                boxShadow: "0 20px 40px rgba(0,0,0,0.2)",
              }}
              onClick={e => e.stopPropagation()}
            >
              <h2
                style={{ fontSize: "18px", fontWeight: 700, margin: "0 0 6px" }}
              >
                {editingExpense ? "Edit Expense" : "Record Project Expense"}
              </h2>
              <p
                style={{
                  color: "#64748B",
                  fontSize: "13px",
                  margin: "0 0 16px",
                }}
              >
                Record practitioner out-of-pocket spend or client project
                engagement disbursement.
              </p>

              {formError && (
                <div
                  style={{
                    background: "#FEF2F2",
                    color: "#DC2626",
                    padding: "10px 14px",
                    borderRadius: 6,
                    marginBottom: "16px",
                    fontSize: "13px",
                  }}
                >
                  {formError}
                </div>
              )}

              <form onSubmit={handleSaveExpense}>
                {needsConsultantSelection && (
                  <div style={{ marginBottom: "12px" }}>
                    <label
                      htmlFor="expense-consultant"
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        marginBottom: "4px",
                      }}
                    >
                      Consultant *
                    </label>
                    <select
                      id="expense-consultant"
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        border: "1px solid #CBD5E0",
                        borderRadius: 6,
                      }}
                      value={form.consultantId ?? ""}
                      onChange={e =>
                        setForm({ ...form, consultantId: e.target.value })
                      }
                      required
                    >
                      <option value="">Select consultant...</option>
                      {consultants
                        .filter(c => c.employmentStatus !== "Inactive")
                        .map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.employeeCode})
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    marginBottom: "12px",
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        marginBottom: "4px",
                      }}
                    >
                      Expense Date
                    </label>
                    <input
                      type="date"
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        border: "1px solid #CBD5E0",
                        borderRadius: 6,
                      }}
                      value={form.expenseDate}
                      onChange={e =>
                        setForm({ ...form, expenseDate: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        marginBottom: "4px",
                      }}
                    >
                      Category
                    </label>
                    <select
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        border: "1px solid #CBD5E0",
                        borderRadius: 6,
                      }}
                      value={form.category}
                      onChange={e =>
                        setForm({
                          ...form,
                          category: e.target.value as ExpenseCategory,
                        })
                      }
                    >
                      {CATEGORIES.map(c => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    marginBottom: "12px",
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        marginBottom: "4px",
                      }}
                    >
                      Client
                    </label>
                    <select
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        border: "1px solid #CBD5E0",
                        borderRadius: 6,
                      }}
                      value={form.clientId}
                      onChange={e => {
                        const cl = clients.find(c => c.id === e.target.value);
                        const firstProject = projects.find(
                          p => p.clientId === e.target.value
                        );
                        setForm({
                          ...form,
                          clientId: e.target.value,
                          projectId: firstProject?.id ?? "",
                          currency: cl?.defaultCurrency ?? form.currency,
                        });
                      }}
                      required
                    >
                      {clients.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        marginBottom: "4px",
                      }}
                    >
                      Project
                    </label>
                    <select
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        border: "1px solid #CBD5E0",
                        borderRadius: 6,
                      }}
                      value={form.projectId}
                      onChange={e =>
                        setForm({ ...form, projectId: e.target.value })
                      }
                      required
                    >
                      {projects
                        .filter(p => p.clientId === form.clientId)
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
                    gridTemplateColumns: "2fr 1fr",
                    gap: "12px",
                    marginBottom: "12px",
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        marginBottom: "4px",
                      }}
                    >
                      Amount
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="e.g. 149.50"
                      className="input-control"
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        border: "1px solid #CBD5E0",
                        borderRadius: 6,
                      }}
                      value={form.amount}
                      onChange={e =>
                        setForm({ ...form, amount: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        marginBottom: "4px",
                      }}
                    >
                      Currency
                    </label>
                    <select
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        border: "1px solid #CBD5E0",
                        borderRadius: 6,
                      }}
                      value={form.currency}
                      onChange={e =>
                        setForm({
                          ...form,
                          currency: e.target.value as CurrencyCode,
                        })
                      }
                    >
                      <option value="USD">USD ($)</option>
                      <option value="EUR">EUR (€)</option>
                      <option value="GBP">GBP (£)</option>
                      <option value="INR">INR (₹)</option>
                    </select>
                  </div>
                </div>

                <div style={{ marginBottom: "12px" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      marginBottom: "4px",
                    }}
                  >
                    Description
                  </label>
                  <input
                    placeholder="e.g. Flight to client HQ for onsite architecture kickoff"
                    className="input-control"
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      border: "1px solid #CBD5E0",
                      borderRadius: 6,
                    }}
                    value={form.description}
                    onChange={e =>
                      setForm({ ...form, description: e.target.value })
                    }
                    required
                  />
                </div>

                <div style={{ marginBottom: "16px" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      marginBottom: "4px",
                    }}
                  >
                    Receipt URL (Optional)
                  </label>
                  <input
                    type="url"
                    placeholder="https://drive.google.com/... or receipt link"
                    className="input-control"
                    style={{
                      width: "100%",
                      padding: "8px 12px",
                      border: "1px solid #CBD5E0",
                      borderRadius: 6,
                    }}
                    value={form.receiptUrl ?? ""}
                    onChange={e =>
                      setForm({ ...form, receiptUrl: e.target.value })
                    }
                  />
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: "20px",
                    marginBottom: "20px",
                    padding: "12px",
                    background: "#F8FAFC",
                    borderRadius: 6,
                  }}
                >
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: "13px",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={form.isBillable}
                      onChange={e =>
                        setForm({ ...form, isBillable: e.target.checked })
                      }
                    />
                    <strong>Billable to Client</strong>
                  </label>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      fontSize: "13px",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={form.isReimbursable}
                      onChange={e =>
                        setForm({ ...form, isReimbursable: e.target.checked })
                      }
                    />
                    <strong>Reimbursable to Consultant</strong>
                  </label>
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
                    onClick={() => setModalOpen(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="button button-primary">
                    {editingExpense ? "Save Changes" : "Create Expense"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Reject Modal */}
        {rejectModalOpen && (
          <div
            className="drawer-scrim"
            onClick={() => setRejectModalOpen(null)}
          >
            <div
              className="panel"
              style={{
                width: "420px",
                maxWidth: "90%",
                margin: "auto",
                padding: "20px",
                background: "#FFFFFF",
                borderRadius: "10px",
              }}
              onClick={e => e.stopPropagation()}
            >
              <h3
                style={{
                  margin: "0 0 8px",
                  fontSize: "16px",
                  color: "#DC2626",
                }}
              >
                Reject Expense Claim
              </h3>
              <p
                style={{
                  margin: "0 0 12px",
                  fontSize: "13px",
                  color: "#64748B",
                }}
              >
                Provide a justification reason for the practitioner compliance
                audit log.
              </p>
              <textarea
                rows={3}
                style={{
                  width: "100%",
                  padding: "8px 12px",
                  border: "1px solid #CBD5E0",
                  borderRadius: 6,
                  marginBottom: "16px",
                }}
                placeholder="e.g. Missing tax invoice receipt / Out of scope for project policy"
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
              />
              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: "8px",
                }}
              >
                <button
                  type="button"
                  className="button button-quiet"
                  onClick={() => setRejectModalOpen(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="button button-primary"
                  style={{ background: "#DC2626" }}
                  onClick={handleReject}
                  disabled={!rejectionReason.trim()}
                >
                  Confirm Rejection
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
