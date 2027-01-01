import type { Language } from "@/config/languages";
import type { RightsDeclarationVersion } from "./rights-declaration";
import { isSongId } from "./song-rules";

/** 07-MUSIQUE — l'échange entre l'écran du Builder et `/builder/{id}/musique`. */
export const SONG_DETAILS_HEADER = "x-heritage-song";

export type SongUploadResult =
  | { status: "saved"; id: string; title: string | null; durationMs: number }
  | { status: "refused"; reason: "not_song" | "too_large" | "withdrawn" | "too_many" | "declaration" }
  | { status: "failed" };

export interface SongTransfer {
  /** Adresse de réécoute de la chanson enregistrée. */
  listenUrl: string;
  upload(input: { mp3: Blob; fileName: string; declaration: RightsDeclarationVersion; language: Language }): Promise<SongUploadResult>;
  /** Efface les fichiers que l'hommage n'utilise plus. N'échoue jamais. */
  tidy(): Promise<void>;
}

/** Où l'écran envoie et réécoute la chanson de cet hommage. */
export const songAddress = (memorialId: string) => `/builder/${memorialId}/musique`;

export function songTransferAt(address: string): SongTransfer {
  return {
    listenUrl: address,
    async upload({ mp3, ...details }) {
      try {
        const response = await fetch(address, {
          method: "POST",
          body: mp3,
          headers: { "content-type": "audio/mpeg", [SONG_DETAILS_HEADER]: encodeURIComponent(JSON.stringify(details)) },
        });
        const result = (await response.json()) as SongUploadResult;
        if (result.status === "saved") return isSongId(result.id) ? result : { status: "failed" };
        return result.status === "refused" ? result : { status: "failed" };
      } catch {
        return { status: "failed" };
      }
    },
    async tidy() {
      await fetch(address, { method: "DELETE" }).catch(() => undefined);
    },
  };
}
