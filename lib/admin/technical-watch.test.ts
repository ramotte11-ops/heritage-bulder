import { describe, expect, it } from "vitest";
import { SERVICE_IDS, type Finding, type ServiceId } from "./services-health";
import { advanceWatch, initialWatchState, isOpen, parseWatchState, pulseOf, type MailStatus, type WatchState } from "./technical-watch";

const START = Date.parse("2026-12-25T10:00:00.000Z");
const at = (pass: number) => new Date(START + pass * 600_000).toISOString();
const G: Finding = { status: "green", explanation: "ok" };
const O: Finding = { status: "orange", explanation: "lent" };
const R: Finding = { status: "red", explanation: "panne" };
const X: Finding = { status: "grey", explanation: "inconnu" };
const OFF: Finding = { status: "grey", explanation: "désactivé", chosen: true };
const TEST: Finding = { status: "orange", explanation: "mode test", chosen: true };

const all = (finding: Finding) => Object.fromEntries(SERVICE_IDS.map((id) => [id, finding])) as Record<ServiceId, Finding>;

/** One pass per finding, everything else being fine. */
function watch(findings: Finding[], { service = "video", mail = "ready", from = initialWatchState(at(0)), first = 0 }:
  { service?: ServiceId; mail?: MailStatus; from?: WatchState; first?: number } = {}) {
  let ids = from.incidents.length;
  return findings.reduce((state, finding, index) =>
    advanceWatch(state, { ...all(G), [service]: finding }, at(first + index), { mail, newId: () => `i${++ids}` }), from);
}
const steps = (state: WatchState) => state.incidents.map(({ vigilanceAt, incidentAt, closedAt, outcome }) =>
  [vigilanceAt, incidentAt, closedAt].map((date) => (date ? (Date.parse(date) - START) / 600_000 : null)).concat(outcome as never));

describe("surveillance : confirmation", () => {
  it("n’ouvre rien pour un échec isolé ni pour une lenteur passagère", () => {
    expect(watch([G, R, G, G, O, O, G, G, R]).incidents).toEqual([]);
  });

  it("confirme un incident au deuxième échec, daté du premier", () => {
    const state = watch([G, R, R]);
    expect(steps(state)).toEqual([[null, 1, null, null]]);
    expect(state.incidents[0]).toMatchObject({ service: "video", explanation: "panne" });
    expect(state.outbox).toEqual([{ id: "i1", step: "incident" }]);
  });

  it("voit un service qui tombe une fois sur deux", () => {
    expect(steps(watch([R, G, R]))).toEqual([[null, 0, null, null]]);
  });

  it("n’attend pas pour des photos devenues publiques", () => {
    expect(steps(watch([G, { ...R, certain: true }], { service: "media" }))).toEqual([[null, 1, null, null]]);
  });

  it("signale une anomalie mineure qui dure, sans e-mail", () => {
    const state = watch([O, O, O]);
    expect(steps(state)).toEqual([[0, null, null, null]]);
    expect(state.outbox).toEqual([]);
  });

  it("laisse au registre le temps de son rattrapage horaire", () => {
    expect(watch(Array(6).fill(O), { service: "register" }).incidents).toEqual([]);
    expect(steps(watch(Array(7).fill(O), { service: "register" }))).toEqual([[0, null, null, null]]);
  });

  it("ne tient pas compte d’un échec d’avant une longue interruption", () => {
    expect(watch([R], { from: watch([R]), first: 20 }).incidents).toEqual([]);
  });
});

describe("surveillance : états voulus ou inconnus", () => {
  it.each([["désactivé", OFF], ["inconnu", X], ["en mode test", TEST]])("n’ouvre jamais rien pour un service %s", (_, finding) => {
    expect(watch(Array(20).fill(finding)).incidents).toEqual([]);
  });

  it("ne déclare pas résolu un incident dont l’état devient inconnu", () => {
    expect(steps(watch([R, R, ...Array(10).fill(X)]))).toEqual([[null, 0, null, null]]);
  });

  it("clôt le suivi d’un service désactivé pendant un incident, sans parler de résolution", () => {
    expect(steps(watch([R, R, OFF, OFF, OFF]))).toEqual([[null, 0, 2, "stopped"]]);
  });
});

describe("surveillance : une seule alerte par étape", () => {
  it("n’ajoute rien pendant un incident qui dure deux jours", () => {
    const state = watch(Array(288).fill(R));
    expect(steps(state)).toEqual([[null, 0, null, null]]);
    expect(state.outbox).toHaveLength(1);
  });

  it("aggrave une vigilance sans ouvrir un second incident", () => {
    expect(steps(watch([O, O, O, R, R, R]))).toEqual([[0, 3, null, null]]);
  });

  it("résout après trois contrôles normaux, daté du premier, et l’annonce", () => {
    expect(steps(watch([R, R, G, G]))).toEqual([[null, 0, null, null]]);
    const state = watch([R, R, G, G, G, G]);
    expect(steps(state)).toEqual([[null, 0, 2, "resolved"]]);
    expect(state.outbox).toEqual([{ id: "i1", step: "incident" }, { id: "i1", step: "closed" }]);
  });

  it("ne croit pas à un retour qui ne tient pas", () => {
    expect(steps(watch([R, R, G, G, R, G, G, R]))).toEqual([[null, 0, null, null]]);
  });

  it("résout une vigilance sans e-mail", () => {
    const state = watch([O, O, O, G, G, G]);
    expect(steps(state)).toEqual([[0, null, 3, "resolved"]]);
    expect(state.outbox).toEqual([]);
  });

  it("ouvre un nouvel incident après une vraie rechute", () => {
    expect(steps(watch([R, R, G, G, G, R, R]))).toEqual([[null, 0, 2, "resolved"], [null, 5, null, null]]);
  });

  it("n’accumule pas d’e-mails tant que l’envoi est désactivé", () => {
    expect(watch([R, R], { mail: "off" }).outbox).toEqual([]);
  });

  it("borne l’historique sans jamais perdre un incident ouvert", () => {
    const cycle = [R, R, G, G, G];
    let state = watch([R, R], { service: "payment" });
    for (let i = 0; i < 60; i += 1) {
      state = cycle.reduce((current, finding, index) => advanceWatch(current, { ...all(G), video: finding, payment: X }, at(2 + i * 5 + index),
        { mail: "off", newId: () => `v${i}` }), state);
    }
    expect(state.incidents.length).toBeLessThanOrEqual(51);
    expect(state.incidents.filter(isOpen).map(({ service }) => service)).toEqual(["payment"]);
  });
});

describe("surveillance : lecture de l’état", () => {
  it("reconnaît un arrêt de la surveillance elle-même", () => {
    expect(pulseOf({ checkedAt: at(0) }, new Date(at(3)))).toBe("running");
    expect(pulseOf({ checkedAt: at(0) }, new Date(at(4)))).toBe("silent");
  });

  it("relit ce qu’elle écrit et refuse un état abîmé", () => {
    const state = watch([R, R, G, G, G]);
    expect(parseWatchState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    for (const wrong of [null, {}, { ...state, incidents: null }, { ...state, revision: "3" }, { ...state, mail: "x" },
      { ...state, incidents: [{ ...state.incidents[0], service: "x" }] }]) {
      expect(() => parseWatchState(wrong)).toThrow();
    }
  });
});
