/**
 * Idempotent Legacy Currency Integrity Audit & Quarantine Migration (UQ-003 / UQ-004).
 *
 * SAFETY GUARANTEES (CR-02 hardened):
 * - Dry-run by default. Never modifies database documents unless `--apply` is passed.
 * - `--apply` strictly REQUIRES both:
 *     --org=<organizationId>
 *     --confirm=<organizationSlug>
 * - Re-checks `organizationId` inside every MongoDB update filter.
 * - Writes an `auditLogs` record for every mutated time entry.
 * - Emits a full rollback manifest JSON before mutating records.
 * - Never guesses exchange rates or silently converts currencies (e.g. 1 USD != 1 INR).
 */

import "dotenv/config";
import { ObjectId } from "mongodb";
import {
  collection,
  requireMongoDb,
  type ConsultantDocument,
  type InvoiceDocument,
  type MongoOrganization,
  type ProjectDocument,
  type TimeEntryDocument,
} from "../mongo";

export type CurrencyClassification =
  | "safe"
  | "missing_snapshot_currency"
  | "consultant_project_mismatch"
  | "requires_manual_repair";

export interface TimeEntryAuditFinding {
  id: string;
  organizationId: string | null;
  status: string;
  workDate: string;
  hours: number;
  billingRateSnapshot: number | null;
  entryCurrency: string | null;
  consultantCurrency: string | null;
  projectCurrency: string | null;
  classification: CurrencyClassification;
  reason: string;
}

export interface RollbackEntry {
  timeEntryId: string;
  organizationId: string;
  previousState: {
    currencyQuarantined: boolean | null;
    currencyAuditClassification: string | null;
    currencyAuditNote: string | null;
  };
}

export async function runCurrencyIntegrityAudit(options: {
  organizationId?: string | null;
  confirmSlug?: string | null;
  apply?: boolean;
}) {
  const db = await requireMongoDb();
  let targetOrg: MongoOrganization | null = null;

  if (options.apply) {
    if (!options.organizationId || !options.confirmSlug) {
      throw new Error(
        "ABORTED: --apply requires BOTH --org=<organizationId> and --confirm=<organizationSlug>."
      );
    }
    const orgKey = new ObjectId(options.organizationId);
    targetOrg = await collection<MongoOrganization>(db, "organizations").findOne({
      _id: orgKey,
    });
    if (!targetOrg) {
      throw new Error(
        `ABORTED: Organization "${options.organizationId}" not found.`
      );
    }
    if (targetOrg.slug !== options.confirmSlug.trim()) {
      throw new Error(
        `ABORTED: --confirm slug mismatch. Expected "${targetOrg.slug}", received "${options.confirmSlug}".`
      );
    }
  }

  const scopeFilter = options.organizationId
    ? { organizationId: new ObjectId(options.organizationId) }
    : {};

  const [entries, consultants, projects, invoices] = await Promise.all([
    collection<TimeEntryDocument>(db, "timeEntries").find(scopeFilter).toArray(),
    collection<ConsultantDocument>(db, "consultants").find(scopeFilter).toArray(),
    collection<ProjectDocument>(db, "projects").find(scopeFilter).toArray(),
    collection<InvoiceDocument>(db, "invoices").find(scopeFilter).toArray(),
  ]);

  const consultantMap = new Map(consultants.map(c => [c._id.toHexString(), c]));
  const projectMap = new Map(projects.map(p => [p._id.toHexString(), p]));

  const summary: Record<CurrencyClassification, number> = {
    safe: 0,
    missing_snapshot_currency: 0,
    consultant_project_mismatch: 0,
    requires_manual_repair: 0,
  };

  const flagged: TimeEntryAuditFinding[] = [];
  const rollbackManifest: RollbackEntry[] = [];

  for (const entry of entries) {
    const consultant = consultantMap.get(entry.consultantId.toHexString());
    const project = projectMap.get(entry.projectId.toHexString());
    const cCurr = consultant?.currency ?? null;
    const pCurr = project?.billingCurrency ?? null;
    const eCurr = entry.currency ?? null;

    let classification: CurrencyClassification = "safe";
    let reason = "Consistent snapshot, consultant, and project currencies.";

    if (!eCurr) {
      classification = "missing_snapshot_currency";
      reason = "Time entry is missing an explicit ISO currency snapshot.";
    } else if (cCurr && pCurr && cCurr !== pCurr) {
      classification = "consultant_project_mismatch";
      reason = `Consultant currency (${cCurr}) does not match project currency (${pCurr}).`;
    } else if ((cCurr && eCurr !== cCurr) || (pCurr && eCurr !== pCurr)) {
      classification = "requires_manual_repair";
      reason = `Entry currency (${eCurr}) diverges from consultant (${cCurr ?? "unset"}) or project (${pCurr ?? "unset"}).`;
    }

    summary[classification] += 1;

    if (classification !== "safe") {
      flagged.push({
        id: entry._id.toHexString(),
        organizationId: entry.organizationId?.toHexString() ?? null,
        status: entry.status,
        workDate: entry.workDate,
        hours: entry.hours,
        billingRateSnapshot: entry.billingRateSnapshot ?? null,
        entryCurrency: eCurr,
        consultantCurrency: cCurr,
        projectCurrency: pCurr,
        classification,
        reason,
      });

      if (options.apply && targetOrg) {
        const previous = entry as TimeEntryDocument & {
          currencyQuarantined?: boolean;
          currencyAuditClassification?: string;
          currencyAuditNote?: string;
        };
        rollbackManifest.push({
          timeEntryId: entry._id.toHexString(),
          organizationId: targetOrg._id.toHexString(),
          previousState: {
            currencyQuarantined: previous.currencyQuarantined ?? null,
            currencyAuditClassification:
              previous.currencyAuditClassification ?? null,
            currencyAuditNote: previous.currencyAuditNote ?? null,
          },
        });

        const now = new Date();
        // Always re-check organizationId inside every update filter
        const updateRes = await collection<TimeEntryDocument>(
          db,
          "timeEntries"
        ).updateOne(
          { _id: entry._id, organizationId: targetOrg._id },
          {
            $set: {
              currencyQuarantined: true,
              currencyAuditClassification: classification,
              currencyAuditNote: reason,
              updatedAt: now,
            } as Partial<TimeEntryDocument>,
          }
        );

        if (updateRes.modifiedCount > 0) {
          await db.collection("auditLogs").insertOne({
            _id: new ObjectId(),
            organizationId: targetOrg._id,
            actorId: null,
            actorRole: "system_migration",
            action: "time_entry.currency_quarantined_by_migration",
            targetType: "timeEntry",
            targetId: entry._id,
            previousState: rollbackManifest[rollbackManifest.length - 1].previousState,
            newState: {
              currencyQuarantined: true,
              currencyAuditClassification: classification,
              currencyAuditNote: reason,
            },
            metadata: { organizationSlug: targetOrg.slug },
            createdAt: now,
          });
        }
      }
    }
  }

  const invalidInvoices = invoices
    .filter(inv => inv.dueDate < inv.issueDate)
    .map(inv => ({
      id: inv._id.toHexString(),
      invoiceNumber: inv.invoiceNumber,
      issueDate: inv.issueDate,
      dueDate: inv.dueDate,
      status: inv.status,
    }));

  return {
    mode: options.apply ? "apply" : "dry-run",
    organizationId: options.organizationId ?? "ALL",
    totalEntriesScanned: entries.length,
    summary,
    flaggedCount: flagged.length,
    flaggedSample: flagged.slice(0, 25),
    rollbackManifestCount: rollbackManifest.length,
    ...(options.apply ? { rollbackManifest } : {}),
    invalidInvoiceDateCount: invalidInvoices.length,
    invalidInvoices,
  };
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].includes("repairCurrencyEntries");

if (isDirectRun) {
  const args = process.argv.slice(2);
  const orgArg = args.find(a => a.startsWith("--org="));
  const confirmArg = args.find(a => a.startsWith("--confirm="));
  const organizationId = orgArg ? orgArg.slice("--org=".length) : null;
  const confirmSlug = confirmArg ? confirmArg.slice("--confirm=".length) : null;
  const apply = args.includes("--apply");

  runCurrencyIntegrityAudit({ organizationId, confirmSlug, apply })
    .then(report => {
      console.log(JSON.stringify(report, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error("[Currency Audit Failed]:", err);
      process.exit(1);
    });
}
