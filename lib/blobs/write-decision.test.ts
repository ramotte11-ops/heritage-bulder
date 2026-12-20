import { describe, expect, it, vi } from "vitest";
import { writeDecision, WriteDecisionArgumentError, type DecisionStore } from "./write-decision";

// CR-2.1 — matrice unitaire : issue de l'écriture × issue de la relecture.
// Le magasin est un double minimal ; l'intégration réelle (SDK + émulateur)
// est couverte par write-decision.emulator.test.ts.

type SetBehaviour = "true" | "false" | "throw" | "hang";
type ReadBehaviour = "mine" | "other" | "absent" | "error";
const KEY = "hh1/epoch/op/operation/1";
const MINE = "valeur-unique-décision-A";
const OTHER = "valeur-unique-décision-B";

function fakeStore(set: SetBehaviour, read: ReadBehaviour) {
  const calls = { set: 0, read: 0, setOptions: [] as unknown[] };
  const store: DecisionStore = {
    set: async (_key, _value, options) => {
      calls.set++;
      calls.setOptions.push(options);
      if (set === "throw") throw new Error(`fetch failed https://edge/${KEY}?value=${MINE}`);
      if (set === "hang") return new Promise(() => undefined);
      return set === "true" ? { modified: true, etag: '"etag-ack"' } : { modified: false };
    },
    getWithMetadata: async () => {
      calls.read++;
      if (read === "error") throw new Error(`read failed ${KEY}`);
      if (read === "absent") return null;
      return { data: read === "mine" ? MINE : OTHER, etag: `"etag-${read}"` };
    },
  };
  return { store, calls };
}

describe("writeDecision — W3/W4 matrice écriture × relecture forte", () => {
  const expected: Record<Exclude<SetBehaviour, "hang">, Record<ReadBehaviour, string>> = {
    // Même un accusé positif est relu par défaut : la relecture décide.
    true: { mine: "won", other: "lost", absent: "absent", error: "unresolved" },
    false: { mine: "won", other: "lost", absent: "absent", error: "unresolved" },
    throw: { mine: "won", other: "lost", absent: "absent", error: "unresolved" },
  };
  for (const set of ["true", "false", "throw"] as const) {
    for (const read of ["mine", "other", "absent", "error"] as const) {
      it(`set=${set} × relecture=${read} → ${expected[set][read]}`, async () => {
        const { store, calls } = fakeStore(set, read);
        const result = await writeDecision(store, KEY, MINE, { kind: "create" });
        expect(result.outcome).toBe(expected[set][read]);
        expect(calls.set).toBe(1);
        expect(calls.read).toBe(1);
        if (result.outcome === "won") expect(result).toEqual({ outcome: "won", etag: '"etag-mine"', via: "readback" });
        if (result.outcome === "lost") expect(result.current).toEqual({ value: OTHER, etag: '"etag-other"' });
        if (result.outcome === "unresolved") expect(result.cause).toBe("readback-failed");
      });
    }
  }

  it("W3 — trustAck : modified:true suffit, aucune relecture", async () => {
    const { store, calls } = fakeStore("true", "error");
    expect(await writeDecision(store, KEY, MINE, { kind: "create" }, { trustAck: true }))
      .toEqual({ outcome: "won", etag: '"etag-ack"', via: "ack" });
    expect(calls.read).toBe(0);
  });

  it("W3 — trustAck ne fait jamais confiance à modified:false", async () => {
    const { store, calls } = fakeStore("false", "mine");
    expect((await writeDecision(store, KEY, MINE, { kind: "create" }, { trustAck: true })).outcome).toBe("won");
    expect(calls.read).toBe(1);
  });
});

describe("writeDecision — conditions transmises (W2/W6)", () => {
  it("create → onlyIfNew, replace → onlyIfMatch ; jamais d'écriture inconditionnelle", async () => {
    const { store, calls } = fakeStore("true", "mine");
    await writeDecision(store, KEY, MINE, { kind: "create" });
    await writeDecision(store, KEY, MINE, { kind: "replace", expectedEtag: '"etag-1"' });
    expect(calls.setOptions).toEqual([{ onlyIfNew: true }, { onlyIfMatch: '"etag-1"' }]);
  });

  it("replace dont la clé a disparu → absent (anomalie), jamais lost", async () => {
    const { store } = fakeStore("false", "absent");
    expect(await writeDecision(store, KEY, MINE, { kind: "replace", expectedEtag: '"etag-1"' }))
      .toEqual({ outcome: "absent" });
  });
});

describe("writeDecision — échéance (W5)", () => {
  it("échéance déjà passée → unresolved/deadline sans aucune requête", async () => {
    const { store, calls } = fakeStore("true", "mine");
    expect(await writeDecision(store, KEY, MINE, { kind: "create" }, { deadline: AbortSignal.abort() }))
      .toEqual({ outcome: "unresolved", cause: "deadline" });
    expect(calls).toMatchObject({ set: 0, read: 0 });
  });

  it("écriture bloquée au-delà de l'échéance → unresolved/deadline, aucune relecture émise", async () => {
    const { store, calls } = fakeStore("hang", "mine");
    const controller = new AbortController();
    const pending = writeDecision(store, KEY, MINE, { kind: "create" }, { deadline: controller.signal });
    controller.abort();
    expect(await pending).toEqual({ outcome: "unresolved", cause: "deadline" });
    expect(calls).toMatchObject({ set: 1, read: 0 });
  });

  it("relecture bloquée au-delà de l'échéance → unresolved/deadline", async () => {
    const controller = new AbortController();
    const store: DecisionStore = {
      set: async () => ({ modified: false }),
      getWithMetadata: () => { controller.abort(); return new Promise(() => undefined); },
    };
    expect(await writeDecision(store, KEY, MINE, { kind: "create" }, { deadline: controller.signal }))
      .toEqual({ outcome: "unresolved", cause: "deadline" });
  });

  it("échéance non atteinte : comportement identique à l'absence d'échéance", async () => {
    const { store } = fakeStore("false", "mine");
    const controller = new AbortController();
    expect((await writeDecision(store, KEY, MINE, { kind: "create" }, { deadline: controller.signal })).outcome)
      .toBe("won");
  });
});

describe("writeDecision — W5 arguments, W7 rejouabilité, W8 discrétion", () => {
  it("ne rejette que sur argument invalide", async () => {
    const { store, calls } = fakeStore("true", "mine");
    await expect(writeDecision(store, "", MINE, { kind: "create" })).rejects.toBeInstanceOf(WriteDecisionArgumentError);
    await expect(writeDecision(store, KEY, "", { kind: "create" })).rejects.toBeInstanceOf(WriteDecisionArgumentError);
    await expect(writeDecision(store, KEY, MINE, { kind: "replace", expectedEtag: "" }))
      .rejects.toBeInstanceOf(WriteDecisionArgumentError);
    await expect(writeDecision(store, KEY, MINE, { kind: "upsert" } as never))
      .rejects.toBeInstanceOf(WriteDecisionArgumentError);
    expect(calls.set).toBe(0);
  });

  it("une erreur d'argument ne cite ni la clé ni la valeur", async () => {
    const { store } = fakeStore("true", "mine");
    const error = await writeDecision(store, KEY, MINE, { kind: "replace", expectedEtag: "" }).catch((e) => e);
    expect(String(error.message)).not.toContain(KEY);
    expect(String(error.message)).not.toContain(MINE);
  });

  it("aucun incident réseau ne fuit vers les journaux ni vers le résultat", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined));
    try {
      const { store } = fakeStore("throw", "error");
      const result = await writeDecision(store, KEY, MINE, { kind: "create" });
      expect(result).toEqual({ outcome: "unresolved", cause: "readback-failed" });
      expect(JSON.stringify(result)).not.toContain(MINE);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("W7 — deux appels identiques après une issue incertaine convergent", async () => {
    let stored: string | null = null;
    let lose = true;
    const store: DecisionStore = {
      set: async (_k, value) => {
        if (stored === null) stored = value;
        if (lose) { lose = false; throw new Error("réponse perdue"); }
        return { modified: false };
      },
      getWithMetadata: async () => {
        if (lose === false && stored !== null && first) { first = false; throw new Error("relecture perdue"); }
        return stored === null ? null : { data: stored, etag: '"e"' };
      },
    };
    let first = true;
    expect(await writeDecision(store, KEY, MINE, { kind: "create" }))
      .toEqual({ outcome: "unresolved", cause: "readback-failed" });
    expect(await writeDecision(store, KEY, MINE, { kind: "create" }))
      .toEqual({ outcome: "won", etag: '"e"', via: "readback" });
  });
});
