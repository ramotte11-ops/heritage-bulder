/**
 * 07-MUSIQUE — la conduite de la chanson pendant une visite. Une seule règle :
 * elle joue si le visiteur la veut, qu'aucune vidéo n'a la parole et que la
 * page est regardée. Ni compte, ni service extérieur, ni contournement des
 * règles de lecture automatique : un refus du navigateur laisse la commande
 * attendre le visiteur.
 *
 * Les vidéos sont suivies par leurs événements natifs, écoutés sur le
 * document : aucun lecteur vidéo de HERITAGE n'a besoin de connaître la musique.
 */

/**
 * Le silence choisi, gardé dans SON navigateur : une mémoire pour les hommages
 * publics, une autre pour la prévisualisation privée (décision PO). Relire ses
 * textes en silence ne fait pas taire l'hommage publié, ni l'inverse.
 */
export const SILENCE_KEYS = { public: "heritage:musique", preview: "heritage:musique:apercu" } as const;
export type SongPlace = keyof typeof SILENCE_KEYS;
const RESUME_MS = 1200;
const RAMP_STEP_MS = 60;
/** Une adresse redemandée au plus une fois par minute : jamais de boucle sur un fichier illisible. */
const RENEWAL_MS = 60_000;
/** Jamais rechargée PENDANT l'événement d'erreur : WebKit peut alors bloquer la page entière. */
export const RELOAD_DELAY_MS = 250;

/**
 * Où en est la chanson, sans jamais confondre ce que le visiteur a choisi et
 * ce que son appareil a refusé :
 *
 * - `playing` : il l'entend vraiment ;
 * - `starting` : demandée, pas encore entendue ;
 * - `waiting` : elle attend son geste (lecture refusée par le navigateur,
 *   coupée par le téléphone, fichier illisible) — il n'a rien choisi ;
 * - `silent` : il a choisi le silence, ici ou lors d'une visite précédente.
 */
export type SongPhase = "playing" | "starting" | "waiting" | "silent";

export interface SongState {
  phase: SongPhase;
  /** Une vidéo a la parole. */
  held: boolean;
}

export const SONG_AT_REST: SongState = { phase: "starting", held: false };

function readSilence(place: SongPlace): boolean {
  try {
    return localStorage.getItem(SILENCE_KEYS[place]) === "silence";
  } catch {
    return false;
  }
}

function keepSilence(place: SongPlace, silent: boolean) {
  try {
    if (silent) localStorage.setItem(SILENCE_KEYS[place], "silence");
    else localStorage.removeItem(SILENCE_KEYS[place]);
  } catch {
    // Stockage refusé : le choix vaut pour cette visite.
  }
}

/** Une vraie vidéo, jamais une vignette muette. */
const speaks = (target: EventTarget | null): target is HTMLVideoElement =>
  target instanceof HTMLVideoElement && (target.controls || !target.muted);

export function conductSong(audio: HTMLAudioElement, place: SongPlace, onState: (state: SongState) => void) {
  let silenced = readSilence(place);
  /** Voulue par le visiteur, et acceptée par son navigateur. */
  let on = false;
  /** Réellement entendue : le navigateur l'a dit, et rien ne l'a arrêtée. */
  let sounding = false;
  /** Où reprendre après un rechargement ; et quand l'adresse a été redemandée. */
  let resumeAt: number | null = null;
  let renewedAt = -Infinity;
  let ramp: ReturnType<typeof setInterval> | undefined;
  let renewal: ReturnType<typeof setTimeout> | undefined;
  const videos = new Set<HTMLVideoElement>();
  let stopped = false;

  const report = () => onState({
    phase: on ? (sounding ? "playing" : "starting") : silenced ? "silent" : "waiting",
    held: videos.size > 0,
  });

  function pause() {
    clearInterval(ramp);
    audio.volume = 1;
    sounding = false;
    if (!audio.paused) audio.pause();
  }

  /** Retour en douceur. Sur iOS le volume appartient à l'appareil : la reprise y est directe. */
  function rise() {
    clearInterval(ramp);
    if (audio.currentTime < 0.5) return;
    audio.volume = 0;
    ramp = setInterval(() => {
      audio.volume = Math.min(1, audio.volume + RAMP_STEP_MS / RESUME_MS);
      if (audio.volume >= 1) clearInterval(ramp);
    }, RAMP_STEP_MS);
  }

  const wanted = () => !stopped && on && videos.size === 0 && document.visibilityState !== "hidden";

  function follow() {
    if (stopped) return;
    if (!wanted()) {
      pause();
      report();
      return;
    }
    if (audio.paused) {
      rise();
      audio.play().catch((error: unknown) => {
        // Interrompue par notre propre pause : rien à dire. Refusée : elle attend le visiteur.
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (audio.error !== null) return;
        on = false;
        follow();
      });
    }
    report();
  }

  const listeners = new AbortController();
  const listen = (target: EventTarget, type: string, run: (event: Event) => void, capture = false) =>
    target.addEventListener(type, run, { signal: listeners.signal, capture });

  listen(audio, "playing", () => {
    sounding = !audio.paused;
    report();
  });
  listen(audio, "pause", () => {
    // Notre propre pause, ou déjà reprise. Sinon, elle a été coupée par le
    // téléphone ou le casque : elle ne repart pas seule.
    if (!wanted() || !audio.paused || audio.error !== null) return;
    sounding = false;
    on = false;
    follow();
  });
  listen(audio, "loadedmetadata", () => {
    if (resumeAt !== null) audio.currentTime = resumeAt;
    resumeAt = null;
  });
  // L'adresse est de courte durée : si le navigateur redemande la suite trop
  // tard, elle est renouvelée, à la même seconde. Sinon, le silence.
  listen(audio, "error", () => {
    sounding = false;
    if (on && performance.now() - renewedAt > RENEWAL_MS) {
      renewedAt = performance.now();
      resumeAt = audio.currentTime;
      renewal = setTimeout(() => {
        // Coupée ou relancée par le visiteur entre-temps : c'est lui qui décide.
        if (!on || audio.error === null) return;
        audio.load();
        follow();
      }, RELOAD_DELAY_MS);
      report();
      return;
    }
    on = false;
    follow();
  });

  listen(document, "visibilitychange", follow);

  // Une vidéo prend la parole au moment où elle démarre, et la rend quand elle
  // se termine, échoue, se ferme, ou quitte l'écran en pause. En pause sous les
  // yeux du visiteur, elle la garde : la musique ne surprend personne.
  const release = (video: HTMLVideoElement) => {
    if (!videos.delete(video)) return;
    onScreen?.unobserve(video);
    follow();
  };
  const onScreen = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const video = target as HTMLVideoElement;
      if (!isIntersecting && video.paused) release(video);
    }
  });
  const closed = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
    for (const video of videos) if (!video.isConnected) release(video);
  });
  closed?.observe(document.body, { childList: true, subtree: true });
  listen(document, "play", ({ target }) => {
    if (!speaks(target)) return;
    videos.add(target);
    // Une nouvelle observation donne aussitôt la position actuelle.
    onScreen?.unobserve(target);
    onScreen?.observe(target);
    follow();
  }, true);
  listen(document, "pause", ({ target }) => {
    if (!(target instanceof HTMLVideoElement) || !videos.has(target)) return;
    if (onScreen === null) return release(target);
    onScreen.unobserve(target);
    onScreen.observe(target);
  }, true);
  for (const type of ["ended", "error"]) {
    listen(document, type, ({ target }) => { if (target instanceof HTMLVideoElement) release(target); }, true);
  }

  // Dès l'arrivée, si le navigateur l'accepte ; jamais contre un silence choisi.
  on = !silenced;
  follow();

  return {
    toggle() {
      on = !on;
      silenced = !on;
      keepSilence(place, silenced);
      if (on && audio.error !== null) audio.load();
      follow();
    },
    stop() {
      stopped = true;
      clearTimeout(renewal);
      listeners.abort();
      onScreen?.disconnect();
      closed?.disconnect();
      pause();
    },
  };
}
