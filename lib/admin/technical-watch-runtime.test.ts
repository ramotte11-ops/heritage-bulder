import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler, { config } from "../../netlify/functions-en-pause/technical-watch.mjs";
import { SERVICE_IDS, type Finding, type ServiceId } from "./services-health";
import { composeAlertMail, readAlertMail, sendAlertMail, type AlertMailSetting } from "./technical-alert-mail";
import { WATCH_INTERVAL_MINUTES, type WatchState } from "./technical-watch";
import { runTechnicalWatch, scheduledTechnicalWatch, type WatchDeps } from "./technical-watch-runtime";
import { blobsWatchStore, type WatchStore } from "./technical-watch-stores";

const { observeServices } = vi.hoisted(() => ({ observeServices: vi.fn() }));
vi.mock("./services-observation", () => ({ observeServices }));

const MAIL: AlertMailSetting = { status: "ready", config: { apiKey: "k-secret", from: "a@h.test", to: "po@h.test", origin: "https://h.test" } };
const START = Date.parse("2026-12-25T10:00:00.000Z");

/** A store as the real ones behave: conditional writes, and outages. */
function memory(name: WatchStore["name"]) {
  const box = {
    name, state: null as WatchState | null, version: 0, down: false,
    async load() {
      if (box.down) throw new Error("down");
      return { state: box.state && structuredClone(box.state), tag: String(box.version) };
    },
    async save(state: WatchState, tag?: string) {
      if (box.down) throw new Error("down");
      if (name === "blobs" ? tag !== String(box.version) : box.state && box.state.revision >= state.revision) return { saved: false };
      box.state = structuredClone(state);
      box.version += 1;
      return { saved: true, tag: String(box.version) };
    },
  };
  return box;
}

function bench() {
  const [blobs, database] = [memory("blobs"), memory("database")];
  const send = vi.fn<WatchDeps["send"]>().mockResolvedValue(undefined);
  let pass = 0;
  let ids = 0;
  const deps = (mail: AlertMailSetting = MAIL): WatchDeps => ({
    stores: [blobs, database], observe: observeServices, mail, send,
    now: () => new Date(START + pass * 600_000), newId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`,
  });
  async function run(broken: ServiceId[] = [], mail?: AlertMailSetting) {
    pass += 1;
    observeServices.mockResolvedValue(Object.fromEntries(SERVICE_IDS.map((id): [ServiceId, Finding] =>
      [id, broken.includes(id) ? { status: "red", explanation: `Panne ${id}.` } : { status: "green", explanation: "ok" }])));
    return runTechnicalWatch(deps(mail));
  }
  const subjects = () => send.mock.calls.map(([, { subject }]) => subject);
  return { blobs, database, send, run, deps, subjects };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockReset().mockImplementation(() => {});
  vi.spyOn(console, "info").mockReset().mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("un passage de surveillance", () => {
  it("annonce un incident une fois, puis sa résolution une fois", async () => {
    const { run, subjects, blobs, database } = bench();
    for (let i = 0; i < 12; i += 1) await run(["video"]);
    for (let i = 0; i < 6; i += 1) await run();

    expect(subjects()).toEqual(["HERITAGE — Incident : Service vidéo (Mux)", "HERITAGE — Incident résolu : Service vidéo (Mux)"]);
    expect(blobs.state).toEqual(database.state);
    expect(database.state).toMatchObject({ outbox: [], mail: "ready" });
  });

  it("prévient d’une panne de la base, puis lui transmet l’incident à son retour", async () => {
    const { run, subjects, database } = bench();
    await run();
    database.down = true;
    await run(["database", "media", "register"]);
    await run(["database", "media", "register"]);
    expect(subjects()).toEqual(["HERITAGE — 3 incidents en cours"]);

    database.down = false;
    await run();
    expect(database.state?.incidents.map(({ service }) => service)).toEqual(["database", "media", "register"]);
    await run();
    await run();
    expect(subjects()).toEqual(["HERITAGE — 3 incidents en cours", "HERITAGE — 3 incidents terminés"]);
  });

  it("continue sans doublon quand Netlify Blobs tombe puis revient en retard", async () => {
    const { run, subjects, blobs, database } = bench();
    await run();
    blobs.down = true;
    await run(["payment"]);
    await run(["payment"]);
    blobs.down = false;
    await run(["payment"]);
    await run(["payment"]);
    expect(subjects()).toEqual(["HERITAGE — Incident : Service de paiement (Stripe)"]);
    expect(blobs.state).toEqual(database.state);
  });

  it("n’envoie rien et échoue si aucun état ne peut être conservé", async () => {
    const { run, blobs, database, send } = bench();
    await run(["video"]);
    blobs.down = database.down = true;
    await expect(run(["video"])).rejects.toThrow("No watch store available");
    expect(send).not.toHaveBeenCalled();
  });

  it("lit sa mémoire pendant les contrôles, et n’attend pas deux fois une mémoire muette", async () => {
    // Un passage est coupé après quinze secondes : les attentes ne doivent pas s’additionner.
    vi.useFakeTimers();
    try {
      const { blobs, database, deps, send } = bench();
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const slow = vi.fn(async () => { await wait(2_500); throw new Error("silent"); });
      const outage = Object.fromEntries(SERVICE_IDS.map((id): [ServiceId, Finding] => [id, { status: "red", explanation: "Panne." }]));
      observeServices.mockImplementation(async () => { await wait(7_000); return outage; });
      const { load } = blobs;
      blobs.load = async () => { await wait(2_500); return load(); };
      database.save = slow;
      await vi.advanceTimersByTimeAsync(0);
      const first = runTechnicalWatch(deps());
      await vi.advanceTimersByTimeAsync(9_500);
      expect(await first).toBe("done");
      const second = runTechnicalWatch(deps());
      await vi.advanceTimersByTimeAsync(9_500);
      expect(await second).toBe("done");
      expect(send).toHaveBeenCalledTimes(1);
      expect(slow).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("ne laisse qu’un seul de deux passages simultanés envoyer", async () => {
    const { run, deps, send } = bench();
    await run(["video"]);
    const results = await Promise.all([run(["video"]), runTechnicalWatch(deps())]);
    expect(results.sort()).toEqual(["done", "superseded"]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("réessaie un e-mail refusé, puis regroupe ce qui s’est passé entre-temps", async () => {
    const { run, send, subjects, database } = bench();
    send.mockRejectedValue(new Error("k-secret po@h.test"));
    await run(["video"]);
    expect(await run(["video"])).toBe("mail_failed");
    expect(database.state?.mail).toBe("failing");
    for (let i = 0; i < 3; i += 1) expect(await run()).toBe("mail_failed");

    send.mockReset().mockResolvedValue(undefined);
    expect(await run()).toBe("done");
    await run();
    expect(subjects()).toEqual(["HERITAGE — Incident résolu : Service vidéo (Mux)"]);
    expect(database.state).toMatchObject({ outbox: [], mail: "ready" });
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/secret|po@/);
  });

  it("garde les incidents dans l’administration quand l’e-mail est désactivé ou incomplet", async () => {
    const { run, send, database } = bench();
    await run(["video"], { status: "off" });
    expect(await run(["video"], { status: "off" })).toBe("done");
    expect(await run(["video"], { status: "incomplete" })).toBe("mail_failed");
    expect(database.state).toMatchObject({ mail: "incomplete", incidents: [{ service: "video" }] });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("e-mail d’alerte", () => {
  const incident = { id: "i", service: "video", vigilanceAt: null, incidentAt: "2026-07-14T22:30:00.000Z", explanation: "Le service vidéo ne répond pas.", closedAt: null, outcome: null } as const;

  it("dit quoi, depuis quand, qui contacter et où regarder", () => {
    const mail = composeAlertMail({ incidents: [incident], outbox: [{ id: "i", step: "incident" }] }, "https://h.test");
    for (const text of ["INCIDENT EN COURS : Service vidéo (Mux)", incident.explanation, "15 juillet 2026 à 00:30, heure de Paris", "Responsable technique : Chef 11", "https://h.test/admin/sante"]) {
      expect(mail?.text).toContain(text);
    }
    expect(composeAlertMail({ incidents: [incident], outbox: [] }, "https://h.test")).toBeNull();
  });

  it("est désactivé par défaut, et n’accepte pas une configuration incomplète", () => {
    const env = { HERITAGE_ALERT_EMAIL: "enabled", HERITAGE_ALERT_EMAIL_FROM: "a@h.test", HERITAGE_ALERT_EMAIL_TO: "po@h.test", BREVO_API_KEY: "k", NEXT_PUBLIC_SITE_URL: "https://h.test/x" };
    expect(readAlertMail({ ...env, HERITAGE_ALERT_EMAIL: undefined })).toEqual({ status: "off" });
    expect(readAlertMail(env)).toMatchObject({ status: "ready", config: { origin: "https://h.test" } });
    for (const name of ["HERITAGE_ALERT_EMAIL_FROM", "HERITAGE_ALERT_EMAIL_TO", "BREVO_API_KEY", "NEXT_PUBLIC_SITE_URL"]) {
      expect(readAlertMail({ ...env, [name]: "" }), name).toEqual({ status: "incomplete" });
    }
  });

  it("n’adresse qu’un message, à Brevo, et ne répète pas sa réponse en cas de refus", async () => {
    if (MAIL.status !== "ready") return;
    const doFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("{}", { status: 201 }))
      .mockResolvedValueOnce(new Response("k-secret", { status: 401 }));
    await sendAlertMail(MAIL.config, { subject: "s", text: "t" }, doFetch);
    const [url, init] = doFetch.mock.calls[0];
    expect(url).toBe("https://api.brevo.com/v3/smtp/email");
    expect(JSON.parse(String(init?.body))).toEqual({ sender: { name: "HERITAGE", email: "a@h.test" }, to: [{ email: "po@h.test" }], subject: "s", textContent: "t" });
    await expect(sendAlertMail(MAIL.config, { subject: "s", text: "t" }, doFetch)).rejects.toThrow("Alert e-mail refused: 401");
  });
});

describe("fonction planifiée", () => {
  const request = new Request("https://example.invalid", { method: "POST" });
  const production = { deploy: { context: "production", published: true } };
  const network = vi.fn();
  beforeEach(() => { observeServices.mockReset(); network.mockReset(); vi.stubGlobal("fetch", network); });

  it("passe au rythme annoncé, et reste inerte par défaut", async () => {
    expect(config).toEqual({ schedule: "3,13,23,33,43,53 * * * *" });
    expect(60 / WATCH_INTERVAL_MINUTES).toBe(config.schedule.split(" ")[0].split(",").length);
    expect((await handler(request, production)).status).toBe(204);
    expect(observeServices).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it("est inerte hors du déploiement publié, et pendant une restauration", async () => {
    vi.stubEnv("HERITAGE_TECHNICAL_WATCH", "enabled");
    expect((await handler(request, { deploy: { context: "deploy-preview", published: true } })).status).toBe(204);
    expect((await handler(request, { deploy: { context: "production", published: false } })).status).toBe(204);
    vi.stubEnv("HERITAGE_RECOVERY_INCIDENT", "e09cd9bc-234b-4790-a691-51e642fc9dd9");
    expect((await handler(request, production)).status).toBe(503);
    expect(observeServices).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it("n’interroge aucune autre base que l’officielle, et échoue sans mémoire", async () => {
    vi.stubEnv("HERITAGE_TECHNICAL_WATCH", "enabled");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://other-project.supabase.co");
    await expect(scheduledTechnicalWatch()).rejects.toThrow("No watch store available");
    expect((await handler(request, production)).status).toBe(500);
    expect(network).not.toHaveBeenCalled();
  });

  it("n’attend pas les nouveaux essais de Blobs en panne", async () => {
    network.mockRejectedValueOnce(new TypeError("down")).mockResolvedValueOnce(new Response(null, { status: 503 }));
    const store = blobsWatchStore({ mode: "runtime", siteID: "s", token: "t", edgeURL: "https://e.test", uncachedEdgeURL: "https://u.test", writable: true });
    await expect(store?.load()).rejects.toThrow();
    await expect(store?.load()).rejects.toThrow();
    expect(network).toHaveBeenCalledTimes(2);
  });

  it("n’ouvre Blobs que depuis la production publiée", () => {
    const access = { mode: "runtime", siteID: "s", token: "t", edgeURL: "https://e.test", uncachedEdgeURL: "https://u.test" } as const;
    expect(blobsWatchStore(null)).toBeNull();
    expect(blobsWatchStore({ ...access, writable: false })).toBeNull();
    expect(blobsWatchStore({ mode: "operator", siteID: "s", token: "t", writable: true })).toBeNull();
    expect(blobsWatchStore({ ...access, writable: true })?.name).toBe("blobs");
  });
});
