// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n/translate";
import { MemorialMusic } from "./MemorialMusic";
import { RELOAD_DELAY_MS, SILENCE_KEYS } from "./song-player";

/**
 * 07-MUSIQUE — la chanson pendant la visite. Les éléments média sont simulés
 * selon la norme (paused, événements asynchrones) ; les vrais navigateurs sont
 * éprouvés à part (voir le rapport de mission).
 */
const PLAY = translate("fr", "memorialMusic.play");
const STOP = translate("fr", "memorialMusic.stop");
/** Après un silence choisi : jamais le même mot que l'attente d'un geste. */
const RESUME = translate("fr", "memorialMusic.resume");

let allowed: boolean;
let hidden: boolean;
let observed: Map<Element, (onScreen: boolean) => void>;
const media = new WeakMap<HTMLMediaElement, { paused: boolean; time: number; volume: number; error: unknown; loads: number }>();
const stateOf = (element: HTMLMediaElement) => {
  let state = media.get(element);
  if (state === undefined) media.set(element, state = { paused: true, time: 0, volume: 1, error: null, loads: 0 });
  return state;
};
const define = (name: string, descriptor: PropertyDescriptor & ThisType<HTMLMediaElement>) => Object.defineProperty(HTMLMediaElement.prototype, name, { configurable: true, ...descriptor });
const emit = (element: Element, type: string) => queueMicrotask(() => element.dispatchEvent(new Event(type)));
const settle = (ms = 0) => act(async () => { await new Promise((done) => setTimeout(done, ms)); });

beforeEach(() => {
  allowed = true;
  hidden = false;
  observed = new Map();
  localStorage.clear();
  define("paused", { get() { return stateOf(this).paused; } });
  define("error", { get() { return stateOf(this).error; } });
  define("currentTime", { get() { return stateOf(this).time; }, set(value) { stateOf(this).time = value; } });
  define("volume", { get() { return stateOf(this).volume; }, set(value) { stateOf(this).volume = value; } });
  define("play", { value: function (this: HTMLMediaElement) {
    if (this instanceof HTMLAudioElement && !allowed) return Promise.reject(new DOMException("blocked", "NotAllowedError"));
    if (stateOf(this).paused) { stateOf(this).paused = false; emit(this, "play"); emit(this, "playing"); }
    return Promise.resolve();
  } });
  define("pause", { value: function (this: HTMLMediaElement) {
    if (!stateOf(this).paused) { stateOf(this).paused = true; emit(this, "pause"); }
  } });
  define("load", { value: function (this: HTMLMediaElement) {
    const state = stateOf(this);
    Object.assign(state, { paused: true, error: null, time: 0, loads: state.loads + 1 });
    emit(this, "loadedmetadata");
  } });
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
  vi.stubGlobal("IntersectionObserver", class {
    constructor(private readonly run: (entries: { target: Element; isIntersecting: boolean }[]) => void) {}
    observe(target: Element) { observed.set(target, (isIntersecting) => this.run([{ target, isIntersecting }])); }
    unobserve(target: Element) { observed.delete(target); }
    disconnect() { observed.clear(); }
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ""; });

async function open(place: { src: string; below?: number } = { src: "/hommage/elise/musique" }) {
  const view = render(<MemorialMusic {...place} language="fr" skinVariant="light" />);
  await settle();
  const audio = document.querySelector("audio")!;
  return { ...view, audio, state: stateOf(audio), mode: () => document.querySelector("[data-memorial-music]")!.getAttribute("data-memorial-music") };
}
function video({ muted = false, controls = true } = {}) {
  const element = document.createElement("video");
  element.controls = controls;
  element.muted = muted;
  return document.body.appendChild(element);
}

describe("l'arrivée", () => {
  it("joue si le navigateur l'accepte, en boucle, sans lecteur visible ni préchargement", async () => {
    const { audio, state, mode } = await open();
    expect(state.paused).toBe(false);
    expect(mode()).toBe("playing");
    expect(audio.loop).toBe(true);
    expect(audio.controls).toBe(false);
    expect(audio.getAttribute("preload")).toBe("none");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: STOP })).toBeTruthy();
    // Première atteinte au clavier et par un lecteur d'écran : avant l'hommage.
    expect(document.body.firstElementChild?.contains(audio)).toBe(true);
    expect(screen.getByRole("region", { name: "La chanson de sa vie" }).getAttribute("lang")).toBe("fr");
  });

  it("le serveur ne dessine rien : la page publiée est inchangée avant que la commande arrive", () => {
    expect(renderToString(<MemorialMusic src="/x" language="fr" skinVariant="dark" />)).toBe("");
  });

  it("un refus du navigateur est respecté : la commande attend, aucun autre geste ne la déclenche", async () => {
    allowed = false;
    const { state, mode } = await open();
    expect(mode()).toBe("waiting");
    const command = screen.getByRole("button", { name: PLAY });
    expect(command.hasAttribute("data-spoken")).toBe(true);
    allowed = true;
    fireEvent.click(document.body);
    fireEvent.scroll(window);
    fireEvent.keyDown(document.body, { key: "Enter" });
    await settle();
    expect(state.paused).toBe(true);
    fireEvent.click(command);
    await settle();
    expect(state.paused).toBe(false);
    expect(mode()).toBe("playing");
  });
});

describe("l'attente", () => {
  it("demandée mais pas encore entendue : dite telle quelle, et toujours possible à couper", async () => {
    define("play", { value: function (this: HTMLMediaElement) { stateOf(this).paused = false; return new Promise(() => {}); } });
    const { audio, mode } = await open();
    expect(mode()).toBe("starting");
    expect(screen.getByRole("button", { name: STOP }).getAttribute("aria-busy")).toBe("true");
    act(() => { audio.dispatchEvent(new Event("playing")); });
    expect(mode()).toBe("playing");
    expect(screen.getByRole("button", { name: STOP }).hasAttribute("aria-busy")).toBe(false);
  });

  it("l'invitation est dite une seule fois : elle ne revient pas en remontant en haut de l'hommage", async () => {
    allowed = false;
    await open();
    const command = screen.getByRole("button", { name: PLAY });
    expect(command.hasAttribute("data-spoken")).toBe(true);
    const scroll = (y: number) => act(() => { vi.stubGlobal("scrollY", y); window.dispatchEvent(new Event("scroll")); });
    scroll(400);
    expect(command.hasAttribute("data-spoken")).toBe(false);
    scroll(0);
    expect(command.hasAttribute("data-spoken")).toBe(false);
  });

  it("un double appui ne coupe pas la chanson qu'il vient de demander", async () => {
    allowed = false;
    const { state, mode } = await open();
    allowed = true;
    const command = screen.getByRole("button", { name: PLAY });
    fireEvent.click(command, { detail: 1 });
    fireEvent.click(command, { detail: 2 });
    await settle();
    expect(state.paused).toBe(false);
    expect(mode()).toBe("playing");
    expect(localStorage.getItem(SILENCE_KEYS.public)).toBeNull();
  });
});

describe("le silence", () => {
  it("est gardé d'une visite à l'autre, et seul le visiteur le lève", async () => {
    const first = await open();
    fireEvent.click(screen.getByRole("button", { name: STOP }));
    await settle();
    expect(first.state.paused).toBe(true);
    expect(localStorage.getItem(SILENCE_KEYS.public)).toBe("silence");
    first.unmount();
    const second = await open();
    expect(second.state.paused).toBe(true);
    expect(second.mode()).toBe("silent");
    expect(screen.getByRole("button", { name: RESUME }).hasAttribute("data-spoken")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: RESUME }));
    await settle();
    expect(second.state.paused).toBe(false);
    expect(localStorage.getItem(SILENCE_KEYS.public)).toBeNull();
  });

  it.each([
    ["l'aperçu privé", { src: "/builder/m-1/musique", below: 56 }, "l'hommage public", { src: "/hommage/elise/musique" }, SILENCE_KEYS.preview],
    ["l'hommage public", { src: "/hommage/elise/musique" }, "l'aperçu privé", { src: "/builder/m-1/musique", below: 56 }, SILENCE_KEYS.public],
  ])("choisi dans %s, il y est gardé, et ne fait pas taire %s", async (...[, chosen, , other, key]) => {
    const first = await open(chosen);
    fireEvent.click(screen.getByRole("button", { name: STOP }));
    await settle();
    expect(Object.keys(localStorage)).toEqual([key]);
    first.unmount();
    const elsewhere = await open(other);
    expect(elsewhere.mode()).toBe("playing");
    elsewhere.unmount();
    const back = await open(chosen);
    expect(back.mode()).toBe("silent");
    expect(back.state.paused).toBe(true);
    // Le lever ici ne touche pas non plus au choix fait ailleurs.
    localStorage.setItem(key === SILENCE_KEYS.public ? SILENCE_KEYS.preview : SILENCE_KEYS.public, "silence");
    fireEvent.click(screen.getByRole("button", { name: RESUME }));
    await settle();
    expect(back.mode()).toBe("playing");
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("vaut pour la visite quand le navigateur refuse de le garder", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    const { state } = await open();
    fireEvent.click(screen.getByRole("button", { name: STOP }));
    await settle();
    expect(state.paused).toBe(true);
  });

  it("une coupure du téléphone ou du casque est respectée, sans devenir un choix durable", async () => {
    const { audio, state, mode } = await open();
    act(() => audio.pause());
    await settle();
    expect(state.paused).toBe(true);
    expect(mode()).toBe("waiting");
    // Déjà entendue : la commande l'attend, sans redire son invitation.
    expect(screen.getByRole("button", { name: PLAY }).hasAttribute("data-spoken")).toBe(false);
    expect(localStorage.getItem(SILENCE_KEYS.public)).toBeNull();
  });
});

describe("les vidéos", () => {
  it("prennent la parole aussitôt ; la musique reprend à la même seconde quand elles se terminent", async () => {
    const { state, mode } = await open();
    state.time = 42;
    const film = video();
    void film.play();
    await settle();
    expect(state).toMatchObject({ paused: true, time: 42 });
    expect(mode()).toBe("held");
    // La vidéo a ses propres commandes : celle de la musique s'efface.
    expect(screen.queryByRole("button")).toBeNull();
    film.dispatchEvent(new Event("ended"));
    await settle();
    expect(state).toMatchObject({ paused: false, time: 42 });
    expect(state.volume).toBeLessThan(1);
    await act(async () => { await new Promise((done) => setTimeout(done, 1500)); });
    expect(state.volume).toBe(1);
  });

  it("en pause sous les yeux du visiteur, elles gardent la parole ; quittées, elles la rendent", async () => {
    const { state } = await open();
    const film = video();
    void film.play();
    await settle();
    film.pause();
    await settle();
    act(() => observed.get(film)!(true));
    expect(state.paused).toBe(true);
    act(() => observed.get(film)!(false));
    await settle();
    expect(state.paused).toBe(false);
  });

  it("se succèdent sans que la musique s'intercale", async () => {
    const { state } = await open();
    const [first, second] = [video(), video()];
    void first.play();
    await settle();
    void second.play();
    first.pause();
    await settle();
    act(() => observed.get(first)!(false));
    await settle();
    expect(state.paused).toBe(true);
    second.dispatchEvent(new Event("ended"));
    await settle();
    expect(state.paused).toBe(false);
  });

  it.each(["error", "closed"])("rendent la parole en cas d'échec ou de fermeture : %s", async (end) => {
    const { state } = await open();
    const film = video();
    void film.play();
    await settle();
    expect(state.paused).toBe(true);
    if (end === "error") film.dispatchEvent(new Event("error"));
    else film.remove();
    await settle();
    expect(state.paused).toBe(false);
  });

  it("ne font jamais repartir une musique coupée ; une vignette muette ne compte pas", async () => {
    const { state } = await open();
    fireEvent.click(screen.getByRole("button", { name: STOP }));
    const film = video();
    void film.play();
    await settle();
    film.dispatchEvent(new Event("ended"));
    await settle();
    expect(state.paused).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: RESUME }));
    await settle();
    void video({ muted: true, controls: false }).play();
    await settle();
    expect(state.paused).toBe(false);
  });
});

describe("la page", () => {
  it("se tait quand elle n'est plus regardée, et reprend au retour", async () => {
    const { state } = await open();
    hidden = true;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await settle();
    expect(state.paused).toBe(true);
    hidden = false;
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    await settle();
    expect(state.paused).toBe(false);
  });

  it("une adresse expirée est redemandée une fois, à la même seconde ; un second échec fait silence", async () => {
    const { audio, state, mode } = await open();
    state.time = 95;
    state.error = {};
    act(() => { audio.dispatchEvent(new Event("error")); });
    // Jamais pendant l'événement d'erreur : un peu après.
    expect(state.loads).toBe(0);
    await settle(RELOAD_DELAY_MS + 50);
    expect(state).toMatchObject({ loads: 1, time: 95, paused: false });
    state.error = {};
    act(() => { audio.dispatchEvent(new Event("error")); });
    await settle();
    expect(state.loads).toBe(1);
    expect(mode()).toBe("waiting");
    // Le visiteur peut redemander lui-même.
    fireEvent.click(screen.getByRole("button", { name: PLAY }));
    await settle();
    expect(state).toMatchObject({ loads: 2, paused: false });
  });

  it("coupée pendant que l'adresse se renouvelle, elle reste coupée", async () => {
    const { audio, state, mode } = await open();
    state.error = {};
    act(() => { audio.dispatchEvent(new Event("error")); });
    fireEvent.click(screen.getByRole("button", { name: STOP }));
    await settle(RELOAD_DELAY_MS + 50);
    expect(state.loads).toBe(0);
    expect(mode()).toBe("silent");
  });

  it("s'arrête et n'écoute plus rien une fois quittée", async () => {
    const { state, unmount } = await open();
    unmount();
    await settle();
    expect(state.paused).toBe(true);
    const film = video();
    void film.play();
    film.dispatchEvent(new Event("ended"));
    await settle();
    expect(state.paused).toBe(true);
  });
});
