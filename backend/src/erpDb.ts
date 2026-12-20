import { TRPCError } from "@trpc/server";
import { MongoServerError, ObjectId, type Filter } from "mongodb";
import {
  collection,
  getMongoClient,
  requireMongoDb,
  type ApprovalHistoryDocument,
  type AttendanceDocument,
  type ClientDocument,
  type ConsultantDocument,
  type ProjectDocument,
  type TimeEntryDocument,
  type UserPresenceDocument,
  type MongoUser,
} from "./mongo";
import {
  assertNotSelfApproval,
  assertRecordScope,
  assertOrganizationScope,
  assertTimeEntryApprovalScope,
  hasPermission,
} from "./authorization";
import type { User } from "./types";
import { redactFinancialValues } from "./financialAccess";
import { listUsers, createNotification } from "./db";
import {
  idToString as id,
  orgScopeFilter as orgFilter,
  parseRecordId as recordId,
} from "./dbHelpers";
import {
  sumAttendanceMinutesInRange,
  summarizeAttendanceBillableHours,
  summarizeAttendanceBillableHoursByUser,
} from "./calculations";

export type {
  BillingClassification,
  CurrencyCode,
  EmploymentStatus,
  TimeEntryStatus,
} from "./mongo";
import type {
  BillingClassification,
  CurrencyCode,
  EmploymentStatus,
  TimeEntryStatus,
} from "./mongo";

const transitions: Record<TimeEntryStatus, TimeEntryStatus[]> = {
  Draft: ["Submitted"],
  Submitted: ["Approved", "Rejected"],
  Approved: [],
  Rejected: ["Draft"],
};

function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
  );
}

function trim(value: string) {
  return value.trim();
}

function date(value: Date | null | undefined) {
  return value?.toISOString() ?? null;
}

export function serializeConsultantResponse(
  row: ConsultantDocument,
  actor: User
) {
  return redactFinancialValues(
    {
      id: id(row._id),
      employeeCode: row.employeeCode,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      name: `${row.firstName} ${row.lastName}`,
      initials:
        `${row.firstName[0] ?? "?"}${row.lastName[0] ?? "?"}`.toUpperCase(),
      role: row.role,
      department: row.department,
      employmentStatus: row.employmentStatus,
      weeklyCapacityHours: Number(row.weeklyCapacityHours),
      billingRate: Number(row.billingRate),
      currency: row.currency,
      startDate: row.startDate,
      createdAt: date(row.createdAt) ?? "",
      updatedAt: date(row.updatedAt) ?? "",
      color: "#0F9D91",
    },
    actor,
    ["billingRate"] as const
  );
}

function toClient(row: ClientDocument) {
  return {
    id: id(row._id),
    clientCode: row.clientCode,
    name: row.name,
    status: row.status,
    defaultCurrency: row.defaultCurrency,
    createdAt: date(row.createdAt) ?? "",
    updatedAt: date(row.updatedAt) ?? "",
  };
}

function toProject(row: ProjectDocument) {
  return {
    id: id(row._id),
    clientId: id(row.clientId),
    name: row.name,
    status: row.status,
    billingCurrency: row.billingCurrency,
    budgetCapHours: row.budgetCapHours ?? null,
    budgetCapAmount: row.budgetCapAmount ?? null,
    startDate: row.startDate,
    endDate: row.endDate,
    createdAt: date(row.createdAt) ?? "",
    updatedAt: date(row.updatedAt) ?? "",
  };
}

function assertEntryScope(actor: User, row: TimeEntryDocument) {
  assertRecordScope(actor, id(row.consultantId));
  assertOrganizationScope(
    actor,
    row.organizationId ? id(row.organizationId) : null
  );
}

function consultantScope(actor: User): Filter<ConsultantDocument> {
  if (actor.role !== "consultant") return {};
  if (!actor.consultantId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Your account is not assigned to a consultant record.",
    });
  }
  return { _id: recordId(actor.consultantId) };
}

function assertReferenceScope(actor: User) {
  if (actor.role === "consultant") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Your account is not assigned to a project scope.",
    });
  }
}

function toTimeEntry(row: TimeEntryDocument, actor: User) {
  return redactFinancialValues(
    {
      id: id(row._id),
      consultantId: id(row.consultantId),
      clientId: id(row.clientId),
      projectId: id(row.projectId),
      workDate: row.workDate,
      description: row.description,
      hours: Number(row.hours),
      billingClassification: row.billingClassification,
      status: row.status,
      billingRateSnapshot:
        row.billingRateSnapshot == null
          ? null
          : Number(row.billingRateSnapshot),
      currency: row.currency,
      createdByCurrentUser: row.createdBy.toHexString() === actor.id,
      createdAt: date(row.createdAt) ?? "",
      updatedAt: date(row.updatedAt) ?? "",
      submittedAt: date(row.submittedAt),
      reviewedAt: date(row.reviewedAt),
      reviewedBy: row.reviewedBy ? id(row.reviewedBy) : null,
      rejectionReason: row.rejectionReason,
    },
    actor,
    ["billingRateSnapshot"] as const
  );
}

export interface ConsultantInput {
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  department: string;
  employmentStatus: EmploymentStatus;
  weeklyCapacityHours: number;
  billingRate: number;
  currency: CurrencyCode;
  startDate: string;
}

export interface ClientInput {
  clientCode: string;
  name: string;
  status: "Active" | "Inactive";
  defaultCurrency: CurrencyCode;
}

export interface ProjectInput {
  clientId: string;
  name: string;
  status: "Active" | "On hold" | "Closed";
  billingCurrency: CurrencyCode;
  budgetCapHours?: number | null;
  budgetCapAmount?: number | null;
  startDate?: string | null;
  endDate?: string | null;
}

export interface TimeEntryInput {
  consultantId: string;
  clientId: string;
  projectId: string;
  workDate: string;
  description: string;
  hours: number;
  billingClassification: BillingClassification;
  billingRate?: number | null;
  currency?: CurrencyCode | null;
}

function validateConsultant(input: ConsultantInput) {
  if (
    !trim(input.employeeCode) ||
    !trim(input.firstName) ||
    !trim(input.lastName) ||
    !trim(input.email) ||
    !trim(input.role) ||
    !trim(input.department)
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Consultant identity and organizational fields are required.",
    });
  }
  if (
    !Number.isFinite(input.weeklyCapacityHours) ||
    input.weeklyCapacityHours <= 0
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Weekly capacity must be greater than zero.",
    });
  }
  if (!Number.isFinite(input.billingRate) || input.billingRate < 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Billing rate must be non-negative.",
    });
  }
  if (!validDate(input.startDate)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Start date must be valid.",
    });
  }
}

function validateEntry(input: TimeEntryInput) {
  if (!validDate(input.workDate)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Work date must be valid.",
    });
  }
  if (!trim(input.description)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Description is required.",
    });
  }
  if (!Number.isFinite(input.hours) || input.hours <= 0 || input.hours > 24) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Hours must be greater than zero and no more than 24 per entry.",
    });
  }
  if (
    input.billingRate != null &&
    (!Number.isFinite(input.billingRate) || input.billingRate < 0)
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Billing rate must be non-negative.",
    });
  }
}

function mongoError(error: unknown, fallback: string): never {
  if (error instanceof TRPCError) throw error;
  const message = String(error);
  if (message.includes("E11000")) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "The record conflicts with an existing unique business record.",
    });
  }
  throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: fallback });
}

function consultantWriteError(error: unknown, fallback: string): never {
  if (error instanceof MongoServerError && error.code === 11000) {
    if (error.keyPattern?.employeeCode) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This employee code is already in use in this organization.",
      });
    }
    if (error.keyPattern?.email) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This work email is already in use in this organization.",
      });
    }
  }
  return mongoError(error, fallback);
}

export async function listConsultants(actor: User) {
  const db = await requireMongoDb();
  const rows = await collection<ConsultantDocument>(db, "consultants")
    .find({ ...consultantScope(actor), ...orgFilter(actor) })
    .sort({ lastName: 1, firstName: 1 })
    .toArray();
  return rows.map(row => serializeConsultantResponse(row, actor));
}

export async function getConsultant(value: string, actor: User) {
  const db = await requireMongoDb();
  const row = await collection<ConsultantDocument>(db, "consultants").findOne({
    _id: recordId(value),
  });
  if (!row)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Consultant not found.",
    });
  assertRecordScope(actor, value);
  assertOrganizationScope(
    actor,
    row.organizationId ? id(row.organizationId) : null
  );
  return serializeConsultantResponse(row, actor);
}

export async function createConsultant(input: ConsultantInput, actor?: User) {
  validateConsultant(input);
  const db = await requireMongoDb();
  const now = new Date();
  const orgId = actor?.organizationId ? recordId(actor.organizationId) : null;
  try {
    const record: ConsultantDocument = {
      _id: new ObjectId(),
      organizationId: orgId,
      ...input,
      employeeCode: trim(input.employeeCode),
      firstName: trim(input.firstName),
      lastName: trim(input.lastName),
      email: trim(input.email),
      role: trim(input.role),
      department: trim(input.department),
      createdAt: now,
      updatedAt: now,
    };
    await collection<ConsultantDocument>(db, "consultants").insertOne(record);
    return serializeConsultantResponse(
      record,
      actor ?? ({ role: "admin", consultantId: null } as User)
    );
  } catch (error) {
    return consultantWriteError(error, "Consultant could not be created.");
  }
}

export async function updateConsultant(
  value: string,
  input: ConsultantInput,
  actor?: User
) {
  validateConsultant(input);
  const db = await requireMongoDb();
  const key = recordId(value);
  const current = await collection<ConsultantDocument>(
    db,
    "consultants"
  ).findOne({ _id: key });
  if (!current)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Consultant not found.",
    });
  if (actor)
    assertOrganizationScope(
      actor,
      current.organizationId ? id(current.organizationId) : null
    );
  const { billingRate, currency, ...profile } = input;
  try {
    const result = await collection<ConsultantDocument>(
      db,
      "consultants"
    ).updateOne(
      { _id: key },
      {
        $set: {
          ...profile,
          employeeCode: trim(input.employeeCode),
          firstName: trim(input.firstName),
          lastName: trim(input.lastName),
          email: trim(input.email),
          role: trim(input.role),
          department: trim(input.department),
          ...(!actor || hasPermission(actor.role, "metrics.financial")
            ? { billingRate, currency }
            : {}),
          updatedAt: new Date(),
        },
      }
    );
    if (!result.matchedCount)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Consultant not found.",
      });
    return getConsultant(
      value,
      actor ?? ({ role: "admin", consultantId: null } as User)
    );
  } catch (error) {
    return consultantWriteError(error, "Consultant could not be updated.");
  }
}

export async function deactivateConsultant(value: string, actor?: User) {
  const db = await requireMongoDb();
  const key = recordId(value);
  const current = await collection<ConsultantDocument>(
    db,
    "consultants"
  ).findOne({ _id: key });
  if (!current)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Consultant not found.",
    });
  if (actor)
    assertOrganizationScope(
      actor,
      current.organizationId ? id(current.organizationId) : null
    );
  const result = await collection<ConsultantDocument>(
    db,
    "consultants"
  ).updateOne(
    { _id: key },
    { $set: { employmentStatus: "Inactive", updatedAt: new Date() } }
  );
  if (!result.matchedCount)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Consultant not found.",
    });
  return getConsultant(
    value,
    actor ?? ({ role: "admin", consultantId: null } as User)
  );
}

export async function listClients(actor: User) {
  assertReferenceScope(actor);
  const db = await requireMongoDb();
  const rows = await collection<ClientDocument>(db, "clients")
    .find({ ...orgFilter(actor) })
    .sort({ name: 1 })
    .toArray();
  return rows.map(toClient);
}

export async function getClient(value: string, actor: User) {
  assertReferenceScope(actor);
  const db = await requireMongoDb();
  const row = await collection<ClientDocument>(db, "clients").findOne({
    _id: recordId(value),
  });
  if (!row)
    throw new TRPCError({ code: "NOT_FOUND", message: "Client not found." });
  assertOrganizationScope(
    actor,
    row.organizationId ? id(row.organizationId) : null
  );
  return toClient(row);
}

export async function createClient(input: ClientInput, actor?: User) {
  if (!trim(input.clientCode) || !trim(input.name)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Client code and name are required.",
    });
  }
  const db = await requireMongoDb();
  const now = new Date();
  const orgId = actor?.organizationId ? recordId(actor.organizationId) : null;
  try {
    const result = await collection<ClientDocument>(db, "clients").insertOne({
      _id: new ObjectId(),
      organizationId: orgId,
      ...input,
      clientCode: trim(input.clientCode),
      name: trim(input.name),
      createdAt: now,
      updatedAt: now,
    });
    return getClient(
      id(result.insertedId),
      actor ?? ({ role: "admin", consultantId: null } as User)
    );
  } catch (error) {
    return mongoError(error, "Client could not be created.");
  }
}

export async function updateClient(
  value: string,
  input: ClientInput,
  actor?: User
) {
  if (!trim(input.clientCode) || !trim(input.name)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Client code and name are required.",
    });
  }
  const db = await requireMongoDb();
  const key = recordId(value);
  const current = await collection<ClientDocument>(db, "clients").findOne({
    _id: key,
  });
  if (!current)
    throw new TRPCError({ code: "NOT_FOUND", message: "Client not found." });
  if (actor)
    assertOrganizationScope(
      actor,
      current.organizationId ? id(current.organizationId) : null
    );
  try {
    const result = await collection<ClientDocument>(db, "clients").updateOne(
      { _id: key },
      {
        $set: {
          ...input,
          clientCode: trim(input.clientCode),
          name: trim(input.name),
          updatedAt: new Date(),
        },
      }
    );
    if (!result.matchedCount)
      throw new TRPCError({ code: "NOT_FOUND", message: "Client not found." });
    return getClient(
      value,
      actor ?? ({ role: "admin", consultantId: null } as User)
    );
  } catch (error) {
    return mongoError(error, "Client could not be updated.");
  }
}

export async function listProjects(actor: User) {
  assertReferenceScope(actor);
  const db = await requireMongoDb();
  const rows = await collection<ProjectDocument>(db, "projects")
    .find({ ...orgFilter(actor) })
    .sort({ name: 1 })
    .toArray();
  return rows.map(toProject);
}

export async function getProject(value: string, actor: User) {
  assertReferenceScope(actor);
  const db = await requireMongoDb();
  const row = await collection<ProjectDocument>(db, "projects").findOne({
    _id: recordId(value),
  });
  if (!row)
    throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
  assertOrganizationScope(
    actor,
    row.organizationId ? id(row.organizationId) : null
  );
  return toProject(row);
}

function validateProject(input: ProjectInput) {
  if (!trim(input.name))
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project name is required.",
    });
  if (input.startDate && !validDate(input.startDate)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project start date must be valid.",
    });
  }
  if (input.endDate && !validDate(input.endDate)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project end date must be valid.",
    });
  }
  if (input.startDate && input.endDate && input.endDate < input.startDate) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project end date must not be before start date.",
    });
  }
}

async function assertProjectClient(
  db: Awaited<ReturnType<typeof requireMongoDb>>,
  input: ProjectInput,
  actor?: User
) {
  const client = await collection<ClientDocument>(db, "clients").findOne({
    _id: recordId(input.clientId),
    ...(actor ? orgFilter(actor) : {}),
  });
  if (!client)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project client does not exist in your organization.",
    });
  return client;
}

export async function createProject(input: ProjectInput, actor?: User) {
  validateProject(input);
  const db = await requireMongoDb();
  const client = await assertProjectClient(db, input, actor);
  const now = new Date();
  const orgId = actor?.organizationId
    ? recordId(actor.organizationId)
    : (client.organizationId ?? null);
  try {
    const result = await collection<ProjectDocument>(db, "projects").insertOne({
      _id: new ObjectId(),
      organizationId: orgId,
      ...input,
      clientId: recordId(input.clientId),
      name: trim(input.name),
      budgetCapHours: input.budgetCapHours ?? null,
      budgetCapAmount: input.budgetCapAmount ?? null,
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      createdAt: now,
      updatedAt: now,
    });
    return getProject(
      id(result.insertedId),
      actor ?? ({ role: "admin", consultantId: null } as User)
    );
  } catch (error) {
    return mongoError(error, "Project could not be created.");
  }
}

export async function updateProject(
  value: string,
  input: ProjectInput,
  actor?: User
) {
  validateProject(input);
  const db = await requireMongoDb();
  await assertProjectClient(db, input, actor);
  const key = recordId(value);
  const current = await collection<ProjectDocument>(db, "projects").findOne({
    _id: key,
  });
  if (!current)
    throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
  if (actor)
    assertOrganizationScope(
      actor,
      current.organizationId ? id(current.organizationId) : null
    );
  try {
    const result = await collection<ProjectDocument>(db, "projects").updateOne(
      { _id: key },
      {
        $set: {
          ...input,
          clientId: recordId(input.clientId),
          name: trim(input.name),
          budgetCapHours: input.budgetCapHours ?? null,
          budgetCapAmount: input.budgetCapAmount ?? null,
          startDate: input.startDate ?? null,
          endDate: input.endDate ?? null,
          updatedAt: new Date(),
        },
      }
    );
    if (!result.matchedCount)
      throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
    return getProject(
      value,
      actor ?? ({ role: "admin", consultantId: null } as User)
    );
  } catch (error) {
    return mongoError(error, "Project could not be updated.");
  }
}

async function resolveContext(
  db: Awaited<ReturnType<typeof requireMongoDb>>,
  input: TimeEntryInput,
  actor: User
) {
  const consultantId = recordId(input.consultantId);
  const clientId = recordId(input.clientId);
  const projectId = recordId(input.projectId);
  const scope = orgFilter(actor);
  const [consultant, client, project] = await Promise.all([
    collection<ConsultantDocument>(db, "consultants").findOne({
      _id: consultantId,
      ...scope,
    }),
    collection<ClientDocument>(db, "clients").findOne({
      _id: clientId,
      ...scope,
    }),
    collection<ProjectDocument>(db, "projects").findOne({
      _id: projectId,
      ...scope,
    }),
  ]);
  if (!consultant || !client || !project) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Consultant, client, and project relationships must exist within your organization.",
    });
  }
  const orgIds = new Set(
    [consultant, client, project].map(
      doc => doc.organizationId?.toHexString() ?? null
    )
  );
  if (orgIds.size > 1) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Cross-organization references are not permitted.",
    });
  }
  if (!project.clientId.equals(clientId)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project must belong to the selected client.",
    });
  }
  return { consultantId, clientId, projectId, consultant, client, project };
}

function duplicateFilter(
  input: TimeEntryInput,
  exclude?: ObjectId
): Filter<TimeEntryDocument> {
  return {
    ...(exclude ? { _id: { $ne: exclude } } : {}),
    consultantId: recordId(input.consultantId),
    clientId: recordId(input.clientId),
    projectId: recordId(input.projectId),
    workDate: input.workDate,
    description: trim(input.description),
    hours: input.hours,
    billingClassification: input.billingClassification,
  };
}

export async function listTimeEntries(
  input: {
    consultantId?: string;
    clientId?: string;
    projectId?: string;
    billingClassification?: BillingClassification;
    status?: TimeEntryStatus;
    from?: string;
    to?: string;
    query?: string;
    page: number;
    pageSize: number;
  },
  actor: User
) {
  const db = await requireMongoDb();
  const filter: Filter<TimeEntryDocument> = { ...orgFilter(actor) };
  if (input.consultantId) {
    assertRecordScope(actor, input.consultantId);
    filter.consultantId = recordId(input.consultantId);
  } else if (actor.role === "consultant") {
    if (!actor.consultantId)
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Your account is not assigned to a consultant record.",
      });
    filter.consultantId = recordId(actor.consultantId);
  }
  if (input.clientId) filter.clientId = recordId(input.clientId);
  if (input.projectId) filter.projectId = recordId(input.projectId);
  if (input.billingClassification)
    filter.billingClassification = input.billingClassification;
  if (input.status) filter.status = input.status;
  if (input.from || input.to)
    filter.workDate = {
      ...(input.from ? { $gte: input.from } : {}),
      ...(input.to ? { $lte: input.to } : {}),
    };
  if (input.query?.trim())
    filter.description = { $regex: input.query.trim(), $options: "i" };

  const entries = collection<TimeEntryDocument>(db, "timeEntries");
  const [rows, total] = await Promise.all([
    entries
      .find(filter)
      .sort({ workDate: -1, _id: -1 })
      .skip((input.page - 1) * input.pageSize)
      .limit(input.pageSize)
      .toArray(),
    entries.countDocuments(filter),
  ]);
  const items = rows.map(row => toTimeEntry(row, actor));

  // Consultants may select only client/project pairs already present in their own
  // time-entry history. Directory procedures remain forbidden to this role.
  if (actor.role === "consultant" && actor.organizationId && rows.length > 0) {
    const clientIds = [
      ...new Map(rows.map(row => [id(row.clientId), row.clientId])).values(),
    ];
    const projectIds = [
      ...new Map(rows.map(row => [id(row.projectId), row.projectId])).values(),
    ];
    const [clients, projects] = await Promise.all([
      collection<ClientDocument>(db, "clients")
        .find({ ...orgFilter(actor), _id: { $in: clientIds } })
        .toArray(),
      collection<ProjectDocument>(db, "projects")
        .find({ ...orgFilter(actor), _id: { $in: projectIds } })
        .toArray(),
    ]);
    const clientById = new Map(clients.map(client => [id(client._id), client]));
    const projectById = new Map(
      projects.map(project => [id(project._id), project])
    );
    return {
      items: items.map(entry => {
        const client = clientById.get(entry.clientId);
        const project = projectById.get(entry.projectId);
        return {
          ...entry,
          clientReference: client
            ? {
                id: id(client._id),
                name: client.name,
                status: client.status,
                defaultCurrency: client.defaultCurrency,
              }
            : null,
          projectReference: project
            ? {
                id: id(project._id),
                clientId: id(project.clientId),
                name: project.name,
                status: project.status,
                billingCurrency: project.billingCurrency,
              }
            : null,
        };
      }),
      total,
      page: input.page,
      pageSize: input.pageSize,
    };
  }

  return { items, total, page: input.page, pageSize: input.pageSize };
}
export async function getTimeEntry(value: string, actor: User) {
  const db = await requireMongoDb();
  const row = await collection<TimeEntryDocument>(db, "timeEntries").findOne({
    _id: recordId(value),
  });
  if (!row)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Time entry not found.",
    });
  assertEntryScope(actor, row);
  return toTimeEntry(row, actor);
}

export async function createTimeEntry(input: TimeEntryInput, actor: User) {
  validateEntry(input);
  assertRecordScope(actor, input.consultantId);
  const db = await requireMongoDb();
  const context = await resolveContext(db, input, actor);
  const currency =
    input.billingClassification === "Billable"
      ? (input.currency ?? context.project.billingCurrency)
      : null;
  const isPrivileged =
    hasPermission(actor.role, "consultants.manage") ||
    hasPermission(actor.role, "metrics.financial");
  if (
    input.billingClassification === "Billable" &&
    context.consultant.currency !== context.project.billingCurrency
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Consultant billing currency (${context.consultant.currency}) must match project billing currency (${context.project.billingCurrency}).`,
    });
  }
  const rate =
    input.billingClassification === "Billable"
      ? isPrivileged && input.billingRate != null
        ? input.billingRate
        : context.consultant.billingRate
      : null;
  if (
    input.billingClassification === "Billable" &&
    currency !== context.project.billingCurrency
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Currency must match the project's billing currency.",
    });
  if (
    await collection<TimeEntryDocument>(db, "timeEntries").findOne(
      duplicateFilter(input)
    )
  )
    throw new TRPCError({
      code: "CONFLICT",
      message: "An identical time entry already exists.",
    });
  const now = new Date();
  try {
    const result = await collection<TimeEntryDocument>(
      db,
      "timeEntries"
    ).insertOne({
      _id: new ObjectId(),
      organizationId: actor.organizationId
        ? recordId(actor.organizationId)
        : null,
      consultantId: context.consultantId,
      clientId: context.clientId,
      projectId: context.projectId,
      workDate: input.workDate,
      description: trim(input.description),
      hours: input.hours,
      billingClassification: input.billingClassification,
      status: "Draft",
      billingRateSnapshot: rate,
      currency,
      createdBy: recordId(actor.id),
      createdAt: now,
      updatedAt: now,
      submittedAt: null,
      reviewedAt: null,
      reviewedBy: null,
      rejectionReason: null,
    });
    return getTimeEntry(id(result.insertedId), actor);
  } catch (error) {
    return mongoError(error, "Time entry could not be created.");
  }
}

export async function updateTimeEntry(
  value: string,
  input: TimeEntryInput,
  actor: User
) {
  validateEntry(input);
  assertRecordScope(actor, input.consultantId);
  const db = await requireMongoDb();
  const key = recordId(value);
  const current = await collection<TimeEntryDocument>(
    db,
    "timeEntries"
  ).findOne({ _id: key });
  if (!current)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Time entry not found.",
    });
  assertEntryScope(actor, current);
  if (current.status !== "Draft" && current.status !== "Rejected")
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Only draft or rejected time entries can be edited.",
    });
  const context = await resolveContext(db, input, actor);
  if (
    await collection<TimeEntryDocument>(db, "timeEntries").findOne(
      duplicateFilter(input, key)
    )
  )
    throw new TRPCError({
      code: "CONFLICT",
      message: "An identical time entry already exists.",
    });
  const currency =
    input.billingClassification === "Billable"
      ? (current.currency ?? input.currency ?? context.project.billingCurrency)
      : null;
  const isPrivileged =
    hasPermission(actor.role, "consultants.manage") ||
    hasPermission(actor.role, "metrics.financial");
  if (
    input.billingClassification === "Billable" &&
    context.consultant.currency !== context.project.billingCurrency
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Consultant billing currency (${context.consultant.currency}) must match project billing currency (${context.project.billingCurrency}).`,
    });
  }
  const rate =
    input.billingClassification === "Billable"
      ? (current.billingRateSnapshot ??
        (isPrivileged && input.billingRate != null
          ? input.billingRate
          : context.consultant.billingRate))
      : null;
  if (
    input.billingClassification === "Billable" &&
    currency !== context.project.billingCurrency
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Currency must match the project's billing currency.",
    });
  await collection<TimeEntryDocument>(db, "timeEntries").updateOne(
    { _id: key, status: current.status },
    {
      $set: {
        consultantId: context.consultantId,
        clientId: context.clientId,
        projectId: context.projectId,
        workDate: input.workDate,
        description: trim(input.description),
        hours: input.hours,
        billingClassification: input.billingClassification,
        billingRateSnapshot: rate,
        currency,
        updatedAt: new Date(),
      },
    }
  );
  return getTimeEntry(value, actor);
}

let isReplicaSetDeployment: boolean | null = null;
async function checkReplicaSet(mongoClient: {
  db: () => {
    admin: () => { serverStatus: () => Promise<{ repl?: unknown }> };
  };
}): Promise<boolean> {
  if (isReplicaSetDeployment !== null) return isReplicaSetDeployment;
  try {
    const admin = mongoClient.db().admin();
    const status = await admin.serverStatus();
    isReplicaSetDeployment = Boolean(status.repl);
  } catch {
    isReplicaSetDeployment = false;
  }
  return isReplicaSetDeployment;
}

async function notifyTimesheetTransition(
  db: any,
  entry: TimeEntryDocument,
  nextStatus: TimeEntryStatus,
  actor: User,
  rejectionReason?: string
) {
  try {
    if (!entry.organizationId) return;

    let projectLabel = "Assigned Project";
    if (entry.projectId) {
      const proj = await collection<ProjectDocument>(db, "projects").findOne({
        _id: entry.projectId,
      });
      if (proj?.name) projectLabel = proj.name;
    }

    if (nextStatus === "Submitted") {
      const approversAndAdmins = await collection<MongoUser>(db, "users")
        .find({
          organizationId: entry.organizationId,
          role: { $in: ["admin", "finance"] },
          status: "active",
        })
        .toArray();

      const actorName = actor.name?.trim() || "A consultant";
      for (const recipient of approversAndAdmins) {
        if (recipient._id.toHexString() === actor.id) continue;
        await createNotification({
          recipientUserId: recipient._id,
          organizationId: entry.organizationId,
          type: "TIMESHEET_SUBMITTED",
          title: "Timesheet Submitted for Review",
          message: `${actorName} submitted ${entry.hours}h for ${projectLabel} on ${entry.workDate}.`,
          relatedRequestId: entry._id,
        });
      }
    } else if (nextStatus === "Approved") {
      if (entry.createdBy.toHexString() !== actor.id) {
        const actorName = actor.name?.trim() || "Manager";
        await createNotification({
          recipientUserId: entry.createdBy,
          organizationId: entry.organizationId,
          type: "TIMESHEET_APPROVED",
          title: "Timesheet Approved",
          message: `Your timesheet of ${entry.hours}h for ${projectLabel} on ${entry.workDate} was approved by ${actorName}.`,
          relatedRequestId: entry._id,
        });
      }
    } else if (nextStatus === "Rejected") {
      const actorName = actor.name?.trim() || "Manager";
      const reasonText = rejectionReason?.trim()
        ? ` Reason: ${rejectionReason.trim()}`
        : "";
      await createNotification({
        recipientUserId: entry.createdBy,
        organizationId: entry.organizationId,
        type: "TIMESHEET_REJECTED",
        title: "Timesheet Needs Revision",
        message: `Your timesheet of ${entry.hours}h for ${projectLabel} on ${entry.workDate} was rejected by ${actorName}.${reasonText}`,
        relatedRequestId: entry._id,
      });
    } else if (nextStatus === "Draft") {
      if (entry.createdBy.toHexString() !== actor.id) {
        const actorName = actor.name?.trim() || "Manager";
        await createNotification({
          recipientUserId: entry.createdBy,
          organizationId: entry.organizationId,
          type: "SYSTEM",
          title: "Timesheet Returned to Draft",
          message: `Your timesheet of ${entry.hours}h for ${projectLabel} on ${entry.workDate} was returned to draft by ${actorName}.`,
          relatedRequestId: entry._id,
        });
      }
    }
  } catch (err) {
    console.error(
      "[Notification] Failed to dispatch timesheet notification:",
      err
    );
  }
}

async function executeTimeEntryTransition(
  db: Awaited<ReturnType<typeof requireMongoDb>>,
  key: ObjectId,
  actor: User,
  actorId: ObjectId,
  nextStatus: TimeEntryStatus,
  rejectionReason?: string,
  session?: Parameters<typeof collection>[0] extends never
    ? never
    : import("mongodb").ClientSession
) {
  const entries = collection<TimeEntryDocument>(db, "timeEntries");
  const current = await entries.findOne(
    { _id: key },
    session ? { session } : undefined
  );
  if (!current)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Time entry not found.",
    });

  assertEntryScope(actor, current);
  if (
    nextStatus === "Approved" ||
    nextStatus === "Rejected" ||
    nextStatus === "Draft"
  ) {
    assertTimeEntryApprovalScope(actor, current.billingClassification);
  }
  if (nextStatus === "Approved" || nextStatus === "Rejected") {
    if (actor.id === current.createdBy.toHexString()) {
      assertNotSelfApproval(actor, current.createdBy.toHexString());
    }
    if (
      actor.consultantId &&
      current.consultantId &&
      actor.consultantId === current.consultantId.toHexString()
    ) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You cannot approve or reject your own time entry.",
      });
    }
  }
  if (
    nextStatus === "Approved" &&
    current.billingClassification === "Billable"
  ) {
    const entryWithCurrency = current as TimeEntryDocument & {
      currencyQuarantined?: boolean;
      currencyConversion?: {
        sourceCurrency: string;
        targetCurrency: string;
        exchangeRate: number;
      };
    };
    if (entryWithCurrency.currencyQuarantined) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Cannot approve entry: it is quarantined pending audited Finance currency repair.",
      });
    }
    const [consultant, project] = await Promise.all([
      collection<ConsultantDocument>(db, "consultants").findOne(
        { _id: current.consultantId },
        session ? { session } : undefined
      ),
      collection<ProjectDocument>(db, "projects").findOne(
        { _id: current.projectId },
        session ? { session } : undefined
      ),
    ]);
    const hasVerifiedConversion = Boolean(
      project &&
        entryWithCurrency.currencyConversion &&
        entryWithCurrency.currencyConversion.targetCurrency ===
          project.billingCurrency &&
        entryWithCurrency.currency === project.billingCurrency &&
        entryWithCurrency.currencyConversion.exchangeRate > 0
    );
    if (
      consultant &&
      project &&
      consultant.currency !== project.billingCurrency &&
      !hasVerifiedConversion
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Cannot approve entry: consultant currency (${consultant.currency}) does not match project currency (${project.billingCurrency}).`,
      });
    }
  }
  if (!transitions[current.status].includes(nextStatus)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Cannot move an entry from ${current.status} to ${nextStatus}.`,
    });
  }
  if (nextStatus === "Rejected" && !rejectionReason?.trim()) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A rejection reason is required.",
    });
  }

  const now = new Date();
  const updateResult = await entries.updateOne(
    { _id: key, status: current.status },
    {
      $set: {
        status: nextStatus,
        updatedAt: now,
        submittedAt:
          nextStatus === "Submitted"
            ? now
            : nextStatus === "Draft"
              ? null
              : current.submittedAt,
        reviewedAt:
          nextStatus === "Approved" || nextStatus === "Rejected"
            ? now
            : nextStatus === "Draft"
              ? null
              : current.reviewedAt,
        reviewedBy:
          nextStatus === "Approved" || nextStatus === "Rejected"
            ? actorId
            : nextStatus === "Draft"
              ? null
              : current.reviewedBy,
        rejectionReason:
          nextStatus === "Rejected"
            ? trim(rejectionReason ?? "")
            : nextStatus === "Draft"
              ? null
              : current.rejectionReason,
      },
    },
    session ? { session } : undefined
  );
  if (updateResult.matchedCount === 0) {
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "Concurrent modification detected. The time entry status has changed.",
    });
  }

  return { current, now };
}

export async function transitionTimeEntry(
  value: string,
  nextStatus: TimeEntryStatus,
  actor: User,
  rejectionReason?: string
) {
  const db = await requireMongoDb();
  const mongoClient = await getMongoClient();
  if (!mongoClient)
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "MongoDB is required for atomic approval history.",
    });
  const key = recordId(value);
  const actorId = recordId(actor.id);
  const useReplicaSetTransactions = await checkReplicaSet(mongoClient);

  if (
    !useReplicaSetTransactions &&
    (process.env.REQUIRE_REPLICA_SET_TRANSACTIONS === "true" ||
      (process.env.NODE_ENV === "production" &&
        process.env.ALLOW_STANDALONE_IN_PROD !== "true"))
  ) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "Production deployment requires a MongoDB replica set for multi-document transaction atomicity.",
    });
  }

  const historyCol = collection<ApprovalHistoryDocument>(
    db,
    "timeEntryApprovalHistory"
  );
  const entries = collection<TimeEntryDocument>(db, "timeEntries");

  if (useReplicaSetTransactions) {
    const session = mongoClient.startSession();
    try {
      let output: ReturnType<typeof toTimeEntry> | null = null;
      await session.withTransaction(async () => {
        const { current, now } = await executeTimeEntryTransition(
          db,
          key,
          actor,
          actorId,
          nextStatus,
          rejectionReason,
          session
        );
        await historyCol.insertOne(
          {
            _id: new ObjectId(),
            timeEntryId: key,
            previousStatus: current.status,
            newStatus: nextStatus,
            actedBy: actorId,
            rejectionReason:
              nextStatus === "Rejected" ? trim(rejectionReason ?? "") : null,
            createdAt: now,
          },
          { session }
        );
        const updated = await entries.findOne({ _id: key }, { session });
        output = updated ? toTimeEntry(updated, actor) : null;
      });
      if (!output)
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Approval transition did not return the updated record.",
        });
      const currentDoc = await entries.findOne({ _id: key });
      if (currentDoc) {
        void notifyTimesheetTransition(
          db,
          currentDoc,
          nextStatus,
          actor,
          rejectionReason
        );
      }
      return output;
    } catch (error) {
      if (error instanceof TRPCError) throw error;
      return mongoError(
        error,
        "Approval transition failed and was rolled back."
      );
    } finally {
      await session.endSession();
    }
  }

  const { current, now } = await executeTimeEntryTransition(
    db,
    key,
    actor,
    actorId,
    nextStatus,
    rejectionReason
  );
  try {
    await historyCol.insertOne({
      _id: new ObjectId(),
      timeEntryId: key,
      previousStatus: current.status,
      newStatus: nextStatus,
      actedBy: actorId,
      rejectionReason:
        nextStatus === "Rejected" ? trim(rejectionReason ?? "") : null,
      createdAt: now,
    });
  } catch (auditError) {
    await entries.updateOne(
      { _id: key, status: nextStatus },
      {
        $set: {
          status: current.status,
          updatedAt: current.updatedAt,
          submittedAt: current.submittedAt,
          reviewedAt: current.reviewedAt,
          reviewedBy: current.reviewedBy,
          rejectionReason: current.rejectionReason,
        },
      }
    );
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Audit history write failed. State transition was rolled back.",
      cause: auditError,
    });
  }

  const updated = await entries.findOne({ _id: key });
  if (!updated)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Approval transition did not return the updated record.",
    });
  void notifyTimesheetTransition(
    db,
    updated,
    nextStatus,
    actor,
    rejectionReason
  );
  return toTimeEntry(updated, actor);
}

export interface WeeklyEntryPayload {
  id?: string;
  clientId: string;
  projectId: string;
  workDate: string;
  hours: number;
  description?: string;
  billingClassification?: BillingClassification;
}

export interface SaveWeeklyInput {
  consultantId: string;
  weekStartDate: string;
  weekEndDate: string;
  entries: WeeklyEntryPayload[];
  submitAll?: boolean;
}

export async function saveWeeklyTimeEntries(
  input: SaveWeeklyInput,
  actor: User
) {
  assertRecordScope(actor, input.consultantId);
  const db = await requireMongoDb();
  const consultantKey = recordId(input.consultantId);
  const consultant = await collection<ConsultantDocument>(
    db,
    "consultants"
  ).findOne({ _id: consultantKey });
  if (!consultant)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Consultant not found.",
    });
  assertOrganizationScope(
    actor,
    consultant.organizationId ? id(consultant.organizationId) : null
  );

  const timeEntriesCol = collection<TimeEntryDocument>(db, "timeEntries");
  const now = new Date();
  const actorId = recordId(actor.id);
  const orgId =
    consultant.organizationId ??
    (actor.organizationId ? recordId(actor.organizationId) : null);

  const projectIds = Array.from(
    new Set(input.entries.map(e => e.projectId).filter(Boolean))
  );
  const projects = await collection<ProjectDocument>(db, "projects")
    .find({ _id: { $in: projectIds.map(recordId) } })
    .toArray();
  const projectMap = new Map(projects.map(p => [id(p._id), p]));

  let savedCount = 0;
  let deletedCount = 0;

  for (const entry of input.entries) {
    const hours = Math.round((Number(entry.hours) || 0) * 100) / 100;
    const workDate = trim(entry.workDate);
    if (!workDate) continue;

    if (entry.id && hours <= 0) {
      const entryKey = recordId(entry.id);
      const existing = await timeEntriesCol.findOne({ _id: entryKey });
      if (
        existing &&
        (existing.status === "Draft" || existing.status === "Rejected")
      ) {
        await timeEntriesCol.deleteOne({ _id: entryKey });
        deletedCount++;
      }
      continue;
    }

    if (hours <= 0) continue;
    if (hours > 24)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Hours cannot exceed 24 on ${workDate}.`,
      });

    const project = projectMap.get(entry.projectId);
    if (!project)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Project ${entry.projectId} not found.`,
      });

    const classification: BillingClassification =
      entry.billingClassification === "Non-billable"
        ? "Non-billable"
        : "Billable";
    const currency =
      classification === "Billable" ? project.billingCurrency : null;
    const rate = classification === "Billable" ? consultant.billingRate : null;
    const desc = trim(entry.description || "Weekly timesheet entry");

    if (entry.id) {
      const entryKey = recordId(entry.id);
      const existing = await timeEntriesCol.findOne({ _id: entryKey });
      if (existing) {
        if (existing.status === "Approved") {
          continue;
        }
        await timeEntriesCol.updateOne(
          { _id: entryKey, status: { $in: ["Draft", "Rejected"] } },
          {
            $set: {
              hours,
              description: desc,
              billingClassification: classification,
              billingRateSnapshot: existing.billingRateSnapshot ?? rate,
              currency: existing.currency ?? currency,
              updatedAt: now,
            },
          }
        );
        savedCount++;
        continue;
      }
    }

    const existingSameDay = await timeEntriesCol.findOne({
      consultantId: consultantKey,
      projectId: recordId(entry.projectId),
      workDate,
    });

    if (existingSameDay) {
      if (
        existingSameDay.status === "Draft" ||
        existingSameDay.status === "Rejected"
      ) {
        await timeEntriesCol.updateOne(
          { _id: existingSameDay._id },
          {
            $set: {
              hours,
              description: desc,
              billingClassification: classification,
              updatedAt: now,
            },
          }
        );
        savedCount++;
      }
    } else {
      await timeEntriesCol.insertOne({
        _id: new ObjectId(),
        organizationId: orgId,
        consultantId: consultantKey,
        clientId: recordId(entry.clientId),
        projectId: recordId(entry.projectId),
        workDate,
        description: desc,
        hours,
        billingClassification: classification,
        status: "Draft",
        billingRateSnapshot: rate,
        currency,
        createdBy: actorId,
        createdAt: now,
        updatedAt: now,
        submittedAt: null,
        reviewedAt: null,
        reviewedBy: null,
        rejectionReason: null,
      });
      savedCount++;
    }
  }

  let submittedCount = 0;
  if (input.submitAll) {
    if (!hasPermission(actor.role, "time.submit")) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "You do not have permission to submit timesheets.",
      });
    }

    const draftEntries = await timeEntriesCol
      .find({
        consultantId: consultantKey,
        workDate: { $gte: input.weekStartDate, $lte: input.weekEndDate },
        status: "Draft",
      })
      .toArray();

    if (draftEntries.length > 0) {
      const draftIds = draftEntries.map(e => e._id);
      await timeEntriesCol.updateMany(
        { _id: { $in: draftIds } },
        {
          $set: {
            status: "Submitted",
            submittedAt: now,
            updatedAt: now,
            rejectionReason: null,
          },
        }
      );
      submittedCount = draftEntries.length;

      const historyRows: ApprovalHistoryDocument[] = draftIds.map(tid => ({
        _id: new ObjectId(),
        timeEntryId: tid,
        previousStatus: "Draft",
        newStatus: "Submitted",
        actedBy: actorId,
        rejectionReason: null,
        createdAt: now,
      }));
      await collection<ApprovalHistoryDocument>(
        db,
        "timeEntryApprovalHistory"
      ).insertMany(historyRows);

      for (const draft of draftEntries) {
        void notifyTimesheetTransition(db, draft, "Submitted", actor);
      }
    }
  }

  const result = await listTimeEntries(
    {
      consultantId: input.consultantId,
      from: input.weekStartDate,
      to: input.weekEndDate,
      page: 1,
      pageSize: 100,
    },
    actor
  );

  return {
    savedCount,
    deletedCount,
    submittedCount,
    items: result.items,
  };
}

type TimeEntryMetricsInput = {
  from?: string;
  to?: string;
  consultantId?: string;
  clientId?: string;
  projectId?: string;
};

type MetricsGroup = "consultantId" | "projectId";
type RevenueByCurrency = Partial<Record<CurrencyCode, number>>;

function emptyTimeEntryMetrics() {
  return {
    loggedHours: 0,
    submittedHours: 0,
    billableHours: 0,
    nonBillableHours: 0,
    approvedBillableHours: 0,
    approvedNonBillableHours: 0,
    pendingApproval: 0,
    estimatedRevenueByCurrency: {} as RevenueByCurrency,
    approvedEstimatedRevenueByCurrency: {} as RevenueByCurrency,
  };
}

type TimeEntryMetrics = ReturnType<typeof emptyTimeEntryMetrics>;
type TimeEntryMetricRow = {
  _id: {
    scope: ObjectId | null;
    status: TimeEntryStatus;
    classification: BillingClassification;
    currency: CurrencyCode | null;
  };
  hours: number;
  count: number;
  revenue?: number;
};

function accumulateTimeEntryMetrics(
  result: TimeEntryMetrics,
  row: TimeEntryMetricRow
) {
  const { status, classification, currency } = row._id;
  result.loggedHours += row.hours;
  if (status !== "Approved" && status !== "Submitted") return;

  if (status === "Submitted") {
    result.pendingApproval += row.count;
    result.submittedHours += row.hours;
  }
  if (classification === "Billable") {
    result.billableHours += row.hours;
    if (status === "Approved") result.approvedBillableHours += row.hours;
    if (currency && row.revenue != null) {
      result.estimatedRevenueByCurrency[currency] =
        (result.estimatedRevenueByCurrency[currency] ?? 0) + row.revenue;
      if (status === "Approved") {
        result.approvedEstimatedRevenueByCurrency[currency] =
          (result.approvedEstimatedRevenueByCurrency[currency] ?? 0) +
          row.revenue;
      }
    }
  } else {
    result.nonBillableHours += row.hours;
    if (status === "Approved") result.approvedNonBillableHours += row.hours;
  }
}

function roundTimeEntryRevenue(metrics: TimeEntryMetrics) {
  for (const amounts of [
    metrics.estimatedRevenueByCurrency,
    metrics.approvedEstimatedRevenueByCurrency,
  ]) {
    for (const currency of Object.keys(amounts) as CurrencyCode[]) {
      amounts[currency] = Math.round(amounts[currency]! * 100) / 100;
    }
  }
}

async function aggregateTimeEntryMetrics(
  input: TimeEntryMetricsInput,
  actor: User,
  groupBy?: MetricsGroup
) {
  const filter: Filter<TimeEntryDocument> =
    actor.organizationId || actor.role === "superadmin"
      ? orgFilter(actor)
      : { organizationId: null };
  if (!groupBy) filter.status = { $in: ["Submitted", "Approved"] };
  if (input.from || input.to) {
    filter.workDate = {
      ...(input.from ? { $gte: input.from } : {}),
      ...(input.to ? { $lte: input.to } : {}),
    };
  }
  if (input.consultantId) {
    assertRecordScope(actor, input.consultantId);
    filter.consultantId = recordId(input.consultantId);
  } else if (actor.role === "consultant") {
    if (!actor.consultantId) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Your account is not assigned to a consultant record.",
      });
    }
    filter.consultantId = recordId(actor.consultantId);
  }
  if (input.clientId) filter.clientId = recordId(input.clientId);
  if (input.projectId) filter.projectId = recordId(input.projectId);

  const canViewRevenue = hasPermission(actor.role, "metrics.financial");
  const hasBillableRevenue = {
    $and: [
      { $in: ["$status", ["Approved", "Submitted"]] },
      { $eq: ["$billingClassification", "Billable"] },
      { $ne: [{ $ifNull: ["$billingRateSnapshot", null] }, null] },
      { $not: [{ $in: [{ $ifNull: ["$currency", null] }, [null, ""]] }] },
    ],
  };
  const db = await requireMongoDb();
  const rows = await collection<TimeEntryDocument>(db, "timeEntries")
    .aggregate<TimeEntryMetricRow>([
      { $match: filter },
      {
        $group: {
          _id: {
            scope: groupBy ? "$" + groupBy : null,
            status: "$status",
            classification: "$billingClassification",
            currency: canViewRevenue
              ? { $cond: [hasBillableRevenue, "$currency", null] }
              : null,
          },
          hours: { $sum: "$hours" },
          count: { $sum: 1 },
          ...(canViewRevenue
            ? {
                revenue: {
                  $sum: {
                    $cond: [
                      hasBillableRevenue,
                      { $multiply: ["$hours", "$billingRateSnapshot"] },
                      0,
                    ],
                  },
                },
              }
            : {}),
        },
      },
    ])
    .toArray();

  const total = emptyTimeEntryMetrics();
  const groups = new Map<string, TimeEntryMetrics>();
  for (const row of rows) {
    accumulateTimeEntryMetrics(total, row);
    if (row._id.scope) {
      const key = id(row._id.scope);
      const metrics = groups.get(key) ?? emptyTimeEntryMetrics();
      accumulateTimeEntryMetrics(metrics, row);
      groups.set(key, metrics);
    }
  }
  roundTimeEntryRevenue(total);
  for (const metrics of groups.values()) roundTimeEntryRevenue(metrics);
  return { total, byId: Object.fromEntries(groups) };
}

export async function timeEntryMetrics(
  input: TimeEntryMetricsInput,
  actor: User
) {
  const { total } = await aggregateTimeEntryMetrics(input, actor);
  return {
    billableHours: total.billableHours,
    nonBillableHours: total.nonBillableHours,
    approvedBillableHours: total.approvedBillableHours,
    approvedNonBillableHours: total.approvedNonBillableHours,
    pendingApproval: total.pendingApproval,
    estimatedRevenueByCurrency: total.estimatedRevenueByCurrency,
    approvedEstimatedRevenueByCurrency:
      total.approvedEstimatedRevenueByCurrency,
  };
}

export function groupedTimeEntryMetrics(
  input: TimeEntryMetricsInput & { groupBy: MetricsGroup },
  actor: User
) {
  return aggregateTimeEntryMetrics(input, actor, input.groupBy);
}

export async function listApprovalHistory(value: string, actor: User) {
  const db = await requireMongoDb();
  const entry = await collection<TimeEntryDocument>(db, "timeEntries").findOne({
    _id: recordId(value),
  });
  if (!entry)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Time entry not found.",
    });
  assertEntryScope(actor, entry);
  const rows = await collection<ApprovalHistoryDocument>(
    db,
    "timeEntryApprovalHistory"
  )
    .find({ timeEntryId: recordId(value) })
    .sort({ createdAt: -1 })
    .toArray();
  const actorIds = Array.from(new Set(rows.map(row => id(row.actedBy)))).map(
    uid => recordId(uid)
  );
  const actors =
    actorIds.length > 0
      ? await collection<MongoUser>(db, "users")
          .find({ _id: { $in: actorIds } })
          .project<{
            _id: ObjectId;
            name?: string | null;
            email?: string | null;
          }>({ name: 1, email: 1 })
          .toArray()
      : [];
  const actorNameMap = new Map(
    actors.map(u => [id(u._id), u.name?.trim() || u.email?.trim() || null])
  );
  return rows.map(row => {
    const actedBy = id(row.actedBy);
    return {
      id: id(row._id),
      timeEntryId: id(row.timeEntryId),
      previousStatus: row.previousStatus,
      newStatus: row.newStatus,
      actedBy,
      actedByName: actorNameMap.get(actedBy) ?? null,
      rejectionReason: row.rejectionReason,
      createdAt: date(row.createdAt) ?? "",
    };
  });
}

function attendanceFilter(actor: User): Filter<AttendanceDocument> {
  return { ...orgFilter(actor), userId: recordId(actor.id) };
}

export async function recordUserPresence(actor: User) {
  if (!actor.organizationId)
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Organization membership is required to report presence.",
    });
  const db = await requireMongoDb();
  const organizationId = recordId(actor.organizationId);
  const userId = recordId(actor.id);
  const presence = collection<UserPresenceDocument>(db, "userPresence");
  await presence.updateOne(
    { organizationId, userId },
    {
      $set: { lastSeenAt: new Date() },
      $setOnInsert: { organizationId, userId },
    },
    { upsert: true }
  );
  const onlineCount = await presence.countDocuments({
    organizationId,
    lastSeenAt: { $gte: new Date(Date.now() - 90_000) },
  });
  return { onlineCount };
}

function serializeAttendance(row: AttendanceDocument) {
  return {
    id: id(row._id),
    workDate: row.workDate,
    signInAt: date(row.signInAt) ?? "",
    signOutAt: date(row.signOutAt),
    durationMinutes: Number(row.durationMinutes),
  };
}

function dateRangeBounds(from: string, to: string) {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

function attendanceSessionsForRange(
  sessions: AttendanceDocument[],
  from: string,
  to: string,
  now: Date
) {
  const { start, end } = dateRangeBounds(from, to);
  const summary = summarizeAttendanceBillableHours(sessions, now);
  return {
    ...summary,
    isSignedIn:
      start <= now &&
      now < end &&
      sessions.some(session => session.signOutAt === null),
    recentSessions: sessions.slice(-10).reverse().map(serializeAttendance),
  };
}

export async function getAttendanceStatus(actor: User) {
  const db = await requireMongoDb();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const todayStart = new Date(`${today}T00:00:00.000Z`);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);
  const attendance = collection<AttendanceDocument>(db, "attendance");
  const filter = attendanceFilter(actor);
  const openSession = await attendance.findOne({ ...filter, signOutAt: null });
  const todaySessions = await attendance
    .find({
      ...filter,
      signInAt: { $lt: tomorrowStart },
      $or: [{ signOutAt: null }, { signOutAt: { $gt: todayStart } }],
    })
    .sort({ signInAt: 1 })
    .toArray();

  return {
    isSignedIn: Boolean(openSession),
    openSession: openSession ? serializeAttendance(openSession) : null,
    openSessionMinutes: openSession
      ? Math.max(
          0,
          Math.floor((now.getTime() - openSession.signInAt.getTime()) / 60000)
        )
      : 0,
    todayMinutes: sumAttendanceMinutesInRange(
      todaySessions,
      todayStart,
      tomorrowStart,
      now
    ),
    todaySessions: todaySessions.map(serializeAttendance),
  };
}

export async function getAttendanceBillableSummary(
  input: { from: string; to: string },
  actor: User
) {
  const db = await requireMongoDb();
  const sessions = await collection<AttendanceDocument>(db, "attendance")
    .find({
      ...attendanceFilter(actor),
      workDate: { $gte: input.from, $lte: input.to },
    })
    .sort({ signInAt: 1 })
    .toArray();
  return attendanceSessionsForRange(sessions, input.from, input.to, new Date());
}

export async function getOrganizationAttendanceBillableSummary(
  input: { from: string; to: string },
  actor: User
) {
  if (!actor.organizationId && actor.role !== "superadmin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Organization membership is required to view consultant attendance.",
    });
  }
  const users = (await listUsers(actor.organizationId ?? undefined))
    .filter(
      account =>
        account.role === "consultant" &&
        account.consultantId &&
        account.status !== "disabled"
    )
    .map(account => ({
      userId: account.id,
      consultantId: account.consultantId!,
    }));
  if (users.length === 0) return [];

  const userIds = users.map(account => recordId(account.userId));
  const sessions = await collection<AttendanceDocument>(
    await requireMongoDb(),
    "attendance"
  )
    .find({
      ...orgFilter(actor),
      userId: { $in: userIds },
      workDate: { $gte: input.from, $lte: input.to },
    })
    .sort({ signInAt: 1 })
    .toArray();
  const now = new Date();
  return summarizeAttendanceBillableHoursByUser(
    users,
    sessions.map(session => ({ ...session, userId: id(session.userId) })),
    now
  );
}

export async function listOrganizationAttendance(actor: User) {
  const db = await requireMongoDb();
  const nowDate = new Date();
  const today = nowDate.toISOString().slice(0, 10);
  const todayStart = new Date(`${today}T00:00:00.000Z`);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1);
  const users = await listUsers(actor.organizationId ?? undefined);
  const userIds = users.map(account => recordId(account.id));
  const now = nowDate.getTime();
  const presenceCutoff = new Date(now - 90_000);

  const [rows, presenceRows, billableTotals] = await Promise.all([
    userIds.length > 0
      ? collection<AttendanceDocument>(db, "attendance")
          .find({
            userId: { $in: userIds },
            signInAt: { $lt: tomorrowStart },
            $or: [{ signOutAt: null }, { signOutAt: { $gt: todayStart } }],
          })
          .sort({ signInAt: -1 })
          .toArray()
      : Promise.resolve([] as AttendanceDocument[]),
    userIds.length > 0
      ? collection<UserPresenceDocument>(db, "userPresence")
          .find({
            userId: { $in: userIds },
            lastSeenAt: { $gte: presenceCutoff },
          })
          .toArray()
      : Promise.resolve([] as UserPresenceDocument[]),
    collection<TimeEntryDocument>(db, "timeEntries")
      .aggregate<{
        _id: ObjectId;
        billableHours: number;
        approvedBillableHours: number;
      }>([
        {
          $match: {
            ...orgFilter(actor),
            workDate: { $gte: `${today.slice(0, 7)}-01`, $lte: today },
            billingClassification: "Billable",
            status: { $in: ["Submitted", "Approved"] },
          },
        },
        {
          $group: {
            _id: "$consultantId",
            billableHours: { $sum: "$hours" },
            approvedBillableHours: {
              $sum: { $cond: [{ $eq: ["$status", "Approved"] }, "$hours", 0] },
            },
          },
        },
      ])
      .toArray(),
  ]);

  const billableByConsultant = new Map(
    billableTotals.map(row => [id(row._id), row])
  );
  const presenceByUser = new Map(
    presenceRows.map(row => [id(row.userId), row.lastSeenAt])
  );
  const byUser = new Map<string, AttendanceDocument[]>();
  for (const row of rows) {
    const userRows = byUser.get(id(row.userId)) ?? [];
    userRows.push(row);
    byUser.set(id(row.userId), userRows);
  }

  return users
    .map(account => {
      const sessions = byUser.get(account.id) ?? [];
      const openSession = sessions.find(session => session.signOutAt === null);
      const lastSeen = presenceByUser.get(account.id) ?? null;
      const isOnline = Boolean(lastSeen);
      const todayMinutes = sumAttendanceMinutesInRange(
        sessions,
        todayStart,
        tomorrowStart,
        nowDate
      );
      return {
        userId: account.id,
        name: account.name,
        email: account.email,
        role: account.role,
        status: account.status ?? "active",
        consultantId: account.consultantId,
        isSignedIn: Boolean(openSession),
        isOnline,
        lastSeenAt: lastSeen ? lastSeen.toISOString() : null,
        signInAt: openSession ? date(openSession.signInAt) : null,
        todayMinutes,
        billableHours: account.consultantId
          ? (billableByConsultant.get(account.consultantId)?.billableHours ?? 0)
          : 0,
        approvedBillableHours: account.consultantId
          ? (billableByConsultant.get(account.consultantId)
              ?.approvedBillableHours ?? 0)
          : 0,
      };
    })
    .sort(
      (a, b) =>
        Number(b.isSignedIn) - Number(a.isSignedIn) ||
        Number(b.isOnline) - Number(a.isOnline) ||
        (a.name ?? "").localeCompare(b.name ?? "")
    );
}

export async function signInAttendance(actor: User) {
  const db = await requireMongoDb();
  const now = new Date();
  const attendance = collection<AttendanceDocument>(db, "attendance");
  const filter = attendanceFilter(actor);
  const openSession = await attendance.findOne({ ...filter, signOutAt: null });
  if (openSession) return getAttendanceStatus(actor);

  const organizationId = actor.organizationId
    ? recordId(actor.organizationId)
    : null;
  const consultantId = actor.consultantId ? recordId(actor.consultantId) : null;
  const result = await attendance.insertOne({
    _id: new ObjectId(),
    organizationId,
    userId: recordId(actor.id),
    consultantId,
    workDate: now.toISOString().slice(0, 10),
    signInAt: now,
    signOutAt: null,
    durationMinutes: 0,
    createdAt: now,
    updatedAt: now,
  });
  return getAttendanceStatus(actor);
}

export async function signOutAttendance(actor: User) {
  const db = await requireMongoDb();
  const now = new Date();
  const attendance = collection<AttendanceDocument>(db, "attendance");
  const openSession = await attendance.findOne({
    ...attendanceFilter(actor),
    signOutAt: null,
  });
  if (!openSession) return getAttendanceStatus(actor);

  const durationMinutes = Math.max(
    0,
    Math.floor((now.getTime() - openSession.signInAt.getTime()) / 60000)
  );
  await attendance.updateOne(
    { _id: openSession._id, ...attendanceFilter(actor), signOutAt: null },
    { $set: { signOutAt: now, durationMinutes, updatedAt: now } }
  );
  return getAttendanceStatus(actor);
}

export interface ProjectBudgetSummary {
  projectId: string;
  name: string;
  clientId: string;
  billingCurrency: CurrencyCode;
  budgetCapHours: number | null;
  budgetCapAmount: number | null;
  totalLoggedHours: number;
  approvedBillableHours: number;
  submittedHours: number;
  totalBillableAmount: number;
  hoursBurnPercent: number | null;
  amountBurnPercent: number | null;
  isOverHoursCap: boolean;
  isOverAmountCap: boolean;
  status: "NORMAL" | "WARNING" | "EXCEEDED";
}

export async function listProjectBudgetSummaries(
  actor: User
): Promise<ProjectBudgetSummary[]> {
  assertReferenceScope(actor);
  const db = await requireMongoDb();
  const projects = await collection<ProjectDocument>(db, "projects")
    .find({ ...orgFilter(actor) })
    .toArray();
  const timeEntriesCol = collection<TimeEntryDocument>(db, "timeEntries");

  const pipeline = [
    { $match: { ...orgFilter(actor) } },
    {
      $group: {
        _id: "$projectId",
        totalHours: { $sum: "$hours" },
        approvedBillableHours: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "Approved"] },
                  { $eq: ["$billingClassification", "Billable"] },
                ],
              },
              "$hours",
              0,
            ],
          },
        },
        submittedHours: {
          $sum: {
            $cond: [{ $eq: ["$status", "Submitted"] }, "$hours", 0],
          },
        },
        totalBillableAmount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$billingClassification", "Billable"] },
                  { $in: ["$status", ["Submitted", "Approved"]] },
                ],
              },
              {
                $multiply: ["$hours", { $ifNull: ["$billingRateSnapshot", 0] }],
              },
              0,
            ],
          },
        },
      },
    },
  ];

  const usageByProject = new Map<
    string,
    {
      totalHours: number;
      approvedBillableHours: number;
      submittedHours: number;
      totalBillableAmount: number;
    }
  >();
  const aggResult = await timeEntriesCol.aggregate(pipeline).toArray();
  for (const item of aggResult) {
    if (item._id) {
      usageByProject.set(id(item._id), {
        totalHours: Math.round(Number(item.totalHours) * 100) / 100,
        approvedBillableHours:
          Math.round(Number(item.approvedBillableHours) * 100) / 100,
        submittedHours: Math.round(Number(item.submittedHours) * 100) / 100,
        totalBillableAmount:
          Math.round(Number(item.totalBillableAmount) * 100) / 100,
      });
    }
  }

  return projects.map(p => {
    const pId = id(p._id);
    const usage = usageByProject.get(pId) || {
      totalHours: 0,
      approvedBillableHours: 0,
      submittedHours: 0,
      totalBillableAmount: 0,
    };
    const capHours = p.budgetCapHours ?? null;
    const capAmount = p.budgetCapAmount ?? null;

    const hoursBurnPercent = capHours
      ? Math.round((usage.approvedBillableHours / capHours) * 100)
      : null;
    const amountBurnPercent = capAmount
      ? Math.round((usage.totalBillableAmount / capAmount) * 100)
      : null;

    const isOverHoursCap =
      capHours != null && usage.approvedBillableHours > capHours;
    const isOverAmountCap =
      capAmount != null && usage.totalBillableAmount > capAmount;

    let status: "NORMAL" | "WARNING" | "EXCEEDED" = "NORMAL";
    if (isOverHoursCap || isOverAmountCap) {
      status = "EXCEEDED";
    } else if (
      (hoursBurnPercent != null && hoursBurnPercent >= 80) ||
      (amountBurnPercent != null && amountBurnPercent >= 80)
    ) {
      status = "WARNING";
    }

    return {
      projectId: pId,
      name: p.name,
      clientId: id(p.clientId),
      billingCurrency: p.billingCurrency,
      budgetCapHours: capHours,
      budgetCapAmount: capAmount,
      totalLoggedHours: usage.totalHours,
      approvedBillableHours: usage.approvedBillableHours,
      submittedHours: usage.submittedHours,
      totalBillableAmount: usage.totalBillableAmount,
      hoursBurnPercent,
      amountBurnPercent,
      isOverHoursCap,
      isOverAmountCap,
      status,
    };
  });
}

export interface OperationalAlert {
  id: string;
  category: "BUDGET" | "APPROVAL" | "RETAINER" | "CAPACITY";
  title: string;
  message: string;
  severity: "info" | "warning" | "critical";
  targetRoute?: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export async function getOperationalAlerts(
  actor: User
): Promise<OperationalAlert[]> {
  const db = await requireMongoDb();
  const alerts: OperationalAlert[] = [];
  const now = new Date();
  const nowIso = now.toISOString();

  // Project budget caps
  if (actor.role !== "consultant") {
    try {
      const budgetSummaries = await listProjectBudgetSummaries(actor);
      for (const summary of budgetSummaries) {
        if (summary.status === "EXCEEDED") {
          const detail = summary.isOverHoursCap
            ? `${summary.approvedBillableHours}h / ${summary.budgetCapHours}h cap`
            : `${summary.billingCurrency} ${summary.totalBillableAmount} / ${summary.budgetCapAmount} cap`;
          alerts.push({
            id: `budget-exceeded-${summary.projectId}`,
            category: "BUDGET",
            title: `Budget Exceeded: ${summary.name}`,
            message: `Project "${summary.name}" has exceeded its contracted limit (${detail}).`,
            severity: "critical",
            targetRoute: "/clients-projects",
            metadata: { projectId: summary.projectId },
            createdAt: nowIso,
          });
        } else if (summary.status === "WARNING") {
          const maxPct = Math.max(
            summary.hoursBurnPercent || 0,
            summary.amountBurnPercent || 0
          );
          alerts.push({
            id: `budget-warning-${summary.projectId}`,
            category: "BUDGET",
            title: `Budget Warning: ${summary.name}`,
            message: `Project "${summary.name}" has reached ${maxPct}% of its allocated budget cap.`,
            severity: "warning",
            targetRoute: "/clients-projects",
            metadata: { projectId: summary.projectId },
            createdAt: nowIso,
          });
        }
      }
    } catch {
      // Skip budget alerts if summary lookup fails so other operational alerts still surface.
    }
  }

  // Pending timesheet approval backlog (> 48 hours)
  if (hasPermission(actor.role, "billing.approve")) {
    try {
      const timeEntriesCol = collection<TimeEntryDocument>(db, "timeEntries");
      const twoDaysAgo = new Date(now.getTime() - 48 * 3600 * 1000);
      const staleEntries = await timeEntriesCol
        .find({
          ...orgFilter(actor),
          status: "Submitted",
          submittedAt: { $lte: twoDaysAgo },
        })
        .toArray();

      if (staleEntries.length > 0) {
        alerts.push({
          id: "approval-backlog",
          category: "APPROVAL",
          title: "Approval Backlog Pending (>48h)",
          message: `${staleEntries.length} submitted timesheet entries have been awaiting an authorized reviewer for more than 48 hours.`,
          severity: "warning",
          targetRoute: "/approvals",
          metadata: { count: staleEntries.length },
          createdAt: nowIso,
        });
      }
    } catch {
      // Ignore partial alert failures
    }
  }

  // Weekly consultant capacity overruns
  if (hasPermission(actor.role, "consultants.manage")) {
    try {
      const consultants = await collection<ConsultantDocument>(
        db,
        "consultants"
      )
        .find({ ...orgFilter(actor), employmentStatus: "Active" })
        .toArray();
      const oneWeekAgoStr = new Date(now.getTime() - 7 * 24 * 3600 * 1000)
        .toISOString()
        .slice(0, 10);
      const todayStr = now.toISOString().slice(0, 10);

      const recentTimeEntries = await collection<TimeEntryDocument>(
        db,
        "timeEntries"
      )
        .find({
          ...orgFilter(actor),
          workDate: { $gte: oneWeekAgoStr, $lte: todayStr },
        })
        .toArray();

      const hoursByConsultant = new Map<string, number>();
      for (const entry of recentTimeEntries) {
        const cKey = id(entry.consultantId);
        hoursByConsultant.set(
          cKey,
          (hoursByConsultant.get(cKey) || 0) + Number(entry.hours)
        );
      }

      for (const consultant of consultants) {
        const cId = id(consultant._id);
        const logged = hoursByConsultant.get(cId) || 0;
        const cap = consultant.weeklyCapacityHours || 40;
        if (logged > cap * 1.25) {
          alerts.push({
            id: `capacity-overrun-${cId}`,
            category: "CAPACITY",
            title: `Capacity Overrun: ${consultant.firstName} ${consultant.lastName}`,
            message: `${consultant.firstName} ${consultant.lastName} logged ${logged.toFixed(1)}h over the past 7 days against a ${cap}h capacity target (${Math.round((logged / cap) * 100)}%).`,
            severity: "info",
            targetRoute: "/consultants",
            metadata: { consultantId: cId },
            createdAt: nowIso,
          });
        }
      }
    } catch {
      // Ignore partial alert failures
    }
  }

  return alerts;
}

export async function listWorkOptions(actor: User) {
  const db = await requireMongoDb();
  const [clients, projects] = await Promise.all([
    collection<ClientDocument>(db, "clients")
      .find({ ...orgFilter(actor), status: "Active" })
      .sort({ name: 1 })
      .toArray(),
    collection<ProjectDocument>(db, "projects")
      .find({ ...orgFilter(actor), status: { $ne: "Closed" } })
      .sort({ name: 1 })
      .toArray(),
  ]);

  return {
    clients: clients.map(c => ({
      id: id(c._id),
      clientCode: c.clientCode,
      name: c.name,
      status: c.status,
      defaultCurrency: c.defaultCurrency,
      createdAt: date(c.createdAt) ?? "",
      updatedAt: date(c.updatedAt) ?? "",
    })),
    projects: projects.map(p => ({
      id: id(p._id),
      clientId: id(p.clientId),
      name: p.name,
      status: p.status,
      billingCurrency: p.billingCurrency,
      budgetCapHours: null,
      budgetCapAmount: null,
      startDate: p.startDate,
      endDate: p.endDate,
      createdAt: date(p.createdAt) ?? "",
      updatedAt: date(p.updatedAt) ?? "",
    })),
  };
}
