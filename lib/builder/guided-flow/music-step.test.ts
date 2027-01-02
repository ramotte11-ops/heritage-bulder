import { describe, expect, it } from "vitest";
import { fullAnnouncement } from "@/lib/memorial/assembly/test-fixtures";
import { changedMemorialContentMutations } from "@/lib/memorial/edit-mutations";
import { readSongReference, writeSongReference } from "@/lib/memorial/music/song-content";
import type { MemorialContent } from "@/types/memorial";
import { currentJourneyScreen } from "./journey";
import { lockedJourneyScreens } from "./journey-locks";
import { commitA17, isA17Resolved, musicStepProgress, needsA17, postponeA17, reopenPostponedA17 } from "./music-step";

const SONG = "0b8f3c1e-5a4d-4c2b-9e7f-112233445566";
const skipped = { status: "skipped" };
const flow = (content: MemorialContent) => (content as unknown as { guidedFlow: Record<string, unknown> }).guidedFlow;
/** Tout le parcours traité, sauf la chanson. */
const base = fullAnnouncement() as unknown as { guidedFlow: object };
const beforeSong = { ...base, guidedFlow: { ...base.guidedFlow, A13: skipped, A15: skipped, A16: skipped } } as unknown as MemorialContent;

describe("07-MUSIQUE — A17 dans le parcours", () => {
  it("vient après la vidéo, une seule fois, et ferme le parcours", () => {
    const { A16, ...withoutVideo } = flow(beforeSong);
    expect(A16).toBeDefined();
    expect(needsA17({ ...beforeSong, guidedFlow: withoutVideo } as unknown as MemorialContent)).toBe(false);
    expect(needsA17(beforeSong)).toBe(true);
    expect(currentJourneyScreen(beforeSong)).toBe("music");
    const done = commitA17(beforeSong);
    expect(isA17Resolved(done)).toBe(true);
    expect(currentJourneyScreen(done)).toBeNull();
    expect(musicStepProgress(beforeSong)).toBeLessThan(1);
    expect(musicStepProgress(done)).toBe(1);
  });

  it("« Continuer » dit s'il y a une chanson, sans jamais toucher à la chanson", () => {
    expect(flow(commitA17(beforeSong)).A17).toEqual(skipped);
    const withSong = writeSongReference(beforeSong, SONG);
    const done = commitA17(withSong);
    expect(flow(done).A17).toEqual({ status: "completed" });
    expect(readSongReference(done)).toEqual({ trackId: SONG });
  });

  it("un invité peut remettre la chanson à plus tard : l'étape redevient à faire au transfert, un vrai refus non", () => {
    const postponed = postponeA17(beforeSong);
    expect(currentJourneyScreen(postponed)).toBeNull();
    expect(reopenPostponedA17(postponed)).toEqual(beforeSong);
    const refused = commitA17(beforeSong);
    expect(reopenPostponedA17(refused)).toBe(refused);
  });

  it("reste modifiable après la publication, et ne réclame que ses deux cibles", () => {
    const next = commitA17(writeSongReference(beforeSong, SONG));
    const claims = changedMemorialContentMutations(beforeSong, next);
    expect(claims).toEqual([{ kind: "content", target: "guidedFlow.A17" }, { kind: "content", target: "music.trackId" }]);
    expect(changedMemorialContentMutations(next, beforeSong)).toHaveLength(2);
    // Aucun verrou après la publication : la chanson se remplace ou se retire à tout moment.
    expect(lockedJourneyScreens({ status: "published", ceremonyAnnounced: true })).not.toContain("music");
  });
});
