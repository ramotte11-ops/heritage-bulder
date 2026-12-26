import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { Skin } from "@/config/skins";
import type { MemorialContent, MemorialStatus } from "@/types/memorial";

export interface MemorialEditSnapshot {
  status: MemorialStatus;
  firstPublishedAt: string | null;
  language: Language | null;
  skin: Skin;
  skinVariant: SkinVariant;
  /** 13-B.02 — null or absent: the universal Hero. */
  artisticUniverse?: string | null;
  draft: {
    content: MemorialContent;
    updatedAt: string;
    revision: number;
  };
}

export interface DraftEditCommit {
  memorialId: string;
  ownerId: string;
  expectedRevision: number;
  expectedStatus: MemorialStatus;
  expectedFirstPublishedAt: string | null;
  content: MemorialContent;
  operation: "content.saved" | "visibility.changed";
  mutationTargets: readonly string[];
}

export interface ConfigurationEditCommit {
  memorialId: string;
  ownerId: string;
  expectedStatus: MemorialStatus;
  expectedFirstPublishedAt: string | null;
  target: "language" | "skinVariant" | "skin";
  expectedValue: string | null;
  value: string;
  mutationTargets: readonly string[];
}

/** 13-B.02 — the three values that make one artistic identity. */
export interface ArtisticIdentityValues {
  skin: Skin;
  artisticUniverse: string | null;
  skinVariant: SkinVariant;
}

export interface ArtisticIdentityCommit {
  memorialId: string;
  ownerId: string;
  expectedStatus: MemorialStatus;
  expectedFirstPublishedAt: string | null;
  expected: ArtisticIdentityValues;
  value: ArtisticIdentityValues;
}

/** UX-H — an identity and the draft that goes with it: both, or neither. */
export interface ArtisticConfirmationCommit extends ArtisticIdentityCommit {
  expectedRevision: number;
  content: MemorialContent;
  mutationTargets: readonly string[];
}

export interface MemorialEditRepository {
  load(memorialId: string): Promise<MemorialEditSnapshot | null>;
  isCeremonyAnnounced?(memorialId: string, ownerId: string): Promise<boolean>;
  commitDraft(input: DraftEditCommit): Promise<{ updatedAt: string; revision: number }>;
  commitConfiguration(input: ConfigurationEditCommit): Promise<void>;
  commitArtisticIdentity(input: ArtisticIdentityCommit): Promise<void>;
  /** One transaction: a refusal of either write leaves both as they were. */
  commitArtisticConfirmation(input: ArtisticConfirmationCommit): Promise<{ updatedAt: string; revision: number }>;
}

export class MemorialEditConflictError extends Error {
  readonly code = "MEMORIAL_EDIT_CONFLICT";

  constructor() {
    super("This memorial changed while you were editing. Reload and try again.");
    this.name = "MemorialEditConflictError";
  }
}
