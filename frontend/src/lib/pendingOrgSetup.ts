export const PENDING_ORG_SETUP_STORAGE_KEY = "uq_pending_org_setup";

export type PendingOrgSetupDraft =
  | {
      mode: "newUser";
      organizationName: string;
      organizationSlug: string;
      description?: string;
      adminName: string;
      adminEmail: string;
      password: string;
    }
  | {
      mode: "existingUser";
      organizationName: string;
      organizationSlug: string;
      description?: string;
      adminName: string;
      adminEmail: string;
    };

export function savePendingOrgSetupDraft(draft: PendingOrgSetupDraft): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    PENDING_ORG_SETUP_STORAGE_KEY,
    JSON.stringify(draft)
  );
}

export function loadPendingOrgSetupDraft(): PendingOrgSetupDraft | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(PENDING_ORG_SETUP_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingOrgSetupDraft;
    if (!parsed || !parsed.organizationName || !parsed.organizationSlug) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingOrgSetupDraft(): void {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(PENDING_ORG_SETUP_STORAGE_KEY);
}
