"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Language } from "@/config/languages";
import { ALLOWED_IMAGE_MIME_TYPES, GALLERY_COMPOSITION_CAP } from "@/config/media";
import { selectGalleryState } from "@/config/gallery-a13-multi-state-manifests";
import type { MemorialContent } from "@/types/memorial";
import type { Media } from "@/types/media";
import type { GalleryContent } from "@/types/gallery";
import type { MediaResult } from "@/lib/media/media-errors";
import type { ReservedUpload } from "@/lib/media/upload-lifecycle";
import type { GalleryRetirement } from "@/lib/memorial/gallery-media";
import type { GalleryStepThumbnails } from "@/lib/builder/guided-flow/resolve-gallery-step";
import { useDraftRevisionCoordinator } from "@/lib/builder/draft-revision";
import { ALBUM_LOT_REFRESH_AFTER_MS, ALBUM_LOT_SIZE, type AlbumLotLoader } from "@/lib/memorial/gallery/album-lot-types";
import type {
  LocalGalleryPhotoSnapshot,
  LocalGalleryPort,
  LocalGallerySaveResponse,
  PreparedLocalPhoto,
} from "@/lib/media/local-photo";
import { translate, translateWith } from "@/lib/i18n/translate";
import { usePendingInput } from "./journey/pending-input";
import { PendingActionLabel } from "./PendingActionLabel";
import { precheckPhotoInput } from "@/lib/media/precheck-upload";
import { prepareChosenPhotoWithReport } from "@/lib/media/prepare-chosen-photo";
import { prepareAlbumVariant } from "@/lib/media/photo-preparation";
import { MediaActionError, mediaErrorTranslationKey } from "@/lib/media/media-error-copy";
import {
  GALLERY_CAPTION_MAX_CHARACTERS,
  addGalleryMedia,
  clampGalleryCaptionInput,
  galleryCaptionLength,
  inspectGallery,
  moveGalleryMedia,
  normalizeGalleryCaption,
  removeGalleryMedia,
  replaceGalleryMedia,
  setGalleryCaption,
  updateGallery,
  type GalleryEditResult,
} from "@/lib/memorial/gallery-content";
import { ArrivingImage } from "@/components/feedback/ArrivingImage";
import { Skeleton } from "@/components/feedback/Skeleton";
import { LocalBlobImage } from "./LocalBlobImage";
import { MoveIcon } from "./MoveIcon";
import styles from "./GalleryWorkshop.module.css";

/**
 * A13 — the family's photographic register ("registre photographique
 * familial continu"): add, see, order, caption, replace, remove. The
 * Builder is the workshop, never the work — no composition, crop, zoom,
 * rotation, size, position or "main photo" exists here; HERITAGE lays the
 * photographs out in the Memorial (Gallery / Album / Viewer).
 *
 * ## Why this is its own component
 *
 * It edits `content.gallery` — section-based content — and nothing else:
 * it never reads or writes A13's `StepRecord`, never knows about the
 * Guided Flow, Continue or Skip. Its host owns the draft (`content` +
 * `setContent`, the one `useAutosave`) and the step's own actions:
 * today `GalleryStep` (the A13 Guided Flow screen); tomorrow, a revision
 * surface can host the very same workshop with a different footer.
 *
 * ## Two write paths, one autosave
 *
 *  - Captions and order go through `setContent` — the existing debounced
 *    autosave, exactly like every other Guided Flow field.
 *  - Structural writes that a physical media operation depends on (add
 *    after finalize, replace, remove) are EXPLICIT: drain the autosave
 *    (`flush`), compute the next content from the latest one, `persist`
 *    it and wait — only a successful save lets the draft adopt the change
 *    and, for replace/remove, only then is the previous media retired
 *    (best effort, never surfaced; `retireGalleryMedia` itself refuses a
 *    media the saved draft still references). A failed save changes
 *    nothing: the photograph the draft references stays.
 *    While such a write is in flight, captions are read-only and the
 *    other structural controls disabled, so no stale autosave can race
 *    it.
 *
 * ## Uploads
 *
 * Several files at once, processed one after another in the order chosen
 * (a plain promise chain — deterministic, no new infrastructure). Each
 * file has its own state; a refused or failed file never undoes the
 * photographs already added. The purpose is never the browser's to
 * choose: the bound Gallery actions fix it server-side.
 *
 * Optimisation photographique V1: each chosen photo is first PREPARED in
 * the browser (`prepare-chosen-photo.ts`) — one optimized file, the only
 * one ever uploaded or previewed. Preparation runs inside the same
 * sequential chain, so a phone never holds two full-size photographs
 * decoded at once; a photo that cannot be prepared gets its own human
 * error, never a silent upload of the original.
 *
 * ## Reading the register
 *
 * COR-07 — a photograph is downloaded when its row comes near the screen,
 * never the whole register at once (500 photographs: about 93 MB at each
 * opening). Its signed address lives five minutes: one that expired before
 * being used is signed again with the rows that follow it, never the
 * photographs already shown.
 */

interface GalleryWorkshopCommonProps {
  language: Language;
  /** The host's draft (owner of the one `useAutosave`). */
  content: MemorialContent;
  /** `useAutosave(...).flush` — drains the debounced path before an explicit write. */
  flush: () => Promise<void>;
  /** The host is submitting (Continue/Skip): every control is frozen. */
  frozen: boolean;
  /** Reports whether an upload, a replacement or an explicit write is in progress. */
  onBusyChange: (busy: boolean) => void;
}

interface AuthenticatedGalleryWorkshopProps extends GalleryWorkshopCommonProps {
  mode?: "authenticated";
  setContent: Dispatch<SetStateAction<MemorialContent>>;
  /** The bound `saveDraftAction` — the explicit, awaited write. */
  persist: (content: MemorialContent) => Promise<{ updatedAt: string }>;
  /** Short-lived read URLs resolved server-side for the photographs already in the draft. */
  initialThumbnails: GalleryStepThumbnails;
  reserveUpload: (declaredMimeType: string) => Promise<MediaResult<ReservedUpload>>;
  finalizeUpload: (mediaId: string) => Promise<MediaResult<Media>>;
  retirePhoto: (mediaId: string) => Promise<MediaResult<GalleryRetirement>>;
  /** 10-B3-A — verifiable replacement intent (a full composition admits the replacement). */
  declareReplacement?: (mediaId: string) => Promise<MediaResult<{ declared: boolean }>>;
  /** COR-07 — signs one lot again (the Preview Album's own loader), for the addresses that expired before use. */
  loadLots?: AlbumLotLoader;
}

interface LocalGalleryWorkshopProps extends GalleryWorkshopCommonProps {
  mode: "local";
  localPhotos: LocalGalleryPhotoSnapshot[];
  setLocalPhotos: Dispatch<SetStateAction<LocalGalleryPhotoSnapshot[]>>;
  localMedia: LocalGalleryPort;
}

export type GalleryWorkshopProps = AuthenticatedGalleryWorkshopProps | LocalGalleryWorkshopProps;

const ACCEPT = ALLOWED_IMAGE_MIME_TYPES.join(",");
/** 10-B3-A — the gallery counter appears from 450 photographs. */
const GALLERY_COUNTER_THRESHOLD = 450;
/** The counter appears only when it becomes useful — the last 8 characters before the limit. */
const COUNTER_THRESHOLD = GALLERY_CAPTION_MAX_CHARACTERS - 8;

type PendingUpload = {
  localId: string;
  fileName: string;
  previewUrl: string | null;
  status: "queued" | "preparing" | "uploading" | "error";
  error: string | null;
};

type GalleryThumbnail = { kind: "url"; url: string } | { kind: "blob"; blob: Blob };

type Focus = { mediaId: string; control: "up" | "down" | "replace" } | { mediaId: null; control: "add" };

function applyToContent(content: MemorialContent, edit: (gallery: GalleryContent) => GalleryEditResult): MemorialContent | null {
  const read = inspectGallery(content);
  if (read.status === "corrupted") return null;
  const edited = edit(read.gallery);
  if (!edited.ok) return null;
  const written = updateGallery(content, edited.gallery);
  return written.ok ? written.content : null;
}

function omit(record: Record<string, string>, key: string): Record<string, string> {
  const rest = { ...record };
  delete rest[key];
  return rest;
}

/**
 * 10-B3-B — the album variant is best effort: any failure (browser
 * without WebP encoding, memory, canvas) leaves the photograph without
 * variant — never without photograph.
 */
async function albumVariantOf(prepared: File, size: { width: number; height: number }): Promise<File | null> {
  try {
    return await prepareAlbumVariant(prepared, size);
  } catch {
    return null;
  }
}

function errorText(language: Language, error: unknown): string {
  return translate(language, mediaErrorTranslationKey(error instanceof MediaActionError ? error.code : "storage_unavailable"));
}

export function GalleryWorkshop(props: GalleryWorkshopProps) {
  const { language, content, flush, frozen, onBusyChange } = props;
  const revisionCoordinator = useDraftRevisionCoordinator();
  const [thumbnails, setThumbnails] = useState<Record<string, GalleryThumbnail | null>>(() =>
    props.mode === "local"
      ? Object.fromEntries(props.localPhotos.map(({ localId, blob }) => [localId, { kind: "blob", blob }]))
      : Object.fromEntries(Object.entries(props.initialThumbnails).map(([id, url]) => [id, url === null ? null : { kind: "url", url }])),
  );
  const [pending, setPending] = useState<PendingUpload[]>([]);
  // 10-B3-A — files of the last choice that did not fit in the 500 places (shown until the next choice).
  const [notAdded, setNotAdded] = useState(0);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  // The memory whose removal is being written: its « Confirmer » says so until the draft answers.
  const [removing, setRemoving] = useState<string | null>(null);
  const removingRef = useRef<string | null>(null);
  // B03 — photos still uploading (or failed) are not in the draft yet:
  // « Mon parcours » asks before leaving.
  usePendingInput(pending.length > 0 || committing);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [announcement, setAnnouncement] = useState("");
  // A replaced photograph keeps its row (and the focus inside it): the React key follows the memory, not the file.
  const [rowKeys, setRowKeys] = useState<Record<string, string>>({});

  const contentRef = useRef(content);
  const mountedRef = useRef(true);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const blobUrls = useRef(new Set<string>());
  const focusTarget = useRef<Focus | null>(null);
  const controls = useRef(new Map<string, HTMLElement>());
  const localIds = useRef(0);
  const shown = useRef(new Set<string>());
  const unreadable = useRef(new Set<string>());
  const renewedAt = useRef(new Map<string, number>());
  const renewing = useRef(false);

  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  useEffect(() => {
    const urls = blobUrls.current;
    // StrictMode (development) unmounts then remounts once: re-arm the guard,
    // or every later upload would stop silently after its preparation.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const uploading = pending.some((upload) => upload.status !== "error");
  const busy = uploading || replacing !== null || committing;
  useEffect(() => onBusyChange(busy), [busy, onBusyChange]);

  const read = inspectGallery(content);
  const items = props.mode === "local"
    ? props.localPhotos.map(({ localId, caption }) => ({ mediaId: localId, caption }))
    : read.status === "corrupted" ? [] : read.gallery.items;
  const count = items.length;
  const galleryState = selectGalleryState(count);
  // 10-B3-A — no place left for a NEW photograph (replacing stays possible).
  const full = count + pending.filter((upload) => upload.status !== "error").length >= GALLERY_COMPOSITION_CAP;

  // Focus follows the memory the family just acted on (after a move, a removal, a replacement).
  useEffect(() => {
    const target = focusTarget.current;
    if (!target) return;
    focusTarget.current = null;
    const key = target.mediaId === null ? "add" : `${target.mediaId}:${target.control}`;
    let element = controls.current.get(key);
    if (element instanceof HTMLButtonElement && element.disabled && target.mediaId !== null) {
      element = controls.current.get(`${target.mediaId}:${target.control === "up" ? "down" : "up"}`);
    }
    element?.focus();
  });

  const register = useCallback(
    (key: string) => (element: HTMLElement | null) => {
      if (element) controls.current.set(key, element);
      else controls.current.delete(key);
    },
    [],
  );

  function track(url: string): string {
    if (!mountedRef.current) {
      URL.revokeObjectURL(url);
      return url;
    }
    blobUrls.current.add(url);
    return url;
  }

  function release(url: string | null) {
    if (url !== null && blobUrls.current.has(url)) {
      URL.revokeObjectURL(url);
      blobUrls.current.delete(url);
    }
  }

  function forget(mediaId: string) {
    const thumbnail = thumbnails[mediaId];
    if (thumbnail?.kind === "url") release(thumbnail.url);
  }

  /** The explicit write: flush, persist the next content, and only then adopt it. */
  async function commitStructural(edit: (gallery: GalleryContent) => GalleryEditResult): Promise<boolean> {
    if (props.mode === "local") return false;
    setCommitting(true);
    try {
      await flush();
      const next = applyToContent(contentRef.current, edit);
      if (next === null) return false;
      await props.persist(next);
      // Adopted: the next explicit write starts from here even before React re-renders.
      contentRef.current = next;
      props.setContent((previous) => applyToContent(previous, edit) ?? previous);
      return true;
    } catch {
      return false;
    } finally {
      setCommitting(false);
    }
  }

  async function commitLocal(
    operation: (expectedRevision: number) => Promise<LocalGallerySaveResponse>,
  ): Promise<LocalGallerySaveResponse | null> {
    if (props.mode !== "local" || revisionCoordinator === null) return null;
    setCommitting(true);
    try {
      await flush();
      let adopted: LocalGallerySaveResponse | null = null;
      await revisionCoordinator.commit(content, async (expectedRevision) => {
        const result = await operation(expectedRevision);
        if (result.status === "saved") adopted = result;
        return result;
      });
      const confirmed = adopted as LocalGallerySaveResponse | null;
      if (confirmed === null || confirmed.photos === undefined) return null;
      props.setLocalPhotos(confirmed.photos);
      return confirmed;
    } catch {
      return null;
    } finally {
      setCommitting(false);
    }
  }

  async function renewThumbnails(failedId: string) {
    const loadLots = props.mode === "local" ? undefined : props.loadLots;
    unreadable.current.add(failedId);
    if (loadLots === undefined || renewing.current) return;
    renewing.current = true;
    while (unreadable.current.size > 0 && mountedRef.current) {
      const [first] = unreadable.current;
      const now = Date.now();
      const lot = items
        .slice(Math.max(0, items.findIndex(({ mediaId }) => mediaId === first)))
        .map(({ mediaId }) => mediaId)
        // A photograph that still fails with a fresh address is not asked for again.
        .filter((id) => !shown.current.has(id) && now - (renewedAt.current.get(id) ?? 0) > ALBUM_LOT_REFRESH_AFTER_MS)
        .slice(0, ALBUM_LOT_SIZE);
      for (const id of [first, ...lot]) unreadable.current.delete(id);
      if (!lot.includes(first)) continue;
      for (const id of lot) renewedAt.current.set(id, now);
      const result = await loadLots(lot).catch(() => null);
      if (result?.status !== "ok" || !mountedRef.current) continue;
      setThumbnails((current) => {
        const next = { ...current };
        for (const { mediaId, src, variantSrc } of result.items) {
          const known = current[mediaId];
          if (known?.kind === "url" && !known.url.startsWith("blob:")) next[mediaId] = { kind: "url", url: variantSrc ?? src };
        }
        return next;
      });
    }
    renewing.current = false;
  }

  function updatePending(localId: string, patch: Partial<PendingUpload>) {
    setPending((list) => list.map((upload) => (upload.localId === localId ? { ...upload, ...patch } : upload)));
  }

  async function processUpload(localId: string, file: File) {
    updatePending(localId, { status: "preparing" });
    try {
      if (props.mode === "local") {
        const prepared = await prepareChosenPhotoWithReport(file, "gallery");
        const previewUrl = track(URL.createObjectURL(prepared.file));
        if (!mountedRef.current) return;
        updatePending(localId, { status: "uploading", previewUrl });
        const localPrepared: PreparedLocalPhoto = {
          blob: prepared.file,
          mimeType: prepared.report.type,
          width: prepared.report.width,
          height: prepared.report.height,
          originalFilename: file.name || null,
          lastModified: Number.isFinite(file.lastModified) ? file.lastModified : null,
        };
        const result = await commitLocal((expectedRevision) => props.localMedia.addPreparedPhoto(localPrepared, expectedRevision));
        if (result === null) throw new MediaActionError("storage_unavailable");
        const added = result.photo;
        if (added === undefined) throw new MediaActionError("storage_unavailable");
        release(previewUrl);
        setThumbnails((current) => ({ ...current, [added.localId]: { kind: "blob", blob: added.blob } }));
      } else {
        const { file: prepared, report } = await prepareChosenPhotoWithReport(file, "gallery");
        const variant = await albumVariantOf(prepared, report);
        const previewUrl = track(URL.createObjectURL(prepared));
        if (!mountedRef.current) return;
        updatePending(localId, { status: "uploading", previewUrl });
        const { uploadAuthenticatedGalleryPhoto } = await import("@/lib/media/authenticated-gallery-upload");
        const media = await uploadAuthenticatedGalleryPhoto(prepared, props.reserveUpload, props.finalizeUpload, {
          variant,
          releaseAbandoned: props.retirePhoto,
        });
        const added = await commitStructural((gallery) => addGalleryMedia(gallery, media.id));
        // The photograph never entered the saved composition: release its place.
        if (!added) props.retirePhoto(media.id).catch(() => {});
        if (!added) throw new MediaActionError("storage_unavailable");
        setThumbnails((current) => ({ ...current, [media.id]: { kind: "url", url: previewUrl } }));
      }
      setPending((list) => list.filter((upload) => upload.localId !== localId));
      setAnnouncement(translate(language, "galleryStep.added"));
    } catch (error) {
      updatePending(localId, { status: "error", error: errorText(language, error) });
    }
  }

  function handleAdd(event: React.ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(event.target.files ?? []);
    event.target.value = ""; // choosing the same files again still fires a change
    // 10-B3-A — 500 photographs (Hero excluded), any offer, from the
    // preparation on: only the remaining places are queued, in the order
    // chosen; the family is told how many were not added.
    const inFlight = pending.filter((upload) => upload.status !== "error").length;
    const places = Math.max(0, GALLERY_COMPOSITION_CAP - count - inFlight);
    const files = chosen.slice(0, places);
    const left = chosen.length - files.length;
    setNotAdded(left);
    if (left > 0) setAnnouncement(translateWith(language, "galleryStep.someNotAdded", { count: left }));
    const entries: PendingUpload[] = [];
    for (const file of files) {
      const localId = `upload-${(localIds.current += 1)}`;
      const refused = precheckPhotoInput(file);
      if (refused) {
        entries.push({ localId, fileName: file.name, previewUrl: null, status: "error", error: translate(language, mediaErrorTranslationKey(refused)) });
        continue;
      }
      // No preview of the original: it appears once the optimized file exists.
      entries.push({ localId, fileName: file.name, previewUrl: null, status: "queued", error: null });
      queue.current = queue.current.then(() => processUpload(localId, file));
    }
    setPending((list) => [...list, ...entries]);
  }

  function dismissPending(localId: string) {
    setPending((list) => {
      const upload = list.find((entry) => entry.localId === localId);
      release(upload?.previewUrl ?? null);
      return list.filter((entry) => entry.localId !== localId);
    });
    focusTarget.current = { mediaId: null, control: "add" };
  }

  async function handleReplace(mediaId: string, file: File) {
    setRowErrors((errors) => omit(errors, mediaId));
    const refused = precheckPhotoInput(file);
    if (refused) {
      setRowErrors((errors) => ({ ...errors, [mediaId]: translate(language, mediaErrorTranslationKey(refused)) }));
      return;
    }
    setReplacing(mediaId);
    try {
      if (props.mode === "local") {
        const prepared = await prepareChosenPhotoWithReport(file, "gallery");
        const localPrepared: PreparedLocalPhoto = {
          blob: prepared.file,
          mimeType: prepared.report.type,
          width: prepared.report.width,
          height: prepared.report.height,
          originalFilename: file.name || null,
          lastModified: Number.isFinite(file.lastModified) ? file.lastModified : null,
        };
        const result = await commitLocal((expectedRevision) =>
          props.localMedia.replacePreparedPhoto(mediaId, localPrepared, expectedRevision),
        );
        if (result === null) throw new MediaActionError("storage_unavailable");
        const replacement = result.photo;
        if (replacement === undefined) throw new MediaActionError("storage_unavailable");
        forget(mediaId);
        setThumbnails((current) => ({ ...current, [replacement.localId]: { kind: "blob", blob: replacement.blob } }));
        setRowKeys((keys) => ({ ...keys, [replacement.localId]: keys[mediaId] ?? mediaId }));
        focusTarget.current = { mediaId: replacement.localId, control: "replace" };
      } else {
        const { file: prepared, report } = await prepareChosenPhotoWithReport(file, "gallery");
        const variant = await albumVariantOf(prepared, report);
        // 10-B3-A — a full composition admits the replacement only through
        // this verifiable intent; nothing is removed by it.
        if (props.declareReplacement) await props.declareReplacement(mediaId).catch(() => undefined);
        const { uploadAuthenticatedGalleryPhoto } = await import("@/lib/media/authenticated-gallery-upload");
        const media = await uploadAuthenticatedGalleryPhoto(prepared, props.reserveUpload, props.finalizeUpload, {
          variant,
          releaseAbandoned: props.retirePhoto,
        });
        const replaced = await commitStructural((gallery) => replaceGalleryMedia(gallery, mediaId, media.id));
        if (!replaced) {
          props.retirePhoto(media.id).catch(() => {});
          throw new MediaActionError("storage_unavailable");
        }
        // Adopted by the saved draft: only now may the previous photograph be retired.
        forget(mediaId);
        setThumbnails((current) => ({ ...current, [media.id]: { kind: "url", url: track(URL.createObjectURL(prepared)) } }));
        setRowKeys((keys) => ({ ...keys, [media.id]: keys[mediaId] ?? mediaId }));
        focusTarget.current = { mediaId: media.id, control: "replace" };
        props.retirePhoto(mediaId).catch(() => {});
      }
      setAnnouncement(translate(language, "galleryStep.replaced"));
    } catch (error) {
      setRowErrors((errors) => ({ ...errors, [mediaId]: errorText(language, error) }));
    } finally {
      setReplacing(null);
    }
  }

  async function handleConfirmRemove(mediaId: string, index: number) {
    // A second tap before React disables the button must not write the removal twice.
    if (removingRef.current !== null) return;
    removingRef.current = mediaId;
    setRemoving(mediaId);
    const removed = props.mode === "local"
      ? await commitLocal((expectedRevision) => props.localMedia.removePhoto(mediaId, expectedRevision)) !== null
      : await commitStructural((gallery) => ({ ok: true, gallery: removeGalleryMedia(gallery, mediaId) }));
    removingRef.current = null;
    setRemoving(null);
    if (!removed) {
      setRowErrors((errors) => ({ ...errors, [mediaId]: translate(language, "galleryStep.removeFailed") }));
      return;
    }
    setConfirming(null);
    forget(mediaId);
    const remaining = items.filter((item) => item.mediaId !== mediaId);
    const neighbour = remaining[Math.min(index, remaining.length - 1)];
    focusTarget.current = neighbour ? { mediaId: neighbour.mediaId, control: "replace" } : { mediaId: null, control: "add" };
    setAnnouncement(translate(language, "galleryStep.removed"));
    // Removed from the saved draft: only now may the photograph itself be retired.
    if (props.mode !== "local") props.retirePhoto(mediaId).catch(() => {});
  }

  function handleMove(mediaId: string, offset: -1 | 1) {
    const index = items.findIndex((item) => item.mediaId === mediaId);
    if (props.mode === "local") {
      props.setLocalPhotos((previous) => {
        const from = previous.findIndex(({ localId }) => localId === mediaId);
        const to = from + offset;
        if (from < 0 || to < 0 || to >= previous.length) return previous;
        const next = [...previous];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return next;
      });
    } else {
      props.setContent((previous) => applyToContent(previous, (gallery) => moveGalleryMedia(gallery, mediaId, offset)) ?? previous);
    }
    focusTarget.current = { mediaId, control: offset === -1 ? "up" : "down" };
    setAnnouncement(translateWith(language, "galleryStep.moved", { position: index + 1 + offset, total: count }));
  }

  function handleCaption(mediaId: string, value: string) {
    if (props.mode === "local") {
      const normalized = normalizeGalleryCaption(value);
      if (!normalized.ok) return;
      props.setLocalPhotos((previous) => previous.map((photo) =>
        photo.localId === mediaId ? { ...photo, caption: normalized.caption } : photo,
      ));
    } else {
      props.setContent((previous) => applyToContent(previous, (gallery) => setGalleryCaption(gallery, mediaId, value)) ?? previous);
    }
  }

  const structuralLocked = frozen || committing || replacing !== null;

  return (
    <div className={styles.workshop}>
      {count > 0 && (
        <ol className={styles.register} aria-label={translate(language, "galleryStep.listLabel")}>
          {items.map((item, index) => (
            <GalleryRegisterRow
              key={rowKeys[item.mediaId] ?? item.mediaId}
              language={language}
              mediaId={item.mediaId}
              caption={item.caption}
              index={index}
              total={count}
              thumbnail={thumbnails[item.mediaId] ?? null}
              replacing={replacing === item.mediaId}
              confirming={confirming === item.mediaId}
              removing={removing === item.mediaId}
              error={rowErrors[item.mediaId] ?? null}
              captionReadOnly={frozen || committing}
              structuralLocked={structuralLocked}
              register={register}
              onCaption={handleCaption}
              onMove={handleMove}
              onReplace={handleReplace}
              onAskRemove={(mediaId) => {
                setRowErrors((errors) => omit(errors, mediaId));
                setConfirming(mediaId);
              }}
              onCancelRemove={() => setConfirming(null)}
              onConfirmRemove={handleConfirmRemove}
              onShown={(mediaId) => shown.current.add(mediaId)}
              onUnreadable={renewThumbnails}
            />
          ))}
        </ol>
      )}

      {pending.length > 0 && (
        <ul className={styles.pending}>
          {pending.map((upload) => (
            <li key={upload.localId} className={styles.pendingItem}>
              <span className={styles.thumbnail}>
                {upload.previewUrl && (
                  // A local blob: preview, never persisted.
                  <ArrivingImage src={upload.previewUrl} alt="" className={styles.thumbnailImage} />
                )}
                {!upload.previewUrl && upload.status !== "error" && <Skeleton className={styles.thumbnailImage} />}
              </span>
              <div className={styles.pendingBody}>
                <p className={styles.fileName}>{upload.fileName}</p>
                {upload.status === "error" ? (
                  <>
                    <p role="alert" className={styles.error}>
                      {upload.error}
                    </p>
                    <button type="button" className={styles.textAction} onClick={() => dismissPending(upload.localId)}>
                      {translate(language, "galleryStep.dismiss")}
                    </button>
                  </>
                ) : (
                  <p className={styles.statusText}>
                    <PendingActionLabel
                      pending
                      pendingLabel={translate(language, upload.status === "preparing" ? "galleryStep.preparing" : "galleryStep.uploading")}
                    >
                      {null}
                    </PendingActionLabel>
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {galleryState === null && count === 1 && <p className={styles.hint}>{translate(language, "galleryStep.singleHint")}</p>}
      {galleryState === "G6_SIGNATURE_7PLUS" && <p className={styles.hint}>{translate(language, "galleryStep.signatureHint")}</p>}
      {/* 10-B3-A — the counter appears only when it becomes useful (from 450), like the caption counter. */}
      {count >= GALLERY_COUNTER_THRESHOLD && (
        <p className={styles.hint} data-testid="gallery-places">
          {translateWith(language, "galleryStep.placesCount", { count: Math.min(count, GALLERY_COMPOSITION_CAP), max: GALLERY_COMPOSITION_CAP })}
        </p>
      )}
      {full && <p className={styles.hint} data-testid="gallery-full">{translate(language, "galleryStep.full")}</p>}
      {notAdded > 0 && (
        <p className={styles.hint} data-testid="gallery-not-added">
          {translateWith(language, "galleryStep.someNotAdded", { count: notAdded })}
        </p>
      )}

      <label className={count === 0 && pending.length === 0 ? styles.dropzone : styles.addRow} aria-disabled={frozen || full}>
        <input ref={register("add")} type="file" accept={ACCEPT} multiple className={styles.hiddenInput} disabled={frozen || full} onChange={handleAdd} />
        <span className={styles.addLabel}>{translate(language, "galleryStep.addPhotos")}</span>
      </label>

      <p role="status" aria-live="polite" className={styles.srOnly}>
        {announcement}
      </p>
    </div>
  );
}

interface GalleryRegisterRowProps {
  language: Language;
  mediaId: string;
  caption: string | null;
  index: number;
  total: number;
  thumbnail: GalleryThumbnail | null;
  replacing: boolean;
  confirming: boolean;
  /** Its removal is being written to the draft. */
  removing: boolean;
  error: string | null;
  captionReadOnly: boolean;
  structuralLocked: boolean;
  register: (key: string) => (element: HTMLElement | null) => void;
  onCaption: (mediaId: string, value: string) => void;
  onMove: (mediaId: string, offset: -1 | 1) => void;
  onReplace: (mediaId: string, file: File) => void;
  onAskRemove: (mediaId: string) => void;
  onCancelRemove: () => void;
  onConfirmRemove: (mediaId: string, index: number) => void;
  onShown: (mediaId: string) => void;
  onUnreadable: (mediaId: string) => void;
}

function GalleryRegisterRow({
  language,
  mediaId,
  caption,
  index,
  total,
  thumbnail,
  replacing,
  confirming,
  removing,
  error,
  captionReadOnly,
  structuralLocked,
  register,
  onCaption,
  onMove,
  onReplace,
  onAskRemove,
  onCancelRemove,
  onConfirmRemove,
  onShown,
  onUnreadable,
}: GalleryRegisterRowProps) {
  // The field shows exactly what the family typed; the draft stores its normalized form. No jump after autosave.
  const [draft, setDraft] = useState(caption ?? "");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(confirming);

  useEffect(() => {
    if (confirming && !wasConfirming.current) cancelRef.current?.focus();
    if (!confirming && wasConfirming.current && removeRef.current?.isConnected) removeRef.current.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  const itemId = `gallery-item-${mediaId}`;
  const captionId = `gallery-caption-${mediaId}`;
  const counterId = `gallery-caption-counter-${mediaId}`;
  const length = galleryCaptionLength(draft);
  const showCounter = length >= COUNTER_THRESHOLD;
  const itemLabel = translateWith(language, "galleryStep.itemLabel", { index: index + 1 });

  return (
    <li className={styles.item} aria-labelledby={itemId}>
      <span className={styles.number} aria-hidden="true">
        {String(index + 1).padStart(2, "0")}
      </span>
      <span id={itemId} className={styles.srOnly}>
        {itemLabel}
      </span>

      <span className={styles.thumbnail}>
        {thumbnail?.kind === "blob" && <LocalBlobImage blob={thumbnail.blob} alt={itemLabel} className={styles.thumbnailImage} />}
        {thumbnail?.kind === "url" && (
          // A short-lived signed or freshly prepared blob: URL, never persisted; shown whole (contain), never cropped.
          <ArrivingImage
            src={thumbnail.url}
            alt={itemLabel}
            className={styles.thumbnailImage}
            loading="lazy"
            decoding="async"
            onLoad={() => onShown(mediaId)}
            onError={() => onUnreadable(mediaId)}
          />
        )}
      </span>

      <div className={styles.body}>
        {!thumbnail && <p className={styles.statusText}>{translate(language, "galleryStep.photoUnavailable")}</p>}

        <label htmlFor={captionId} className={styles.fieldLabel}>
          {translate(language, "galleryStep.captionLabel")}
        </label>
        <input
          id={captionId}
          type="text"
          className={styles.textInput}
          value={draft}
          readOnly={captionReadOnly}
          aria-describedby={showCounter ? counterId : undefined}
          onChange={(event) => {
            const next = clampGalleryCaptionInput(event.target.value);
            setDraft(next);
            onCaption(mediaId, next);
          }}
        />
        {showCounter && (
          <p id={counterId} className={styles.counter}>
            {translateWith(language, "galleryStep.captionCounter", { count: length, max: GALLERY_CAPTION_MAX_CHARACTERS })}
          </p>
        )}

        {replacing && (
          <p className={styles.statusText}>
            <PendingActionLabel pending pendingLabel={translate(language, "galleryStep.replacing")}>
              {null}
            </PendingActionLabel>
          </p>
        )}

        {confirming ? (
          <div className={styles.confirm} role="group" aria-labelledby={`${itemId}-confirm`}>
            <p id={`${itemId}-confirm`} className={styles.confirmQuestion}>
              {translate(language, "galleryStep.removeQuestion")}
            </p>
            <div className={styles.actions}>
              <button type="button" className={styles.confirmAction} disabled={structuralLocked} aria-busy={removing || undefined} aria-describedby={itemId} onClick={() => onConfirmRemove(mediaId, index)}>
                <PendingActionLabel pending={removing} pendingLabel={translate(language, "galleryStep.removing")}>
                  {translate(language, "galleryStep.removeConfirm")}
                </PendingActionLabel>
              </button>
              <button ref={cancelRef} type="button" className={styles.textAction} disabled={structuralLocked} onClick={onCancelRemove}>
                {translate(language, "common.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <div className={styles.actions}>
            <label className={styles.textAction} aria-disabled={structuralLocked}>
              <input
                ref={register(`${mediaId}:replace`)}
                type="file"
                accept={ACCEPT}
                className={styles.hiddenInput}
                disabled={structuralLocked}
                aria-describedby={itemId}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) onReplace(mediaId, file);
                }}
              />
              {translate(language, "galleryStep.replace")}
            </label>
            <button ref={removeRef} type="button" className={styles.textActionQuiet} disabled={structuralLocked} aria-describedby={itemId} onClick={() => onAskRemove(mediaId)}>
              {translate(language, "galleryStep.remove")}
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>

      <div className={styles.moves}>
        <button
          ref={register(`${mediaId}:up`)}
          type="button"
          className={styles.moveButton}
          disabled={structuralLocked || index === 0}
          aria-label={translate(language, "galleryStep.moveUp")}
          aria-describedby={itemId}
          onClick={() => onMove(mediaId, -1)}
        >
          <MoveIcon direction="up" />
        </button>
        <button
          ref={register(`${mediaId}:down`)}
          type="button"
          className={styles.moveButton}
          disabled={structuralLocked || index === total - 1}
          aria-label={translate(language, "galleryStep.moveDown")}
          aria-describedby={itemId}
          onClick={() => onMove(mediaId, 1)}
        >
          <MoveIcon direction="down" />
        </button>
      </div>
    </li>
  );
}
