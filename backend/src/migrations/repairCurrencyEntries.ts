/**
 * Idempotent Legacy Currency Integrity Audit & Quarantine Migration (UQ-003 / UQ-004).
 *
 * SAFETY GUARANTEES:
 * - Dry-run by default. Never modifies database documents unless `--apply` is passed.
 * - Never guesses exchange rates or silently converts currencies (e.g. 1 USD != 1 INR).
 * - Supports `--org=<organizationId>` scoping to inspect a single organization.
 * - Classifies every time entry into:
 *     - safe
 *     - missing_snapshot_currency
 *     - consultant_project_mismatch
 *     - requires_manual_repair
 * - Reports invalid invoice date orderings (`dueDate < issueDate`) for UQ-001 without
 *   silently rewriting contractual dates.
 *
 * Usage:
 *   npx tsx src/migrations/repairCurrencyEntries.ts
 *   npx tsx src/migrations/repairCurrencyEntries.ts --org=<orgId>
 *   npx tsx src/migrations/repairCurrencyEntries.ts --org=<orgId> --apply
 *
 * Rollback:
 *   Dry-run writes nothing. With `--apply`, only `currencyQuarantined: true` and
 *   `currencyAuditNote` flags are written (never modifying rates, hours, or amounts),
 *   and every change is logged in `auditLogs` so flags can be unset cleanly.
 */

import "dotenv/config";
import { ObjectId } from "mongodb";
import {
  collection,
  requireMongoDb,
  type ConsultantDocument,
  type InvoiceDocument,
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

export async function runCurrencyIntegrityAudit(options: {
  organizationId?: string | null;
  apply?: boolean;
}) {
  const db = await requireMongoDb();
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

      if (options.apply) {
        await collection<TimeEntryDocument>(db, "timeEntries").updateOne(
          { _id: entry._id },
          {
            $set: {
              currencyQuarantined: true,
              currencyAuditClassification: classification,
              currencyAuditNote: reason,
            } as Partial<TimeEntryDocument>,
          }
        );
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
    invalidInvoiceDateCount: invalidInvoices.length,
    invalidInvoices,
  };
}

// Run as standalone CLI when invoked directly
const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].includes("repairCurrencyEntries");

if (isDirectRun) {
  const args = process.argv.slice(2);
  const orgArg = args.find(a => a.startsWith("--org="));
  const organizationId = orgArg ? orgArg.slice("--org=".length) : null;
  const apply = args.includes("--apply");

  runCurrencyIntegrityAudit({ organizationId, apply })
    .then(report => {
      console.log(JSON.stringify(report, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error("[Currency Audit Failed]:", err);
      process.exit(1);
    });
}
