import { readFileSync } from "node:fs";
import { memoryIndexedDb } from "./indexed-db-test-double";
import { describe, expect, it } from "vitest";
import { createGuestDraft, type GuestDraftPhoto, type GuestDraftV2 } from "./guest-draft";
import {
  createGuestDraftV3,
  prepareGuestDraftTransferV3,
  updateGuestDraftV3,
  type GuestDraftPhotoAsset,
  type GuestDraftV3,
  type PreparedGuestDraftPhotoInput,
} from "./guest-draft-v3";
import {
  createIndexedDbGuestDraftV3Store,
  GuestDraftV3StorageError,
  GuestDraftV3Store,
  isBlankGuestDraft,
  type GuestDraftMigrationSource,
  type GuestDraftV3DriverWriteResult,
  type GuestDraftV3StorageDriver,
} from "./guest-draft-v3-store";

const T0 = "2026-10-26T10:00:00.000Z";
const T1 = "2026-10-26T10:01:00.000Z";
const T2 = "2026-10-26T10:02:00.000Z";

function blob(bytes: number[] = [0xff, 0xd8, 0xff, 0xd9]): Blob {
  return new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });
}

function prepared(localId: string, purpose: "hero" | "gallery" = "gallery"): PreparedGuestDraftPhotoInput {
  return {
    localId,
    blob: blob(),
    mimeType: "image/jpeg",
    width: purpose === "hero" ? 1800 : 1200,
    height: purpose === "hero" ? 2400 : 900,
    originalFilename: `${localId}.jpg`,
    lastModified: 1_760_000_000_000,
    placement: purpose === "hero"
      ? { purpose: "hero", crop: { focalX: 0.4, focalY: 0.6, zoom: 1.2 } }
      : { purpose: "gallery", caption: "Son jardin" },
  };
}

function v3Draft(): GuestDraftV3 {
  const created = createGuestDraftV3({
    draftId: "guest-v3",
    transferKey: "transfer-v3",
    now: T0,
    language: "fr",
    skinVariant: "dark",
    content: { hero: { displayName: "Jeanne", birth: null, death: null, shortPhrase: null, photo: null } } as never,
  });
  if (!created.ok) throw new Error(created.reason);
  return created.draft;
}

function inlinePhoto(localId: string, purpose: "hero" | "gallery"): GuestDraftPhoto {
  return {
    localId,
    source: {
      blob: blob(purpose === "hero" ? [1, 2, 3] : [4, 5, 6, 7]),
      mimeType: "image/jpeg",
      originalFilename: `${localId}.jpg`,
      lastModified: 1_760_000_000_000,
    },
    placement: purpose === "hero"
      ? { purpose: "hero", crop: { focalX: 0.3, focalY: 0.7, zoom: 1.4 } }
      : { purpose: "gallery", caption: "Le jardin" },
  };
}

function v2Draft(): GuestDraftV2 {
  const created = createGuestDraft({
    draftId: "guest-v2",
    transferKey: "transfer-v2",
    now: T0,
    language: "es",
    skinVariant: "light",
    content: { hero: { displayName: "Ana", birth: null, death: null, shortPhrase: "Siempre", photo: null } } as never,
    photos: [inlinePhoto("hero-old", "hero"), inlinePhoto("gallery-old", "gallery")],
  });
  if (!created.ok) throw new Error(created.reason);
  return created.draft;
}

interface MemoryDatabase {
  current: unknown | null;
  previous: unknown | null;
  legacy: unknown | null;
  assets: Map<string, unknown>;
  assetWrites: number;
  kept: Map<string, GuestDraftV3>;
}

function memoryDatabase(): MemoryDatabase {
  return { current: null, previous: null, legacy: null, assets: new Map(), assetWrites: 0, kept: new Map() };
}

class MemoryDriver implements GuestDraftV3StorageDriver {
  failNext: GuestDraftV3StorageError | null = null;

  constructor(readonly database = memoryDatabase()) {}

  private failIfRequested() {
    if (this.failNext === null) return;
    const error = this.failNext;
    this.failNext = null;
    throw error;
  }

  async readCurrent() { return this.database.current === null ? null : structuredClone(this.database.current); }
  async readPrevious() { return this.database.previous === null ? null : structuredClone(this.database.previous); }
  async readLegacy() { return this.database.legacy === null ? null : structuredClone(this.database.legacy); }
  async readAssets(localIds: readonly string[]) {
    return localIds.flatMap((id) => this.database.assets.has(id) ? [structuredClone(this.database.assets.get(id))] : []);
  }
  async readAsset(localId: string) {
    return this.database.assets.has(localId) ? structuredClone(this.database.assets.get(localId)) : null;
  }

  async create(draft: GuestDraftV3): Promise<GuestDraftV3DriverWriteResult> {
    this.failIfRequested();
    if (this.database.current !== null || this.database.previous !== null || this.database.legacy !== null) return "conflict";
    if (draft.photos.some(({ localId }) => !this.database.assets.has(localId))) return "missing_asset";
    this.database.current = structuredClone(draft);
    return "saved";
  }

  async replace(draft: GuestDraftV3, expectedRevision: number): Promise<GuestDraftV3DriverWriteResult> {
    this.failIfRequested();
    const current = this.database.current as { revision?: unknown } | null;
    if (current?.revision !== expectedRevision) return "conflict";
    if (draft.photos.some(({ localId }) => !this.database.assets.has(localId))) return "missing_asset";
    this.database.current = structuredClone(draft);
    return "saved";
  }

  async writePhoto(draft: GuestDraftV3, asset: GuestDraftPhotoAsset, expectedRevision: number): Promise<GuestDraftV3DriverWriteResult> {
    this.failIfRequested();
    const current = this.database.current as { revision?: unknown } | null;
    if (current?.revision !== expectedRevision || this.database.assets.has(asset.localId)) return "conflict";
    this.database.assets.set(asset.localId, structuredClone(asset));
    this.database.current = structuredClone(draft);
    this.database.assetWrites += 1;
    return "saved";
  }

  async migrate(migration: { draft: GuestDraftV3; assets: GuestDraftPhotoAsset[] }, source: GuestDraftMigrationSource): Promise<GuestDraftV3DriverWriteResult> {
    this.failIfRequested();
    const raw = source.schemaVersion === 2 ? this.database.previous : this.database.legacy;
    const previous = raw as { revision?: unknown; schemaVersion?: unknown } | null;
    if (this.database.current !== null || previous?.revision !== source.revision || previous.schemaVersion !== source.schemaVersion) return "conflict";
    const nextAssets = new Map(this.database.assets);
    for (const asset of migration.assets) {
      if (nextAssets.has(asset.localId)) return "conflict";
      nextAssets.set(asset.localId, structuredClone(asset));
    }
    this.database.assets = nextAssets;
    this.database.current = structuredClone(migration.draft);
    this.database.assetWrites += migration.assets.length;
    return "saved";
  }

  private setAside() {
    const current = this.database.current as GuestDraftV3 | null;
    if (current !== null && !isBlankGuestDraft(current)) this.database.kept.set(current.draftId, current);
  }
  async startNew(draft: GuestDraftV3): Promise<GuestDraftV3DriverWriteResult> {
    this.failIfRequested();
    this.setAside();
    this.database.current = structuredClone(draft);
    return "saved";
  }
  async resume(draftId: string): Promise<GuestDraftV3DriverWriteResult> {
    const kept = this.database.kept.get(draftId);
    if (kept === undefined) return "conflict";
    this.setAside();
    this.database.kept.delete(draftId);
    this.database.current = kept;
    return "saved";
  }
  async claim(): Promise<GuestDraftV3DriverWriteResult> { return "conflict"; }
  async readAll() { return structuredClone([this.database.current, this.database.previous, this.database.legacy, ...this.database.kept.values()]); }

  async clear(draftId: string | null) {
    if (draftId === null || (this.database.current as GuestDraftV3 | null)?.draftId === draftId) {
      this.database.current = null;
      this.database.previous = null;
      this.database.legacy = null;
    }
    if (draftId !== null) this.database.kept.delete(draftId);
    if (this.database.current === null && this.database.kept.size === 0) this.database.assets.clear();
  }
}

describe("guest draft V3 media contract", () => {
  it("stores validated prepared-media metadata without a server identifier", async () => {
    const driver = new MemoryDriver();
    const store = new GuestDraftV3Store(driver);
    const initial = v3Draft();
    await expect(store.save(initial, null)).resolves.toEqual({ ok: true });
    const added = await store.addPhoto(prepared("hero-local", "hero"), 0, T1);
    expect(added).toMatchObject({
      ok: true,
      draft: { schemaVersion: 3, revision: 1, photos: [{ localId: "hero-local", placement: { purpose: "hero" } }] },
    });
    const stored = await store.readPhoto("hero-local");
    expect(stored).toMatchObject({
      ok: true,
      asset: {
        localId: "hero-local",
        source: {
          blobRole: "prepared_high_quality",
          mimeType: "image/jpeg",
          sizeBytes: 4,
          dimensions: { status: "known", width: 1800, height: 2400 },
        },
      },
    });
    expect(JSON.stringify(driver.database.current)).not.toMatch(/mediaId|memorialId|blob/);
  });

  it("resumes the separated draft and Blob after recreating the store", async () => {
    const database = memoryDatabase();
    const firstSession = new GuestDraftV3Store(new MemoryDriver(database));
    await firstSession.save(v3Draft(), null);
    await expect(firstSession.addPhoto(prepared("reload-photo"), 0, T1)).resolves.toMatchObject({ ok: true });

    const nextSession = new GuestDraftV3Store(new MemoryDriver(database));
    await expect(nextSession.read()).resolves.toMatchObject({
      status: "ready",
      draft: { revision: 1, photos: [{ localId: "reload-photo" }] },
    });
    await expect(nextSession.readPhoto("reload-photo")).resolves.toMatchObject({
      ok: true,
      asset: { localId: "reload-photo", source: { dimensions: { status: "known" } } },
    });
  });

  it("does not rewrite a Blob for a text, language or crop-reference metadata save", async () => {
    const driver = new MemoryDriver();
    const store = new GuestDraftV3Store(driver);
    await store.save(v3Draft(), null);
    const added = await store.addPhoto(prepared("hero-local", "hero"), 0, T1);
    if (!added.ok) throw new Error(added.reason);
    const text = updateGuestDraftV3(added.draft, { now: T2, language: "en", content: { note: { text: "Remembered" } } as never });
    if (!text.ok) throw new Error(text.reason);
    await expect(store.save(text.draft, added.draft.revision)).resolves.toEqual({ ok: true });
    expect(driver.database.assetWrites).toBe(1);
    await expect(store.readPhoto("hero-local")).resolves.toMatchObject({ ok: true, asset: { localId: "hero-local" } });
  });

  it("updates a Hero crop with CAS without rewriting its Blob", async () => {
    const driver = new MemoryDriver();
    const store = new GuestDraftV3Store(driver);
    await store.save(v3Draft(), null);
    await store.addPhoto(prepared("hero-local", "hero"), 0, T1);
    const writes = driver.database.assetWrites;
    const crop = { focalX: 0.25, focalY: 0.75, zoom: 1.5 };
    await expect(store.updatePhotoPlacement("hero-local", { purpose: "hero", crop }, 1, T2)).resolves.toMatchObject({
      ok: true,
      draft: { revision: 2, photos: [{ localId: "hero-local", placement: { purpose: "hero", crop } }] },
    });
    expect(driver.database.assetWrites).toBe(writes);
    await expect(store.updatePhotoPlacement("hero-local", { purpose: "hero", crop }, 1, T2)).resolves.toEqual({
      ok: false,
      reason: "revision_conflict",
    });
  });

  it("refuses a metadata save that would introduce a dangling photo reference", async () => {
    const driver = new MemoryDriver();
    const store = new GuestDraftV3Store(driver);
    const initial = v3Draft();
    await store.save(initial, null);
    const dangling = updateGuestDraftV3(initial, {
      now: T1,
      photos: [{ localId: "missing", placement: { purpose: "gallery", caption: null } }],
    });
    if (!dangling.ok) throw new Error(dangling.reason);
    await expect(store.save(dangling.draft, 0)).resolves.toEqual({ ok: false, reason: "missing_photo_asset" });
    await expect(store.read()).resolves.toEqual({ status: "ready", draft: initial });
  });

  it("migrates V2 to V3 losslessly, keeps V2, and never invents dimensions or Blob provenance", async () => {
    const driver = new MemoryDriver();
    const previous = v2Draft();
    driver.database.previous = structuredClone(previous);
    const store = new GuestDraftV3Store(driver);

    const result = await store.read();
    expect(result).toMatchObject({
      status: "ready",
      draft: {
        schemaVersion: 3,
        draftId: previous.draftId,
        transferKey: previous.transferKey,
        revision: previous.revision,
        language: "es",
        skinVariant: "light",
        content: previous.content,
        photos: [
          { localId: "hero-old", placement: { purpose: "hero", crop: { focalX: 0.3, focalY: 0.7, zoom: 1.4 } } },
          { localId: "gallery-old", placement: { purpose: "gallery", caption: "Le jardin" } },
        ],
      },
    });
    expect(driver.database.previous).toEqual(previous);
    const hero = await store.readPhoto("hero-old");
    expect(hero).toMatchObject({
      ok: true,
      asset: {
        source: {
          blobRole: "legacy_unspecified",
          sizeBytes: 3,
          dimensions: { status: "unknown", reason: "legacy_unmeasured" },
          originalFilename: "hero-old.jpg",
        },
      },
    });
    if (!hero.ok) throw new Error(hero.reason);
    await expect(hero.asset.blob.arrayBuffer()).resolves.toEqual(await previous.photos[0].source.blob.arrayBuffer());
  });

  it("keeps V2 and all prior state intact when migration fails", async () => {
    const driver = new MemoryDriver();
    const previous = v2Draft();
    driver.database.previous = structuredClone(previous);
    driver.failNext = new GuestDraftV3StorageError("quota_exceeded", "quota");
    await expect(new GuestDraftV3Store(driver).read()).resolves.toMatchObject({
      status: "migration_failed",
      error: { code: "quota_exceeded" },
    });
    expect(driver.database.previous).toEqual(previous);
    expect(driver.database.current).toBeNull();
    expect(driver.database.assets.size).toBe(0);
  });

  it("adds Blob and reference atomically, preserving the last valid draft on quota or transaction failure", async () => {
    for (const code of ["quota_exceeded", "transaction_failed"] as const) {
      const driver = new MemoryDriver();
      const store = new GuestDraftV3Store(driver);
      const initial = v3Draft();
      await store.save(initial, null);
      driver.failNext = new GuestDraftV3StorageError(code, code);
      await expect(store.addPhoto(prepared(`failed-${code}`), 0, T1)).resolves.toEqual({ ok: false, reason: code });
      await expect(store.read()).resolves.toEqual({ status: "ready", draft: initial });
      expect(driver.database.assets.size).toBe(0);
    }
  });

  it("replaces the selected reference atomically while retaining the previous asset", async () => {
    const driver = new MemoryDriver();
    const store = new GuestDraftV3Store(driver);
    await store.save(v3Draft(), null);
    const first = await store.addPhoto(prepared("gallery-old"), 0, T1);
    if (!first.ok) throw new Error(first.reason);
    const replacement = prepared("gallery-new");
    const replaced = await store.replacePhoto("gallery-old", {
      localId: replacement.localId,
      blob: replacement.blob,
      mimeType: replacement.mimeType,
      width: replacement.width,
      height: replacement.height,
      originalFilename: replacement.originalFilename,
      lastModified: replacement.lastModified,
    }, 1, T2);
    expect(replaced).toMatchObject({
      ok: true,
      draft: { revision: 2, photos: [{ localId: "gallery-new", placement: { purpose: "gallery", caption: "Son jardin" } }] },
    });
    await expect(store.readPhoto("gallery-old")).resolves.toMatchObject({ ok: true, asset: { localId: "gallery-old" } });
    await expect(store.readPhoto("gallery-new")).resolves.toMatchObject({ ok: true, asset: { localId: "gallery-new" } });
  });

  it("removes a reference without deleting the file and preserves the remaining order", async () => {
    const driver = new MemoryDriver();
    const store = new GuestDraftV3Store(driver);
    await store.save(v3Draft(), null);
    const one = await store.addPhoto(prepared("one"), 0, T1);
    if (!one.ok) throw new Error(one.reason);
    const two = await store.addPhoto({ ...prepared("two"), placement: { purpose: "gallery", caption: "Deux" } }, 1, T1);
    if (!two.ok) throw new Error(two.reason);
    const three = await store.addPhoto({ ...prepared("three"), placement: { purpose: "gallery", caption: "Trois" } }, 2, T1);
    if (!three.ok) throw new Error(three.reason);

    const removed = await store.removePhoto("two", 3, T2);
    expect(removed).toMatchObject({ ok: true, draft: { photos: [{ localId: "one" }, { localId: "three" }] } });
    await expect(store.readPhoto("two")).resolves.toMatchObject({ ok: true, asset: { localId: "two" } });
  });

  it("blocks a stale tab and leaves the winning photo and revision intact", async () => {
    const database = memoryDatabase();
    const tabA = new GuestDraftV3Store(new MemoryDriver(database));
    const tabB = new GuestDraftV3Store(new MemoryDriver(database));
    await tabA.save(v3Draft(), null);
    await expect(tabA.addPhoto(prepared("winner"), 0, T1)).resolves.toMatchObject({ ok: true, draft: { revision: 1 } });
    await expect(tabB.addPhoto(prepared("stale"), 0, T1)).resolves.toEqual({ ok: false, reason: "revision_conflict" });
    await expect(tabB.read()).resolves.toMatchObject({ status: "ready", draft: { revision: 1, photos: [{ localId: "winner" }] } });
    expect(database.assets.has("stale")).toBe(false);
  });

  it("reconstructs a stable future transfer bundle from metadata and separate assets", async () => {
    const driver = new MemoryDriver();
    const store = new GuestDraftV3Store(driver);
    await store.save(v3Draft(), null);
    const added = await store.addPhoto(prepared("transfer-photo", "hero"), 0, T1);
    if (!added.ok) throw new Error(added.reason);
    const photo = await store.readPhoto("transfer-photo");
    if (!photo.ok) throw new Error(photo.reason);
    const first = prepareGuestDraftTransferV3(added.draft, [photo.asset]);
    const retry = prepareGuestDraftTransferV3(added.draft, [photo.asset]);
    expect(retry.idempotencyKey).toBe(first.idempotencyKey);
    expect(first.photos[0]).toMatchObject({
      localPhotoId: "transfer-photo",
      blobRole: "prepared_high_quality",
      dimensions: { status: "known", width: 1800, height: 2400 },
      purpose: "hero",
    });
  });

  it("fails safely when IndexedDB is unavailable", async () => {
    const store = createIndexedDbGuestDraftV3Store(null, undefined);
    await expect(store.read()).resolves.toMatchObject({ status: "error", error: { code: "unavailable" } });
    await expect(store.save(v3Draft(), null)).resolves.toEqual({ ok: false, reason: "unavailable" });
  });
});

describe("V3 isolation boundaries", () => {
  it("contains no network, Supabase, persistent-storage prompt, route or server integration", () => {
    const domain = readFileSync(new URL("./guest-draft-v3.ts", import.meta.url), "utf8");
    const storage = readFileSync(new URL("./guest-draft-v3-store.ts", import.meta.url), "utf8");
    const implementation = `${domain}\n${storage}`;
    expect(implementation).not.toMatch(/@supabase|lib\/supabase|fetch\s*\(|XMLHttpRequest|WebSocket/);
    expect(implementation).not.toMatch(/navigator\.storage\.persist|mediaId|memorialId|app\/builder|server action/i);
  });
});

describe("UX-F (F09) — a new tribute never replaces the one already begun", () => {
  const blank = (draftId: string) => {
    const created = createGuestDraftV3({ draftId, transferKey: `${draftId}-key`, now: T1 });
    if (!created.ok) throw new Error(created.reason);
    return created.draft;
  };

  it("sets the started draft aside, whole, and opens a blank one", async () => {
    const database = memoryDatabase();
    database.current = v3Draft();
    const store = new GuestDraftV3Store(new MemoryDriver(database));
    expect(await store.startNew(blank("new"))).toEqual({ ok: true });
    expect(await store.read()).toMatchObject({ status: "ready", draft: { draftId: "new", content: {}, language: null } });
    expect(await store.listStarted()).toEqual([v3Draft()]);
  });

  it("migrates an earlier version first, so that it is set aside with its photos", async () => {
    const database = memoryDatabase();
    database.previous = v2Draft();
    const store = new GuestDraftV3Store(new MemoryDriver(database));
    expect(await store.startNew(blank("new"))).toEqual({ ok: true });
    const [kept] = await store.listStarted();
    expect(kept).toMatchObject({ draftId: "guest-v2", content: { hero: { displayName: "Ana" } } });
    expect(kept.photos).toHaveLength(2);
    expect(database.assets.size).toBe(2);
  });

  it("brings a kept draft back, and keeps the other one in its turn", async () => {
    const database = memoryDatabase();
    database.current = v3Draft();
    await new GuestDraftV3Store(new MemoryDriver(database)).startNew({ ...blank("new"), content: v3Draft().content });
    const store = new GuestDraftV3Store(new MemoryDriver(database));
    expect(await store.resume("guest-v3")).toEqual({ ok: true });
    expect(await store.read()).toMatchObject({ status: "ready", draft: v3Draft() });
    expect((await store.listStarted()).map(({ draftId }) => draftId).sort()).toEqual(["guest-v3", "new"]);
    expect(await store.resume("unknown")).toEqual({ ok: false });
  });

  it("a tab left on the previous tribute can neither read, write nor remove the new one", async () => {
    const database = memoryDatabase();
    database.current = v3Draft();
    const older = new GuestDraftV3Store(new MemoryDriver(database));
    await older.read();
    await new GuestDraftV3Store(new MemoryDriver(database)).startNew(blank("new"));
    expect(await older.read()).toMatchObject({ status: "error" });
    expect(await older.addPhoto(prepared("late"), 0, T2)).toEqual({ ok: false, reason: "revision_conflict" });
    await older.clear();
    expect(database.current).toMatchObject({ draftId: "new" });
  });

  it("keeps nothing of a draft nobody answered", () => {
    expect(isBlankGuestDraft(blank("a"))).toBe(true);
    expect(isBlankGuestDraft({ ...blank("a"), content: { welcome: { status: "completed" }, hero: { displayName: null, photo: null } } })).toBe(true);
    expect(isBlankGuestDraft(v3Draft())).toBe(false);
    expect(isBlankGuestDraft({ ...blank("a"), photos: [{}] })).toBe(false);
    expect(isBlankGuestDraft({ draftId: "damaged" })).toBe(false);
  });
});

describe("UX-F (F09) — the drafts of one account are out of reach of another", () => {
  const started = (draftId: string, displayName: string): GuestDraftV3 => {
    const created = createGuestDraftV3({
      draftId, transferKey: `${draftId}-key`, now: T0, language: "fr",
      content: { hero: { displayName, birth: null, death: null, shortPhrase: null, photo: null } } as never,
    });
    if (!created.ok) throw new Error(created.reason);
    return created.draft;
  };
  function browser() {
    const factory = memoryIndexedDb();
    return (account: string | null) => createIndexedDbGuestDraftV3Store(account, factory);
  }
  const names = async (store: GuestDraftV3Store) =>
    (await store.listStarted()).map((draft) => (draft.content as { hero: { displayName: string } }).hero.displayName).sort();

  it("B neither sees, resumes, writes nor removes what A began; A finds it whole, with its photo", async () => {
    const open = browser();
    const a = open("A");
    await a.startNew(started("a1", "Rani"));
    expect(await a.addPhoto(prepared("photo-a"), 0, T1)).toMatchObject({ ok: true });
    await open("A").startNew(started("a2", "Jeanne"));

    const b = open("B");
    expect(await b.read()).toEqual({ status: "empty" });
    expect(await names(b)).toEqual([]);
    expect(await b.resume("a1")).toEqual({ ok: false });
    await b.startNew(started("b1", "Louis"));
    expect(await names(b)).toEqual(["Louis"]);
    await b.clear();
    expect(await b.read()).toEqual({ status: "empty" });

    const back = open("A");
    expect(await names(back)).toEqual(["Jeanne", "Rani"]);
    expect(await back.resume("a1")).toEqual({ ok: true });
    expect(await back.read()).toMatchObject({ status: "ready", draft: { draftId: "a1", photos: [{ localId: "photo-a" }] } });
    expect(await back.readPhoto("photo-a")).toMatchObject({ ok: true });
  });

  it("a historical guest draft stays the guest's, seen by no account's workshop", async () => {
    const open = browser();
    await open(null).save(started("g", "Rani"), null);
    for (const account of ["A", "B"]) {
      expect(await open(account).read()).toEqual({ status: "empty" });
      expect(await names(open(account))).toEqual([]);
      await open(account).startNew(started(`new-${account}`, account));
    }
    expect(await names(open(null))).toEqual(["Rani"]);
    expect(await open(null).read()).toMatchObject({ status: "ready", draft: { draftId: "g" } });
  });

  it("saved by A, the guest draft moves to A whole; an interrupted save is resumed by A alone", async () => {
    const open = browser();
    const olderTab = open(null);
    await olderTab.save(started("g", "Rani"), null);
    await olderTab.addPhoto(prepared("photo-g"), 0, T1);
    await open("A").startNew(started("a1", "Jeanne"));

    const saving = open(null);
    await saving.read();
    expect(await olderTab.isStillOpen()).toBe(true);
    expect(await saving.claim("A")).toEqual({ ok: true });
    expect(await olderTab.isStillOpen()).toBe(false);
    expect(await saving.readPhoto("photo-g")).toMatchObject({ ok: true });
    expect(await open(null).read()).toEqual({ status: "empty" });
    expect(await open("B").read()).toEqual({ status: "empty" });
    expect(await open("A").read()).toMatchObject({ status: "ready", draft: { draftId: "g" } });
    expect(await names(open("A"))).toEqual(["Jeanne", "Rani"]);

    // Saved: only that draft and its photo leave the browser.
    await saving.clear();
    expect(await names(open("A"))).toEqual(["Jeanne"]);
    expect(await open("A").readPhoto("photo-g")).toMatchObject({ ok: false });
  });

  it("removing one draft leaves the photos every other scope holds", async () => {
    const open = browser();
    const [guest, a, b] = [open(null), open("A"), open("B")];
    await guest.save(started("g", "Guest"), null);
    await a.startNew(started("a1", "A"));
    await b.startNew(started("b1", "B"));
    await guest.addPhoto(prepared("pg"), 0, T1);
    await a.addPhoto(prepared("pa"), 0, T1);
    await b.addPhoto(prepared("pb"), 0, T1);
    await b.clear();
    expect(await guest.readPhoto("pg")).toMatchObject({ ok: true });
    expect(await a.readPhoto("pa")).toMatchObject({ ok: true });
    expect(await b.readPhoto("pb")).toMatchObject({ ok: false });
  });
});
