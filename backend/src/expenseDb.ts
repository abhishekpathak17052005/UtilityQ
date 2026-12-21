import { TRPCError } from "@trpc/server";
import { ObjectId, type Filter } from "mongodb";
import {
  collection,
  requireMongoDb,
  type ExpenseDocument,
  type ExpenseCategory,
  type ExpenseStatus,
  type CurrencyCode,
  type ConsultantDocument,
  type ClientDocument,
  type ProjectDocument,
  type MongoUser,
} from "./mongo";
import {
  assertNotSelfApproval,
  assertOrganizationScope,
  hasPermission,
} from "./authorization";
import type { User } from "./types";
import { createNotification } from "./db";
import {
  assertFinancialOrgScope,
  idToString as id,
  orgScopeFilter as orgFilter,
  parseRecordId as recordId,
} from "./dbHelpers";

export type { ExpenseCategory, ExpenseStatus };

export interface ExpenseInput {
  consultantId?: string;
  clientId: string;
  projectId: string;
  expenseDate: string; // YYYY-MM-DD
  category: ExpenseCategory;
  description: string;
  amount: number;
  currency: CurrencyCode;
  isBillable: boolean;
  isReimbursable: boolean;
  receiptUrl?: string | null;
}

function toExpense(row: ExpenseDocument) {
  return {
    id: id(row._id),
    consultantId: id(row.consultantId),
    clientId: id(row.clientId),
    projectId: id(row.projectId),
    expenseDate: row.expenseDate,
    category: row.category,
    description: row.description,
    amount: row.amount,
    currency: row.currency,
    isBillable: row.isBillable,
    isReimbursable: row.isReimbursable,
    status: row.status,
    receiptUrl: row.receiptUrl ?? null,
    submittedAt: row.submittedAt?.toISOString() ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewedBy: row.reviewedBy ? id(row.reviewedBy) : null,
    rejectionReason: row.rejectionReason ?? null,
    createdBy: id(row.createdBy),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listExpenses(
  input: {
    consultantId?: string;
    clientId?: string;
    projectId?: string;
    category?: ExpenseCategory;
    status?: ExpenseStatus;
    from?: string;
    to?: string;
    query?: string;
    page: number;
    pageSize: number;
  },
  actor: User
) {
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const filter: Filter<ExpenseDocument> = { ...orgFilter(actor) };

  // Consultants can only see their own expenses unless privileged
  if (actor.role === "consultant") {
    if (!actor.consultantId)
      return {
        items: [],
        total: 0,
        page: input.page,
        pageSize: input.pageSize,
      };
    filter.consultantId = recordId(actor.consultantId);
  } else if (input.consultantId) {
    filter.consultantId = recordId(input.consultantId);
  }

  if (input.clientId) filter.clientId = recordId(input.clientId);
  if (input.projectId) filter.projectId = recordId(input.projectId);
  if (input.category) filter.category = input.category;
  if (input.status) filter.status = input.status;

  if (input.from || input.to) {
    filter.expenseDate = {};
    if (input.from) filter.expenseDate.$gte = input.from;
    if (input.to) filter.expenseDate.$lte = input.to;
  }

  if (input.query?.trim()) {
    filter.description = { $regex: input.query.trim(), $options: "i" };
  }

  const col = collection<ExpenseDocument>(db, "expenses");
  const total = await col.countDocuments(filter);
  const skip = (Math.max(1, input.page) - 1) * Math.min(100, input.pageSize);
  const rows = await col
    .find(filter)
    .sort({ expenseDate: -1, createdAt: -1 })
    .skip(skip)
    .limit(Math.min(100, input.pageSize))
    .toArray();

  return {
    items: rows.map(toExpense),
    total,
    page: input.page,
    pageSize: input.pageSize,
  };
}

export async function getExpense(expenseId: string, actor: User) {
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const row = await collection<ExpenseDocument>(db, "expenses").findOne({
    _id: recordId(expenseId),
    ...orgFilter(actor),
  });

  if (!row)
    throw new TRPCError({ code: "NOT_FOUND", message: "Expense not found." });

  if (
    actor.role === "consultant" &&
    actor.consultantId !== id(row.consultantId)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You can only view your own expenses.",
    });
  }

  return toExpense(row);
}

export async function createExpense(input: ExpenseInput, actor: User) {
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const cId =
    actor.role === "consultant" && actor.consultantId
      ? actor.consultantId
      : input.consultantId;
  if (!cId)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A valid consultant is required.",
    });

  if (!input.description.trim())
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Description is required.",
    });
  if (input.amount <= 0)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Amount must be greater than zero.",
    });

  // Validate consultant, client & project existence within organization scope
  const [consultant, client, project] = await Promise.all([
    collection<ConsultantDocument>(db, "consultants").findOne({
      _id: recordId(cId),
      ...orgFilter(actor),
    }),
    collection<ClientDocument>(db, "clients").findOne({
      _id: recordId(input.clientId),
      ...orgFilter(actor),
    }),
    collection<ProjectDocument>(db, "projects").findOne({
      _id: recordId(input.projectId),
      ...orgFilter(actor),
    }),
  ]);

  if (!consultant)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Consultant not found.",
    });
  if (!client)
    throw new TRPCError({ code: "NOT_FOUND", message: "Client not found." });
  if (!project)
    throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
  if (!project.clientId.equals(client._id)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project must belong to the selected client.",
    });
  }

  const now = new Date();
  const doc: ExpenseDocument = {
    _id: new ObjectId(),
    organizationId: actor.organizationId
      ? recordId(actor.organizationId)
      : null,
    consultantId: recordId(cId),
    clientId: recordId(input.clientId),
    projectId: recordId(input.projectId),
    expenseDate: input.expenseDate,
    category: input.category,
    description: input.description.trim(),
    amount: Math.round(input.amount * 100) / 100,
    currency: input.currency,
    isBillable: Boolean(input.isBillable),
    isReimbursable: Boolean(input.isReimbursable),
    status: "Draft",
    receiptUrl: input.receiptUrl ?? null,
    submittedAt: null,
    reviewedAt: null,
    reviewedBy: null,
    rejectionReason: null,
    createdBy: recordId(actor.id),
    createdAt: now,
    updatedAt: now,
  };

  const result = await collection<ExpenseDocument>(db, "expenses").insertOne(
    doc
  );
  return getExpense(id(result.insertedId), actor);
}

export async function updateExpense(
  expenseId: string,
  input: ExpenseInput,
  actor: User
) {
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const col = collection<ExpenseDocument>(db, "expenses");
  const current = await col.findOne({
    _id: recordId(expenseId),
    ...orgFilter(actor),
  });

  if (!current)
    throw new TRPCError({ code: "NOT_FOUND", message: "Expense not found." });
  if (current.status !== "Draft" && current.status !== "Rejected") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Only Draft or Rejected expenses can be modified.",
    });
  }

  if (
    actor.role === "consultant" &&
    actor.consultantId !== id(current.consultantId)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You can only update your own expenses.",
    });
  }

  if (!input.description.trim())
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Description is required.",
    });
  if (input.amount <= 0)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Amount must be greater than zero.",
    });

  const [client, project] = await Promise.all([
    collection<ClientDocument>(db, "clients").findOne({
      _id: recordId(input.clientId),
      ...orgFilter(actor),
    }),
    collection<ProjectDocument>(db, "projects").findOne({
      _id: recordId(input.projectId),
      ...orgFilter(actor),
    }),
  ]);
  if (!client)
    throw new TRPCError({ code: "NOT_FOUND", message: "Client not found." });
  if (!project)
    throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
  if (!project.clientId.equals(client._id)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Project must belong to the selected client.",
    });
  }

  await col.updateOne(
    { _id: current._id },
    {
      $set: {
        clientId: recordId(input.clientId),
        projectId: recordId(input.projectId),
        expenseDate: input.expenseDate,
        category: input.category,
        description: input.description.trim(),
        amount: Math.round(input.amount * 100) / 100,
        currency: input.currency,
        isBillable: Boolean(input.isBillable),
        isReimbursable: Boolean(input.isReimbursable),
        receiptUrl: input.receiptUrl ?? null,
        status: "Draft",
        rejectionReason: null,
        updatedAt: new Date(),
      },
    }
  );

  return getExpense(expenseId, actor);
}

export async function submitExpense(expenseId: string, actor: User) {
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const col = collection<ExpenseDocument>(db, "expenses");
  const current = await col.findOne({
    _id: recordId(expenseId),
    ...orgFilter(actor),
  });

  if (!current)
    throw new TRPCError({ code: "NOT_FOUND", message: "Expense not found." });
  if (current.status !== "Draft" && current.status !== "Rejected") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Cannot submit expense from status "${current.status}".`,
    });
  }

  if (
    actor.role === "consultant" &&
    actor.consultantId !== id(current.consultantId)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You can only submit your own expenses.",
    });
  }

  await col.updateOne(
    { _id: current._id },
    {
      $set: {
        status: "Submitted",
        submittedAt: new Date(),
        updatedAt: new Date(),
      },
    }
  );

  if (current.organizationId) {
    try {
      const reviewers = await collection<MongoUser>(db, "users")
        .find({
          organizationId: current.organizationId,
          role: { $in: ["finance", "manager"] },
          status: "active",
        })
        .toArray();
      const actorName = actor.name?.trim() || "A team member";
      for (const reviewer of reviewers) {
        if (reviewer._id.toHexString() === actor.id) continue;
        await createNotification({
          recipientUserId: reviewer._id,
          organizationId: current.organizationId,
          type: "SYSTEM",
          title: "Expense Submitted for Review",
          message: `${actorName} submitted an expense (${current.currency} ${current.amount.toFixed(2)}) for review.`,
          relatedRequestId: current._id,
        });
      }
    } catch {
      // Non-critical notification dispatch failure should not fail submission.
    }
  }

  return getExpense(expenseId, actor);
}

export async function approveExpense(expenseId: string, actor: User) {
  assertFinancialOrgScope(actor);
  if (!hasPermission(actor.role, "expenses.approve")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only Finance can approve consultant expenses.",
    });
  }

  const db = await requireMongoDb();
  const col = collection<ExpenseDocument>(db, "expenses");
  const current = await col.findOne({
    _id: recordId(expenseId),
    ...orgFilter(actor),
  });

  if (!current)
    throw new TRPCError({ code: "NOT_FOUND", message: "Expense not found." });
  if (current.status !== "Submitted") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Expense in status "${current.status}" cannot be approved.`,
    });
  }

  // Strict anti-self-approval enforcement
  assertNotSelfApproval(actor, id(current.consultantId));

  const now = new Date();
  await col.updateOne(
    { _id: current._id },
    {
      $set: {
        status: "Approved",
        reviewedAt: now,
        reviewedBy: recordId(actor.id),
        updatedAt: now,
      },
    }
  );

  if (current.organizationId && current.createdBy.toHexString() !== actor.id) {
    await createNotification({
      recipientUserId: current.createdBy,
      organizationId: current.organizationId,
      type: "SYSTEM",
      title: "Expense Approved",
      message: `Your expense (${current.currency} ${current.amount.toFixed(2)}) was approved.`,
      relatedRequestId: current._id,
    }).catch(() => undefined);
  }

  return getExpense(expenseId, actor);
}

export async function rejectExpense(
  expenseId: string,
  reason: string,
  actor: User
) {
  assertFinancialOrgScope(actor);
  if (!hasPermission(actor.role, "expenses.approve")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Only Finance can reject consultant expenses.",
    });
  }

  if (!reason.trim()) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A rejection reason is required for compliance audit.",
    });
  }

  const db = await requireMongoDb();
  const col = collection<ExpenseDocument>(db, "expenses");
  const current = await col.findOne({
    _id: recordId(expenseId),
    ...orgFilter(actor),
  });

  if (!current)
    throw new TRPCError({ code: "NOT_FOUND", message: "Expense not found." });
  if (current.status !== "Submitted") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Expense in status "${current.status}" cannot be rejected.`,
    });
  }

  assertNotSelfApproval(actor, id(current.consultantId));

  const now = new Date();
  await col.updateOne(
    { _id: current._id },
    {
      $set: {
        status: "Rejected",
        reviewedAt: now,
        reviewedBy: recordId(actor.id),
        rejectionReason: reason.trim(),
        updatedAt: now,
      },
    }
  );

  if (current.organizationId && current.createdBy.toHexString() !== actor.id) {
    await createNotification({
      recipientUserId: current.createdBy,
      organizationId: current.organizationId,
      type: "SYSTEM",
      title: "Expense Rejected",
      message: `Your expense (${current.currency} ${current.amount.toFixed(2)}) was rejected. Reason: ${reason.trim()}`,
      relatedRequestId: current._id,
    }).catch(() => undefined);
  }

  return getExpense(expenseId, actor);
}

export async function deleteExpense(expenseId: string, actor: User) {
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const col = collection<ExpenseDocument>(db, "expenses");
  const current = await col.findOne({
    _id: recordId(expenseId),
    ...orgFilter(actor),
  });

  if (!current)
    throw new TRPCError({ code: "NOT_FOUND", message: "Expense not found." });
  if (current.status !== "Draft" && current.status !== "Rejected") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Only Draft or Rejected expenses can be deleted.",
    });
  }

  if (
    actor.role === "consultant" &&
    actor.consultantId !== id(current.consultantId)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You can only delete your own expenses.",
    });
  }

  await col.deleteOne({ _id: current._id });
  return { success: true };
}

export async function getExpenseMetrics(actor: User) {
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const filter: Filter<ExpenseDocument> = { ...orgFilter(actor) };
  if (actor.role === "consultant" && actor.consultantId) {
    filter.consultantId = recordId(actor.consultantId);
  }

  const expenses = await collection<ExpenseDocument>(db, "expenses")
    .find(filter)
    .toArray();

  const emptyBucket = () => ({
    totalCount: 0,
    pendingReview: 0,
    approvedTotal: 0,
    reimbursableTotal: 0,
    billableTotal: 0,
  });

  const currencies: Record<CurrencyCode, ReturnType<typeof emptyBucket>> = {
    USD: emptyBucket(),
    INR: emptyBucket(),
    EUR: emptyBucket(),
    GBP: emptyBucket(),
  };

  let pendingReview = 0;

  for (const exp of expenses) {
    const curr: CurrencyCode = exp.currency || "USD";
    if (!currencies[curr]) currencies[curr] = emptyBucket();
    currencies[curr].totalCount += 1;

    if (exp.status === "Submitted") {
      pendingReview += 1;
      currencies[curr].pendingReview += 1;
    }
    if (exp.status === "Approved") {
      currencies[curr].approvedTotal += exp.amount;
      if (exp.isReimbursable) currencies[curr].reimbursableTotal += exp.amount;
      if (exp.isBillable) currencies[curr].billableTotal += exp.amount;
    }
  }

  for (const bucket of Object.values(currencies)) {
    bucket.approvedTotal = Math.round(bucket.approvedTotal * 100) / 100;
    bucket.reimbursableTotal = Math.round(bucket.reimbursableTotal * 100) / 100;
    bucket.billableTotal = Math.round(bucket.billableTotal * 100) / 100;
  }

  return {
    totalCount: expenses.length,
    pendingReview,
    currencies,
  };
}
