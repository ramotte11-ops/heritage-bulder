/**
 * Media (photo) configuration — Mission 030.
 *
 * This file is the single source of truth shared by three things that
 * MUST agree, and which live in three different languages:
 *
 *   1. the `media` table's CHECK constraints and the Storage bucket
 *      definition (supabase/migrations/20260909120000_media_storage.sql);
 *   2. the TypeScript validation layer (lib/media/);
 *   3. the local DB harness (scripts/db/test-local.sh).
 *
 * A value that drifts between them is a security hole, not a style
 * problem — the bucket would accept what the domain rejects, or the
 * other way round. Every constant below is asserted against the
 * migration by config/media.test.ts.
 */

/**
 * Mirrors the `media_type` CHECK constraint. Still exactly one value:
 * Mission 030 is an IMAGE foundation and deliberately admits no video
 * (see the mission brief, section 21). Widening this array is a
 * decision that has to be made with a transcoding/lifecycle story, not
 * a convenience.
 */
export const MEDIA_TYPES = ["photo"] as const;

export type MediaType = (typeof MEDIA_TYPES)[number];

/**
 * What a media is FOR. Mirrors the `purpose` CHECK constraint.
 *
 * This exists so Hero and Gallery can share one engine instead of
 * growing a `HeroStorage` and a `GalleryStorage` (mission brief,
 * section 15). It is a label on a row — it changes nothing about how
 * the file is stored, pathed, authorized or validated. If it ever
 * starts branching the security logic, that is a bug.
 *
 * Mission 030 builds NEITHER the Hero screen nor the Gallery screen
 * (sections 16-17); it only makes sure neither will need its own
 * storage foundation.
 */
export const MEDIA_PURPOSES = ["hero", "gallery", "contribution"] as const;

export type MediaPurpose = (typeof MEDIA_PURPOSES)[number];

/**
 * Lifecycle state. Mirrors the `status` CHECK constraint.
 *
 *   pending  a path has been reserved and is not yet verified, or a retired
 *            path is waiting for its old upload permission to expire.
 *            NOTHING may display a pending media.
 *   ready    the object exists, and the server has verified its size
 *            and its actual content type. Usable.
 *
 * There is no `failed` state on purpose: a failed upload leaves a
 * `pending` row that the sweep reclaims (lib/media/orphan-sweep.ts). A
 * third state would be a second thing to reconcile for no gain.
 */
export const MEDIA_STATUSES = ["pending", "ready"] as const;

export type MediaStatus = (typeof MEDIA_STATUSES)[number];

/**
 * The ONE bucket. Private, and shared by every purpose and every
 * family (mission brief, sections 5-6).
 *
 * One bucket rather than one per family or per feature because a bucket
 * is not a security boundary here: isolation comes from the path being
 * server-generated under a memorial id, from ownership being verified
 * before any path is ever handed out, and from no client role holding
 * any policy on `storage.objects` at all. A bucket per family would
 * multiply objects to manage without adding a single guarantee.
 */
export const MEDIA_BUCKET = "memorial-media";

/**
 * The image allowlist. Conservative on purpose (mission brief,
 * section 8): three formats every browser both produces and renders,
 * all three of which we can verify from their actual bytes with
 * `node:buffer` alone — no image library, no new dependency.
 *
 * Deliberately absent:
 *
 *   * image/svg+xml — an SVG is a script host. Never, in a family
 *     media foundation.
 *   * image/heic, image/heif — an iPhone's default format, so this is
 *     the tempting one. It is NOT here because nothing in this runtime
 *     can decode it: Node has no HEIC decoder, `next/image`'s optimizer
 *     does not accept it, and no browser but Safari renders it. We
 *     could sniff the `ftyp` box and call it validated, and then serve
 *     a file most of our visitors would see as a broken image. Real
 *     support means a decode/normalize step (Mission 047's territory)
 *     plus a dependency. The QG has closed this for V1: HEIC/HEIF stay
 *     unsupported and will be reconsidered with the real media
 *     normalization work.
 *
 *     Note explicitly NOT relied upon: iOS Safari commonly converts
 *     HEIC to JPEG on `<input type="file">` upload. That is browser
 *     behaviour we neither control nor verify, so it is not an
 *     architectural guarantee and nothing here is designed around it.
 *     A HEIC file that does arrive is refused on its bytes, like any
 *     other unsupported format.
 *   * image/avif, image/gif — same rule, no assumption. AVIF is an
 *     output format for Mission 047 to produce, not an input we must
 *     accept; GIF means animation, which is a different lifecycle.
 */
export const ALLOWED_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

/**
 * The ONE extension HERITAGE writes for each accepted type.
 *
 * This is a mapping FROM the verified type TO an extension, and never
 * the reverse: the extension in an object path is derived from what the
 * bytes turned out to be, so a browser sending `evil.php` or
 * `photo.jpg` full of something else cannot influence it. `.jpg`
 * rather than `.jpeg` because it is the canonical short form; the point
 * is only that exactly one form is ever produced.
 */
export const CANONICAL_IMAGE_EXTENSION: Record<AllowedImageMimeType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Maximum accepted size for one source photograph, in bytes.
 *
 * 15 MiB. Reasoning, in the order it actually constrained the choice:
 *
 *   * a modern smartphone photograph is 2-8 MB (a 48 MP iPhone HEIC
 *     converted to JPEG lands around 5-9 MB); a 24 MP DSLR JPEG is
 *     8-12 MB. 15 MiB accepts the family's real photographs, including
 *     the good camera someone borrowed, without accepting a RAW file
 *     or a disguised archive.
 *   * it is NOT bounded by any serverless request limit, and that is
 *     the whole point of the upload model chosen in
 *     lib/media/upload-lifecycle.ts: the bytes go browser -> Supabase
 *     Storage directly, so they never transit a Server Action or a
 *     Netlify Function. Netlify's ~6 MB synchronous function payload
 *     ceiling would otherwise have set this number for us, at a value
 *     below a normal phone photo.
 *   * it is enforced TWICE, independently: by Storage itself via the
 *     bucket's `file_size_limit` (which is what actually stops a
 *     hostile uploader mid-transfer, before the bytes are stored), and
 *     by finalization, which refuses to mark ready an object bigger
 *     than this. The domain check alone would be too late; the bucket
 *     check alone would be invisible to our tests.
 *
 * Raising this is a product decision with a cost (storage, egress,
 * Mission 047's processing time), not a validation detail.
 */
export const MAX_MEDIA_BYTES = 15 * 1024 * 1024;

/**
 * 10-B3-A — plafonds techniques du fichier PRÉPARÉ (après la préparation
 * du navigateur, `config/photo-profiles.ts`, inchangée), mesurés côté
 * serveur sur l'objet stocké. Ils ne touchent ni la qualité ni les
 * dimensions : la préparation vise 350 Ko (galerie) et 700 Ko (Hero) et
 * le pire cas mesuré du corpus 10-B3-A+B est de 387 Ko et 1,19 Mo. Ils ne
 * refusent en pratique que ce qui a contourné la préparation. Miroirs des
 * réglages `memorial_access_settings.gallery_file_max_bytes` et
 * `hero_file_max_bytes` (contrôle SQL HD416, défense en profondeur).
 */
export const GALLERY_PREPARED_MAX_BYTES = 2 * 1024 * 1024;
export const HERO_PREPARED_MAX_BYTES = 4 * 1024 * 1024;

/**
 * 10-B3-A — places de galerie (hors Hero) dans la composition du
 * brouillon, pour toute offre, dès la préparation (arbitrage PO). Miroir
 * de `memorial_access_settings.complete_gallery_items_cap` (HD414). La
 * publication gratuite reste limitée à 6 photographies.
 */
export const GALLERY_COMPOSITION_CAP = 500;

/**
 * 10-B3-B — variante d'album : fichier voisin `album-960.webp`, sans
 * ligne `media`, 960 px au plus grand côté, WebP, plafond de 300 Ko
 * (miroir de `album_variant_max_bytes`).
 */
export const ALBUM_VARIANT_FILE_NAME = "album-960.webp";
export const ALBUM_VARIANT_MAX_SIDE = 960;
export const ALBUM_VARIANT_MAX_BYTES = 300 * 1024;

/**
 * How long Supabase Storage keeps a signed upload permission valid.
 *
 * Two hours, decided by the Storage service. `createSignedUploadUrl`
 * accepts no expiry argument (see
 * lib/adapters/media-object-store.ts), so this is an OBSERVED
 * PROPERTY OF THE PLATFORM, not a setting HERITAGE chooses — it is
 * recorded here only because MEDIA_PENDING_TTL_MS below has to be
 * derived from it.
 *
 * If a future Storage version changes this, or exposes a real expiry
 * argument, MEDIA_PENDING_TTL_MS must be re-derived rather than left
 * as a number someone once wrote down.
 */
export const SIGNED_UPLOAD_PERMISSION_TTL_MS = 2 * 60 * 60 * 1000;

/**
 * How long a reserved-but-never-finalized upload stays untouchable
 * before the sweep may reclaim it (lib/media/orphan-sweep.ts).
 *
 * ## Three hours, and why it cannot be shorter
 *
 * This value is NOT a guess about user patience. It is bounded from
 * below by the lifetime of the upload permission the reservation
 * handed out, and getting that relationship wrong recreates precisely
 * the orphan this foundation exists to prevent:
 *
 *     T0      reservation created, upload permission issued
 *     T+1h    sweep deletes the pending row and its object
 *     T+1h30  the permission is STILL VALID -> the browser completes
 *             its upload -> an object exists that no row records
 *
 * An orphan of exactly the unrecoverable kind: nothing lists it, no
 * memorial claims it, and it lives in the bucket forever. The first
 * version of this constant was one hour and had this bug. It was
 * caught in review, not by a test, because no test could see it: the
 * two hours belong to Supabase and nothing in this repository declared
 * them.
 *
 * So the rule is now explicit and machine-checked
 * (config/media.test.ts): the sweep must never be able to reclaim a
 * reservation whose permission could still be used. Three hours is
 * that two-hour platform lifetime plus a one-hour margin — room for
 * clock skew between our runtime and Storage, and for a permission
 * issued a moment before the reservation row was timestamped.
 *
 * The margin also comfortably covers the original concern: a 15 MiB
 * photograph over a bad mobile connection, with the user switching
 * apps halfway through. Reclaiming a path while its upload is still in
 * flight would turn a slow success into a mysterious failure.
 *
 * It stays short enough that an abandoned attempt is predictably
 * cleaned rather than "eventually" cleaned — and nothing displays a
 * pending media, so a reservation waiting out its TTL is inert, not
 * visible.
 */
export const MEDIA_PENDING_TTL_MS = 3 * 60 * 60 * 1000;

/**
 * How long a read URL handed to a browser stays valid.
 *
 * Five minutes. These URLs are bearer credentials for one private
 * object: anyone holding the link can read it until it expires, so the
 * window is sized for "long enough for the page that requested it to
 * actually load the image", not for bookmarking. Nothing persists one
 * (see the storage_path rule in supabase/README.md) — they are minted
 * per render.
 */
export const MEDIA_READ_URL_TTL_SECONDS = 300;

/*
 * There is deliberately no MEDIA_UPLOAD_URL_TTL_SECONDS.
 *
 * Supabase Storage's createSignedUploadUrl accepts no expiry argument —
 * the upload token's lifetime belongs to the Storage service. A
 * constant here would describe a setting HERITAGE cannot actually
 * apply. What IS ours is the RELATIONSHIP between that platform
 * lifetime and MEDIA_PENDING_TTL_MS above: the sweep is deliberately
 * slower than the permission, so a permission can never outlive the
 * reservation it belongs to. See lib/adapters/media-object-store.ts.
 */
