import { BOOT_LABELS } from '../components/ui-labels';
import type { PatchDocument } from '../model/schema';
import { STARTER_RIGS } from '../presets/starter-rigs';
import { backupUnreadableSave, decodePatchFromHash, loadPatchFromStorage, savePatchToStorage } from './persistence';
import { usePatchStore, type StudioToast } from './usePatchStore';

/** Autosave writes at most this often, with one trailing write for the latest change. */
export const AUTOSAVE_INTERVAL_MS = 500;
const STARTER_RIG_ID = 'berlin-warehouse';

export type BootSource = 'link' | 'saved' | 'starter';

export interface BootResult {
  doc: PatchDocument;
  source: BootSource;
  /** The address carried a set link that could not be read. */
  badLink: boolean;
  /** A saved set could not be read; its raw text was copied to a backup key. */
  backedUp?: boolean;
}

export interface BootInput {
  hash: string;
  /** `null` skips saved sets entirely; `undefined` uses the browser's localStorage. */
  storage?: Storage | null;
}

/** True when the address hash carries a `patch=` share link (valid or not). */
export function hasPatchLink(hash: string): boolean {
  const stripped = hash.startsWith('#') ? hash.slice(1) : hash;
  return stripped.split('&').some((segment) => segment.startsWith('patch='));
}

function starterDoc(): PatchDocument {
  const rig = STARTER_RIGS.find((r) => r.id === STARTER_RIG_ID) ?? STARTER_RIGS[0];
  return rig.build();
}

/** Boot order: a share link in the address, then the saved set, then the Berlin Warehouse starter. */
export function resolveBootDocument({ hash, storage }: BootInput): BootResult {
  let badLink = false;
  if (hasPatchLink(hash)) {
    const decoded = decodePatchFromHash(hash);
    if (decoded.ok) return { doc: decoded.doc, source: 'link', badLink: false };
    badLink = true;
  }
  const saved = storage === null ? null : loadPatchFromStorage(storage);
  if (saved) return { doc: saved, source: 'saved', badLink };
  const backedUp = storage === null ? false : backupUnreadableSave(storage);
  return { doc: starterDoc(), source: 'starter', badLink, backedUp };
}

export interface BootTarget {
  loadDocument: (doc: PatchDocument, recordHistory?: boolean) => void;
  showToast: (kind: StudioToast['kind'], text: string) => void;
}

/** Puts the boot set in the store without an undo step; the store already starts on the starter. */
export function applyBootResult(result: BootResult, target: BootTarget): void {
  if (result.source !== 'starter') target.loadDocument(result.doc, false);
  if (result.backedUp && !result.badLink) target.showToast('warn', BOOT_LABELS.savedUnreadable);
  if (!result.badLink) return;
  target.showToast('warn', result.source === 'starter' ? BOOT_LABELS.badLinkStarter : BOOT_LABELS.badLinkSaved);
}

export interface Autosaver {
  schedule: (doc: PatchDocument) => void;
  /** Writes a pending change now (page hide). */
  flush: () => void;
  /** Stops for good and drops any pending change. */
  dispose: () => void;
}

/** Leading + trailing throttle: the first change writes at once, later ones at most once per interval. */
export function createAutosaver(
  save: (doc: PatchDocument) => void,
  intervalMs = AUTOSAVE_INTERVAL_MS,
  initial: PatchDocument | null = null,
): Autosaver {
  let lastSaved = initial;
  let lastWriteAt = Number.NEGATIVE_INFINITY;
  let pending: PatchDocument | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const writePending = () => {
    timer = null;
    const doc = pending;
    pending = null;
    if (!doc || doc === lastSaved) return;
    lastSaved = doc;
    lastWriteAt = Date.now();
    save(doc);
  };

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  return {
    schedule: (doc) => {
      if (disposed) return;
      pending = doc;
      if (timer !== null) return;
      const elapsed = Date.now() - lastWriteAt;
      if (elapsed >= intervalMs) writePending();
      else timer = setTimeout(writePending, intervalMs - elapsed);
    },
    flush: () => {
      if (disposed) return;
      clearTimer();
      writePending();
    },
    dispose: () => {
      disposed = true;
      clearTimer();
      pending = null;
    },
  };
}

/**
 * Saves with `save` and tells the player once when a write fails (storage full or blocked).
 * After a write works again, a later failure warns again.
 */
export function warnOnceOnSaveFailure(
  save: (doc: PatchDocument) => boolean,
  warn: (text: string) => void,
): (doc: PatchDocument) => void {
  let warned = false;
  return (doc) => {
    if (save(doc)) {
      warned = false;
      return;
    }
    if (warned) return;
    warned = true;
    warn(BOOT_LABELS.autosaveFailed);
  };
}

/** Saves the set whenever the document itself changes (not hover or selection). Returns stop. */
export function startAutosave(storage?: Storage): () => void {
  const saver = createAutosaver(
    warnOnceOnSaveFailure(
      (doc) => savePatchToStorage(doc, storage),
      (text) => usePatchStore.getState().showToast('warn', text),
    ),
    AUTOSAVE_INTERVAL_MS,
    usePatchStore.getState().doc,
  );
  const unsubscribe = usePatchStore.subscribe((state, previous) => {
    if (state.doc !== previous.doc) saver.schedule(state.doc);
  });
  const onPageHide = () => saver.flush();
  window.addEventListener('pagehide', onPageHide);
  return () => {
    unsubscribe();
    window.removeEventListener('pagehide', onPageHide);
    saver.dispose();
  };
}

/**
 * Runs once before the first render: load the boot set, drop a consumed share link from the
 * address so a later reload brings back the player's own edits, then start autosave.
 */
export function bootStudio(win: Window = window): () => void {
  const { hash, pathname, search } = win.location;
  const result = resolveBootDocument({ hash });
  applyBootResult(result, usePatchStore.getState());
  if (hasPatchLink(hash)) win.history.replaceState(win.history.state, '', `${pathname}${search}`);
  if (result.source === 'link') savePatchToStorage(result.doc);
  return startAutosave();
}
