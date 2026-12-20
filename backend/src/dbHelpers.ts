import { TRPCError } from "@trpc/server";
import type { ClientSession, Filter, ObjectId } from "mongodb";
import { getMongoClient, objectId } from "./mongo";
import type { User } from "./types";

export function idToString(value: ObjectId): string {
  return value.toHexString();
}

export function parseRecordId(value: string): ObjectId {
  try {
    return objectId(value);
  } catch {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "A valid record identifier is required.",
    });
  }
}

export function orgScopeFilter(actor?: User): Filter<any> {
  if (actor?.organizationId) {
    return { organizationId: parseRecordId(actor.organizationId) };
  }
  return {};
}

/**
 * CR-04: Tenant financial operations ALWAYS require an active organization scope,
 * including for platform superadmins. Unscoped global financial queries/mutations
 * are rejected with FORBIDDEN.
 */
export function assertFinancialOrgScope(actor: User): ObjectId {
  if (!actor.organizationId) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "An active organization scope is required for financial operations. Select an organization first.",
    });
  }
  return parseRecordId(actor.organizationId);
}

/**
 * Executes a callback inside a MongoDB multi-document transaction when running
 * on a replica set (e.g., MongoDB Atlas / production), ensuring atomic writes
 * across primary records and auditLogs.
 */
export async function withOptionalTransaction<T>(
  fn: (session?: ClientSession) => Promise<T>
): Promise<T> {
  const client = await getMongoClient();
  if (!client) return fn(undefined);

  let supportsTx = false;
  try {
    const status = await client.db().admin().serverStatus();
    supportsTx = Boolean(status?.repl);
  } catch {
    supportsTx = false;
  }

  if (!supportsTx) return fn(undefined);

  const session = client.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
