import { TRPCError } from "@trpc/server";
import type { Db, Filter } from "mongodb";
import { ObjectId } from "mongodb";
import {
  collection,
  requireMongoDb,
  type RetainerDocument,
  type RetainerType,
  type RetainerStatus,
  type BillingFrequency,
  type CurrencyCode,
} from "./mongo";
import type { User } from "./types";
import {
  assertOrganizationScope,
  assertPermission,
  orgFilter,
} from "./authorization";
import { canViewFinancialData, redactFinancialValues } from "./financialAccess";
import {
  idToString as id,
  parseRecordId,
  withOptionalTransaction,
} from "./dbHelpers";

export function recordId(value: string): ObjectId {
  return parseRecordId(value);
}

export interface Retainer {
  id: string;
  organizationId: string | null;
  clientId: string;
  projectId: string | null;
  name: string;
  type: RetainerType;
  contractedHours: number | null;
  contractedAmount: number | null;
  currency: CurrencyCode;
  billingFrequency: BillingFrequency;
  startDate: string;
  endDate: string;
  rolloverAllowed: boolean;
  alertThresholdPercent: number;
  status: RetainerStatus;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface RetainerInput {
  clientId: string;
  projectId?: string | null;
  name: string;
  type: RetainerType;
  contractedHours?: number | null;
  contractedAmount?: number | null;
  currency: CurrencyCode;
  billingFrequency: BillingFrequency;
  startDate: string;
  endDate: string;
  rolloverAllowed: boolean;
  alertThresholdPercent: number;
}

export interface RetainerUsage {
  retainerId: string;
  approvedHours: number;
  approvedAmount: number | null;
  remainingHours: number | null;
  remainingAmount: number | null;
  utilizationPercent: number | null;
  exceedsContract: boolean | null;
}

function toRetainer(doc: RetainerDocument, actor: User): Retainer {
  return redactFinancialValues(
    {
      id: id(doc._id),
      organizationId: doc.organizationId ? id(doc.organizationId) : null,
      clientId: id(doc.clientId),
      projectId: doc.projectId ? id(doc.projectId) : null,
      name: doc.name,
      type: doc.type,
      contractedHours: doc.contractedHours,
      contractedAmount: doc.contractedAmount,
      currency: doc.currency,
      billingFrequency: doc.billingFrequency,
      startDate: doc.startDate,
      endDate: doc.endDate,
      rolloverAllowed: doc.rolloverAllowed,
      alertThresholdPercent: doc.alertThresholdPercent,
      status: doc.status,
      createdBy: id(doc.createdBy),
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    },
    actor,
    ["contractedAmount"] as const
  );
}

function validateRetainerInput(
  input: RetainerInput,
  isUpdate: boolean = false
) {
  const errors: string[] = [];

  // Name validation
  if (!input.name.trim()) {
    errors.push("Contract name is required.");
  } else if (input.name.length > 200) {
    errors.push("Contract name must not exceed 200 characters.");
  }

  // Date validation
  if (!input.startDate.match(/^\d{4}-\d{2}-\d{2}$/)) {
    errors.push("Start date must be in YYYY-MM-DD format.");
  }
  if (!input.endDate.match(/^\d{4}-\d{2}-\d{2}$/)) {
    errors.push("End date must be in YYYY-MM-DD format.");
  }
  if (input.startDate && input.endDate && input.startDate > input.endDate) {
    errors.push("Start date must not be later than end date.");
  }

  // Type-specific validation
  if (input.type === "HOURS") {
    if (input.contractedHours == null || input.contractedHours <= 0) {
      errors.push(
        "Hour-based retainers must have a positive contracted hours value."
      );
    }
    if (input.contractedHours != null && input.contractedHours > 10000) {
      errors.push("Contracted hours must not exceed 10,000 hours.");
    }
  } else if (input.type === "AMOUNT") {
    if (input.contractedAmount == null || input.contractedAmount <= 0) {
      errors.push(
        "Amount-based retainers must have a positive contracted amount."
      );
    }
    if (input.contractedAmount != null && input.contractedAmount > 100000000) {
      errors.push("Contracted amount must not exceed 100,000,000.");
    }
  }

  // Alert threshold validation
  if (input.alertThresholdPercent < 0 || input.alertThresholdPercent > 100) {
    errors.push("Alert threshold must be between 0 and 100 percent.");
  }

  if (errors.length > 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: errors.join(" ") });
  }
}

async function validateClientAndProject(
  db: Db,
  input: RetainerInput,
  actor: User
) {
  // Validate client exists and belongs to organization
  const client = await db.collection("clients").findOne({
    _id: recordId(input.clientId),
    ...orgFilter(actor),
  });

  if (!client) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "The selected client does not exist or does not belong to your organization.",
    });
  }

  // Validate project if provided
  if (input.projectId) {
    const project = await db.collection("projects").findOne({
      _id: recordId(input.projectId),
      clientId: recordId(input.clientId),
      ...orgFilter(actor),
    });

    if (!project) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "The selected project does not exist, does not belong to this client, or is not in your organization.",
      });
    }
  }
}

export async function listRetainers(actor: User): Promise<Retainer[]> {
  assertPermission(actor, "clients.read"); // Retainers are client-related
  const db = await requireMongoDb();

  const retainers = await collection<RetainerDocument>(db, "retainers")
    .find({ ...orgFilter(actor) })
    .sort({ createdAt: -1 })
    .toArray();

  return retainers.map(retainer => toRetainer(retainer, actor));
}

export async function getRetainer(
  value: string,
  actor: User
): Promise<Retainer> {
  assertPermission(actor, "clients.read");
  const db = await requireMongoDb();

  const doc = await collection<RetainerDocument>(db, "retainers").findOne({
    _id: recordId(value),
    ...orgFilter(actor),
  });

  if (!doc) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Retainer agreement not found.",
    });
  }

  assertOrganizationScope(
    actor,
    doc.organizationId ? id(doc.organizationId) : null
  );
  return toRetainer(doc, actor);
}

export async function createRetainer(
  input: RetainerInput,
  actor: User
): Promise<Retainer> {
  assertPermission(actor, "clients.manage"); // Require manage permission for creation
  validateRetainerInput(input);

  const db = await requireMongoDb();
  await validateClientAndProject(db, input, actor);

  const now = new Date();
  const actorId = recordId(actor.id);
  const orgId = actor.organizationId ? recordId(actor.organizationId) : null;

  const doc: RetainerDocument = {
    _id: new ObjectId(),
    organizationId: orgId,
    clientId: recordId(input.clientId),
    projectId: input.projectId ? recordId(input.projectId) : null,
    name: input.name.trim(),
    type: input.type,
    contractedHours: input.type === "HOURS" ? input.contractedHours! : null,
    contractedAmount: input.type === "AMOUNT" ? input.contractedAmount! : null,
    currency: input.currency,
    billingFrequency: input.billingFrequency,
    startDate: input.startDate,
    endDate: input.endDate,
    rolloverAllowed: input.rolloverAllowed,
    alertThresholdPercent: input.alertThresholdPercent,
    status: "DRAFT",
    createdBy: actorId,
    createdAt: now,
    updatedAt: now,
  };

  await collection<RetainerDocument>(db, "retainers").insertOne(doc);
  return toRetainer(doc, actor);
}

export async function updateRetainer(
  value: string,
  input: RetainerInput,
  actor: User
): Promise<Retainer> {
  assertPermission(actor, "clients.manage");
  validateRetainerInput(input, true);

  const db = await requireMongoDb();
  const key = recordId(value);

  // Load existing retainer
  const existing = await collection<RetainerDocument>(db, "retainers").findOne({
    _id: key,
    ...orgFilter(actor),
  });

  if (!existing) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Retainer agreement not found.",
    });
  }

  assertOrganizationScope(
    actor,
    existing.organizationId ? id(existing.organizationId) : null
  );

  // Cannot update terminated retainers
  if (existing.status === "TERMINATED") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Cannot update a terminated retainer agreement.",
    });
  }

  await validateClientAndProject(db, input, actor);

  const now = new Date();

  await collection<RetainerDocument>(db, "retainers").updateOne(
    { _id: key },
    {
      $set: {
        clientId: recordId(input.clientId),
        projectId: input.projectId ? recordId(input.projectId) : null,
        name: input.name.trim(),
        type: input.type,
        contractedHours: input.type === "HOURS" ? input.contractedHours! : null,
        contractedAmount:
          input.type === "AMOUNT" ? input.contractedAmount! : null,
        currency: input.currency,
        billingFrequency: input.billingFrequency,
        startDate: input.startDate,
        endDate: input.endDate,
        rolloverAllowed: input.rolloverAllowed,
        alertThresholdPercent: input.alertThresholdPercent,
        updatedAt: now,
      },
    }
  );

  const updated = await collection<RetainerDocument>(db, "retainers").findOne({
    _id: key,
  });
  if (!updated)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to retrieve updated retainer.",
    });

  return toRetainer(updated, actor);
}

export async function activateRetainer(
  value: string,
  actor: User
): Promise<Retainer> {
  assertPermission(actor, "clients.manage");
  const db = await requireMongoDb();
  const key = recordId(value);

  const existing = await collection<RetainerDocument>(db, "retainers").findOne({
    _id: key,
    ...orgFilter(actor),
  });

  if (!existing) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Retainer agreement not found.",
    });
  }

  assertOrganizationScope(
    actor,
    existing.organizationId ? id(existing.organizationId) : null
  );

  if (existing.status !== "DRAFT") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Cannot activate a retainer with status ${existing.status}. Only DRAFT retainers can be activated.`,
    });
  }

  if (existing.type === "AMOUNT") {
    if (
      existing.contractedAmount == null ||
      !Number.isFinite(existing.contractedAmount) ||
      existing.contractedAmount <= 0
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Amount-based retainer must have a positive contracted amount before activation.",
      });
    }
    if (!existing.currency) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Amount-based retainer must specify an ISO currency before activation.",
      });
    }
  } else if (existing.type === "HOURS") {
    if (
      existing.contractedHours == null ||
      !Number.isFinite(existing.contractedHours) ||
      existing.contractedHours <= 0
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Hours-based retainer must have positive contracted hours before activation.",
      });
    }
  }

  if (!existing.startDate || !existing.endDate || existing.startDate > existing.endDate) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Retainer start date must be on or before end date.",
    });
  }

  const now = new Date();
  const actorId = recordId(actor.id);

  await withOptionalTransaction(async session => {
    const opts = session ? { session } : undefined;
    const updateRes = await collection<RetainerDocument>(
      db,
      "retainers"
    ).updateOne(
      { _id: key, status: "DRAFT", ...orgFilter(actor) },
      {
        $set: {
          status: "ACTIVE",
          updatedAt: now,
          activatedAt: now,
          activatedBy: actorId,
        } as Partial<RetainerDocument>,
      },
      opts
    );

    if (updateRes.matchedCount === 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "Retainer could not be activated because its status changed concurrently.",
      });
    }

    await db.collection("auditLogs").insertOne(
      {
        _id: new ObjectId(),
        organizationId: existing.organizationId ?? null,
        actorId,
        actorRole: actor.role,
        action: "retainer.activated",
        targetType: "retainer",
        targetId: key,
        previousState: { status: existing.status },
        newState: {
          status: "ACTIVE",
          type: existing.type,
          currency: existing.currency,
          contractedAmount: existing.contractedAmount,
          contractedHours: existing.contractedHours,
        },
        createdAt: now,
      },
      opts
    );
  });

  const updated = await collection<RetainerDocument>(db, "retainers").findOne({
    _id: key,
    ...orgFilter(actor),
  });
  if (!updated)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to retrieve activated retainer.",
    });

  return toRetainer(updated, actor);
}

export async function terminateRetainer(
  value: string,
  actor: User
): Promise<Retainer> {
  assertPermission(actor, "clients.manage");
  const db = await requireMongoDb();
  const key = recordId(value);

  const existing = await collection<RetainerDocument>(db, "retainers").findOne({
    _id: key,
    ...orgFilter(actor),
  });

  if (!existing) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Retainer agreement not found.",
    });
  }

  assertOrganizationScope(
    actor,
    existing.organizationId ? id(existing.organizationId) : null
  );

  if (existing.status === "TERMINATED") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Retainer is already terminated.",
    });
  }

  const now = new Date();

  const updateRes = await collection<RetainerDocument>(db, "retainers").updateOne(
    { _id: key, status: { $ne: "TERMINATED" }, ...orgFilter(actor) },
    {
      $set: {
        status: "TERMINATED",
        updatedAt: now,
        terminatedAt: now,
        terminatedBy: recordId(actor.id),
      } as Partial<RetainerDocument>,
    }
  );

  if (updateRes.matchedCount === 0) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "Retainer is already terminated or could not be updated.",
    });
  }

  await db.collection("auditLogs").insertOne({
    _id: new ObjectId(),
    organizationId: existing.organizationId ?? null,
    actorId: recordId(actor.id),
    actorRole: actor.role,
    action: "retainer.terminated",
    targetType: "retainer",
    targetId: key,
    previousState: { status: existing.status },
    newState: { status: "TERMINATED" },
    createdAt: now,
  });

  const updated = await collection<RetainerDocument>(db, "retainers").findOne({
    _id: key,
  });
  if (!updated)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Failed to retrieve terminated retainer.",
    });

  return toRetainer(updated, actor);
}

type RetainerWithTotals = RetainerDocument & {
  approvedTotals: { hours: number; amount: number }[];
};

async function loadRetainersWithTotals(
  actor: User,
  filters: Filter<RetainerDocument> = {}
) {
  assertPermission(actor, "clients.read");
  const db = await requireMongoDb();
  const scope = orgFilter(actor);

  return collection<RetainerDocument>(db, "retainers")
    .aggregate<RetainerWithTotals>([
      { $match: { ...filters, ...scope } },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: "timeEntries",
          localField: "clientId",
          foreignField: "clientId",
          let: {
            projectId: { $ifNull: ["$projectId", null] },
            organizationId: { $ifNull: ["$organizationId", null] },
            startDate: "$startDate",
            endDate: "$endDate",
          },
          pipeline: [
            {
              $match: {
                ...scope,
                status: "Approved",
                billingClassification: "Billable",
                $expr: {
                  $and: [
                    {
                      $eq: [
                        { $ifNull: ["$organizationId", null] },
                        "$$organizationId",
                      ],
                    },
                    { $gte: ["$workDate", "$$startDate"] },
                    { $lte: ["$workDate", "$$endDate"] },
                    {
                      $or: [
                        { $eq: ["$$projectId", null] },
                        { $eq: ["$projectId", "$$projectId"] },
                      ],
                    },
                  ],
                },
              },
            },
            {
              $group: {
                _id: null,
                hours: { $sum: "$hours" },
                amount: {
                  $sum: {
                    $multiply: [
                      "$hours",
                      { $ifNull: ["$billingRateSnapshot", 0] },
                    ],
                  },
                },
              },
            },
          ],
          as: "approvedTotals",
        },
      },
    ])
    .toArray();
}

function calculateRetainerUsage(retainer: RetainerWithTotals): RetainerUsage {
  const [totals] = retainer.approvedTotals;
  const approvedHours = Math.round((totals?.hours ?? 0) * 100) / 100;
  const approvedAmount = Math.round((totals?.amount ?? 0) * 100) / 100;

  // Calculate remaining based on retainer type
  let remainingHours: number | null = null;
  let remainingAmount: number | null = null;
  let utilizationPercent = 0;
  let exceedsContract = false;

  if (retainer.type === "HOURS" && retainer.contractedHours != null) {
    remainingHours =
      Math.round((retainer.contractedHours - approvedHours) * 100) / 100;
    utilizationPercent =
      Math.round((approvedHours / retainer.contractedHours) * 100 * 100) / 100;
    exceedsContract = approvedHours > retainer.contractedHours;
  } else if (retainer.type === "AMOUNT" && retainer.contractedAmount != null) {
    remainingAmount =
      Math.round((retainer.contractedAmount - approvedAmount) * 100) / 100;
    utilizationPercent =
      Math.round((approvedAmount / retainer.contractedAmount) * 100 * 100) /
      100;
    exceedsContract = approvedAmount > retainer.contractedAmount;
  }

  return {
    retainerId: id(retainer._id),
    approvedHours,
    approvedAmount,
    remainingHours,
    remainingAmount,
    utilizationPercent,
    exceedsContract,
  };
}

function redactUsage(
  retainer: RetainerDocument,
  usage: RetainerUsage,
  actor: User
): RetainerUsage {
  return redactFinancialValues(
    usage,
    actor,
    retainer.type === "AMOUNT"
      ? ([
          "approvedAmount",
          "remainingAmount",
          "utilizationPercent",
          "exceedsContract",
        ] as const)
      : (["approvedAmount", "remainingAmount"] as const)
  );
}

export async function getRetainerUsage(
  value: string,
  actor: User
): Promise<RetainerUsage> {
  const [retainer] = await loadRetainersWithTotals(actor, {
    _id: recordId(value),
  });
  if (!retainer) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Retainer agreement not found.",
    });
  }
  return redactUsage(retainer, calculateRetainerUsage(retainer), actor);
}

export interface RetainerAlert {
  retainerId: string;
  retainerName: string;
  type: "THRESHOLD" | "EXPIRING" | "EXPIRED" | "EXCEEDED";
  message: string;
  severity: "warning" | "critical";
}

function buildRetainerAlerts(
  retainers: { retainer: RetainerDocument; usage: RetainerUsage }[],
  actor: User
) {
  const alerts: RetainerAlert[] = [];
  const today = new Date().toISOString().split("T")[0];
  const showsFinancials = canViewFinancialData(actor);

  for (const { retainer, usage } of retainers) {
    if (retainer.status !== "ACTIVE") continue;
    const retainerId = id(retainer._id);

    // Threshold alert
    if (
      (retainer.type === "HOURS" || showsFinancials) &&
      usage.utilizationPercent != null &&
      usage.utilizationPercent >= retainer.alertThresholdPercent &&
      usage.exceedsContract === false
    ) {
      alerts.push({
        retainerId,
        retainerName: retainer.name,
        type: "THRESHOLD",
        message: showsFinancials
          ? `Retainer "${retainer.name}" has reached ${usage.utilizationPercent.toFixed(1)}% utilization (threshold: ${retainer.alertThresholdPercent}%).`
          : `Retainer "${retainer.name}" has reached its configured utilization threshold.`,
        severity: "warning",
      });
    }

    // Exceeded alert
    if (
      (retainer.type === "HOURS" || showsFinancials) &&
      usage.exceedsContract === true
    ) {
      const overageMsg =
        retainer.type === "HOURS"
          ? `${Math.abs(usage.remainingHours!).toFixed(1)} hours over contract`
          : `${retainer.currency} ${Math.abs(usage.remainingAmount!).toFixed(2)} over budget`;

      alerts.push({
        retainerId,
        retainerName: retainer.name,
        type: "EXCEEDED",
        message: `Retainer "${retainer.name}" has exceeded its contracted limit (${overageMsg}).`,
        severity: "critical",
      });
    }

    // Expiring soon (within 30 days)
    const daysUntilExpiry = Math.floor(
      (new Date(retainer.endDate).getTime() - new Date(today).getTime()) /
        (1000 * 60 * 60 * 24)
    );
    if (daysUntilExpiry > 0 && daysUntilExpiry <= 30) {
      alerts.push({
        retainerId,
        retainerName: retainer.name,
        type: "EXPIRING",
        message: `Retainer "${retainer.name}" expires in ${daysUntilExpiry} day${daysUntilExpiry === 1 ? "" : "s"} (${retainer.endDate}).`,
        severity: "warning",
      });
    }

    // Expired
    if (retainer.endDate < today) {
      alerts.push({
        retainerId,
        retainerName: retainer.name,
        type: "EXPIRED",
        message: `Retainer "${retainer.name}" expired on ${retainer.endDate}.`,
        severity: "critical",
      });
    }
  }

  return alerts;
}

export async function getRetainerAlerts(actor: User): Promise<RetainerAlert[]> {
  const retainers = await loadRetainersWithTotals(actor, { status: "ACTIVE" });
  return buildRetainerAlerts(
    retainers.map(retainer => ({
      retainer,
      usage: calculateRetainerUsage(retainer),
    })),
    actor
  );
}

export async function getRetainerInsights(actor: User) {
  const retainers = (await loadRetainersWithTotals(actor)).map(retainer => ({
    retainer,
    usage: calculateRetainerUsage(retainer),
  }));

  return {
    usage: retainers.map(({ retainer, usage }) =>
      redactUsage(retainer, usage, actor)
    ),
    alerts: buildRetainerAlerts(retainers, actor),
  };
}
