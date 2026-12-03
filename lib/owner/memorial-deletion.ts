import type { Language } from "@/config/languages";

export type DeletionKind = "draft" | "published";
export type DeletionOperation = "open" | "send" | "verify" | "confirm" | "cancel";
export type DeletionReply =
  | { outcome: "opened"; intent: string }
  | { outcome: "sent" | "verified" | "closed" | "alreadyConfirmed" | "pending" | "cancelled" | "limited" | "refused" | "unavailable" };

export type DeletionAction = (operation: DeletionOperation, intent?: string, value?: string) => Promise<DeletionReply>;

export type FamilyDeletionResult = { operationId: string; requestedAt: string; finalizedAt: string | null };

const confirmationWords: Record<Language, string> = { fr: "SUPPRIMER", en: "DELETE", es: "ELIMINAR" };

export function deletionConfirmationWord(language: Language): string {
  return confirmationWords[language];
}

export function matchesDeletionWord(language: Language, value: string): boolean {
  return value.trim().toLocaleUpperCase(language) === deletionConfirmationWord(language);
}
