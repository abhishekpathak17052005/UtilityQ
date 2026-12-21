import { TRPCError } from "@trpc/server";
import { ObjectId } from "mongodb";
import {
  collection,
  requireMongoDb,
  type ConsultantDocument,
  type CurrencyCode,
  type ProjectDocument,
  type TimeEntryDocument,
} from "./mongo";
import { assertPermission, orgFilter } from "./authorization";
import type { User } from "./types";
import {
  assertFinancialOrgScope,
  idToString as id,
  parseRecordId as recordId,
  withOptionalTransaction,
} from "./dbHelpers";

export type CurrencyResolutionAction =
  | "confirm_original"
  | "explicit_conversion"
  | "keep_quarantined"
  | "return_to_draft";

export interface QuarantinedCurrencyEntry {
  id: string;
  consultantId: string;
  consultantName: string;
  projectId: string;
  projectName: string;
  workDate: string;
  hours: number;
  status: string;
  billingRateSnapshot: number | null;
  entryCurrency: CurrencyCode | null;
  consultantCurrency: CurrencyCode | null;
  projectCurrency: CurrencyCode | null;
  classification:
    | "missing_snapshot_currency"
    | "consultant_project_mismatch"
    | "requires_manual_repair";
  reason: string;
  currencyQuarantined: boolean;
}

export interface RepairTimeEntryCurrencyInput {
  timeEntryId: string;
  resolution: CurrencyResolutionAction;
  authoritativeCurrency?: CurrencyCode;
  sourceCurrency?: CurrencyCode;
  targetCurrency?: CurrencyCode;
  exchangeRate?: number;
  exchangeRateSource?: string;
  effectiveDate?: string;
  reason: string;
  confirmed: boolean;
}

type EnrichedTimeEntry = TimeEntryDocument & {
  currencyQuarantined?: boolean;
  currencyRepairHistory?: Array<{
    resolution: CurrencyResolutionAction;
    targetCurrency?: CurrencyCode;
    repairedAt: Date;
    repairedBy: ObjectId;
  }>;
  currencyConversion?: {
    sourceCurrency: CurrencyCode;
    targetCurrency: CurrencyCode;
    exchangeRate: number;
    exchangeRateSource: string;
    effectiveDate: string;
    originalRate: number;
    convertedRate: number;
    convertedAt: Date;
    convertedBy: ObjectId;
  };
};

export async function listQuarantinedCurrencyEntries(
  actor: User
): Promise<QuarantinedCurrencyEntry[]> {
  assertPermission(actor, "billing.approve");
  assertFinancialOrgScope(actor);
  const db = await requireMongoDb();
  const scope = orgFilter(actor);

  const [entries, consultants, projects] = await Promise.all([
    collection<EnrichedTimeEntry>(db, "timeEntries")
      .find(scope)
      .sort({ workDate: -1, createdAt: -1 })
      .toArray(),
    collection<ConsultantDocument>(db, "consultants").find(scope).toArray(),
    collection<ProjectDocument>(db, "projects").find(scope).toArray(),
  ]);

  const consultantMap = new Map(consultants.map(c => [id(c._id), c]));
  const projectMap = new Map(projects.map(p => [id(p._id), p]));

  const results: QuarantinedCurrencyEntry[] = [];

  for (const entry of entries) {
    const consultant = consultantMap.get(id(entry.consultantId));
    const project = projectMap.get(id(entry.projectId));
    const cCurr = consultant?.currency ?? null;
    const pCurr = project?.billingCurrency ?? null;
    const eCurr = entry.currency ?? null;

    let classification: QuarantinedCurrencyEntry["classification"] | null = null;
    let reason = "";

    if (!eCurr) {
      classification = "missing_snapshot_currency";
      reason = "Time entry is missing an explicit ISO currency snapshot.";
    } else if (cCurr && pCurr && cCurr !== pCurr && !entry.currencyConversion) {
      classification = "consultant_project_mismatch";
      reason = `Consultant currency (${cCurr}) does not match project currency (${pCurr}).`;
    } else if (
      ((cCurr && eCurr !== cCurr) || (pCurr && eCurr !== pCurr)) &&
      !entry.currencyConversion
    ) {
      classification = "requires_manual_repair";
      reason = `Entry currency (${eCurr}) diverges from consultant (${cCurr ?? "unset"}) or project (${pCurr ?? "unset"}).`;
    } else if (entry.currencyQuarantined) {
      classification = "requires_manual_repair";
      reason = "Flagged as manually quarantined pending Finance resolution.";
    }

    if (classification) {
      results.push({
        id: id(entry._id),
        consultantId: id(entry.consultantId),
        consultantName: consultant
          ? `${consultant.firstName} ${consultant.lastName}`
          : "Unknown Consultant",
        projectId: id(entry.projectId),
        projectName: project?.name ?? "Unknown Project",
        workDate: entry.workDate,
        hours: entry.hours,
        status: entry.status,
        billingRateSnapshot: entry.billingRateSnapshot ?? null,
        entryCurrency: eCurr,
        consultantCurrency: cCurr,
        projectCurrency: pCurr,
        classification,
        reason,
        currencyQuarantined: Boolean(entry.currencyQuarantined),
      });
    }
  }

  return results;
}

export async function repairTimeEntryCurrency(
  input: RepairTimeEntryCurrencyInput,
  actor: User
) {
  assertPermission(actor, "billing.approve");
  const orgObjectId = assertFinancialOrgScope(actor);

  if (!input.confirmed) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Finance confirmation is required before modifying currency records.",
    });
  }

  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Provide an audit reason of at least 5 characters.",
    });
  }

  const db = await requireMongoDb();
  const key = recordId(input.timeEntryId);
  const entry = await collection<EnrichedTimeEntry>(db, "timeEntries").findOne({
    _id: key,
    organizationId: orgObjectId,
  });

  if (!entry) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Time entry not found." });
  }

  // CR-07: Never mutate approved, rejected, or already-invoiced historical entries
  if (entry.status !== "Draft" && entry.status !== "Submitted") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Cannot repair currency on an entry with status "${entry.status}". Only Draft or Submitted entries can be repaired.`,
    });
  }
  if (entry.billedInvoiceId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Cannot repair currency on an entry that has already been invoiced.",
    });
  }

  // Check duplicate identical conversion FIRST so retries return CONFLICT (idempotency)
  if (
    input.resolution === "explicit_conversion" &&
    entry.currencyConversion &&
    entry.currencyConversion.sourceCurrency === input.sourceCurrency &&
    entry.currencyConversion.targetCurrency === input.targetCurrency &&
    entry.currencyConversion.exchangeRate === input.exchangeRate
  ) {
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "This exact currency conversion has already been applied to this entry.",
    });
  }

  // CR-01: Verify sourceCurrency matches stored entry currency when converting
  if (
    input.resolution === "explicit_conversion" &&
    entry.currency &&
    input.sourceCurrency &&
    input.sourceCurrency !== entry.currency
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Source currency (${input.sourceCurrency}) does not match stored entry currency (${entry.currency}).`,
    });
  }

  // CR-01: Require entry to actually be quarantined or mismatched
  const [consultant, project] = await Promise.all([
    collection<ConsultantDocument>(db, "consultants").findOne({
      _id: entry.consultantId,
      organizationId: orgObjectId,
    }),
    collection<ProjectDocument>(db, "projects").findOne({
      _id: entry.projectId,
      organizationId: orgObjectId,
    }),
  ]);
  const isMismatched =
    !entry.currency ||
    Boolean(entry.currencyQuarantined) ||
    Boolean(
      consultant?.currency &&
        project?.billingCurrency &&
        consultant.currency !== project.billingCurrency
    ) ||
    Boolean(consultant?.currency && entry.currency !== consultant.currency) ||
    Boolean(project?.billingCurrency && entry.currency !== project.billingCurrency);

  if (!isMismatched) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Only quarantined or currency-mismatched entries can be repaired.",
    });
  }

  const now = new Date();
  const actorId = recordId(actor.id);
  const oldSnapshot = {
    billingRateSnapshot: entry.billingRateSnapshot ?? null,
    currency: entry.currency ?? null,
    status: entry.status,
    currencyQuarantined: Boolean(entry.currencyQuarantined),
  };

  let setFields: Record<string, unknown> = { updatedAt: now };
  let newSnapshot: Record<string, unknown> = { ...oldSnapshot };

  if (input.resolution === "confirm_original") {
    if (!input.authoritativeCurrency) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Select the authoritative ISO currency to confirm.",
      });
    }
    if (
      !entry.currencyQuarantined &&
      entry.currency === input.authoritativeCurrency &&
      entry.currencyRepairHistory?.some(
        r =>
          r.resolution === "confirm_original" &&
          r.targetCurrency === input.authoritativeCurrency
      )
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "This entry was already confirmed with that authoritative currency.",
      });
    }
    setFields = {
      ...setFields,
      currency: input.authoritativeCurrency,
      currencyQuarantined: false,
    };
    newSnapshot = {
      ...newSnapshot,
      currency: input.authoritativeCurrency,
      currencyQuarantined: false,
    };
  } else if (input.resolution === "explicit_conversion") {
    if (
      !input.sourceCurrency ||
      !input.targetCurrency ||
      !input.exchangeRate ||
      !Number.isFinite(input.exchangeRate) ||
      input.exchangeRate <= 0 ||
      !input.exchangeRateSource?.trim() ||
      !input.effectiveDate?.trim()
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Explicit conversion requires source currency, target currency, positive exchange rate, rate source, and effective date.",
      });
    }
    if (
      input.sourceCurrency !== input.targetCurrency &&
      Math.abs(input.exchangeRate - 1) < 1e-9
    ) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          "Refusing 1:1 exchange rate between different currencies. Enter a verified market exchange rate.",
      });
    }
    if (
      entry.currencyConversion &&
      entry.currencyConversion.sourceCurrency === input.sourceCurrency &&
      entry.currencyConversion.targetCurrency === input.targetCurrency &&
      entry.currencyConversion.exchangeRate === input.exchangeRate
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "This exact currency conversion has already been applied to this entry.",
      });
    }

    const originalRate = Number(entry.billingRateSnapshot ?? 0);
    const convertedRate =
      Math.round(originalRate * input.exchangeRate * 100) / 100;

    setFields = {
      ...setFields,
      currency: input.targetCurrency,
      billingRateSnapshot: convertedRate,
      currencyQuarantined: false,
      currencyConversion: {
        sourceCurrency: input.sourceCurrency,
        targetCurrency: input.targetCurrency,
        exchangeRate: input.exchangeRate,
        exchangeRateSource: input.exchangeRateSource.trim(),
        effectiveDate: input.effectiveDate.trim(),
        originalRate,
        convertedRate,
        convertedAt: now,
        convertedBy: actorId,
      },
    };
    newSnapshot = {
      ...newSnapshot,
      currency: input.targetCurrency,
      billingRateSnapshot: convertedRate,
      currencyQuarantined: false,
      exchangeRate: input.exchangeRate,
      exchangeRateSource: input.exchangeRateSource.trim(),
    };
  } else if (input.resolution === "keep_quarantined") {
    setFields = {
      ...setFields,
      currencyQuarantined: true,
    };
    newSnapshot = {
      ...newSnapshot,
      currencyQuarantined: true,
    };
  } else if (input.resolution === "return_to_draft") {
    if (entry.status !== "Submitted") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Only Submitted entries can be returned to Draft.",
      });
    }
    setFields = {
      ...setFields,
      status: "Draft",
      currencyQuarantined: true,
    };
    newSnapshot = {
      ...newSnapshot,
      status: "Draft",
      currencyQuarantined: true,
    };
  }

  await withOptionalTransaction(async session => {
    const opts = session ? { session } : undefined;
    await collection<EnrichedTimeEntry>(db, "timeEntries").updateOne(
      {
        _id: key,
        organizationId: orgObjectId,
        status: { $in: ["Draft", "Submitted"] },
        $or: [
          { billedInvoiceId: null },
          { billedInvoiceId: { $exists: false } },
        ],
      },
      {
        $set: setFields,
        $push: {
          currencyRepairHistory: {
            resolution: input.resolution,
            targetCurrency:
              input.targetCurrency ?? input.authoritativeCurrency ?? undefined,
            repairedAt: now,
            repairedBy: actorId,
          },
        },
      },
      opts
    );

    await db.collection("auditLogs").insertOne(
      {
        _id: new ObjectId(),
        organizationId: orgObjectId,
        actorId,
        actorRole: actor.role,
        action: "time_entry.currency_repaired",
        targetType: "timeEntry",
        targetId: key,
        previousState: oldSnapshot,
        newState: newSnapshot,
        metadata: {
          resolution: input.resolution,
          reason,
          exchangeRateSource: input.exchangeRateSource?.trim() || null,
          effectiveDate: input.effectiveDate?.trim() || null,
        },
        createdAt: now,
      },
      opts
    );
  });

  return {
    id: input.timeEntryId,
    resolution: input.resolution,
    previous: oldSnapshot,
    current: newSnapshot,
  };
}
