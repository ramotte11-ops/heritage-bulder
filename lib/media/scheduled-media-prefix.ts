import { isMediaIdentifier } from "./media-path";

type Entry = { id: string | null; name: string };
type PrefixBucket = {
  list(
    prefix: string,
    options: { limit: number; sortBy: { column: "name"; order: "asc" } },
  ): Promise<{ data: Entry[] | null; error?: unknown }>;
  remove(paths: string[]): Promise<{ error?: unknown }>;
};

const pageSize = 100;

/**
 * Drain the first page of a claimed photo prefix. The next pass again starts
 * at the beginning, so removals never shift unseen entries past an offset.
 * The existing cleanup claim remains open until a fresh listing proves empty.
 */
export async function clearScheduledPhotoPrefix(
  bucket: PrefixBucket, prefix: string, remove: PrefixBucket["remove"] = (paths) => bucket.remove(paths),
): Promise<void> {
  const [memorialId, mediaId, extra] = prefix.split("/");
  if (!isMediaIdentifier(memorialId) || !isMediaIdentifier(mediaId) || extra !== undefined) {
    throw new Error("Unrecognized cleanup prefix");
  }

  async function list() {
    const { data, error } = await bucket.list(prefix, {
      limit: pageSize,
      sortBy: { column: "name", order: "asc" },
    });
    if (error || !data || data.length > pageSize) throw new Error("Unverified cleanup listing");
    return data;
  }

  const entries = await list();
  if (entries.some(({ id, name }) => typeof id !== "string" || !id || !isFlatStorageName(name)) ||
      new Set(entries.map(({ name }) => name)).size !== entries.length) {
    throw new Error("Unrecognized cleanup object");
  }
  if (entries.length > 0) {
    const { error } = await remove(entries.map(({ name }) => `${prefix}/${name}`));
    if (error) throw new Error("Cleanup removal failed");
  }
  if ((await list()).length > 0) throw new Error("Cleanup prefix still contains objects");
}

export function isFlatStorageName(name: string) {
  return typeof name === "string" && /^[a-zA-Z0-9._-]+$/u.test(name) && name !== "." && name !== "..";
}
