import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { MediaSecurityConflictError } from "@/lib/adapters/media-security-repository";
import { SupabaseAlbumMediaRepository } from "./album-media-repository";
import { isConflictCode } from "./conflict-code";
import { SupabaseMediaRepository } from "./media-repository";
import { SupabaseMediaSecurityRepository } from "./media-security-repository";

/** A database that refuses every call with the given code. */
function refusing(code: string) {
  const answer = Promise.resolve({ data: null, error: { code, message: "changed" } });
  const rpc = vi.fn().mockReturnValue(Object.assign(answer, { single: () => answer, maybeSingle: () => answer }));
  return { rpc, client: { rpc } as unknown as SupabaseClient };
}

const ids = { memorialId: "memorial", ownerId: "owner", mediaId: "media" };

describe("a conflict refused by the database", () => {
  it("is recognised by its current code and by the former one, and by nothing else", () => {
    expect(["HA409", "40001"].map(isConflictCode)).toEqual([true, true]);
    expect([undefined, "", "42501", "23514", "HD409", "40P01", "PGRST003"].filter(isConflictCode)).toEqual([]);
  });

  it.each(["HA409", "40001"])("reaches the media engine as a conflict, called once (%s)", async (code) => {
    const calls: ((client: SupabaseClient) => Promise<unknown>)[] = [
      (client) => new SupabaseAlbumMediaRepository(client).recordAlbumVariant({ ...ids, bytes: 1 }),
      (client) => new SupabaseMediaRepository(client).markReady({
        ...ids, expectedPurpose: "gallery", mimeType: "image/webp", sizeBytes: 1, width: 1, height: 1,
      }),
      (client) => new SupabaseMediaSecurityRepository(client).reserveRetirement({ ...ids, purpose: "hero", expectedRevision: 1 }),
      (client) => new SupabaseMediaSecurityRepository(client).finishPendingCleanup({ ...ids, claimId: "claim" }),
    ];
    for (const call of calls) {
      const { rpc, client } = refusing(code);
      await expect(call(client)).rejects.toBeInstanceOf(MediaSecurityConflictError);
      expect(rpc).toHaveBeenCalledOnce();
    }
  });
});

describe("migrations written after 20261228090000", () => {
  it("never raise 40001: a PostgREST older than 16 replays it forever", () => {
    const folder = path.join(process.cwd(), "supabase/migrations");
    const later = readdirSync(folder).filter((name) => name.endsWith(".sql") && name.slice(0, 14) > "20261228090000");
    const raising = later.filter((name) => {
      const sql = readFileSync(path.join(folder, name), "utf8").replace(/--.*$/gm, "");
      return /raise[^;]*(40001|serialization_failure)/i.test(sql);
    });
    expect(raising).toEqual([]);
  });
});
