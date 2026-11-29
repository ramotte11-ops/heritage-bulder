/** A database error proves absence. A stale API schema cache does not. */
export function isMissingPremiumColumn(
  error: { code?: string; message?: string } | null,
  column: "complete_until" | "complete_recovery_until",
): boolean {
  return error?.code === "42703" && new RegExp(`\\b${column}\\b`, "u").test(error.message ?? "");
}
