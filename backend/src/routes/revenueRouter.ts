import { z } from "zod";
import { router, workspaceProcedure } from "../core/trpc";
import { idToString, orgScopeFilter } from "../dbHelpers";
import {
  collection,
  requireMongoDb,
  type ClientDocument,
  type ConsultantDocument,
  type CurrencyCode,
  type ProjectDocument,
  type TimeEntryDocument,
} from "../mongo";
import type { Filter, ObjectId } from "mongodb";
import { attendanceDateRange, currency } from "./schemas";

interface RevenueTotal {
  _id: { id?: ObjectId; currency: CurrencyCode };
  count: number;
  billableHours: number;
  estimatedRevenue: number;
}

function revenueFilter(
  scope: Filter<TimeEntryDocument>,
  { from, to }: { from: string; to: string }
): Filter<TimeEntryDocument> {
  return {
    ...scope,
    workDate: { $gte: from, $lte: to },
    billingClassification: "Billable",
    status: { $in: ["Submitted", "Approved"] },
    billingRateSnapshot: { $ne: null },
    currency: { $in: currency.options },
  };
}

function revenueTotals(groupId: RevenueTotal["_id"] | Record<string, string>) {
  return {
    $group: {
      _id: groupId,
      count: { $sum: 1 },
      billableHours: { $sum: "$hours" },
      estimatedRevenue: {
        $sum: { $multiply: ["$hours", "$billingRateSnapshot"] },
      },
    },
  };
}

function serializeTotals(rows: RevenueTotal[]) {
  return rows.map(({ _id, ...values }) => ({
    id: _id.id ? idToString(_id.id) : null,
    currency: _id.currency,
    ...values,
  }));
}

export const revenueRouter = router({
  summary: workspaceProcedure("metrics.financial", "revenueAnalytics")
    .input(attendanceDateRange)
    .query(async ({ ctx, input }) => {
      const db = await requireMongoDb();
      const summary = await collection<TimeEntryDocument>(db, "timeEntries")
        .aggregate<{
          currencies: RevenueTotal[];
          clients: RevenueTotal[];
          consultants: RevenueTotal[];
        }>([
          { $match: revenueFilter(orgScopeFilter(ctx.user), input) },
          {
            $facet: {
              currencies: [revenueTotals({ currency: "$currency" })],
              clients: [
                revenueTotals({ id: "$clientId", currency: "$currency" }),
              ],
              consultants: [
                revenueTotals({ id: "$consultantId", currency: "$currency" }),
              ],
            },
          },
        ])
        .next();
      return {
        currencies: serializeTotals(summary?.currencies ?? []),
        clients: serializeTotals(summary?.clients ?? []),
        consultants: serializeTotals(summary?.consultants ?? []),
      };
    }),
  entries: workspaceProcedure("metrics.financial", "revenueAnalytics")
    .input(
      attendanceDateRange.safeExtend({
        page: z.number().int().positive(),
        currency: currency.optional(),
        search: z.string().trim().max(200).optional(),
      })
    )
    .query(async ({ ctx, input }) => {
      const db = await requireMongoDb();
      const scope = orgScopeFilter(ctx.user);
      const filter = revenueFilter(scope, input);
      if (input.currency) filter.currency = input.currency;
      if (input.search) {
        const search = new RegExp(
          input.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          "i"
        );
        const [consultants, clients, projects] = await Promise.all([
          collection<ConsultantDocument>(db, "consultants")
            .find(
              {
                ...scope,
                $expr: {
                  $regexMatch: {
                    input: {
                      $concat: [
                        { $ifNull: ["$firstName", ""] },
                        " ",
                        { $ifNull: ["$lastName", ""] },
                      ],
                    },
                    regex: search,
                  },
                },
              },
              { projection: { _id: 1 } }
            )
            .toArray(),
          collection<ClientDocument>(db, "clients")
            .find({ ...scope, name: search }, { projection: { _id: 1 } })
            .toArray(),
          collection<ProjectDocument>(db, "projects")
            .find({ ...scope, name: search }, { projection: { _id: 1 } })
            .toArray(),
        ]);
        filter.$or = [
          { description: search },
          { consultantId: { $in: consultants.map(row => row._id) } },
          { clientId: { $in: clients.map(row => row._id) } },
          { projectId: { $in: projects.map(row => row._id) } },
        ];
      }

      const entries = collection<TimeEntryDocument>(db, "timeEntries");
      const pageSize = 25;
      const [rows, total] = await Promise.all([
        entries
          .find(filter, {
            projection: {
              consultantId: 1,
              clientId: 1,
              projectId: 1,
              workDate: 1,
              hours: 1,
              billingRateSnapshot: 1,
              currency: 1,
              status: 1,
            },
          })
          .sort({ workDate: -1, _id: -1 })
          .skip((input.page - 1) * pageSize)
          .limit(pageSize)
          .toArray(),
        entries.countDocuments(filter),
      ]);
      return {
        total,
        pageSize,
        items: rows.map(row => ({
          id: idToString(row._id),
          consultantId: idToString(row.consultantId),
          clientId: idToString(row.clientId),
          projectId: idToString(row.projectId),
          workDate: row.workDate,
          hours: row.hours,
          billingRateSnapshot: row.billingRateSnapshot,
          currency: row.currency,
          status: row.status,
        })),
      };
    }),
});
