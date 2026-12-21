import { TRPCError } from "@trpc/server";
import type { Db, Filter } from "mongodb";
import { ObjectId } from "mongodb";
import {
  collection,
  getMongoClient,
  requireMongoDb,
  type InvoiceDocument,
  type InvoiceItem,
  type InvoiceStatus,
  type CurrencyCode,
  type ClientDocument,
  type ProjectDocument,
  type TimeEntryDocument,
  type ConsultantDocument,
} from "./mongo";
import type { User } from "./types";
import {
  assertOrganizationScope,
  assertPermission,
  orgFilter,
} from "./authorization";
import { canViewFinancialData } from "./financialAccess";
import {
  assertFinancialOrgScope,
  idToString as id,
  parseRecordId,
  withOptionalTransaction,
} from "./dbHelpers";

export interface InvoicePaymentDocument {
  _id: ObjectId;
  organizationId: ObjectId | null;
  invoiceId: ObjectId;
  amount: number;
  currency: CurrencyCode;
  paymentDate: string; // YYYY-MM-DD
  method: "bank_transfer" | "upi" | "razorpay" | "card" | "cheque" | "cash" | "other";
  reference: string;
  normalizedReference?: string;
  note: string | null;
  recordedBy: ObjectId;
  recordedAt: Date;
}

export interface RecordInvoicePaymentInput {
  invoiceId: string;
  amount: number;
  currency: CurrencyCode;
  paymentDate: string;
  method: InvoicePaymentDocument["method"];
  reference: string;
  note?: string | null;
}

export function assertValidInvoiceDates(issueDate: string, dueDate: string): void {
  const isoDate = /^\d{4}-\d{2}-\d{2}$/;
  if (!isoDate.test(issueDate)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Issue date must be in YYYY-MM-DD format.",
    });
  }
  if (!isoDate.test(dueDate)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Due date must be in YYYY-MM-DD format.",
    });
  }
  if (dueDate < issueDate) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Due date must be on or after issue date.",
    });
  }
}

export function recordId(value: string): ObjectId {
  return parseRecordId(value);
}

export interface InvoiceItemDto {
  id: string;
  description: string;
  hours?: number | null;
  rate?: number | null;
  amount: number;
  timeEntryIds?: string[];
}

export interface Invoice {
  id: string;
  organizationId: string | null;
  invoiceNumber: string;
  clientId: string;
  clientName?: string;
  clientCode?: string;
  projectId: string | null;
  projectName?: string | null;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
  currency: CurrencyCode;
  items: InvoiceItemDto[];
  subtotal: number;
  taxPercent: number;
  taxAmount: number;
  total: number;
  notes: string | null;
  paymentTerms: string | null;
  paidAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInvoiceInput {
  clientId: string;
  projectId?: string | null;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  items: Array<{
    description: string;
    hours?: number | null;
    rate?: number | null;
    amount: number;
    timeEntryIds?: string[];
  }>;
  taxPercent?: number;
  notes?: string | null;
  paymentTerms?: string | null;
}

export interface GenerateInvoiceFromTimeInput {
  clientId: string;
  projectId?: string | null;
  from: string;
  to: string;
  issueDate: string;
  dueDate: string;
  taxPercent?: number;
  paymentTerms?: string | null;
  notes?: string | null;
}

function toInvoice(
  doc: InvoiceDocument,
  clientName?: string,
  clientCode?: string,
  projectName?: string | null
): Invoice {
  return {
    id: id(doc._id),
    organizationId: doc.organizationId ? id(doc.organizationId) : null,
    invoiceNumber: doc.invoiceNumber,
    clientId: id(doc.clientId),
    clientName,
    clientCode,
    projectId: doc.projectId ? id(doc.projectId) : null,
    projectName,
    issueDate: doc.issueDate,
    dueDate: doc.dueDate,
    status: doc.status,
    currency: doc.currency,
    items: (doc.items || []).map(it => ({
      id: it.id,
      description: it.description,
      hours: it.hours,
      rate: it.rate,
      amount: it.amount,
      timeEntryIds: it.timeEntryIds?.map(tid =>
        typeof tid === "string" ? tid : tid.toHexString()
      ),
    })),
    subtotal: doc.subtotal,
    taxPercent: doc.taxPercent || 0,
    taxAmount: doc.taxAmount || 0,
    total: doc.total,
    notes: doc.notes || null,
    paymentTerms: doc.paymentTerms || "Net 30",
    paidAt: doc.paidAt ? doc.paidAt.toISOString() : null,
    createdBy: id(doc.createdBy),
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

/**
 * Generate sequential invoice number: INV-YYYY-XXXX scoped to this organization
 */
async function generateNextInvoiceNumber(
  db: Db,
  orgId?: ObjectId | null
): Promise<string> {
  const currentYear = new Date().getFullYear();
  const prefix = `INV-${currentYear}-`;

  const lastInvoice = await collection<InvoiceDocument>(db, "invoices")
    .find({
      ...(orgId ? { organizationId: orgId } : {}),
      invoiceNumber: { $regex: `^${prefix}` },
    })
    .sort({ invoiceNumber: -1 })
    .limit(1)
    .next();

  let nextSequence = 1;
  if (lastInvoice && lastInvoice.invoiceNumber) {
    const parts = lastInvoice.invoiceNumber.split("-");
    const lastNum = parseInt(parts[2], 10);
    if (!Number.isNaN(lastNum)) {
      nextSequence = lastNum + 1;
    }
  }

  return `${prefix}${String(nextSequence).padStart(4, "0")}`;
}

export async function listInvoices(
  input: {
    clientId?: string;
    projectId?: string;
    status?: InvoiceStatus;
    currency?: CurrencyCode;
    from?: string;
    to?: string;
    query?: string;
    page?: number;
    pageSize?: number;
  },
  actor: User
): Promise<{
  items: Invoice[];
  total: number;
  page: number;
  pageSize: number;
}> {
  assertPermission(actor, "invoices.read");
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();

  const filter: Filter<InvoiceDocument> = { ...orgFilter(actor) };

  if (input.clientId) filter.clientId = recordId(input.clientId);
  if (input.projectId) filter.projectId = recordId(input.projectId);
  if (input.status === "Overdue") {
    const today = new Date().toISOString().split("T")[0];
    filter.$or = [
      { status: "Overdue" },
      { status: "Sent", dueDate: { $lt: today } },
    ];
  } else if (input.status) {
    filter.status = input.status;
  }
  if (input.currency) filter.currency = input.currency;
  if (input.from || input.to) {
    filter.issueDate = {
      ...(input.from ? { $gte: input.from } : {}),
      ...(input.to ? { $lte: input.to } : {}),
    };
  }
  if (input.query?.trim()) {
    filter.invoiceNumber = { $regex: input.query.trim(), $options: "i" };
  }

  const page = input.page ?? 1;
  const pageSize = Math.min(input.pageSize ?? 50, 100);
  const skip = (page - 1) * pageSize;

  const [total, docs] = await Promise.all([
    collection<InvoiceDocument>(db, "invoices").countDocuments(filter),
    collection<InvoiceDocument>(db, "invoices")
      .find(filter)
      .sort({ issueDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(pageSize)
      .toArray(),
  ]);

  // Bulk populate clients & projects
  const clientIds = [...new Set(docs.map(d => d.clientId))];
  const projectIds = [
    ...new Set(
      docs.map(d => d.projectId).filter((pid): pid is ObjectId => Boolean(pid))
    ),
  ];

  const [clients, projects] = await Promise.all([
    clientIds.length > 0
      ? collection<ClientDocument>(db, "clients")
          .find({ _id: { $in: clientIds } })
          .toArray()
      : [],
    projectIds.length > 0
      ? collection<ProjectDocument>(db, "projects")
          .find({ _id: { $in: projectIds } })
          .toArray()
      : [],
  ]);

  const clientMap = new Map(clients.map(c => [c._id.toHexString(), c]));
  const projectMap = new Map(projects.map(p => [p._id.toHexString(), p]));

  const items = docs.map(doc => {
    const client = clientMap.get(doc.clientId.toHexString());
    const project = doc.projectId
      ? projectMap.get(doc.projectId.toHexString())
      : null;
    return toInvoice(doc, client?.name, client?.clientCode, project?.name);
  });

  return { items, total, page, pageSize };
}

export async function getInvoice(
  idValue: string,
  actor: User
): Promise<Invoice> {
  assertPermission(actor, "invoices.read");
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const key = recordId(idValue);

  const doc = await collection<InvoiceDocument>(db, "invoices").findOne({
    _id: key,
    ...orgFilter(actor),
  });

  if (!doc)
    throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found." });

  const client = await collection<ClientDocument>(db, "clients").findOne({
    _id: doc.clientId,
  });
  const project = doc.projectId
    ? await collection<ProjectDocument>(db, "projects").findOne({
        _id: doc.projectId,
      })
    : null;

  return toInvoice(doc, client?.name, client?.clientCode, project?.name);
}

export async function createInvoice(
  input: CreateInvoiceInput,
  actor: User
): Promise<Invoice> {
  assertPermission(actor, "invoices.manage");
  assertFinancialOrgScope(actor);
  assertValidInvoiceDates(input.issueDate, input.dueDate);
  const db = await requireMongoDb();

  const clientKey = recordId(input.clientId);
  const client = await collection<ClientDocument>(db, "clients").findOne({
    _id: clientKey,
    ...orgFilter(actor),
  });
  if (!client)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Selected client was not found.",
    });

  let projectKey: ObjectId | null = null;
  let projectName: string | null = null;
  if (input.projectId) {
    projectKey = recordId(input.projectId);
    const project = await collection<ProjectDocument>(db, "projects").findOne({
      _id: projectKey,
      clientId: clientKey,
      ...orgFilter(actor),
    });
    if (!project)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Selected project was not found for this client.",
      });
    projectName = project.name;
  }

  if (!input.items || input.items.length === 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "At least one line item is required.",
    });
  }

  const orgId = actor.organizationId ? recordId(actor.organizationId) : null;
  const invoiceNumber = await generateNextInvoiceNumber(db, orgId);

  let subtotal = 0;
  const formattedItems: InvoiceItem[] = input.items.map((item, index) => {
    const amount = Number(item.amount);
    if (Number.isNaN(amount) || amount < 0) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Line item #${index + 1} amount must be positive.`,
      });
    }
    subtotal += amount;
    return {
      id: `item-${Date.now()}-${index}`,
      description: item.description.trim(),
      hours: item.hours != null ? Number(item.hours) : null,
      rate: item.rate != null ? Number(item.rate) : null,
      amount: Math.round(amount * 100) / 100,
      timeEntryIds: item.timeEntryIds?.map(tid => recordId(tid)),
    };
  });

  const taxPercent = Math.max(0, Math.min(100, Number(input.taxPercent || 0)));
  const taxAmount = Math.round(subtotal * (taxPercent / 100) * 100) / 100;
  const total = Math.round((subtotal + taxAmount) * 100) / 100;

  const now = new Date();
  const doc: InvoiceDocument = {
    _id: new ObjectId(),
    organizationId: orgId,
    invoiceNumber,
    clientId: clientKey,
    projectId: projectKey,
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    status: "Draft",
    currency: input.currency || client.defaultCurrency || "USD",
    items: formattedItems,
    subtotal: Math.round(subtotal * 100) / 100,
    taxPercent,
    taxAmount,
    total,
    notes: input.notes?.trim() || null,
    paymentTerms: input.paymentTerms?.trim() || "Net 30",
    paidAt: null,
    createdBy: recordId(actor.id),
    createdAt: now,
    updatedAt: now,
  };

  await collection<InvoiceDocument>(db, "invoices").insertOne(doc);
  return toInvoice(doc, client.name, client.clientCode, projectName);
}

/**
 * Generate Invoice from Approved Time Entries
 */
export async function generateInvoiceFromTimeEntries(
  input: GenerateInvoiceFromTimeInput,
  actor: User
): Promise<Invoice> {
  assertPermission(actor, "invoices.manage");
  assertFinancialOrgScope(actor);
  assertValidInvoiceDates(input.issueDate, input.dueDate);
  const db = await requireMongoDb();

  const clientKey = recordId(input.clientId);
  const client = await collection<ClientDocument>(db, "clients").findOne({
    _id: clientKey,
    ...orgFilter(actor),
  });
  if (!client)
    throw new TRPCError({ code: "NOT_FOUND", message: "Client not found." });

  let projectKey: ObjectId | null = null;
  let projectName: string | null = null;
  if (input.projectId) {
    projectKey = recordId(input.projectId);
    const project = await collection<ProjectDocument>(db, "projects").findOne({
      _id: projectKey,
      clientId: clientKey,
      ...orgFilter(actor),
    });
    if (!project)
      throw new TRPCError({ code: "NOT_FOUND", message: "Project not found." });
    projectName = project.name;
  }

  // Find Approved, billable entries for this client within date range
  const baseFilter: Filter<TimeEntryDocument> = {
    clientId: clientKey,
    status: "Approved",
    billingClassification: "Billable",
    workDate: { $gte: input.from, $lte: input.to },
    ...orgFilter(actor),
  };
  if (projectKey) baseFilter.projectId = projectKey;

  const existingInvoices = await collection<InvoiceDocument>(db, "invoices")
    .find({
      ...orgFilter(actor),
      clientId: clientKey,
      status: { $ne: "Cancelled" },
      "items.timeEntryIds": { $exists: true },
    })
    .project<{ items: InvoiceItem[] }>({ items: 1 })
    .toArray();
  const alreadyBilledIds = new Set<string>();
  for (const inv of existingInvoices) {
    for (const item of inv.items ?? []) {
      for (const tid of item.timeEntryIds ?? []) {
        alreadyBilledIds.add(tid.toHexString());
      }
    }
  }

  const allApprovedEntries = await collection<TimeEntryDocument>(
    db,
    "timeEntries"
  )
    .find(baseFilter)
    .toArray();

  if (allApprovedEntries.length === 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `No approved billable time entries found for ${client.name} between ${input.from} and ${input.to}.`,
    });
  }

  const timeEntries = allApprovedEntries.filter(
    entry =>
      !entry.billedInvoiceId && !alreadyBilledIds.has(entry._id.toHexString())
  );

  if (timeEntries.length === 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `All approved billable time entries for ${client.name} between ${input.from} and ${input.to} have already been invoiced.`,
    });
  }

  // Group line items by consultant and locked rate
  const consultantIds = [...new Set(timeEntries.map(e => e.consultantId))];
  const consultants = await collection<ConsultantDocument>(db, "consultants")
    .find({ _id: { $in: consultantIds } })
    .toArray();
  const consultantMap = new Map(consultants.map(c => [c._id.toHexString(), c]));

  // Group entries: Map key = `${consultantId}|${rate}`
  const groupMap = new Map<
    string,
    {
      consultantName: string;
      role: string;
      rate: number;
      hours: number;
      entryIds: ObjectId[];
    }
  >();

  for (const entry of timeEntries) {
    const rate = entry.billingRateSnapshot || 0;
    const cid = entry.consultantId.toHexString();
    const groupKey = `${cid}|${rate}`;
    const cons = consultantMap.get(cid);
    const consultantName = cons
      ? `${cons.firstName} ${cons.lastName}`
      : "Consultant";
    const role = cons?.role || "Consulting Practitioner";

    const current = groupMap.get(groupKey) || {
      consultantName,
      role,
      rate,
      hours: 0,
      entryIds: [],
    };
    current.hours += entry.hours;
    current.entryIds.push(entry._id);
    groupMap.set(groupKey, current);
  }

  const distinctCurrencies = [
    ...new Set(timeEntries.map(e => e.currency || client.defaultCurrency || "USD")),
  ];
  if (distinctCurrencies.length > 1) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Cannot generate invoice from mixed-currency time entries (${distinctCurrencies.join(", ")}). Generate separate invoices per currency or repair legacy entries first.`,
    });
  }

  const currency = distinctCurrencies[0];

  const lineItems: InvoiceItem[] = [];
  let subtotal = 0;
  let itemIdx = 1;

  for (const group of groupMap.values()) {
    const hours = Math.round(group.hours * 100) / 100;
    const amount = Math.round(hours * group.rate * 100) / 100;
    subtotal += amount;

    lineItems.push({
      id: `item-${Date.now()}-${itemIdx++}`,
      description: `${group.consultantName} (${group.role}) - ${hours} hrs @ ${group.rate}/hr`,
      hours,
      rate: group.rate,
      amount,
      timeEntryIds: group.entryIds,
    });
  }

  const taxPercent = Math.max(0, Math.min(100, Number(input.taxPercent || 0)));
  const taxAmount = Math.round(subtotal * (taxPercent / 100) * 100) / 100;
  const total = Math.round((subtotal + taxAmount) * 100) / 100;

  const orgId = actor.organizationId ? recordId(actor.organizationId) : null;
  const invoiceNumber = await generateNextInvoiceNumber(db, orgId);
  const now = new Date();

  const doc: InvoiceDocument = {
    _id: new ObjectId(),
    organizationId: orgId,
    invoiceNumber,
    clientId: clientKey,
    projectId: projectKey,
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    status: "Draft",
    currency,
    items: lineItems,
    subtotal: Math.round(subtotal * 100) / 100,
    taxPercent,
    taxAmount,
    total,
    notes:
      input.notes?.trim() ||
      `Generated from ${timeEntries.length} approved time entries (${input.from} to ${input.to}).`,
    paymentTerms: input.paymentTerms?.trim() || "Net 30",
    paidAt: null,
    createdBy: recordId(actor.id),
    createdAt: now,
    updatedAt: now,
  };

  const entryObjectIds = timeEntries.map(e => e._id);
  const mongoClient = await getMongoClient();
  let useTx = false;
  if (mongoClient) {
    try {
      const adminStatus = await mongoClient.db().admin().serverStatus();
      useTx = Boolean(adminStatus.repl);
    } catch {
      useTx = false;
    }
  }

  const claimAndInsert = async (session?: import("mongodb").ClientSession) => {
    const claimResult = await collection<TimeEntryDocument>(
      db,
      "timeEntries"
    ).updateMany(
      {
        _id: { $in: entryObjectIds },
        $or: [
          { billedInvoiceId: null },
          { billedInvoiceId: { $exists: false } },
        ],
      },
      { $set: { billedInvoiceId: doc._id } },
      session ? { session } : undefined
    );
    if (claimResult.modifiedCount !== entryObjectIds.length) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "One or more selected time entries were already invoiced concurrently.",
      });
    }
    await collection<InvoiceDocument>(db, "invoices").insertOne(
      doc,
      session ? { session } : undefined
    );
  };

  if (mongoClient && useTx) {
    const txSession = mongoClient.startSession();
    try {
      await txSession.withTransaction(async () => {
        await claimAndInsert(txSession);
      });
    } finally {
      await txSession.endSession();
    }
  } else {
    try {
      await claimAndInsert();
    } catch (err) {
      await collection<TimeEntryDocument>(db, "timeEntries")
        .updateMany(
          { _id: { $in: entryObjectIds }, billedInvoiceId: doc._id },
          { $unset: { billedInvoiceId: "" } }
        )
        .catch(() => undefined);
      throw err;
    }
  }

  return toInvoice(doc, client.name, client.clientCode, projectName);
}

async function releaseBilledTimeEntries(
  db: Db,
  invoice: InvoiceDocument
): Promise<void> {
  const itemEntryIds = (invoice.items ?? []).flatMap(
    item => item.timeEntryIds ?? []
  );
  if (itemEntryIds.length > 0) {
    await collection<TimeEntryDocument>(db, "timeEntries").updateMany(
      {
        $or: [
          { billedInvoiceId: invoice._id },
          { _id: { $in: itemEntryIds }, billedInvoiceId: invoice._id },
        ],
      },
      { $unset: { billedInvoiceId: "" } }
    );
    return;
  }
  await collection<TimeEntryDocument>(db, "timeEntries").updateMany(
    { billedInvoiceId: invoice._id },
    { $unset: { billedInvoiceId: "" } }
  );
}

export async function updateInvoiceStatus(
  idValue: string,
  newStatus: InvoiceStatus,
  actor: User
): Promise<Invoice> {
  assertPermission(actor, "invoices.manage");
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const key = recordId(idValue);

  const doc = await collection<InvoiceDocument>(db, "invoices").findOne({
    _id: key,
    ...orgFilter(actor),
  });
  if (!doc)
    throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found." });

  if (doc.status === "Cancelled" && newStatus !== "Cancelled") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Cancelled invoices cannot be reopened.",
    });
  }

  if (newStatus === "Sent" && doc.dueDate < doc.issueDate) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Cannot send invoice with invalid dates (due date is before issue date). Correct the invoice dates via the audited action first.",
    });
  }

  if (newStatus === "Paid") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Invoices cannot be marked Paid directly. Record a verified payment event with reference details instead.",
    });
  }

  const now = new Date();
  const updates: Record<string, any> = {
    status: newStatus,
    updatedAt: now,
  };

  if (doc.status === "Paid") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Paid invoices cannot be reverted directly. Use a payment reversal/adjustment event.",
    });
  }

  await collection<InvoiceDocument>(db, "invoices").updateOne(
    { _id: key },
    { $set: updates }
  );

  if (newStatus === "Cancelled") {
    await releaseBilledTimeEntries(db, doc);
  }

  return getInvoice(idValue, actor);
}

export async function listInvoicePayments(invoiceId: string, actor: User) {
  assertPermission(actor, "invoices.read");
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const invKey = recordId(invoiceId);
  const inv = await collection<InvoiceDocument>(db, "invoices").findOne({
    _id: invKey,
    ...orgFilter(actor),
  });
  if (!inv) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found." });
  }
  const rows = await collection<InvoicePaymentDocument>(db, "invoicePayments")
    .find({ invoiceId: invKey, ...orgFilter(actor) })
    .sort({ recordedAt: -1 })
    .toArray();
  return rows.map(p => ({
    id: id(p._id),
    invoiceId: id(p.invoiceId),
    amount: p.amount,
    currency: p.currency,
    paymentDate: p.paymentDate,
    method: p.method,
    reference: p.reference,
    note: p.note,
    recordedBy: id(p.recordedBy),
    recordedAt: p.recordedAt.toISOString(),
  }));
}

export async function recordInvoicePayment(
  input: RecordInvoicePaymentInput,
  actor: User
) {
  assertPermission(actor, "invoices.manage");
  const orgObjectId = assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const invKey = recordId(input.invoiceId);
  const reference = input.reference.trim();
  const normalizedReference = reference.toUpperCase();
  if (!reference) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Transaction/reference number is required.",
    });
  }
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Payment amount must be greater than zero.",
    });
  }

  const paymentsCol = collection<InvoicePaymentDocument>(db, "invoicePayments");
  // Ensure database-level uniqueness on (organizationId, invoiceId, normalizedReference)
  await paymentsCol
    .createIndex(
      { organizationId: 1, invoiceId: 1, normalizedReference: 1 },
      { unique: true, sparse: true, name: "uniq_org_invoice_payment_ref" }
    )
    .catch(() => undefined);

  try {
    return await withOptionalTransaction(async session => {
      const opts = session ? { session } : undefined;
      const inv = await collection<InvoiceDocument>(db, "invoices").findOne(
        { _id: invKey, organizationId: orgObjectId },
        opts
      );
      if (!inv) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Invoice not found.",
        });
      }
      if (inv.status === "Cancelled") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Cannot record a payment against a cancelled invoice.",
        });
      }
      if (inv.dueDate < inv.issueDate) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Cannot record payment on an invoice with invalid dates (due date before issue date). Correct the invoice dates first.",
        });
      }
      if (input.currency !== inv.currency) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Payment currency (${input.currency}) must match invoice currency (${inv.currency}).`,
        });
      }

      const duplicate = await paymentsCol.findOne(
        {
          organizationId: orgObjectId,
          invoiceId: invKey,
          $or: [{ normalizedReference }, { reference }],
        },
        opts
      );
      if (duplicate) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `A payment with reference "${reference}" has already been recorded for this invoice.`,
        });
      }

      const existing = await paymentsCol
        .find({ invoiceId: invKey, organizationId: orgObjectId }, opts)
        .toArray();
      const alreadyPaid = existing.reduce((sum, p) => sum + p.amount, 0);
      const remaining = Math.round((inv.total - alreadyPaid) * 100) / 100;
      if (amount > remaining + 0.01) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Payment (${amount} ${inv.currency}) exceeds remaining invoice balance (${remaining} ${inv.currency}).`,
        });
      }

      const now = new Date();
      const paymentDoc: InvoicePaymentDocument = {
        _id: new ObjectId(),
        organizationId: orgObjectId,
        invoiceId: invKey,
        amount,
        currency: inv.currency,
        paymentDate: input.paymentDate,
        method: input.method,
        reference,
        normalizedReference,
        note: input.note?.trim() || null,
        recordedBy: recordId(actor.id),
        recordedAt: now,
      };
      await paymentsCol.insertOne(paymentDoc, opts);

      const newTotalPaid = Math.round((alreadyPaid + amount) * 100) / 100;
      const isPaidInFull = newTotalPaid >= inv.total - 0.01;
      await collection<InvoiceDocument>(db, "invoices").updateOne(
        { _id: invKey, organizationId: orgObjectId },
        {
          $set: isPaidInFull
            ? { status: "Paid", paidAt: now, updatedAt: now }
            : { updatedAt: now },
        },
        opts
      );

      await db.collection("auditLogs").insertOne(
        {
          _id: new ObjectId(),
          organizationId: orgObjectId,
          actorId: recordId(actor.id),
          actorRole: actor.role,
          action: "invoice.payment_recorded",
          targetType: "invoice",
          targetId: invKey,
          previousState: { status: inv.status, paidAmount: alreadyPaid },
          newState: {
            status: isPaidInFull ? "Paid" : inv.status,
            paidAmount: newTotalPaid,
            paymentId: paymentDoc._id.toHexString(),
            currency: inv.currency,
          },
          metadata: { reference, normalizedReference, method: input.method },
          createdAt: now,
        },
        opts
      );

      return {
        payment: {
          id: id(paymentDoc._id),
          invoiceId: input.invoiceId,
          amount: paymentDoc.amount,
          currency: paymentDoc.currency,
          paymentDate: paymentDoc.paymentDate,
          method: paymentDoc.method,
          reference: paymentDoc.reference,
          note: paymentDoc.note,
          recordedBy: actor.id,
          recordedAt: now.toISOString(),
        },
        invoiceStatus: isPaidInFull ? ("Paid" as InvoiceStatus) : inv.status,
        totalPaid: newTotalPaid,
        remainingBalance: Math.max(
          0,
          Math.round((inv.total - newTotalPaid) * 100) / 100
        ),
      };
    });
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: number }).code === 11000
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `A payment with reference "${reference}" has already been recorded for this invoice.`,
      });
    }
    throw err;
  }
}

export async function correctInvoiceDates(
  input: {
    invoiceId: string;
    issueDate: string;
    dueDate: string;
    reason: string;
  },
  actor: User
): Promise<Invoice> {
  assertPermission(actor, "invoices.manage");
  const orgObjectId = assertFinancialOrgScope(actor);
  assertValidInvoiceDates(input.issueDate, input.dueDate);
  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A reason (at least 5 characters) is required to audit date corrections.",
    });
  }
  const db = await requireMongoDb();
  const key = recordId(input.invoiceId);

  await withOptionalTransaction(async session => {
    const opts = session ? { session } : undefined;
    const existing = await collection<InvoiceDocument>(db, "invoices").findOne(
      { _id: key, organizationId: orgObjectId },
      opts
    );
    if (!existing) {
      throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found." });
    }
    if (existing.status === "Cancelled") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Cannot correct dates on a cancelled invoice.",
      });
    }

    const now = new Date();
    await collection<InvoiceDocument>(db, "invoices").updateOne(
      { _id: key, organizationId: orgObjectId },
      {
        $set: {
          issueDate: input.issueDate,
          dueDate: input.dueDate,
          updatedAt: now,
        },
      },
      opts
    );

    await db.collection("auditLogs").insertOne(
      {
        _id: new ObjectId(),
        organizationId: orgObjectId,
        actorId: recordId(actor.id),
        actorRole: actor.role,
        action: "invoice.dates_corrected",
        targetType: "invoice",
        targetId: key,
        previousState: {
          issueDate: existing.issueDate,
          dueDate: existing.dueDate,
        },
        newState: {
          issueDate: input.issueDate,
          dueDate: input.dueDate,
        },
        metadata: { reason },
        createdAt: now,
      },
      opts
    );
  });

  return getInvoice(input.invoiceId, actor);
}

export async function deleteInvoice(
  idValue: string,
  actor: User
): Promise<{ success: boolean }> {
  assertPermission(actor, "invoices.manage");
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const key = recordId(idValue);

  const doc = await collection<InvoiceDocument>(db, "invoices").findOne({
    _id: key,
    ...orgFilter(actor),
  });
  if (!doc)
    throw new TRPCError({ code: "NOT_FOUND", message: "Invoice not found." });

  if (doc.status !== "Draft") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Only Draft invoices can be deleted. Mark as Cancelled instead to preserve financial records.",
    });
  }

  await collection<InvoiceDocument>(db, "invoices").deleteOne({ _id: key });
  await releaseBilledTimeEntries(db, doc);
  return { success: true };
}

export async function invoiceMetrics(actor: User): Promise<{
  currencies: Record<
    CurrencyCode,
    {
      totalInvoiced: number;
      totalPaid: number;
      totalOutstanding: number;
      totalOverdue: number;
      counts: {
        draft: number;
        sent: number;
        paid: number;
        overdue: number;
        cancelled: number;
      };
    }
  >;
  counts: {
    draft: number;
    sent: number;
    paid: number;
    overdue: number;
    cancelled: number;
  };
}> {
  assertPermission(actor, "invoices.read");
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();

  const invoices = await collection<InvoiceDocument>(db, "invoices")
    .find({ ...orgFilter(actor) })
    .toArray();

  const today = new Date().toISOString().split("T")[0];

  const defaultCounts = () => ({
    draft: 0,
    sent: 0,
    paid: 0,
    overdue: 0,
    cancelled: 0,
  });

  const defaultCurrencyStats = () => ({
    totalInvoiced: 0,
    totalPaid: 0,
    totalOutstanding: 0,
    totalOverdue: 0,
    counts: defaultCounts(),
  });

  const currencies: Record<
    CurrencyCode,
    ReturnType<typeof defaultCurrencyStats>
  > = {
    USD: defaultCurrencyStats(),
    EUR: defaultCurrencyStats(),
    GBP: defaultCurrencyStats(),
    INR: defaultCurrencyStats(),
  };

  const counts = defaultCounts();

  const invoiceIds = invoices.map(inv => inv._id);
  const paymentAgg =
    invoiceIds.length > 0
      ? await collection<InvoicePaymentDocument>(db, "invoicePayments")
          .aggregate<{ _id: ObjectId; totalPaid: number }>([
            { $match: { invoiceId: { $in: invoiceIds }, ...orgFilter(actor) } },
            { $group: { _id: "$invoiceId", totalPaid: { $sum: "$amount" } } },
          ])
          .toArray()
      : [];
  const paidByInvoiceId = new Map(
    paymentAgg.map(row => [
      row._id.toHexString(),
      Math.round(row.totalPaid * 100) / 100,
    ])
  );

  for (const inv of invoices) {
    const curr = inv.currency || "USD";
    if (!currencies[curr]) currencies[curr] = defaultCurrencyStats();

    const paidForInvoice = Math.min(
      inv.total,
      paidByInvoiceId.get(inv._id.toHexString()) ?? 0
    );
    const remainingForInvoice = Math.max(
      0,
      Math.round((inv.total - paidForInvoice) * 100) / 100
    );

    if (inv.status === "Draft") {
      counts.draft++;
      currencies[curr].counts.draft++;
    } else if (inv.status === "Sent") {
      counts.sent++;
      currencies[curr].counts.sent++;
      currencies[curr].totalInvoiced += inv.total;
      currencies[curr].totalPaid += paidForInvoice;
      currencies[curr].totalOutstanding += remainingForInvoice;
      if (inv.dueDate < today && remainingForInvoice > 0) {
        currencies[curr].totalOverdue += remainingForInvoice;
        counts.overdue++;
        currencies[curr].counts.overdue++;
      }
    } else if (inv.status === "Paid") {
      counts.paid++;
      currencies[curr].counts.paid++;
      currencies[curr].totalInvoiced += inv.total;
      currencies[curr].totalPaid += inv.total;
    } else if (inv.status === "Overdue") {
      counts.overdue++;
      currencies[curr].counts.overdue++;
      currencies[curr].totalInvoiced += inv.total;
      currencies[curr].totalPaid += paidForInvoice;
      currencies[curr].totalOutstanding += remainingForInvoice;
      currencies[curr].totalOverdue += remainingForInvoice;
    } else if (inv.status === "Cancelled") {
      counts.cancelled++;
      currencies[curr].counts.cancelled++;
    }
  }

  for (const stats of Object.values(currencies)) {
    stats.totalInvoiced = Math.round(stats.totalInvoiced * 100) / 100;
    stats.totalPaid = Math.round(stats.totalPaid * 100) / 100;
    stats.totalOutstanding = Math.round(stats.totalOutstanding * 100) / 100;
    stats.totalOverdue = Math.round(stats.totalOverdue * 100) / 100;
  }

  return { currencies, counts };
}
