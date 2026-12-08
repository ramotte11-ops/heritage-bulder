import type { CommerceRepository } from "./commerce-repository";

/**
 * Tests seulement : un dépôt dont chaque méthode échoue si elle n'a pas été
 * explicitement simulée, et qui journalise ses appels (nom seulement).
 */
export function stubRepository(overrides: Partial<CommerceRepository> = {}): CommerceRepository & { calls: string[] } {
  const calls: string[] = [];
  const names: Array<keyof CommerceRepository> = [
    "beginCheckout",
    "recordSession",
    "markUnknown",
    "markCreateFailed",
    "beginReplay",
    "resolveAbsent",
    "applySession",
    "checkoutOfferable",
    "claimOrders",
    "readOrderTimeline",
    "recordEvent",
    "claimEvent",
    "claimEvents",
    "finishEvent",
    "recordRefund",
    "recordDispute",
    "claimOrphans",
    "readOwnerStatus",
    "readOwnerReturn",
    "readFamilyQuote",
  ];
  const repository = { calls } as unknown as CommerceRepository & { calls: string[] };
  for (const name of names) {
    const implementation = overrides[name] as ((...args: unknown[]) => Promise<unknown>) | undefined;
    (repository as unknown as Record<string, unknown>)[name] = async (...args: unknown[]) => {
      calls.push(name);
      if (!implementation) throw new Error(`unexpected repository call ${name}`);
      return implementation(...args);
    };
  }
  return repository;
}
