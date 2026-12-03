import { describe, expect, it, vi } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import {
  admitDraftVideo,
  createVideoDraftId,
  inspectVideoContent,
  videoDraftBudget,
  videoDraftCompliance,
  writeVideoItems,
  type VideoDraftItem,
} from "./video-content";
import { createLocalVideoRegistry } from "./local-video-registry";
import { isVideoFile } from "./local-video";

const item = (id: string, durationSeconds: number | null, title: string | null = null): VideoDraftItem => ({ id: `v-${id}`, title, durationSeconds });

describe("VID-06 — contenu vidéo du brouillon", () => {
  it("absent : aucune vidéo", () => {
    expect(inspectVideoContent({} as MemorialContent)).toEqual({ status: "absent", items: [] });
  });

  it("lit les vidéos dans l'ordre de la famille", () => {
    const content = { video: { items: [item("a", 268.4, "Son anniversaire"), item("b", null)] } } as unknown as MemorialContent;
    expect(inspectVideoContent(content)).toEqual({ status: "valid", items: [item("a", 268.4, "Son anniversaire"), item("b", null)] });
  });

  it.each([
    ["video n'est pas un objet", { video: [] }],
    ["items absent", { video: {} }],
    ["vingt et une vidéos (au-delà du plafond structurel)", { video: { items: Array.from({ length: 21 }, (_, i) => item(String(i), 1)) } }],
    ["identifiant invalide", { video: { items: [{ id: "abc", title: null, durationSeconds: 1 }] } }],
    ["identifiant en double", { video: { items: [item("a", 1), item("a", 2)] } }],
    ["durée nulle (jamais zéro)", { video: { items: [{ id: "v-a", title: null, durationSeconds: 0 }] } }],
    ["durée négative", { video: { items: [{ id: "v-a", title: null, durationSeconds: -3 }] } }],
    ["durée non numérique", { video: { items: [{ id: "v-a", title: null, durationSeconds: "60" }] } }],
    ["titre de 31 caractères", { video: { items: [{ id: "v-a", title: "x".repeat(31), durationSeconds: 1 }] } }],
    ["titre non normalisé", { video: { items: [{ id: "v-a", title: "  À la plage ", durationSeconds: 1 }] } }],
    ["titre vide (doit être null)", { video: { items: [{ id: "v-a", title: "", durationSeconds: 1 }] } }],
  ])("corrompu : %s", (_label, content) => {
    expect(inspectVideoContent(content as unknown as MemorialContent)).toEqual({ status: "corrupted" });
  });

  it("10-B3-C : quatre à six vidéos lisibles ; au-delà de la capacité (réglage abaissé plus tard), le brouillon reste lisible, jamais corrompu", () => {
    for (const n of [4, 6, 7, 20]) {
      const items = Array.from({ length: n }, (_, i) => item(String(i), 1));
      expect(inspectVideoContent({ video: { items } } as unknown as MemorialContent)).toEqual({ status: "valid", items });
    }
  });

  it("titre de 30 caractères exactement accepté, émojis comptés comme une personne les compte", () => {
    const thirty = "Les 80 ans de Mamie à Biarritz";
    expect([...new Intl.Segmenter("fr", { granularity: "grapheme" }).segment(thirty)]).toHaveLength(30);
    expect(inspectVideoContent({ video: { items: [item("a", 1, thirty)] } } as unknown as MemorialContent).status).toBe("valid");
    expect(inspectVideoContent({ video: { items: [item("a", 1, "👨‍👩‍👧".repeat(30))] } } as unknown as MemorialContent).status).toBe("valid");
  });

  it("écriture : ordre, titres normalisés, autres clés du brouillon et clés futures conservées", () => {
    const content = {
      hero: { displayName: "Élise" },
      video: { schema: 1, items: [{ ...item("a", 10), hosted: { status: "future" } }] },
    } as unknown as MemorialContent;
    const next = writeVideoItems(content, [item("b", 20, "  À   la plage  "), item("a", 10, "")]);
    expect(next).toEqual({
      hero: { displayName: "Élise" },
      video: { schema: 1, items: [item("b", 20, "À la plage"), { ...item("a", 10), hosted: { status: "future" } }] },
    });
    expect(content.video).toEqual({ schema: 1, items: [{ ...item("a", 10), hosted: { status: "future" } }] });
    expect(inspectVideoContent(next).status).toBe("valid");
  });

  it("identifiant local au format attendu", () => {
    expect(createVideoDraftId(() => "0f2c-41")).toBe("v-0f2c-41");
    expect(inspectVideoContent(writeVideoItems({} as MemorialContent, [{ id: createVideoDraftId(), title: null, durationSeconds: 5 }])).status).toBe("valid");
  });
});

describe("10-B3-C — limites : 6 vidéos, 1 200 s cumulées, aucune limite individuelle", () => {
  it("une seule vidéo de 20 minutes passe", () => {
    expect(admitDraftVideo([], 1200)).toEqual({ ok: true, durationVerified: true });
  });

  it("six vidéos acceptées, la septième refusée", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((id) => item(id, 60));
    expect(admitDraftVideo(six.slice(0, 3), 60)).toEqual({ ok: true, durationVerified: true });
    expect(admitDraftVideo(six.slice(0, 5), 60)).toEqual({ ok: true, durationVerified: true });
    expect(admitDraftVideo(six, 1)).toEqual({ ok: false, reason: "too-many-videos" });
    expect(admitDraftVideo(six, null)).toEqual({ ok: false, reason: "too-many-videos" });
  });

  it("cumul inférieur, égal et supérieur à 1 200 s", () => {
    const used = [item("a", 1000)];
    expect(admitDraftVideo(used, 199.999).ok).toBe(true);
    expect(admitDraftVideo(used, 200)).toEqual({ ok: true, durationVerified: true });
    expect(admitDraftVideo(used, 200.001)).toEqual({ ok: false, reason: "too-long", durationSeconds: 200.001, remainingSeconds: 200 });
    expect(videoDraftCompliance([item("a", 1000), item("b", 200)])).toBe("within");
    expect(videoDraftCompliance([item("a", 1000), item("b", 200.001)])).toBe("over");
  });

  it("plus une seconde disponible : toute vidéo est refusée, même de durée inconnue", () => {
    expect(admitDraftVideo([item("a", 1200)], 1)).toEqual({ ok: false, reason: "no-time-left" });
    expect(admitDraftVideo([item("a", 1200)], null)).toEqual({ ok: false, reason: "no-time-left" });
  });

  it("durée indisponible : acceptée mais jamais comptée comme zéro ni déclarée conforme", () => {
    expect(admitDraftVideo([item("a", 100)], null)).toEqual({ ok: true, durationVerified: false });
    const items = [item("a", 100), item("b", null)];
    expect(videoDraftBudget(items)).toEqual({ count: 2, knownSeconds: 100, unknownCount: 1, remainingSeconds: 1100, canAddAnother: true });
    expect(videoDraftCompliance(items)).toBe("unverified");
    expect(videoDraftCompliance([])).toBe("empty");
  });

  it("remplacement : la vidéo remplacée ne compte plus", () => {
    const items = [item("a", 1000), item("b", 100)];
    expect(admitDraftVideo(items, 1050, "v-a").ok).toBe(true);
    expect(admitDraftVideo(items, 1101, "v-a")).toEqual({ ok: false, reason: "too-long", durationSeconds: 1101, remainingSeconds: 1100 });
    const six = ["a", "b", "c", "d", "e", "f"].map((id) => item(id, 1));
    expect(admitDraftVideo(six, 5, "v-b").ok).toBe(true);
  });

  it("baisse future des réglages : un remplacement sans croissance reste permis au-delà de la capacité", () => {
    // Brouillon historique de 7 vidéos (plafond abaissé plus tard) totalisant plus que la capacité.
    const seven = ["a", "b", "c", "d", "e", "f", "g"].map((id) => item(id, 200));
    expect(admitDraftVideo(seven, 150, "v-c")).toEqual({ ok: true, durationVerified: true });
    expect(admitDraftVideo(seven, 200, "v-c")).toEqual({ ok: true, durationVerified: true });
    // Une croissance (plus longue que la vidéo remplacée, au-delà du cumul) reste refusée.
    expect(admitDraftVideo(seven, 201, "v-c").ok).toBe(false);
    // Une nouvelle place reste refusée.
    expect(admitDraftVideo(seven, 1)).toEqual({ ok: false, reason: "too-many-videos" });
  });
});

describe("VID-06 — fichiers locaux, le temps de la page", () => {
  const handle = (url: string) => ({ url, metadata: { durationSeconds: 3, width: 1, height: 1, playable: true }, release: vi.fn() });

  it("remplacer ou retirer libère l'adresse blob:", () => {
    const registry = createLocalVideoRegistry();
    const first = handle("blob:1");
    const second = handle("blob:2");
    registry.set("v-a", first);
    registry.set("v-a", second);
    expect(first.release).toHaveBeenCalledTimes(1);
    expect(registry.get("v-a")?.url).toBe("blob:2");
    registry.release("v-a");
    expect(second.release).toHaveBeenCalledTimes(1);
    expect(registry.has("v-a")).toBe(false);
    registry.release("v-a");
    expect(second.release).toHaveBeenCalledTimes(1);
  });

  it("ne garde que les vidéos encore présentes dans le brouillon", () => {
    const registry = createLocalVideoRegistry();
    const a = handle("blob:a");
    const b = handle("blob:b");
    registry.set("v-a", a);
    registry.set("v-b", b);
    registry.retainOnly(["v-b"]);
    expect(a.release).toHaveBeenCalledTimes(1);
    expect(b.release).not.toHaveBeenCalled();
    expect(registry.size()).toBe(1);
  });

  it.each([
    [{ type: "video/mp4", name: "a.mp4" }, true],
    [{ type: "video/quicktime", name: "IMG_0001.MOV" }, true],
    [{ type: "", name: "IMG_0001.MOV" }, true],
    [{ type: "", name: "clip.3gp" }, true],
    [{ type: "", name: "notes.txt" }, false],
    [{ type: "image/jpeg", name: "photo.mov" }, false],
    [{ type: "application/pdf", name: "x.pdf" }, false],
  ])("reconnaissance des vidéos : %o → %s", (file, expected) => {
    expect(isVideoFile(file)).toBe(expected);
  });
});
