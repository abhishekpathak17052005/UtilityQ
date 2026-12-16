import { TRPCError } from "@trpc/server";
import { getOrganizationById } from "./db";
import { parseRecordId } from "./dbHelpers";
import { listClients, listProjectBudgetSummaries, listProjects } from "./erpDb";
import {
  collection,
  requireMongoDb,
  type ConsultantDocument,
  type MongoJoinRequest,
  type MongoUser,
  type TimeEntryDocument,
} from "./mongo";
import type { User } from "./types";

export async function getOrganizationAdminOverview(actor: User) {
  if (!actor.organizationId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Select an organization to view its admin dashboard.",
    });
  }

  const organization = await getOrganizationById(actor.organizationId);
  if (!organization) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Organization not found.",
    });
  }

  const db = await requireMongoDb();
  const scope = { organizationId: parseRecordId(organization.id) };
  const [
    projects,
    clients,
    budgets,
    activeConsultants,
    activeUsers,
    joinRequests,
    submittedTimesheets,
  ] = await Promise.all([
    listProjects(actor),
    listClients(actor),
    listProjectBudgetSummaries(actor),
    collection<ConsultantDocument>(db, "consultants").countDocuments({
      ...scope,
      employmentStatus: "Active",
    }),
    collection<MongoUser>(db, "users").countDocuments({
      ...scope,
      status: { $ne: "disabled" },
      $or: [
        { membershipStatus: "active" },
        { membershipStatus: { $exists: false } },
      ],
    }),
    collection<MongoJoinRequest>(db, "organizationJoinRequests").countDocuments(
      { ...scope, status: "PENDING" }
    ),
    collection<TimeEntryDocument>(db, "timeEntries").countDocuments({
      ...scope,
      status: "Submitted",
    }),
  ]);

  const clientNames = new Map(clients.map(client => [client.id, client.name]));
  const budgetsByProject = new Map(
    budgets.map(budget => [budget.projectId, budget])
  );
  const openProjects = projects.filter(project => project.status !== "Closed");
  const attentionRank = { NORMAL: 0, WARNING: 1, EXCEEDED: 2 };
  const projectMonitoring = openProjects.map(project => ({
    ...project,
    clientName: clientNames.get(project.clientId) ?? null,
    budget: budgetsByProject.get(project.id) ?? null,
  }));

  return {
    organization: { id: organization.id, name: organization.name },
    activeProjects: openProjects.filter(project => project.status === "Active")
      .length,
    projectsOnHold: openProjects.filter(project => project.status === "On hold")
      .length,
    activeConsultants,
    activeUsers,
    joinRequests,
    submittedTimesheets,
    projectsAtRisk: projectMonitoring.filter(
      project => project.budget && project.budget.status !== "NORMAL"
    ).length,
    projects: projectMonitoring
      .sort(
        (a, b) =>
          attentionRank[b.budget?.status ?? "NORMAL"] -
            attentionRank[a.budget?.status ?? "NORMAL"] ||
          b.updatedAt.localeCompare(a.updatedAt) ||
          a.name.localeCompare(b.name)
      )
      .slice(0, 10),
  };
}
