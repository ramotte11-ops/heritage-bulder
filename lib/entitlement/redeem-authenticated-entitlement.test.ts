import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  EntitlementRepository,
  RedeemEntitlementOutcome,
} from "@/lib/adapters/entitlement-repository";
import type { OwnerRepository } from "@/lib/adapters/owner-repository";
import type { Entitlement } from "@/types/entitlement";
import type { Owner } from "@/types/owner";
import { OFFERS } from "@/config/offers";
import { redeemAuthenticatedEntitlement } from "./redeem-authenticated-entitlement";
import type { AuthenticatedIdentity } from "./resolve-owner";

// File-level, so a failing assertion inside a test that installed a spy
// can never leak it into the next test.
afterEach(() => {
  vi.restoreAllMocks();
});

const AUTH_USER_ID = "auth-user-1";
const OWNER_ID = "owner-1";
const ENTITLEMENT_ID = "entitlement-1";

const IDENTITY: AuthenticatedIdentity = {
  id: AUTH_USER_ID,
  email: "famille@example.test",
  email_confirmed_at: "2026-09-01T10:00:00.000Z",
  is_anonymous: false,
};

const OWNER: Owner = {
  id: OWNER_ID,
  authUserId: AUTH_USER_ID,
  email: "famille@example.test",
  createdAt: "2026-09-01T10:00:00.000Z",
  updatedAt: "2026-09-01T10:00:00.000Z",
};

function entitlement(overrides: Partial<Entitlement> = {}): Entitlement {
  return {
    id: ENTITLEMENT_ID,
    source: "direct",
    externalOrderId: null,
    offerId: "intemporel",
    status: "available",
    ownerId: null,
    createdAt: "2026-09-01T10:00:00.000Z",
    redeemedAt: null,
    updatedAt: "2026-09-01T10:00:00.000Z",
    ...overrides,
  };
}

function deps({
  owner = OWNER,
  entitlementRow = entitlement(),
  outcome = { status: "redeemed", memorialId: "memorial-1" } as RedeemEntitlementOutcome,
  ownerRepository: ownerOverride,
}: {
  owner?: Owner | null;
  entitlementRow?: Entitlement | null;
  outcome?: RedeemEntitlementOutcome;
  ownerRepository?: Partial<OwnerRepository>;
} = {}) {
  const redeem = vi.fn().mockResolvedValue(outcome);
  const ownerRepository: OwnerRepository = {
    findByAuthUserId: vi.fn().mockResolvedValue(owner),
    findByEmail: vi.fn().mockResolvedValue(null),
    create: vi.fn(async () => {
      throw new Error("create() was not expected to be called");
    }),
    ...ownerOverride,
  };
  const entitlementRepository: EntitlementRepository = {
    findById: vi.fn().mockResolvedValue(entitlementRow),
    redeem,
    // Mission 013 additions. Present so this fixture satisfies the port;
    // the keyless path under test must never reach any of them.
    findByActivationKeyHash: vi.fn(),
    findByExternalOrder: vi.fn(),
    issueWithActivationKey: vi.fn(),
    swapActivationKey: vi.fn(),
    redeemWithActivationKey: vi.fn(),
  };

  return { ownerRepository, entitlementRepository, redeem };
}

describe("redeemAuthenticatedEntitlement — the happy path", () => {
  it("J: redeems and returns the memorial id", async () => {
    const d = deps();

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "redeemed", memorialId: "memorial-1" });
  });

  it("Mission 013: the keyless path stays keyless — no regression", async () => {
    // A right granted directly by HERITAGE has no activation key at all.
    // This path must keep using redeem(), never the key-checked wrapper.
    const d = deps();

    await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(d.redeem).toHaveBeenCalledTimes(1);
    expect(d.entitlementRepository.redeemWithActivationKey).not.toHaveBeenCalled();
    expect(d.entitlementRepository.findByActivationKeyHash).not.toHaveBeenCalled();
  });

  it("O: the owner id sent to the RPC comes from server-side resolution, never from the caller", async () => {
    // There is no ownerId parameter to pass at all — the only way one
    // reaches the RPC is through resolveOwnerForIdentity.
    const d = deps({ owner: { ...OWNER, id: "owner-resolved-server-side" } });

    await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(d.redeem).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: "owner-resolved-server-side" }),
    );
  });

  it("K: the same owner retrying gets the same memorial back, not an error", async () => {
    const d = deps({
      entitlementRow: entitlement({ status: "redeemed", ownerId: OWNER_ID }),
      outcome: { status: "alreadyRedeemed", memorialId: "memorial-1" },
    });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "alreadyRedeemed", memorialId: "memorial-1" });
    // Status is the RPC's call, under its row lock — this layer must not
    // pre-reject a non-available entitlement, or idempotence breaks.
    expect(d.redeem).toHaveBeenCalledTimes(1);
  });
});

describe("redeemAuthenticatedEntitlement — Offer drives type and skin", () => {
  it("I: derives memorialType from the Offer, never from the caller", async () => {
    const d = deps({ entitlementRow: entitlement({ offerId: "juif" }) });

    await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(d.redeem).toHaveBeenCalledWith(
      expect.objectContaining({
        memorialType: OFFERS.juif.memorialType,
        skinId: "juif",
      }),
    );
  });

  it.each(Object.keys(OFFERS) as (keyof typeof OFFERS)[])(
    "G: resolves the single allowed skin automatically for offer %s",
    async (offerId) => {
      const d = deps({ entitlementRow: entitlement({ offerId }) });

      const result = await redeemAuthenticatedEntitlement(d, {
        identity: IDENTITY,
        entitlementId: ENTITLEMENT_ID,
      });

      expect(result.status).toBe("redeemed");
      expect(d.redeem).toHaveBeenCalledWith(
        expect.objectContaining({ skinId: OFFERS[offerId].allowedSkins[0] }),
      );
    },
  );

  it("H: still asks for a choice when a multi-skin offer declares no usable default", async () => {
    // 13-L1 (contrat V1.1 § 3.11): real offers now declare `defaultSkin`.
    // An offer row WITHOUT one keeps the original guarantee: never guess.
    const multiSkin = { ...OFFERS.intemporel, allowedSkins: ["intemporel", "musulman"] as const, defaultSkin: undefined as never };
    vi.spyOn(OFFERS, "intemporel", "get").mockReturnValue(multiSkin);
    const d = deps();

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({
      status: "skinSelectionRequired",
      allowedSkins: ["intemporel", "musulman"],
    });
    expect(d.redeem).not.toHaveBeenCalled();
  });

  it("uses the supplied skin when the offer allows it", async () => {
    const d = deps({ entitlementRow: entitlement({ offerId: "musulman" }) });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
      selectedSkin: "musulman",
    });

    expect(result.status).toBe("redeemed");
    expect(d.redeem).toHaveBeenCalledWith(expect.objectContaining({ skinId: "musulman" }));
  });

  it("I: refuses a skin the offer does not allow, before any RPC call", async () => {
    const d = deps({ entitlementRow: entitlement({ offerId: "intemporel" }) });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
      selectedSkin: "juif",
    });

    expect(result).toEqual({ status: "invalidSkin" });
    expect(d.redeem).not.toHaveBeenCalled();
  });

  it("F: refuses an offer this build does not know, before any RPC call", async () => {
    const d = deps({
      entitlementRow: entitlement({ offerId: "an-offer-from-the-future" as never }),
    });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "invalidOffer" });
    expect(d.redeem).not.toHaveBeenCalled();
  });
});

describe("redeemAuthenticatedEntitlement — Mission 029B: skinVariant", () => {
  it("passes skinVariant: 'light' explicitly on every redemption — the current parcours' documented temporary default", async () => {
    const d = deps();

    await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(d.redeem).toHaveBeenCalledWith(expect.objectContaining({ skinVariant: "light" }));
  });

  it("never derives skinVariant from the offer/skin selection — same value across every offer", async () => {
    for (const offerId of Object.keys(OFFERS) as (keyof typeof OFFERS)[]) {
      const d = deps({ entitlementRow: entitlement({ offerId }) });

      await redeemAuthenticatedEntitlement(d, {
        identity: IDENTITY,
        entitlementId: ENTITLEMENT_ID,
      });

      expect(d.redeem).toHaveBeenCalledWith(expect.objectContaining({ skinVariant: "light" }));
    }
  });
});

describe("redeemAuthenticatedEntitlement — refusals", () => {
  it("F: never calls the RPC when the entitlement does not exist", async () => {
    const d = deps({ entitlementRow: null });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "entitlementNotFound" });
    expect(d.redeem).not.toHaveBeenCalled();
  });

  it("M: surfaces a revoked entitlement as a refusal", async () => {
    const d = deps({
      entitlementRow: entitlement({ status: "revoked" }),
      outcome: { status: "notAvailable" },
    });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "entitlementNotAvailable" });
  });

  it("L: refuses an entitlement already consumed by another owner", async () => {
    const d = deps({
      entitlementRow: entitlement({ status: "redeemed", ownerId: "somebody-else" }),
      outcome: { status: "ownedByAnotherOwner" },
    });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    // No memorial id, and nothing revealing whose it is.
    expect(result).toEqual({ status: "entitlementOwnedByAnotherOwner" });
  });

  it("N: reports the 011A integrity anomaly as a safe application result", async () => {
    const d = deps({ outcome: { status: "integrityAnomaly" } });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "integrityError" });
  });

  it("N: never leaks a SQL message, code or stack into any result", async () => {
    const outcomes: RedeemEntitlementOutcome[] = [
      { status: "notFound" },
      { status: "notAvailable" },
      { status: "ownedByAnotherOwner" },
      { status: "integrityAnomaly" },
    ];

    for (const outcome of outcomes) {
      const result = await redeemAuthenticatedEntitlement(deps({ outcome }), {
        identity: IDENTITY,
        entitlementId: ENTITLEMENT_ID,
      });

      const serialized = JSON.stringify(result);
      expect(serialized).not.toMatch(/HH\d{3}|SQLSTATE|pg_|relation |duplicate key|at Object\./);
      expect(Object.keys(result)).toEqual(["status"]);
    }
  });
});

describe("redeemAuthenticatedEntitlement — owner resolution short-circuits", () => {
  it("stops at the identity check without reading any entitlement", async () => {
    const d = deps();

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: { ...IDENTITY, is_anonymous: true },
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result.status).toBe("invalidAuthenticatedIdentity");
    expect(d.entitlementRepository.findById).not.toHaveBeenCalled();
    expect(d.redeem).not.toHaveBeenCalled();
  });

  it("C: an unlinked owner at the same email blocks the redemption entirely", async () => {
    const d = deps({
      owner: null,
      ownerRepository: {
        findByAuthUserId: vi.fn().mockResolvedValue(null),
        findByEmail: vi.fn().mockResolvedValue({ ...OWNER, authUserId: null }),
      },
    });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "ownerLinkConflict" });
    expect(d.redeem).not.toHaveBeenCalled();
  });

  it("D: an email owned by another auth user blocks the redemption entirely", async () => {
    const d = deps({
      owner: null,
      ownerRepository: {
        findByAuthUserId: vi.fn().mockResolvedValue(null),
        findByEmail: vi.fn().mockResolvedValue({ ...OWNER, authUserId: "another-auth-user" }),
      },
    });

    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY,
      entitlementId: ENTITLEMENT_ID,
    });

    expect(result).toEqual({ status: "ownerIdentityConflict" });
    expect(d.redeem).not.toHaveBeenCalled();
  });
});

describe("13-L1 — collection choice at activation (contrat V1.1 § 3.11)", () => {
  it("uses the Intemporel offer's defaultSkin when nothing was chosen (no skinSelectionRequired)", async () => {
    const d = deps({ entitlementRow: entitlement({ offerId: "intemporel" }) });
    const result = await redeemAuthenticatedEntitlement(d, { identity: IDENTITY, entitlementId: ENTITLEMENT_ID });
    expect(result.status).toBe("redeemed");
    expect(d.redeem).toHaveBeenCalledWith(expect.objectContaining({ skinId: "intemporel", skinVariant: "light" }));
  });

  it("a supplied choice prevails over defaultSkin (14-MC-02)", async () => {
    const d = deps({ entitlementRow: entitlement({ offerId: "intemporel" }) });
    await redeemAuthenticatedEntitlement(d, { identity: IDENTITY, entitlementId: ENTITLEMENT_ID, selectedSkin: "intemporel" });
    expect(d.redeem).toHaveBeenCalledWith(expect.objectContaining({ skinId: "intemporel" }));
  });

  it("accepts Épure (open to every family, PO 2026-12-15) on the Intemporel offer (14-MC-01)", async () => {
    const d = deps({ entitlementRow: entitlement({ offerId: "intemporel" }) });
    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY, entitlementId: ENTITLEMENT_ID, selectedSkin: "epure",
    });
    expect(result.status).toBe("redeemed");
    expect(d.redeem).toHaveBeenCalledWith(expect.objectContaining({ skinId: "epure" }));
  });

  it("never lets a cultural offer take Épure", async () => {
    const d = deps({ entitlementRow: entitlement({ offerId: "musulman" }) });
    const result = await redeemAuthenticatedEntitlement(d, {
      identity: IDENTITY, entitlementId: ENTITLEMENT_ID, selectedSkin: "epure",
    });
    expect(result).toEqual({ status: "invalidSkin" });
    expect(d.redeem).not.toHaveBeenCalled();
  });
});
