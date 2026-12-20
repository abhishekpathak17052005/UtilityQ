import { createContext, useContext } from "react";

export type ClientRole =
  | "superadmin"
  | "admin"
  | "manager"
  | "finance"
  | "consultant"
  | "user";
export type ClientPermission =
  | "consultants.read"
  | "consultants.manage"
  | "clients.read"
  | "clients.manage"
  | "projects.read"
  | "projects.manage"
  | "time.read"
  | "time.write"
  | "time.submit"
  | "expenses.approve"
  | "expenses.read"
  | "expenses.write"
  | "expenses.self"
  | "invoices.read"
  | "invoices.manage"
  | "billing.approve"
  | "metrics.utilization"
  | "metrics.financial"
  | "users.manage"
  | "platform.manage";

const permissions: Record<ClientRole, readonly ClientPermission[]> = {
  superadmin: [
    "consultants.read",
    "consultants.manage",
    "clients.read",
    "clients.manage",
    "projects.read",
    "projects.manage",
    "time.read",
    "time.write",
    "time.submit",
    "expenses.approve",
    "expenses.read",
    "expenses.write",
    "invoices.read",
    "invoices.manage",
    "billing.approve",
    "metrics.utilization",
    "metrics.financial",
    "users.manage",
    "platform.manage",
  ],
  admin: [
    "consultants.read",
    "consultants.manage",
    "clients.read",
    "projects.read",
    "users.manage",
  ],
  manager: [
    "consultants.read",
    "consultants.manage",
    "clients.read",
    "clients.manage",
    "projects.read",
    "projects.manage",
    "time.read",
    "time.write",
    "time.submit",
    "expenses.approve",
    "expenses.read",
    "metrics.utilization",
  ],
  finance: [
    "consultants.read",
    "clients.read",
    "clients.manage",
    "projects.read",
    "projects.manage",
    "time.read",
    "expenses.approve",
    "expenses.read",
    "expenses.write",
    "billing.approve",
    "metrics.utilization",
    "metrics.financial",
    "invoices.read",
    "invoices.manage",
  ],
  consultant: ["consultants.read", "time.read", "expenses.read", "expenses.self", "metrics.utilization"],
  user: [],
};

export function permissionsForRole(
  role: ClientRole | undefined
): readonly ClientPermission[] {
  return role ? (permissions[role] ?? []) : [];
}

export function roleHasPermission(
  role: ClientRole | undefined,
  permission: ClientPermission
) {
  return permissionsForRole(role).includes(permission);
}

export type MembershipStatus = "active" | "pending" | "rejected" | "unassigned";

export interface AuthUser {
  id: string;
  employeeId?: string;
  openId?: string;
  name: string | null;
  email: string | null;
  role: ClientRole;
  status?: "active" | "disabled";
  membershipStatus?: MembershipStatus;
  organizationId?: string | null;
  consultantId: string | null;
}

const AuthContext = createContext<{
  user: AuthUser | null;
  loading: boolean;
  refresh?: () => Promise<AuthUser | null>;
  logout?: () => Promise<void>;
}>({ user: null, loading: true });

export const AuthProvider = AuthContext.Provider;

export function useAuth() {
  const value = useContext(AuthContext);
  const isActive = Boolean(
    value.user &&
    (!value.user.membershipStatus ||
      value.user.membershipStatus === "active") &&
    value.user.status !== "disabled"
  );
  return {
    ...value,
    isActive,
    can: (permission: ClientPermission) =>
      Boolean(
        isActive && value.user && roleHasPermission(value.user.role, permission)
      ),
  };
}
