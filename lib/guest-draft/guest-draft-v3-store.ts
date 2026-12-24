import {
  validateGuestDraft,
  validateGuestDraftV1,
  type GuestDraftV1,
  type GuestDraftV2,
} from "./guest-draft";
import {
  createPreparedGuestDraftPhoto,
  migrateGuestDraftV1ToV3,
  migrateGuestDraftV2ToV3,
  updateGuestDraftV3,
  validateGuestDraftPhotoAsset,
  validateGuestDraftV3,
  type GuestDraftPhotoAsset,
  type GuestDraftPhotoPlacement,
  type GuestDraftV3,
  type GuestDraftV3Migration,
  type GuestDraftV3ValidationReason,
  type PreparedGuestDraftPhotoInput,
} from "./guest-draft-v3";

export type GuestDraftV3StorageErrorCode =
  | "quota_exceeded"
  | "unavailable"
  | "blocked"
  | "incompatible_database"
  | "transaction_failed";

export class GuestDraftV3StorageError extends Error {
  constructor(
    readonly code: GuestDraftV3StorageErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "GuestDraftV3StorageError";
  }
}

export type GuestDraftV3DriverWriteResult = "saved" | "conflict" | "missing_asset";
export type GuestDraftMigrationSource = { schemaVersion: 1 | 2; revision: number };

export interface GuestDraftV3StorageDriver {
  readCurrent(): Promise<unknown | null>;
  readPrevious(): Promise<unknown | null>;
  readLegacy(): Promise<unknown | null>;
  readAssets(localIds: readonly string[]): Promise<unknown[]>;
  readAsset(localId: string): Promise<unknown | null>;
  create(draft: GuestDraftV3): Promise<GuestDraftV3DriverWriteResult>;
  replace(draft: GuestDraftV3, expectedRevision: number): Promise<GuestDraftV3DriverWriteResult>;
  writePhoto(draft: GuestDraftV3, asset: GuestDraftPhotoAsset, expectedRevision: number): Promise<GuestDraftV3DriverWriteResult>;
  migrate(migration: GuestDraftV3Migration, source: GuestDraftMigrationSource): Promise<GuestDraftV3DriverWriteResult>;
  /** Puts `draft` in progress; the started one it finds there is set aside. */
  startNew(draft: GuestDraftV3): Promise<GuestDraftV3DriverWriteResult>;
  /** Puts a draft set aside back in progress; the started one is set aside. */
  resume(draftId: string): Promise<GuestDraftV3DriverWriteResult>;
  /** Moves the draft in progress to `account`, whole; its own one is set aside. */
  claim(draftId: string, account: string): Promise<GuestDraftV3DriverWriteResult>;
  /** Every draft of this scope, in progress or set aside. */
  readAll(): Promise<unknown[]>;
  /** Removes one draft (`null`: the one in progress) and the photos no other draft holds. */
  clear(draftId: string | null): Promise<void>;
}

export type GuestDraftV3ReadResult =
  | { status: "empty" }
  | { status: "ready"; draft: GuestDraftV3 }
  | { status: "incompatible"; foundVersion: number | null }
  | { status: "corrupted"; reason: Exclude<GuestDraftV3ValidationReason, "unknown_schema_version"> }
  | { status: "migration_failed"; error: GuestDraftV3StorageError }
  | { status: "error"; error: GuestDraftV3StorageError };

export type GuestDraftV3WriteResult =
  | { ok: true }
  | { ok: false; reason: GuestDraftV3ValidationReason | GuestDraftV3StorageErrorCode | "revision_conflict" };

export type GuestDraftV3PhotoWriteResult =
  | { ok: true; draft: GuestDraftV3 }
  | { ok: false; reason: GuestDraftV3ValidationReason | GuestDraftV3StorageErrorCode | "revision_conflict" | "photo_not_found" };

function storageError(error: unknown): GuestDraftV3StorageError {
  if (error instanceof GuestDraftV3StorageError) return error;
  if (error instanceof DOMException) {
    if (error.name === "QuotaExceededError") return new GuestDraftV3StorageError("quota_exceeded", "Browser storage quota was exceeded.", { cause: error });
    if (error.name === "InvalidStateError" || error.name === "SecurityError" || error.name === "NotSupportedError") {
      return new GuestDraftV3StorageError("unavailable", "Browser storage is unavailable.", { cause: error });
    }
    if (error.name === "VersionError") return new GuestDraftV3StorageError("incompatible_database", "The IndexedDB database was created by a newer schema.", { cause: error });
  }
  return new GuestDraftV3StorageError("transaction_failed", "The local draft transaction failed.", { cause: error });
}

function migrationFailure(error: GuestDraftV3StorageError): GuestDraftV3ReadResult {
  return { status: "migration_failed", error };
}

/**
 * Nothing answered yet: no photo, no content but the Welcome's own marker or
 * an empty Hero. Only such a draft may give its place without being kept.
 */
export function isBlankGuestDraft(raw: unknown): boolean {
  if (typeof raw !== "object" || raw === null) return false;
  const { content, photos } = raw as { content?: unknown; photos?: unknown };
  if (!Array.isArray(photos) || photos.length > 0 || typeof content !== "object" || content === null) return false;
  return Object.entries(content).every(([key, value]) =>
    key === "welcome" ||
    (key === "hero" && (value === null || (typeof value === "object" && Object.values(value as object).every((field) => field === null)))));
}

function draftIdOf(raw: unknown): string | null {
  const id = typeof raw === "object" && raw !== null ? (raw as { draftId?: unknown }).draftId : undefined;
  return typeof id === "string" ? id : null;
}

export class GuestDraftV3Store {
  /**
   * The draft this store works on, from its first read. Another tab may put
   * another tribute in progress meanwhile: this one then never reads it,
   * writes over it or removes it.
   */
  private boundTo: string | null = null;

  constructor(private readonly driver: GuestDraftV3StorageDriver) {}

  async read(): Promise<GuestDraftV3ReadResult> {
    const result = await this.readActive();
    if (result.status !== "ready") return result;
    if (this.boundTo !== null && this.boundTo !== result.draft.draftId) {
      return { status: "error", error: new GuestDraftV3StorageError("transaction_failed", "Another tribute is now in progress in this browser.") };
    }
    this.boundTo = result.draft.draftId;
    return result;
  }

  /** UX-F (F09) — opens a blank tribute; the one already begun is kept aside. */
  async startNew(draft: GuestDraftV3): Promise<GuestDraftV3WriteResult> {
    const checked = validateGuestDraftV3(draft);
    if (!checked.ok) return { ok: false, reason: checked.reason };
    if (draft.revision !== 0 || draft.photos.length > 0) return { ok: false, reason: "invalid_revision" };
    // An earlier version is migrated first, so that it is set aside too.
    const found = await this.readActive();
    if (found.status === "migration_failed" || found.status === "error") return { ok: false, reason: found.error.code };
    try {
      const outcome = await this.driver.startNew(structuredClone(draft));
      if (outcome !== "saved") return { ok: false, reason: "revision_conflict" };
      this.boundTo = draft.draftId;
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
  }

  /**
   * The guest draft is being saved in `account`: from now
   * on it is that account's.
   * Interrupted, the save is resumed from that account's space, and only there.
   */
  async claim(account: string): Promise<{ ok: boolean }> {
    if (this.boundTo === null) return { ok: false };
    try {
      return { ok: (await this.driver.claim(this.boundTo, account)) === "saved" };
    } catch {
      return { ok: false };
    }
  }

  /** `false` once the draft opened here is no longer the one in progress. */
  async isStillOpen(): Promise<boolean> {
    try {
      return this.boundTo === null || draftIdOf(await this.driver.readCurrent()) === this.boundTo;
    } catch {
      return true;
    }
  }

  /** Puts a draft of this browser back in progress. */
  async resume(draftId: string): Promise<{ ok: true } | { ok: false }> {
    try {
      return { ok: (await this.driver.resume(draftId)) === "saved" };
    } catch {
      return { ok: false };
    }
  }

  /** The started drafts of this scope, most recent first. */
  async listStarted(): Promise<GuestDraftV3[]> {
    await this.readActive();
    try {
      return (await this.driver.readAll())
        .flatMap((raw) => {
          const checked = validateGuestDraftV3(raw);
          return checked.ok && !isBlankGuestDraft(checked.draft) ? [checked.draft] : [];
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      return [];
    }
  }

  private async readActive(): Promise<GuestDraftV3ReadResult> {
    let current: unknown | null;
    try {
      current = await this.driver.readCurrent();
    } catch (error) {
      const mapped = storageError(error);
      return mapped.code === "incompatible_database"
        ? { status: "incompatible", foundVersion: null }
        : { status: "error", error: mapped };
    }
    if (current !== null) return this.parseCurrent(current);

    let previous: unknown | null;
    try {
      previous = await this.driver.readPrevious();
    } catch (error) {
      const mapped = storageError(error);
      return mapped.code === "incompatible_database"
        ? { status: "incompatible", foundVersion: null }
        : { status: "error", error: mapped };
    }
    if (previous !== null) {
      const checked = validateGuestDraft(previous);
      if (!checked.ok) {
        return checked.reason === "unknown_schema_version"
          ? { status: "incompatible", foundVersion: checked.foundVersion ?? null }
          : { status: "corrupted", reason: checked.reason };
      }
      const migration = migrateGuestDraftV2ToV3(checked.draft);
      if (!migration.ok) {
        return migration.reason === "unknown_schema_version"
          ? { status: "incompatible", foundVersion: 2 }
          : { status: "corrupted", reason: migration.reason };
      }
      return this.persistMigration(migration.migration, { schemaVersion: 2, revision: checked.draft.revision });
    }

    let legacy: unknown | null;
    try {
      legacy = await this.driver.readLegacy();
    } catch (error) {
      const mapped = storageError(error);
      return mapped.code === "incompatible_database"
        ? { status: "incompatible", foundVersion: null }
        : { status: "error", error: mapped };
    }
    if (legacy === null) return { status: "empty" };
    const checked = validateGuestDraftV1(legacy);
    if (!checked.ok) {
      return checked.reason === "unknown_schema_version"
        ? { status: "incompatible", foundVersion: checked.foundVersion ?? null }
        : { status: "corrupted", reason: checked.reason };
    }
    const migration = migrateGuestDraftV1ToV3(checked.draft);
    if (!migration.ok) {
      return migration.reason === "unknown_schema_version"
        ? { status: "incompatible", foundVersion: 1 }
        : { status: "corrupted", reason: migration.reason };
    }
    return this.persistMigration(migration.migration, { schemaVersion: 1, revision: checked.draft.revision });
  }

  private async persistMigration(migration: GuestDraftV3Migration, source: GuestDraftMigrationSource): Promise<GuestDraftV3ReadResult> {
    try {
      const outcome = await this.driver.migrate(structuredClone(migration), source);
      if (outcome === "saved") return { status: "ready", draft: structuredClone(migration.draft) };
      const migratedElsewhere = await this.driver.readCurrent();
      return migratedElsewhere === null
        ? migrationFailure(new GuestDraftV3StorageError("transaction_failed", "The previous draft changed during migration."))
        : this.parseCurrent(migratedElsewhere);
    } catch (error) {
      return migrationFailure(storageError(error));
    }
  }

  private async parseCurrent(raw: unknown): Promise<GuestDraftV3ReadResult> {
    const checked = validateGuestDraftV3(raw);
    if (!checked.ok) {
      return checked.reason === "unknown_schema_version"
        ? { status: "incompatible", foundVersion: checked.foundVersion ?? null }
        : { status: "corrupted", reason: checked.reason };
    }
    let assets: unknown[];
    try {
      assets = await this.driver.readAssets(checked.draft.photos.map(({ localId }) => localId));
    } catch (error) {
      return { status: "error", error: storageError(error) };
    }
    if (assets.length !== checked.draft.photos.length) return { status: "corrupted", reason: "missing_photo_asset" };
    const byId = new Map<string, GuestDraftPhotoAsset>();
    for (const asset of assets) {
      if (!validateGuestDraftPhotoAsset(asset)) return { status: "corrupted", reason: "invalid_photo_asset" };
      byId.set(asset.localId, asset);
    }
    if (checked.draft.photos.some(({ localId }) => !byId.has(localId))) return { status: "corrupted", reason: "missing_photo_asset" };
    return { status: "ready", draft: structuredClone(checked.draft) };
  }

  async save(draft: GuestDraftV3, expectedRevision: number | null): Promise<GuestDraftV3WriteResult> {
    const checked = validateGuestDraftV3(draft);
    if (!checked.ok) return { ok: false, reason: checked.reason };
    if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) return { ok: false, reason: "invalid_revision" };
    if ((expectedRevision === null && draft.revision !== 0) || (expectedRevision !== null && draft.revision !== expectedRevision + 1)) {
      return { ok: false, reason: "invalid_revision" };
    }
    try {
      const assets = await this.driver.readAssets(draft.photos.map(({ localId }) => localId));
      if (assets.length !== draft.photos.length || assets.some((asset) => !validateGuestDraftPhotoAsset(asset))) {
        return { ok: false, reason: "missing_photo_asset" };
      }
      const assetIds = new Set((assets as GuestDraftPhotoAsset[]).map(({ localId }) => localId));
      if (draft.photos.some(({ localId }) => !assetIds.has(localId))) return { ok: false, reason: "missing_photo_asset" };
      const outcome = expectedRevision === null
        ? await this.driver.create(structuredClone(draft))
        : await this.driver.replace(structuredClone(draft), expectedRevision);
      if (outcome === "saved") {
        this.boundTo ??= draft.draftId;
        return { ok: true };
      }
      return { ok: false, reason: outcome === "missing_asset" ? "missing_photo_asset" : "revision_conflict" };
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
  }

  async readPhoto(localId: string): Promise<{ ok: true; asset: GuestDraftPhotoAsset } | { ok: false; reason: GuestDraftV3StorageErrorCode | "photo_not_found" | "invalid_photo_asset" }> {
    try {
      const raw = await this.driver.readAsset(localId);
      if (raw === null) return { ok: false, reason: "photo_not_found" };
      if (!validateGuestDraftPhotoAsset(raw)) return { ok: false, reason: "invalid_photo_asset" };
      return { ok: true, asset: structuredClone(raw) };
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
  }

  async addPhoto(input: PreparedGuestDraftPhotoInput, expectedRevision: number, now: string): Promise<GuestDraftV3PhotoWriteResult> {
    const current = await this.readCurrentForMutation(expectedRevision);
    if (!current.ok) return current;
    const prepared = createPreparedGuestDraftPhoto(input);
    if (!prepared.ok) return prepared;
    const updated = updateGuestDraftV3(current.draft, { now, photos: [...current.draft.photos, prepared.reference] });
    if (!updated.ok) return updated;
    return this.persistPhoto(updated.draft, prepared.asset, expectedRevision);
  }

  async replacePhoto(
    replacedLocalId: string,
    input: Omit<PreparedGuestDraftPhotoInput, "placement"> & { placement?: GuestDraftPhotoPlacement },
    expectedRevision: number,
    now: string,
  ): Promise<GuestDraftV3PhotoWriteResult> {
    const current = await this.readCurrentForMutation(expectedRevision);
    if (!current.ok) return current;
    const replaced = current.draft.photos.find(({ localId }) => localId === replacedLocalId);
    if (replaced === undefined) return { ok: false, reason: "photo_not_found" };
    const prepared = createPreparedGuestDraftPhoto({ ...input, placement: input.placement ?? replaced.placement });
    if (!prepared.ok) return prepared;
    const updated = updateGuestDraftV3(current.draft, {
      now,
      photos: current.draft.photos.map((photo) => photo.localId === replacedLocalId ? prepared.reference : photo),
    });
    if (!updated.ok) return updated;
    return this.persistPhoto(updated.draft, prepared.asset, expectedRevision);
  }

  async updatePhotoPlacement(
    localId: string,
    placement: GuestDraftPhotoPlacement,
    expectedRevision: number,
    now: string,
  ): Promise<GuestDraftV3PhotoWriteResult> {
    const current = await this.readCurrentForMutation(expectedRevision);
    if (!current.ok) return current;
    if (!current.draft.photos.some((photo) => photo.localId === localId)) return { ok: false, reason: "photo_not_found" };
    const updated = updateGuestDraftV3(current.draft, {
      now,
      photos: current.draft.photos.map((photo) => photo.localId === localId
        ? { localId, placement: structuredClone(placement) }
        : photo),
    });
    if (!updated.ok) return updated;
    try {
      const outcome = await this.driver.replace(structuredClone(updated.draft), expectedRevision);
      if (outcome === "saved") return { ok: true, draft: updated.draft };
      return { ok: false, reason: outcome === "missing_asset" ? "missing_photo_asset" : "revision_conflict" };
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
  }

  async removePhoto(localId: string, expectedRevision: number, now: string): Promise<GuestDraftV3PhotoWriteResult> {
    const current = await this.readCurrentForMutation(expectedRevision);
    if (!current.ok) return current;
    if (!current.draft.photos.some((photo) => photo.localId === localId)) return { ok: false, reason: "photo_not_found" };
    const updated = updateGuestDraftV3(current.draft, {
      now,
      photos: current.draft.photos.filter((photo) => photo.localId !== localId),
    });
    if (!updated.ok) return updated;
    try {
      const outcome = await this.driver.replace(structuredClone(updated.draft), expectedRevision);
      if (outcome === "saved") return { ok: true, draft: updated.draft };
      return { ok: false, reason: outcome === "missing_asset" ? "missing_photo_asset" : "revision_conflict" };
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
  }

  private async readCurrentForMutation(expectedRevision: number): Promise<{ ok: true; draft: GuestDraftV3 } | { ok: false; reason: "revision_conflict" | GuestDraftV3StorageErrorCode | GuestDraftV3ValidationReason }> {
    let raw: unknown | null;
    try {
      raw = await this.driver.readCurrent();
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
    if (raw === null) return { ok: false, reason: "revision_conflict" };
    const checked = validateGuestDraftV3(raw);
    if (!checked.ok) return { ok: false, reason: checked.reason };
    if (this.boundTo !== null && this.boundTo !== checked.draft.draftId) return { ok: false, reason: "revision_conflict" };
    return checked.draft.revision === expectedRevision
      ? { ok: true, draft: checked.draft }
      : { ok: false, reason: "revision_conflict" };
  }

  private async persistPhoto(draft: GuestDraftV3, asset: GuestDraftPhotoAsset, expectedRevision: number): Promise<GuestDraftV3PhotoWriteResult> {
    try {
      const outcome = await this.driver.writePhoto(structuredClone(draft), structuredClone(asset), expectedRevision);
      return outcome === "saved" ? { ok: true, draft } : { ok: false, reason: "revision_conflict" };
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
  }

  async clear(): Promise<{ ok: true } | { ok: false; reason: GuestDraftV3StorageErrorCode }> {
    try {
      await this.driver.clear(this.boundTo);
      return { ok: true };
    } catch (error) {
      return { ok: false, reason: storageError(error).code };
    }
  }
}

const DATABASE_NAME = "heritage-guest-draft";
const DATABASE_VERSION = 2;
const DRAFT_STORE_NAME = "drafts";
const ASSET_STORE_NAME = "photo-assets";
const ACTIVE_DRAFT_KEY = "v3:active";
const PREVIOUS_ACTIVE_DRAFT_KEY = "v2:active";
const LEGACY_ACTIVE_DRAFT_KEY = "v1:active";
/**
 * UX-F (F09) — the drafts an account began or is saving live under its own id,
 * apart from the guest draft: a store opened for one of them has no key that
 * reaches another. The guest's keys are the historical ones, untouched.
 */
const ACCOUNT_PREFIX = "account:";
const accountScope = (account: string) => `${ACCOUNT_PREFIX}${account}:`;
/** A started draft set aside, by its own id. */
const KEPT_DRAFT_PREFIX = "v3:kept:";

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result), { once: true });
    request.addEventListener("error", () => reject(request.error ?? new Error("IndexedDB request failed.")), { once: true });
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.addEventListener("complete", () => resolve(), { once: true });
    transaction.addEventListener("abort", () => reject(transaction.error ?? new Error("IndexedDB transaction aborted.")), { once: true });
    transaction.addEventListener("error", () => reject(transaction.error ?? new Error("IndexedDB transaction failed.")), { once: true });
  });
}

class IndexedDbGuestDraftV3Driver implements GuestDraftV3StorageDriver {
  /** `""` for the guest, else the account's own prefix. */
  private scope: string;

  constructor(private readonly factory: IDBFactory, account: string | null) {
    this.scope = account === null ? "" : accountScope(account);
  }

  private get activeKey() { return this.scope + ACTIVE_DRAFT_KEY; }
  private keptKey(draftId: string | number) { return `${this.scope}${KEPT_DRAFT_PREFIX}${draftId}`; }
  /** The V1/V2 records are the guest's: no account ever had one. */
  private get earlierKeys() { return this.scope === "" ? [PREVIOUS_ACTIVE_DRAFT_KEY, LEGACY_ACTIVE_DRAFT_KEY] : []; }

  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = this.factory.open(DATABASE_NAME, DATABASE_VERSION);
      let settled = false;
      request.addEventListener("upgradeneeded", () => {
        if (!request.result.objectStoreNames.contains(DRAFT_STORE_NAME)) request.result.createObjectStore(DRAFT_STORE_NAME);
        if (!request.result.objectStoreNames.contains(ASSET_STORE_NAME)) request.result.createObjectStore(ASSET_STORE_NAME);
      });
      request.addEventListener("blocked", () => {
        settled = true;
        reject(new GuestDraftV3StorageError("blocked", "IndexedDB upgrade is blocked by another tab."));
      }, { once: true });
      request.addEventListener("error", () => {
        if (!settled) reject(request.error ?? new Error("IndexedDB could not be opened."));
      }, { once: true });
      request.addEventListener("success", () => {
        if (settled) return request.result.close();
        request.result.addEventListener("versionchange", () => request.result.close());
        resolve(request.result);
      }, { once: true });
    });
  }

  private async readDraftKey(key: string): Promise<unknown | null> {
    const database = await this.open();
    try {
      const transaction = database.transaction(DRAFT_STORE_NAME, "readonly");
      const done = transactionDone(transaction);
      const value = await requestResult(transaction.objectStore(DRAFT_STORE_NAME).get(key));
      await done;
      return value === undefined ? null : value;
    } finally {
      database.close();
    }
  }

  readCurrent() { return this.readDraftKey(this.activeKey); }
  readPrevious() { return this.scope === "" ? this.readDraftKey(PREVIOUS_ACTIVE_DRAFT_KEY) : Promise.resolve(null); }
  readLegacy() { return this.scope === "" ? this.readDraftKey(LEGACY_ACTIVE_DRAFT_KEY) : Promise.resolve(null); }

  async readAssets(localIds: readonly string[]): Promise<unknown[]> {
    if (localIds.length === 0) return [];
    const database = await this.open();
    try {
      const transaction = database.transaction(ASSET_STORE_NAME, "readonly");
      const done = transactionDone(transaction);
      const store = transaction.objectStore(ASSET_STORE_NAME);
      const values = await Promise.all(localIds.map((localId) => requestResult(store.get(localId))));
      await done;
      return values.filter((value) => value !== undefined);
    } finally {
      database.close();
    }
  }

  async readAsset(localId: string): Promise<unknown | null> {
    const values = await this.readAssets([localId]);
    return values[0] ?? null;
  }

  async create(draft: GuestDraftV3): Promise<GuestDraftV3DriverWriteResult> {
    const database = await this.open();
    try {
      const transaction = database.transaction([DRAFT_STORE_NAME, ASSET_STORE_NAME], "readwrite");
      const done = transactionDone(transaction);
      try {
        const store = transaction.objectStore(DRAFT_STORE_NAME);
        const found = await Promise.all([this.activeKey, ...this.earlierKeys].map((key) => requestResult(store.get(key))));
        if (found.some((record) => record !== undefined)) {
          await done;
          return "conflict";
        }
        const assets = transaction.objectStore(ASSET_STORE_NAME);
        const referenced = await Promise.all(draft.photos.map(({ localId }) => requestResult(assets.get(localId))));
        if (referenced.some((asset) => asset === undefined)) {
          await done;
          return "missing_asset";
        }
        await requestResult(store.put(draft, this.activeKey));
        await done;
        return "saved";
      } catch (error) {
        await done.catch(() => undefined);
        throw error;
      }
    } finally {
      database.close();
    }
  }

  async replace(draft: GuestDraftV3, expectedRevision: number): Promise<GuestDraftV3DriverWriteResult> {
    const database = await this.open();
    try {
      const transaction = database.transaction([DRAFT_STORE_NAME, ASSET_STORE_NAME], "readwrite");
      const done = transactionDone(transaction);
      try {
        const store = transaction.objectStore(DRAFT_STORE_NAME);
        const current = await requestResult(store.get(this.activeKey));
        if (!isExpectedRevision(current, expectedRevision) || draftIdOf(current) !== draft.draftId) {
          await done;
          return "conflict";
        }
        const assets = transaction.objectStore(ASSET_STORE_NAME);
        const referenced = await Promise.all(draft.photos.map(({ localId }) => requestResult(assets.get(localId))));
        if (referenced.some((asset) => asset === undefined)) {
          await done;
          return "missing_asset";
        }
        await requestResult(store.put(draft, this.activeKey));
        await done;
        return "saved";
      } catch (error) {
        await done.catch(() => undefined);
        throw error;
      }
    } finally {
      database.close();
    }
  }

  async writePhoto(draft: GuestDraftV3, asset: GuestDraftPhotoAsset, expectedRevision: number): Promise<GuestDraftV3DriverWriteResult> {
    const database = await this.open();
    try {
      const transaction = database.transaction([DRAFT_STORE_NAME, ASSET_STORE_NAME], "readwrite");
      const done = transactionDone(transaction);
      try {
        const drafts = transaction.objectStore(DRAFT_STORE_NAME);
        const current = await requestResult(drafts.get(this.activeKey));
        if (!isExpectedRevision(current, expectedRevision) || draftIdOf(current) !== draft.draftId) {
          await done;
          return "conflict";
        }
        const assets = transaction.objectStore(ASSET_STORE_NAME);
        if (await requestResult(assets.get(asset.localId)) !== undefined) {
          await done;
          return "conflict";
        }
        await requestResult(assets.add(asset, asset.localId));
        await requestResult(drafts.put(draft, this.activeKey));
        await done;
        return "saved";
      } catch (error) {
        await done.catch(() => undefined);
        throw error;
      }
    } finally {
      database.close();
    }
  }

  async migrate(migration: GuestDraftV3Migration, source: GuestDraftMigrationSource): Promise<GuestDraftV3DriverWriteResult> {
    const database = await this.open();
    try {
      const transaction = database.transaction([DRAFT_STORE_NAME, ASSET_STORE_NAME], "readwrite");
      const done = transactionDone(transaction);
      try {
        const drafts = transaction.objectStore(DRAFT_STORE_NAME);
        const sourceKey = source.schemaVersion === 2 ? PREVIOUS_ACTIVE_DRAFT_KEY : LEGACY_ACTIVE_DRAFT_KEY;
        const [current, previous] = await Promise.all([
          requestResult(drafts.get(this.activeKey)),
          requestResult(drafts.get(sourceKey)),
        ]);
        if (current !== undefined || !isExpectedRevision(previous, source.revision) || !isSchemaVersion(previous, source.schemaVersion)) {
          await done;
          return "conflict";
        }
        const assets = transaction.objectStore(ASSET_STORE_NAME);
        const existing = await Promise.all(migration.assets.map(({ localId }) => requestResult(assets.get(localId))));
        if (existing.some((asset) => asset !== undefined)) {
          await done;
          return "conflict";
        }
        for (const asset of migration.assets) await requestResult(assets.add(asset, asset.localId));
        await requestResult(drafts.put(migration.draft, this.activeKey));
        // The V1/V2 record remains intact until an explicit clear.
        await done;
        return "saved";
      } catch (error) {
        await done.catch(() => undefined);
        throw error;
      }
    } finally {
      database.close();
    }
  }

  /** Keeps what is in progress, unless nothing was answered in it. */
  private async setAside(drafts: IDBObjectStore, current: unknown): Promise<void> {
    if (current === undefined || isBlankGuestDraft(current)) return;
    await requestResult(drafts.put(current, this.keptKey(draftIdOf(current) ?? Date.now())));
  }

  private async changeActive(
    change: (drafts: IDBObjectStore, current: unknown) => Promise<GuestDraftV3DriverWriteResult>,
  ): Promise<GuestDraftV3DriverWriteResult> {
    const database = await this.open();
    try {
      // One transaction: the draft in progress is never absent nor lost.
      const transaction = database.transaction(DRAFT_STORE_NAME, "readwrite");
      const done = transactionDone(transaction);
      try {
        const drafts = transaction.objectStore(DRAFT_STORE_NAME);
        const outcome = await change(drafts, await requestResult(drafts.get(this.activeKey)));
        await done;
        return outcome;
      } catch (error) {
        await done.catch(() => undefined);
        throw error;
      }
    } finally {
      database.close();
    }
  }

  startNew(draft: GuestDraftV3): Promise<GuestDraftV3DriverWriteResult> {
    return this.changeActive(async (drafts, current) => {
      if (current === undefined) {
        // An earlier version that could not be migrated is never covered.
        const earlier = await Promise.all(this.earlierKeys.map((key) => requestResult(drafts.get(key))));
        if (earlier.some((record) => record !== undefined)) return "conflict";
      }
      await this.setAside(drafts, current);
      await requestResult(drafts.put(draft, this.activeKey));
      return "saved";
    });
  }

  resume(draftId: string): Promise<GuestDraftV3DriverWriteResult> {
    return this.changeActive(async (drafts, current) => {
      if (draftIdOf(current) === draftId) return "saved";
      const kept: unknown = await requestResult(drafts.get(this.keptKey(draftId)));
      if (kept === undefined) return "conflict";
      await this.setAside(drafts, current);
      await requestResult(drafts.put(kept, this.activeKey));
      await requestResult(drafts.delete(this.keptKey(draftId)));
      return "saved";
    });
  }

  async claim(draftId: string, account: string): Promise<GuestDraftV3DriverWriteResult> {
    if (this.scope !== "") return "conflict";
    const outcome = await this.changeActive(async (drafts, current) => {
      if (draftIdOf(current) !== draftId) return "conflict";
      const target = accountScope(account);
      const theirs: unknown = await requestResult(drafts.get(target + ACTIVE_DRAFT_KEY));
      if (theirs !== undefined && draftIdOf(theirs) !== draftId && !isBlankGuestDraft(theirs)) {
        await requestResult(drafts.put(theirs, `${target}${KEPT_DRAFT_PREFIX}${draftIdOf(theirs) ?? Date.now()}`));
      }
      await requestResult(drafts.put(current, target + ACTIVE_DRAFT_KEY));
      for (const key of [this.activeKey, ...this.earlierKeys]) await requestResult(drafts.delete(key));
      return "saved";
    });
    if (outcome === "saved") this.scope = accountScope(account);
    return outcome;
  }

  async readAll(): Promise<unknown[]> {
    const database = await this.open();
    try {
      const transaction = database.transaction(DRAFT_STORE_NAME, "readonly");
      const done = transactionDone(transaction);
      // The V1/V2 records left by a migration do not validate as V3.
      const drafts = transaction.objectStore(DRAFT_STORE_NAME);
      const [keys, values] = await Promise.all([requestResult(drafts.getAllKeys()), requestResult(drafts.getAll())]);
      await done;
      return values.filter((_, index) => {
        const key = String(keys[index]);
        return this.scope === "" ? !key.startsWith(ACCOUNT_PREFIX) : key.startsWith(this.scope);
      });
    } finally {
      database.close();
    }
  }

  async clear(draftId: string | null): Promise<void> {
    const database = await this.open();
    try {
      const transaction = database.transaction([DRAFT_STORE_NAME, ASSET_STORE_NAME], "readwrite");
      const done = transactionDone(transaction);
      try {
        const drafts = transaction.objectStore(DRAFT_STORE_NAME);
        const current: unknown = await requestResult(drafts.get(this.activeKey));
        if (draftId === null || current === undefined || draftIdOf(current) === draftId) {
          for (const key of [this.activeKey, ...this.earlierKeys]) await requestResult(drafts.delete(key));
        }
        if (draftId !== null) await requestResult(drafts.delete(this.keptKey(draftId)));
        const assets = transaction.objectStore(ASSET_STORE_NAME);
        const held = heldPhotos(await requestResult(drafts.getAll()));
        if (held !== null) {
          for (const key of await requestResult(assets.getAllKeys())) {
            if (!held.has(String(key))) await requestResult(assets.delete(key));
          }
        }
        await done;
      } catch (error) {
        await done.catch(() => undefined);
        throw error;
      }
    } finally {
      database.close();
    }
  }
}

function isExpectedRevision(value: unknown, revision: number): boolean {
  return typeof value === "object" && value !== null && "revision" in value && value.revision === revision;
}

/** The photos the remaining drafts hold; `null` when one cannot tell. */
function heldPhotos(drafts: readonly unknown[]): Set<string> | null {
  const held = new Set<string>();
  for (const draft of drafts) {
    const photos = typeof draft === "object" && draft !== null ? (draft as { photos?: unknown }).photos : undefined;
    if (!Array.isArray(photos)) return null;
    for (const photo of photos as { localId?: unknown }[]) held.add(String(photo?.localId));
  }
  return held;
}

function isSchemaVersion(value: unknown, schemaVersion: number): boolean {
  return typeof value === "object" && value !== null && "schemaVersion" in value && value.schemaVersion === schemaVersion;
}

/** `account`: the drafts of that account; `null`: the guest draft. */
export function createIndexedDbGuestDraftV3Store(
  account: string | null = null,
  factory: IDBFactory | undefined = typeof indexedDB === "undefined" ? undefined : indexedDB,
): GuestDraftV3Store {
  if (factory) return new GuestDraftV3Store(new IndexedDbGuestDraftV3Driver(factory, account));
  const unavailable = async (): Promise<never> => {
    throw new GuestDraftV3StorageError("unavailable", "IndexedDB is not available in this environment.");
  };
  return new GuestDraftV3Store({
    readCurrent: unavailable,
    readPrevious: unavailable,
    readLegacy: unavailable,
    readAssets: unavailable,
    readAsset: unavailable,
    create: unavailable,
    replace: unavailable,
    writePhoto: unavailable,
    migrate: unavailable,
    startNew: unavailable,
    resume: unavailable,
    claim: unavailable,
    readAll: unavailable,
    clear: unavailable,
  });
}

/** Type-only proof that V1/V2 remain accepted migration inputs. */
export type GuestDraftPreviousVersion = GuestDraftV1 | GuestDraftV2;
