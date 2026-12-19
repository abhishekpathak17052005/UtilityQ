import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  Activity,
  ArrowUpRight,
  Building2,
  Clock,
  DollarSign,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/AppShell";
import {
  KpiCard,
  PanelHeader,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency } from "@/lib/calculations";
import { useScopedOrganizationId } from "@/lib/orgScope";
import { trpc } from "@/lib/trpc";
import type { CurrencyCode, ReportingPeriod, UserRole } from "@/types";

interface SuperadminProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
}

type PlatformTab = "organizations" | "consultants" | "attendance" | "users";

const ALL_ROLES: readonly UserRole[] = [
  "superadmin",
  "admin",
  "manager",
  "finance",
  "consultant",
  "user",
];

function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

function roleTone(
  role: UserRole
): "success" | "info" | "warning" | "neutral" | "danger" {
  switch (role) {
    case "superadmin":
      return "success";
    case "admin":
      return "info";
    case "finance":
    case "manager":
      return "warning";
    default:
      return "neutral";
  }
}

export default function Superadmin({
  period,
  onPeriodChange,
}: SuperadminProps) {
  const { user: currentUser } = useAuth();
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [scopedOrgId, setScopedOrgId] = useScopedOrganizationId();

  const [activeTab, setActiveTab] = useState<PlatformTab>("organizations");
  const [orgFilterId, setOrgFilterId] = useState<string>("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "">("");
  const [searchQuery, setSearchQuery] = useState("");

  // Create Organization Modal
  const [showCreateOrg, setShowCreateOrg] = useState(false);
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [orgDescription, setOrgDescription] = useState("");

  // Delete Organization Modal
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Create User Modal
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<UserRole>("admin");
  const [newUserOrgId, setNewUserOrgId] = useState("");
  const [newUserConsultantId, setNewUserConsultantId] = useState("");

  // Edit User Modal
  const [editingUser, setEditingUser] = useState<{
    id: string;
    name: string;
    email: string;
    role: UserRole;
    organizationId: string;
    consultantId: string;
    status: "active" | "disabled";
  } | null>(null);

  const overviewQuery = trpc.platform.overview.useQuery(undefined, {
    refetchInterval: 60_000,
  });

  const consultantsQuery = trpc.platform.consultants.useQuery(
    {
      organizationId:
        orgFilterId && orgFilterId !== "__unassigned__"
          ? orgFilterId
          : undefined,
      query: searchQuery.trim() || undefined,
    },
    { enabled: activeTab === "consultants" }
  );

  const attendanceQuery = trpc.platform.attendance.useQuery(
    {
      organizationId:
        orgFilterId && orgFilterId !== "__unassigned__"
          ? orgFilterId
          : undefined,
    },
    {
      enabled: activeTab === "attendance",
      refetchInterval: activeTab === "attendance" ? 45_000 : false,
    }
  );

  const usersQuery = trpc.platform.users.useQuery(
    {
      organizationId: orgFilterId || undefined,
      role: roleFilter || undefined,
      query: searchQuery.trim() || undefined,
    },
    { enabled: activeTab === "users" }
  );

  const createOrgMutation = trpc.platform.createOrganization.useMutation({
    onSuccess: async created => {
      toast.success(`Organization "${created.name}" created.`);
      setShowCreateOrg(false);
      setOrgName("");
      setOrgSlug("");
      setOrgDescription("");
      await utils.platform.invalidate();
      await utils.organizations.search.invalidate();
    },
    onError: err => {
      toast.error(err.message || "Failed to create organization.");
    },
  });

  const deleteOrgMutation = trpc.platform.deleteOrganization.useMutation({
    onSuccess: async result => {
      toast.success("Organization and its scoped records were removed.");
      if (scopedOrgId === result.organizationId) {
        setScopedOrgId(null);
      }
      if (orgFilterId === result.organizationId) {
        setOrgFilterId("");
      }
      setDeleteTarget(null);
      await utils.invalidate();
    },
    onError: err => {
      toast.error(err.message || "Failed to remove organization.");
    },
  });

  const createUserMutation = trpc.platform.createUser.useMutation({
    onSuccess: async created => {
      toast.success(`Account created for ${created.email}.`);
      setShowCreateUser(false);
      setNewUserName("");
      setNewUserEmail("");
      setNewUserPassword("");
      setNewUserRole("admin");
      setNewUserOrgId("");
      setNewUserConsultantId("");
      await utils.platform.invalidate();
    },
    onError: err => {
      toast.error(err.message || "Failed to create user.");
    },
  });

  const updateUserMutation = trpc.platform.updateUser.useMutation({
    onSuccess: async () => {
      toast.success("User access updated.");
      setEditingUser(null);
      await utils.platform.invalidate();
    },
    onError: err => {
      toast.error(err.message || "Failed to update user.");
    },
  });

  const totals = overviewQuery.data?.totals;
  const organizations = overviewQuery.data?.organizations ?? [];

  const filteredOrganizations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return organizations.filter(org => {
      if (
        orgFilterId &&
        orgFilterId !== "__unassigned__" &&
        org.id !== orgFilterId
      ) {
        return false;
      }
      if (!q) return true;
      return (
        org.name.toLowerCase().includes(q) ||
        org.slug.toLowerCase().includes(q) ||
        (org.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [organizations, orgFilterId, searchQuery]);

  const primaryRevenueSummary = useMemo(() => {
    const list = totals?.revenueByCurrency ?? [];
    if (!list.length) return "No billable revenue recorded";
    return list
      .map(
        item =>
          `${item.currency}: ${formatCurrency(item.approvedBillableRevenue, false, item.currency)} billable (${formatCurrency(item.invoicedTotal, false, item.currency)} invoiced)`
      )
      .join(" · ");
  }, [totals]);

  const handleInspectOrg = (orgId: string) => {
    setScopedOrgId(orgId);
    setLocation("/");
  };

  const handleClearScope = () => {
    setScopedOrgId(null);
    setLocation("/");
    toast.success("Switched to All Organizations global view.");
  };

  const handleRefreshAll = async () => {
    await utils.platform.invalidate();
  };

  const handleCreateOrgSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgName.trim() || !orgSlug.trim()) return;
    createOrgMutation.mutate({
      name: orgName.trim(),
      slug: orgSlug.trim(),
      description: orgDescription.trim() || null,
    });
  };

  const handleCreateUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUserName.trim() || !newUserEmail.trim() || !newUserPassword) return;
    createUserMutation.mutate({
      name: newUserName.trim(),
      email: newUserEmail.trim(),
      password: newUserPassword,
      role: newUserRole,
      organizationId:
        newUserRole === "superadmin" ? null : newUserOrgId || null,
      consultantId: newUserRole === "consultant" ? newUserConsultantId : null,
    });
  };

  const handleEditUserSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    updateUserMutation.mutate({
      userId: editingUser.id,
      role: editingUser.role,
      status: editingUser.status,
      organizationId:
        editingUser.role === "superadmin"
          ? null
          : editingUser.organizationId || null,
      consultantId:
        editingUser.role === "consultant"
          ? editingUser.consultantId
          : undefined,
    });
  };

  return (
    <AppShell period={period} onPeriodChange={onPeriodChange}>
      <div className="page-header">
        <div>
          <span className="eyebrow">UtilityQ platform</span>
          <h1>Platform Control Center</h1>
          <p className="page-subtitle">
            Monitor and administer every organization, consultant roster, live
            attendance session, and ERP user across the platform.
          </p>
        </div>
        <div
          className="page-actions"
          style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}
        >
          {scopedOrgId && (
            <button
              type="button"
              className="secondary-button"
              onClick={handleClearScope}
            >
              Reset to Global Scope
            </button>
          )}
          <button
            type="button"
            className="secondary-button"
            onClick={handleRefreshAll}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setShowCreateUser(true)}
          >
            <UserPlus size={15} />
            Add User
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => setShowCreateOrg(true)}
          >
            <Plus size={15} />
            New Organization
          </button>
        </div>
      </div>

      <section className="kpi-grid">
        <KpiCard
          label="Organizations"
          value={String(totals?.totalOrganizations ?? 0)}
          detail={`${totals?.totalClients ?? 0} clients · ${totals?.totalProjects ?? 0} projects · ${totals?.totalRetainers ?? 0} retainers`}
          icon={<Building2 size={18} />}
          accent="teal"
        />
        <KpiCard
          label="Consultants Roster"
          value={`${totals?.activeConsultants ?? 0} / ${totals?.totalConsultants ?? 0}`}
          detail={`Active / total consultants · ${totals?.submittedEntriesCount ?? 0} pending approvals`}
          icon={<UsersRound size={18} />}
          accent="navy"
        />
        <KpiCard
          label="Live Attendance"
          value={`${totals?.liveWorkingCount ?? 0} working`}
          detail={`${totals?.liveOnlineCount ?? 0} online now · ${totals?.activeUsers ?? 0} / ${totals?.totalUsers ?? 0} users`}
          icon={<Activity size={18} />}
          accent="blue"
        />
        <KpiCard
          label="Approved Billable Hours"
          value={`${totals?.approvedBillableHours ?? 0}h`}
          detail={primaryRevenueSummary}
          icon={<DollarSign size={18} />}
          accent="amber"
        />
      </section>

      <section className="panel" style={{ padding: "20px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
            marginBottom: "18px",
          }}
        >
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {(
              [
                {
                  id: "organizations",
                  label: `Organizations (${organizations.length})`,
                  icon: Building2,
                },
                {
                  id: "consultants",
                  label: `All Consultants (${totals?.totalConsultants ?? 0})`,
                  icon: UsersRound,
                },
                {
                  id: "attendance",
                  label: `Live Attendance (${totals?.liveWorkingCount ?? 0})`,
                  icon: Clock,
                },
                {
                  id: "users",
                  label: `Users & Access (${totals?.totalUsers ?? 0})`,
                  icon: Users,
                },
              ] as const
            ).map(tab => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "7px",
                    padding: "8px 14px",
                    borderRadius: "10px",
                    fontSize: "13px",
                    fontWeight: 600,
                    cursor: "pointer",
                    border: isSelected
                      ? "1px solid #047857"
                      : "1px solid #E2E8F0",
                    background: isSelected ? "#ECFDF5" : "#FFFFFF",
                    color: isSelected ? "#047857" : "#475569",
                  }}
                >
                  <Icon size={15} />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            style={{
              display: "flex",
              gap: "10px",
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <div style={{ position: "relative" }}>
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: "10px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "#64748B",
                }}
              />
              <input
                type="search"
                placeholder="Search across platform..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{
                  padding: "7px 10px 7px 30px",
                  borderRadius: "8px",
                  border: "1px solid #CBD5E1",
                  fontSize: "13px",
                  minWidth: "210px",
                }}
              />
            </div>

            <select
              aria-label="Filter by organization"
              value={orgFilterId}
              onChange={e => setOrgFilterId(e.target.value)}
              style={{
                padding: "7px 10px",
                borderRadius: "8px",
                border: "1px solid #CBD5E1",
                fontSize: "13px",
                background: "#FFFFFF",
              }}
            >
              <option value="">All Organizations</option>
              {activeTab === "users" && (
                <option value="__unassigned__">Unassigned / Global</option>
              )}
              {organizations.map(org => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>

            {activeTab === "users" && (
              <select
                aria-label="Filter by role"
                value={roleFilter}
                onChange={e => setRoleFilter(e.target.value as UserRole | "")}
                style={{
                  padding: "7px 10px",
                  borderRadius: "8px",
                  border: "1px solid #CBD5E1",
                  fontSize: "13px",
                  background: "#FFFFFF",
                }}
              >
                <option value="">All Roles</option>
                {ALL_ROLES.map(r => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {activeTab === "organizations" && (
          <div>
            <PanelHeader
              title="Tenant Organizations"
              detail="Click Inspect Org to open any organization's ERP workspace directly in Superadmin mode."
            />
            {overviewQuery.isLoading ? (
              <p className="page-subtitle">Loading platform organizations...</p>
            ) : filteredOrganizations.length === 0 ? (
              <p className="page-subtitle">
                No organizations match your current filter.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="directory-table">
                  <thead>
                    <tr>
                      <th>Organization</th>
                      <th>Consultants</th>
                      <th>Users</th>
                      <th>Live Status</th>
                      <th>ERP Portfolio</th>
                      <th>Pending</th>
                      <th>Billable & Invoiced</th>
                      <th style={{ textAlign: "right" }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrganizations.map(org => (
                      <tr key={org.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "#0F172A" }}>
                            {org.name}
                          </div>
                          <div style={{ fontSize: "12px", color: "#64748B" }}>
                            /{org.slug}
                            {org.description ? ` · ${org.description}` : ""}
                          </div>
                        </td>
                        <td>
                          <strong>
                            {org.activeConsultantCount} / {org.consultantCount}
                          </strong>
                          <div style={{ fontSize: "12px", color: "#64748B" }}>
                            {org.approvedBillableHours}h approved
                          </div>
                        </td>
                        <td>
                          {org.activeUserCount} / {org.userCount}
                        </td>
                        <td>
                          <StatusBadge
                            tone={
                              org.workingNowCount > 0 ? "success" : "neutral"
                            }
                          >
                            {org.workingNowCount} working · {org.onlineNowCount}{" "}
                            online
                          </StatusBadge>
                        </td>
                        <td style={{ fontSize: "12px", color: "#334155" }}>
                          {org.clientCount} clients · {org.projectCount}{" "}
                          projects · {org.retainerCount} retainers
                        </td>
                        <td>
                          {org.pendingApprovals + org.pendingJoinRequests >
                          0 ? (
                            <StatusBadge tone="warning">
                              {org.pendingApprovals} work ·{" "}
                              {org.pendingJoinRequests} joins
                            </StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Clear</StatusBadge>
                          )}
                        </td>
                        <td style={{ fontSize: "12px", color: "#0F172A" }}>
                          {org.revenueByCurrency.length === 0 ? (
                            <span style={{ color: "#94A3B8" }}>—</span>
                          ) : (
                            org.revenueByCurrency.map(rev => (
                              <div key={rev.currency}>
                                {formatCurrency(
                                  rev.approvedBillableRevenue,
                                  false,
                                  rev.currency as CurrencyCode
                                )}{" "}
                                <span style={{ color: "#64748B" }}>
                                  (inv{" "}
                                  {formatCurrency(
                                    rev.invoicedTotal,
                                    false,
                                    rev.currency as CurrencyCode
                                  )}
                                  )
                                </span>
                              </div>
                            ))
                          )}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <div
                            style={{
                              display: "inline-flex",
                              gap: "8px",
                              alignItems: "center",
                            }}
                          >
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => handleInspectOrg(org.id)}
                              style={{ padding: "6px 10px", fontSize: "12px" }}
                            >
                              Inspect Org
                              <ArrowUpRight size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${org.name}`}
                              onClick={() =>
                                setDeleteTarget({ id: org.id, name: org.name })
                              }
                              style={{
                                padding: "6px 8px",
                                borderRadius: "8px",
                                border: "1px solid #FECACA",
                                background: "#FEF2F2",
                                color: "#B91C1C",
                                cursor: "pointer",
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "consultants" && (
          <div>
            <PanelHeader
              title="All Consultants Across Organizations"
              detail="Complete consultant roster visibility, capacity, billing rate, live attendance status, and billable totals."
            />
            {consultantsQuery.isLoading ? (
              <p className="page-subtitle">Loading consultants...</p>
            ) : (consultantsQuery.data ?? []).length === 0 ? (
              <p className="page-subtitle">
                No consultants found matching the current filters.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="directory-table">
                  <thead>
                    <tr>
                      <th>Consultant</th>
                      <th>Organization</th>
                      <th>Role & Department</th>
                      <th>Status</th>
                      <th>Live Attendance</th>
                      <th>Rate / Cap</th>
                      <th>Hours (Billable / Total)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(consultantsQuery.data ?? []).map(c => (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "#0F172A" }}>
                            {c.fullName}
                          </div>
                          <div style={{ fontSize: "12px", color: "#64748B" }}>
                            {c.employeeCode} · {c.email}
                          </div>
                        </td>
                        <td>
                          {c.organizationId ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleInspectOrg(c.organizationId!)
                              }
                              style={{
                                background: "#ECFDF5",
                                color: "#047857",
                                border: "1px solid #A7F3D0",
                                borderRadius: "999px",
                                padding: "3px 10px",
                                fontSize: "12px",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              {c.organizationName}
                            </button>
                          ) : (
                            <StatusBadge tone="neutral">Unassigned</StatusBadge>
                          )}
                        </td>
                        <td>
                          <div>{c.role}</div>
                          <div style={{ fontSize: "12px", color: "#64748B" }}>
                            {c.department}
                          </div>
                        </td>
                        <td>
                          <StatusBadge
                            tone={
                              c.employmentStatus === "Active"
                                ? "success"
                                : "neutral"
                            }
                          >
                            {c.employmentStatus}
                          </StatusBadge>
                        </td>
                        <td>
                          {c.isWorkingNow ? (
                            <StatusBadge tone="success">
                              Working now
                            </StatusBadge>
                          ) : c.isOnline ? (
                            <StatusBadge tone="info">Online</StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Offline</StatusBadge>
                          )}
                        </td>
                        <td>
                          <div>
                            {formatCurrency(
                              c.billingRate,
                              false,
                              c.currency as CurrencyCode
                            )}
                            /hr
                          </div>
                          <div style={{ fontSize: "12px", color: "#64748B" }}>
                            {c.weeklyCapacityHours}h/wk
                          </div>
                        </td>
                        <td>
                          <strong>{c.approvedBillableHours}h</strong>
                          <span style={{ color: "#64748B" }}>
                            {" "}
                            / {c.totalHoursLogged}h
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "attendance" && (
          <div>
            <PanelHeader
              title="Live Platform Attendance Monitor"
              detail="Real-time view of every clocked-in and online team member across all organizations (auto-refreshes every 15s)."
            />
            {attendanceQuery.isLoading ? (
              <p className="page-subtitle">Checking live attendance...</p>
            ) : (attendanceQuery.data ?? []).length === 0 ? (
              <p className="page-subtitle">
                No team members are currently clocked in or online.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="directory-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Organization</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Session Duration</th>
                      <th>Last Heartbeat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(attendanceQuery.data ?? []).map(row => (
                      <tr key={row.userId}>
                        <td>
                          <div style={{ fontWeight: 700, color: "#0F172A" }}>
                            {row.name}
                          </div>
                          <div style={{ fontSize: "12px", color: "#64748B" }}>
                            {row.email}
                            {row.consultantName
                              ? ` · Consultant: ${row.consultantName}`
                              : ""}
                          </div>
                        </td>
                        <td>{row.organizationName}</td>
                        <td>
                          <StatusBadge tone={roleTone(row.role)}>
                            {row.role}
                          </StatusBadge>
                        </td>
                        <td>
                          <StatusBadge
                            tone={row.isWorking ? "success" : "info"}
                          >
                            {row.isWorking ? "Working" : "Online"}
                          </StatusBadge>
                        </td>
                        <td>
                          {row.isWorking
                            ? formatDuration(row.elapsedMinutes)
                            : "—"}
                        </td>
                        <td style={{ fontSize: "12px", color: "#64748B" }}>
                          {row.lastSeenAt
                            ? new Date(row.lastSeenAt).toLocaleTimeString()
                            : "Active shift"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === "users" && (
          <div>
            <PanelHeader
              title="Platform Users & Access Control"
              detail="Manage platform roles, organization assignments, and account status across every user."
            />
            {usersQuery.isLoading ? (
              <p className="page-subtitle">Loading users...</p>
            ) : (usersQuery.data ?? []).length === 0 ? (
              <p className="page-subtitle">
                No user accounts match the selected filter.
              </p>
            ) : (
              <div className="table-scroll">
                <table className="directory-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Organization</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Presence</th>
                      <th style={{ textAlign: "right" }}>Manage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(usersQuery.data ?? []).map(u => (
                      <tr key={u.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "#0F172A" }}>
                            {u.name ?? "Unnamed User"}
                            {currentUser?.id === u.id && (
                              <span
                                style={{
                                  marginLeft: "6px",
                                  fontSize: "11px",
                                  color: "#047857",
                                  fontWeight: 600,
                                }}
                              >
                                (You)
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: "12px", color: "#64748B" }}>
                            {u.email}
                            {u.consultantName ? ` · ${u.consultantName}` : ""}
                          </div>
                        </td>
                        <td>
                          {u.role === "superadmin" ? (
                            <StatusBadge tone="success">
                              Global Platform
                            </StatusBadge>
                          ) : u.organizationName ? (
                            <span>{u.organizationName}</span>
                          ) : (
                            <StatusBadge tone="neutral">Unassigned</StatusBadge>
                          )}
                        </td>
                        <td>
                          <StatusBadge tone={roleTone(u.role)}>
                            {u.role}
                          </StatusBadge>
                        </td>
                        <td>
                          <StatusBadge
                            tone={
                              u.status === "disabled" ? "danger" : "success"
                            }
                          >
                            {u.status}
                          </StatusBadge>
                        </td>
                        <td>
                          {u.isWorkingNow ? (
                            <StatusBadge tone="success">Working</StatusBadge>
                          ) : u.isOnline ? (
                            <StatusBadge tone="info">Online</StatusBadge>
                          ) : (
                            <StatusBadge tone="neutral">Offline</StatusBadge>
                          )}
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button
                            type="button"
                            className="secondary-button"
                            style={{ padding: "5px 10px", fontSize: "12px" }}
                            onClick={() =>
                              setEditingUser({
                                id: u.id,
                                name: u.name ?? u.email ?? "User",
                                email: u.email ?? "",
                                role: u.role,
                                organizationId: u.organizationId ?? "",
                                consultantId: u.consultantId ?? "",
                                status: u.status ?? "active",
                              })
                            }
                          >
                            <ShieldCheck size={13} />
                            Edit Access
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {showCreateOrg && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: "460px" }}>
            <div className="modal-header">
              <h3>Create Organization</h3>
              <button
                type="button"
                className="icon-button"
                onClick={() => setShowCreateOrg(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateOrgSubmit} className="modal-form">
              <label>
                <span>Organization Name</span>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={e => {
                    const next = e.target.value;
                    setOrgName(next);
                    if (!orgSlug) {
                      setOrgSlug(
                        next
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-+|-+$/g, "")
                      );
                    }
                  }}
                  placeholder="e.g. Apex Advisory Group"
                />
              </label>
              <label>
                <span>URL Identifier (slug)</span>
                <input
                  type="text"
                  required
                  value={orgSlug}
                  onChange={e => setOrgSlug(e.target.value)}
                  placeholder="apex-advisory"
                />
              </label>
              <label>
                <span>Description (optional)</span>
                <textarea
                  rows={3}
                  value={orgDescription}
                  onChange={e => setOrgDescription(e.target.value)}
                  placeholder="Organization practice overview..."
                />
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setShowCreateOrg(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={createOrgMutation.isPending}
                >
                  {createOrgMutation.isPending
                    ? "Creating..."
                    : "Create Organization"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: "440px" }}>
            <div className="modal-header">
              <h3>Delete Organization</h3>
              <button
                type="button"
                className="icon-button"
                onClick={() => setDeleteTarget(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <p style={{ fontSize: "14px", color: "#334155", lineHeight: 1.5 }}>
              Permanently remove <strong>{deleteTarget.name}</strong> and all of
              its consultants, clients, projects, timesheets, invoices,
              expenses, retainers, and attendance logs? Member accounts will be
              detached back to unassigned.
            </p>
            <div className="modal-actions" style={{ marginTop: "18px" }}>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteOrgMutation.isPending}
                onClick={() =>
                  deleteOrgMutation.mutate({ organizationId: deleteTarget.id })
                }
                style={{
                  padding: "9px 16px",
                  borderRadius: "10px",
                  border: "none",
                  background: "#DC2626",
                  color: "#FFFFFF",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {deleteOrgMutation.isPending ? "Removing..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreateUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: "460px" }}>
            <div className="modal-header">
              <h3>Provision Platform User</h3>
              <button
                type="button"
                className="icon-button"
                onClick={() => setShowCreateUser(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleCreateUserSubmit} className="modal-form">
              <label>
                <span>Full Name</span>
                <input
                  type="text"
                  required
                  value={newUserName}
                  onChange={e => setNewUserName(e.target.value)}
                />
              </label>
              <label>
                <span>Email Address</span>
                <input
                  type="email"
                  required
                  value={newUserEmail}
                  onChange={e => setNewUserEmail(e.target.value)}
                />
              </label>
              <label>
                <span>Temporary Password (min 8 chars)</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newUserPassword}
                  onChange={e => setNewUserPassword(e.target.value)}
                />
              </label>
              <label>
                <span>Role</span>
                <select
                  value={newUserRole}
                  onChange={e => setNewUserRole(e.target.value as UserRole)}
                >
                  <option value="superadmin">superadmin (Global)</option>
                  <option value="admin">admin</option>
                  <option value="manager">manager</option>
                  <option value="finance">finance</option>
                  <option value="consultant">consultant</option>
                  <option value="user">user</option>
                </select>
              </label>
              {newUserRole !== "superadmin" && (
                <label>
                  <span>Organization</span>
                  <select
                    value={newUserOrgId}
                    onChange={e => {
                      setNewUserOrgId(e.target.value);
                      setNewUserConsultantId("");
                    }}
                    required={newUserRole === "consultant"}
                  >
                    <option value="">Unassigned</option>
                    {organizations.map(org => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {newUserRole === "consultant" && (
                <ConsultantAssignmentSelect
                  organizationId={newUserOrgId}
                  value={newUserConsultantId}
                  onChange={setNewUserConsultantId}
                />
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setShowCreateUser(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={createUserMutation.isPending}
                >
                  {createUserMutation.isPending
                    ? "Provisioning..."
                    : "Create User"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card" style={{ maxWidth: "460px" }}>
            <div className="modal-header">
              <h3>Edit Platform Access</h3>
              <button
                type="button"
                className="icon-button"
                onClick={() => setEditingUser(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleEditUserSubmit} className="modal-form">
              <p style={{ fontSize: "13px", color: "#475569", margin: 0 }}>
                <strong>{editingUser.name}</strong> ({editingUser.email})
              </p>
              <label>
                <span>Role</span>
                <select
                  value={editingUser.role}
                  onChange={e =>
                    setEditingUser(prev =>
                      prev
                        ? { ...prev, role: e.target.value as UserRole }
                        : prev
                    )
                  }
                >
                  {ALL_ROLES.map(r => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              {editingUser.role !== "superadmin" && (
                <label>
                  <span>Organization</span>
                  <select
                    value={editingUser.organizationId}
                    onChange={e =>
                      setEditingUser(prev =>
                        prev
                          ? {
                              ...prev,
                              organizationId: e.target.value,
                              consultantId: "",
                            }
                          : prev
                      )
                    }
                    required={editingUser.role === "consultant"}
                  >
                    <option value="">Unassigned</option>
                    {organizations.map(org => (
                      <option key={org.id} value={org.id}>
                        {org.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {editingUser.role === "consultant" && (
                <ConsultantAssignmentSelect
                  organizationId={editingUser.organizationId}
                  userId={editingUser.id}
                  value={editingUser.consultantId}
                  onChange={consultantId =>
                    setEditingUser(
                      current => current && { ...current, consultantId }
                    )
                  }
                />
              )}
              <label>
                <span>Account Status</span>
                <select
                  value={editingUser.status}
                  onChange={e =>
                    setEditingUser(prev =>
                      prev
                        ? {
                            ...prev,
                            status: e.target.value as "active" | "disabled",
                          }
                        : prev
                    )
                  }
                >
                  <option value="active">active</option>
                  <option value="disabled">disabled</option>
                </select>
              </label>
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setEditingUser(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-button"
                  disabled={updateUserMutation.isPending}
                >
                  {updateUserMutation.isPending ? "Saving..." : "Save Access"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function ConsultantAssignmentSelect({
  organizationId,
  userId,
  value,
  onChange,
}: {
  organizationId: string;
  userId?: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const profiles = trpc.platform.consultants.useQuery(
    { organizationId },
    { enabled: Boolean(organizationId), retry: false }
  );
  const available =
    profiles.data?.filter(
      profile => !profile.assignedUserId || profile.assignedUserId === userId
    ) ?? [];
  let placeholder = "Choose a consultant profile";
  if (!organizationId) placeholder = "Choose an organization first";
  else if (profiles.isLoading) placeholder = "Loading consultant profiles…";
  else if (profiles.isError) placeholder = "Consultant profiles unavailable";
  else if (!available.length) placeholder = "No unlinked consultant profiles";

  return (
    <label>
      <span>Consultant profile</span>
      <select
        value={value}
        onChange={event => onChange(event.target.value)}
        required
      >
        <option value="">{placeholder}</option>
        {available.map(profile => (
          <option key={profile.id} value={profile.id}>
            {profile.fullName} ({profile.employeeCode})
          </option>
        ))}
      </select>
    </label>
  );
}
