/**
 * Update this constant with your organization's support email address.
 */
export const SUPPORT_EMAIL = "support@workfloww.ai";

export const OTHER_DELETION_REASON = "Other (please specify)";

export const DELETION_REASONS = [
  "I no longer use this app",
  "Privacy or data concerns",
  "Switching to another account",
  "Too many notifications",
  OTHER_DELETION_REASON,
] as const;

export interface DeletionRequestUserInfo {
  userId?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
}

export interface DeletionMailtoPayload {
  reason: string;
  details?: string;
  user: DeletionRequestUserInfo;
  supportEmail?: string;
}

/**
 * Validates that a reason is chosen, and that custom details are non-empty
 * whenever the "Other" option is selected.
 */
export function validateDeletionForm(
  selectedReason: string | null,
  details: string
): boolean {
  if (!selectedReason) return false;
  if (selectedReason === OTHER_DELETION_REASON) {
    return details.trim().length > 0;
  }
  return true;
}

/**
 * Builds a properly encoded `mailto:` URL containing the user's account
 * metadata, selected deletion reason, and optional additional details.
 */
export function buildAccountDeletionMailtoUrl({
  reason,
  details = "",
  user,
  supportEmail = SUPPORT_EMAIL,
}: DeletionMailtoPayload): string {
  const displayName = user.name?.trim() || "User";
  const subject = `Account Deletion Request - ${displayName}`;
  const trimmedDetails = details.trim() || "—";

  const bodyLines = [
    "Hello Support Team,",
    "",
    "I would like to request the deletion of my account. Please find my details below:",
    "",
    `User ID: ${user.userId?.trim() || "—"}`,
    `Name: ${user.name?.trim() || "—"}`,
    `Email: ${user.email?.trim() || "—"}`,
    `Phone: ${user.phone?.trim() || "—"}`,
    `Company: ${user.company?.trim() || "—"}`,
    `Reason: ${reason}`,
    `Additional Details: ${trimmedDetails}`,
    "",
    "Please let me know once this request is processed or if you need any further verification.",
  ];

  const body = bodyLines.join("\n");
  return `mailto:${supportEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
