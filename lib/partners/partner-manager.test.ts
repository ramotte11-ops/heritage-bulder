import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStripe } from "@/lib/commerce/stripe/fake-provider";
import { PaymentProviderError } from "@/lib/commerce/stripe/provider";
import { createPartnerManager } from "./partner-manager";
import type { PartnerRepository, PreparedTerms } from "./partner-repository";

const prepared = (over: Partial<PreparedTerms> = {}): PreparedTerms => ({
  outcome: "prepared", terms_id: "t1", partner_id: "p1", coupon_id: "hhp-t1", code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, replaces: null, ...over,
});
function setup(terms: Awaited<ReturnType<PartnerRepository["prepareTerms"]>>) {
  const fake = new FakeStripe({ nowSeconds: 1_796_000_000 });
  const repository = {
    environment: "test" as const,
    prepareTerms: vi.fn(async () => terms),
    activateTerms: vi.fn(async () => ({ outcome: "active" as const })),
    promotionsToClose: vi.fn(async (): Promise<Awaited<ReturnType<PartnerRepository["promotionsToClose"]>>> => []),
    confirmPromotionClosed: vi.fn(async () => ({ outcome: "closed" })),
    stop: vi.fn(async () => ({ outcome: "stopped" })),
  };
  return { fake, repository, manager: createPartnerManager({ repository: repository as unknown as PartnerRepository, provider: fake }) };
}
beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });

describe("INFLUENCE-01 — codes chez Stripe", () => {
  it("n'active en base qu'un code créé et relu conforme", async () => {
    const { fake, repository, manager } = setup(prepared());
    expect(await manager.activate("admin", "p1")).toEqual({ status: "active" });
    const id = (repository.activateTerms.mock.calls[0] as unknown as string[])[2]!;
    expect(fake.promotion(id)).toMatchObject({ code: "CAMILLE10", active: true, couponId: "hhp-t1" });
  });

  it("reprend une création interrompue sans doublon", async () => {
    const { fake, repository, manager } = setup(prepared());
    fake.inject("createPromotionCode", new PaymentProviderError("ambiguous", "timeout"), true);
    expect(await manager.activate("admin", "p1")).toEqual({ status: "pending", reason: "provider_unreachable" });
    expect(repository.activateTerms).not.toHaveBeenCalled();
    expect(await manager.activate("admin", "p1")).toEqual({ status: "active" });
    expect(await fake.findPromotionCodes("hhp-t1")).toHaveLength(1);
  });

  it("rend l'ancien code utilisable si Stripe refuse le nouveau", async () => {
    const { fake, repository, manager } = setup(prepared({ terms_id: "t2", coupon_id: "hhp-t2", replaces: null }));
    await fake.createCoupon({ id: "hhp-t1", percentOff: 10 });
    const old = await fake.createPromotionCode({ couponId: "hhp-t1", code: "CAMILLE10" });
    repository.prepareTerms.mockResolvedValue(prepared({ terms_id: "t2", coupon_id: "hhp-t2", replaces: { terms_id: "t1", promotion_code_id: old.id } }));
    fake.inject("createPromotionCode", new PaymentProviderError("definitive", "parameter_invalid", 400));
    expect(await manager.activate("admin", "p1")).toEqual({ status: "pending", reason: "provider_refused" });
    expect(fake.promotion(old.id)!.active).toBe(true);
    expect(await manager.activate("admin", "p1")).toEqual({ status: "active" });
    expect(fake.promotion(old.id)!.active).toBe(false);
  });

  it("n'adopte jamais un code étranger ni un coupon d'un autre taux", async () => {
    const first = setup(prepared());
    first.fake.addForeignPromotion("CAMILLE10");
    expect(await first.manager.activate("admin", "p1")).toEqual({ status: "pending", reason: "code_taken_at_provider" });
    const second = setup(prepared());
    await second.fake.createCoupon({ id: "hhp-t1", percentOff: 50 });
    expect(await second.manager.activate("admin", "p1")).toEqual({ status: "pending", reason: "provider_mismatch" });
    expect(second.repository.activateTerms).not.toHaveBeenCalled();
  });

  it("transmet un refus de la base sans appeler Stripe", async () => {
    const { fake, manager } = setup({ outcome: "refused", reason: "vat_regime_missing" });
    expect(await manager.activate("admin", "p1")).toEqual({ status: "refused", reason: "vat_regime_missing" });
    expect(fake.totalCalls()).toBe(0);
  });

  it("ferme la base d'abord ; un échec de Stripe reste à reprendre", async () => {
    const { fake, repository, manager } = setup(prepared());
    await fake.createCoupon({ id: "hhp-t1", percentOff: 10 });
    const promotion = await fake.createPromotionCode({ couponId: "hhp-t1", code: "CAMILLE10" });
    repository.promotionsToClose.mockResolvedValue([{ terms_id: "t1", coupon_id: "hhp-t1", promotion_code_id: promotion.id }]);
    fake.inject("setPromotionCodeActive", new PaymentProviderError("ambiguous", "timeout"));
    expect(await manager.stop("admin", "p1", "suspended", "motif")).toEqual({ status: "stopped", remaining: 1 });
    expect(repository.confirmPromotionClosed).not.toHaveBeenCalled();
    expect(await manager.closePromotions()).toEqual({ closed: 1, remaining: 0 });
    expect(fake.promotion(promotion.id)!.active).toBe(false);
  });

  it("retrouve par son coupon le code d'une préparation abandonnée", async () => {
    const { fake, repository, manager } = setup(prepared());
    await fake.createCoupon({ id: "hhp-t1", percentOff: 10 });
    const promotion = await fake.createPromotionCode({ couponId: "hhp-t1", code: "CAMILLE10" });
    repository.promotionsToClose.mockResolvedValue([{ terms_id: "t1", coupon_id: "hhp-t1", promotion_code_id: null }]);
    expect(await manager.closePromotions()).toEqual({ closed: 1, remaining: 0 });
    expect(fake.promotion(promotion.id)!.active).toBe(false);
  });
});
