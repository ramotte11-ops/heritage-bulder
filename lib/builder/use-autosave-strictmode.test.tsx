// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutosave } from "./use-autosave";
import type { MemorialContent } from "@/types/memorial";

/**
 * 13-L6 — « Enregistrement… » à l'ouverture du Builder sans aucune
 * écriture. React rejoue les effets d'un montage (StrictMode, en
 * développement) avec le MÊME `content` : ce rejeu ne doit ni planifier
 * d'enregistrement ni sortir l'état de `idle`. Une vraie modification
 * (nouvelle valeur) s'enregistre toujours.
 */

const LOADED = { hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: null } } as unknown as MemorialContent;
const EDITED = { hero: { displayName: "Jean Dupont-Martin", birth: null, death: null, shortPhrase: null, photo: null } } as unknown as MemorialContent;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useAutosave — ouverture sans écriture (13-L6)", () => {
  it("le rejeu StrictMode du montage n'enregistre rien et reste idle", async () => {
    const persist = vi.fn<(content: MemorialContent) => Promise<{ updatedAt: string }>>(async () => ({ updatedAt: "2026-12-17T10:00:00.000Z" }));
    const { result } = renderHook(({ content }) => useAutosave({ content, persist }), { wrapper: StrictMode, initialProps: { content: LOADED } });
    expect(result.current.state.status).toBe("idle");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(persist).not.toHaveBeenCalled();
    expect(result.current.state.status).toBe("idle");
  });

  it("un re-rendu avec la même valeur n'enregistre rien ; une nouvelle valeur s'enregistre", async () => {
    const persist = vi.fn<(content: MemorialContent) => Promise<{ updatedAt: string }>>(async () => ({ updatedAt: "2026-12-17T10:00:00.000Z" }));
    const { result, rerender } = renderHook(({ content }) => useAutosave({ content, persist }), { wrapper: StrictMode, initialProps: { content: LOADED } });
    rerender({ content: LOADED });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(persist).not.toHaveBeenCalled();
    rerender({ content: EDITED });
    expect(result.current.state.status).not.toBe("idle");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith(EDITED);
    expect(result.current.state.status).toBe("saved");
  });
});
