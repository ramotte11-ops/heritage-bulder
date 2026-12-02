export function isMissingDeletionColumn(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "42703" && /\bpermanently_deleted_at\b/u.test(error.message ?? "");
}
