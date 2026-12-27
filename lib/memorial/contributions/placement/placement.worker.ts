import { createPlacementEngine, type PlacementReply, type PlacementRequest } from "./placement-engine";

/**
 * 13-B.14 — le moteur des Contributions hors du fil de la page. Aucune
 * donnée personnelle n'y entre (formes anonymes), aucun réseau, aucun stockage.
 */
const port = globalThis as unknown as { postMessage: (reply: PlacementReply) => void; onmessage: ((event: MessageEvent<PlacementRequest>) => void) | null };

// Entre deux tranches, les messages en attente sont lus : une demande abandonnée s'arrête.
const engine = createPlacementEngine((reply) => port.postMessage(reply), { sliceMs: 40, defer: (run) => setTimeout(run, 0) });
port.onmessage = (event) => engine.receive(event.data);
port.postMessage({ type: "ready" });
