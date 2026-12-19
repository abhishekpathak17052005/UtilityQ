import {
  ArrowRight,
  BriefcaseBusiness,
  ClipboardCheck,
  RefreshCw,
  UserRoundPlus,
  UsersRound,
} from "lucide-react";
import { Link } from "wouter";
import { AppShell } from "@/components/AppShell";
import { BackendState } from "@/components/BackendState";
import {
  DataTable,
  EmptyState,
  KpiCard,
  PageHeader,
  PanelHeader,
  StatusBadge,
} from "@/components/DashboardPrimitives";
import { formatNumber } from "@/lib/calculations";
import { trpc } from "@/lib/trpc";
import type { ReportingPeriod } from "@/types";

interface AdminDashboardProps {
  period: ReportingPeriod;
  onPeriodChange: (period: ReportingPeriod) => void;
}

const budgetStatus = {
  EXCEEDED: { label: "Over budget", tone: "danger" },
  WARNING: { label: "Near limit", tone: "warning" },
  NORMAL: { label: "Within budget", tone: "success" },
} as const;

export default function AdminDashboard({
  period,
  onPeriodChange,
}: AdminDashboardProps) {
  const overview = trpc.organizations.adminOverview.useQuery(undefined, {
    refetchInterval: 60_000,
    retry: false,
  });
  const data = overview.data;

  return (
    <AppShell
      period={period}
      onPeriodChange={onPeriodChange}
      showPeriod={false}
    >
      <section className="dashboard-page admin-dashboard">
        <PageHeader
          eyebrow={data?.organization.name ?? "Organization"}
          title="Admin dashboard"
          description="Monitor project delivery, manage access, and review pending work."
          actions={
            <button
              type="button"
              className="button button-quiet"
              disabled={overview.isFetching}
              onClick={() => void overview.refetch()}
            >
              <RefreshCw size={15} />{" "}
              {overview.isFetching ? "Refreshing…" : "Refresh"}
            </button>
          }
        />

        {overview.isPending ? (
          <BackendState loading />
        ) : overview.isError || !data ? (
          <BackendState
            title="Admin dashboard unavailable"
            error={overview.error}
            onRetry={() => void overview.refetch()}
          />
        ) : (
          <>
            <section
              className="admin-kpis"
              aria-label="Organization at a glance"
            >
              <KpiCard
                label="Active projects"
                value={formatNumber(data.activeProjects)}
                detail={`${formatNumber(data.projectsOnHold)} on hold · ${formatNumber(data.projectsAtRisk)} near or over budget`}
                icon={<BriefcaseBusiness size={18} />}
              />
              <KpiCard
                label="Active consultants"
                value={formatNumber(data.activeConsultants)}
                detail={`${formatNumber(data.activeUsers)} active user ${data.activeUsers === 1 ? "account" : "accounts"}`}
                icon={<UsersRound size={18} />}
                accent="navy"
              />
              <KpiCard
                label="Timesheets to review"
                value={formatNumber(data.submittedTimesheets)}
                detail="Submitted across all projects"
                icon={<ClipboardCheck size={18} />}
                accent="amber"
              />
              <KpiCard
                label="Join requests"
                value={formatNumber(data.joinRequests)}
                detail="Awaiting an access decision"
                icon={<UserRoundPlus size={18} />}
                accent="blue"
              />
            </section>

            <section className="panel admin-projects">
              <PanelHeader
                title="Project monitoring"
                detail="Open projects with budget issues shown first."
                action={
                  <Link href="/projects" className="text-link">
                    Manage projects <ArrowRight size={14} />
                  </Link>
                }
              />
              {data.projects.length === 0 ? (
                <EmptyState
                  title="No open projects"
                  description="Create a project or reopen an existing one from the project directory."
                />
              ) : (
                <DataTable aria-label="Open projects and budget status">
                  <thead>
                    <tr>
                      <th scope="col">Project</th>
                      <th scope="col">Status</th>
                      <th scope="col">Budget</th>
                      <th scope="col">Submitted hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.projects.map(project => {
                      const budget = project.budget;
                      const hasBudget =
                        budget &&
                        (budget.budgetCapHours != null ||
                          budget.budgetCapAmount != null);
                      const status = hasBudget
                        ? budgetStatus[budget.status]
                        : ({
                            label: "No budget cap",
                            tone: "neutral",
                          } as const);
                      return (
                        <tr key={project.id}>
                          <td>
                            <Link
                              href={`/projects?project=${encodeURIComponent(project.id)}`}
                              className="text-link"
                            >
                              {project.name}
                            </Link>
                            <small>
                              {project.clientName ?? "Client unavailable"}
                            </small>
                          </td>
                          <td>
                            <StatusBadge
                              tone={
                                project.status === "Active"
                                  ? "success"
                                  : "warning"
                              }
                            >
                              {project.status}
                            </StatusBadge>
                          </td>
                          <td>
                            <StatusBadge tone={status.tone}>
                              {status.label}
                            </StatusBadge>
                            {hasBudget && (
                              <small>
                                {[
                                  budget.hoursBurnPercent != null
                                    ? `${formatNumber(budget.hoursBurnPercent)}% of hours`
                                    : null,
                                  budget.amountBurnPercent != null
                                    ? `${formatNumber(budget.amountBurnPercent)}% of spend`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </small>
                            )}
                          </td>
                          <td>
                            {budget ? formatNumber(budget.submittedHours) : "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </DataTable>
              )}
            </section>
          </>
        )}

        <section className="panel admin-controls">
          <PanelHeader title="Administration" />
          <nav aria-label="Administration tools">
            <Link href="/approvals">
              Review timesheets <ArrowRight size={15} />
            </Link>
            <Link href="/settings?section=join-requests">
              Review join requests <ArrowRight size={15} />
            </Link>
            <Link href="/settings?section=user-accounts">
              Manage user accounts <ArrowRight size={15} />
            </Link>
            <Link href="/consultants">
              Manage consultants <ArrowRight size={15} />
            </Link>
            <Link href="/settings?section=organization-profile">
              Organization settings <ArrowRight size={15} />
            </Link>
            <Link href="/alerts">
              View operational alerts <ArrowRight size={15} />
            </Link>
          </nav>
        </section>
      </section>
    </AppShell>
  );
}
