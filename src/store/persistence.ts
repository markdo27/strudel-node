import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { validatePatchDocument, type PatchDocument } from '../model/schema';

export const STORAGE_KEY = 'strudel-node-studio:patch:v1';
/** Where an unreadable saved set is copied before a starter set replaces it. */
export const BACKUP_STORAGE_KEY = 'strudel-node-studio:patch:v1:unreadable-backup';
export const MAX_HASH_BYTES = 12 * 1024;
export const MAX_PATCH_JSON_BYTES = 4 * 1024 * 1024;

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  if (!/^[A-Za-z0-9\-_]+$/.test(input)) {
    throw new Error('Malformed base64url payload');
  }
  const padLen = (4 - (input.length % 4)) % 4;
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Writes the set to storage. Never throws: returns false when the write failed
 * (storage full, blocked or missing) so the caller can tell the player once.
 */
export function savePatchToStorage(doc: PatchDocument, storage?: Storage): boolean {
  try {
    const target = resolveStorage(storage);
    if (!target) return false;
    target.setItem(STORAGE_KEY, JSON.stringify(doc));
    return true;
  } catch {
    return false;
  }
}

/**
 * When a saved set exists but cannot be read, copies the raw text to a backup key so the
 * starter set that opens instead does not wipe it for good. Returns true when a copy was made.
 */
export function backupUnreadableSave(storage?: Storage): boolean {
  try {
    const target = resolveStorage(storage);
    if (!target) return false;
    const raw = target.getItem(STORAGE_KEY);
    if (!raw || parsePatchJson(raw).ok) return false;
    target.setItem(BACKUP_STORAGE_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

export function loadPatchFromStorage(storage?: Storage): PatchDocument | null {
  try {
    const target = resolveStorage(storage);
    if (!target) return null;
    const raw = target.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = parsePatchJson(raw);
    return parsed.ok ? parsed.doc : null;
  } catch {
    return null;
  }
}

export function serializePatchJson(doc: PatchDocument): string {
  return JSON.stringify(doc, null, 2);
}

export function parsePatchJson(
  raw: string,
): { ok: true; doc: PatchDocument } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Patch JSON input must be a string' };
  }
  if (raw.length > MAX_PATCH_JSON_BYTES) return { ok: false, error: 'Patch file is too large' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid JSON syntax';
    return { ok: false, error: `Invalid JSON: ${message}` };
  }
  return validatePatchDocument(parsed);
}

export function encodePatchToHash(
  doc: PatchDocument,
): { ok: true; hash: string } | { ok: false; reason: string } {
  try {
    const jsonBytes = strToU8(JSON.stringify(doc));
    const compressed = gzipSync(jsonBytes, { level: 9 });
    const encoded = bytesToBase64Url(compressed);
    const hash = `#patch=${encoded}`;
    if (hash.length > MAX_HASH_BYTES) {
      return {
        ok: false,
        reason: `Patch link is too large (${hash.length} bytes exceeds ${MAX_HASH_BYTES} byte limit)`,
      };
    }
    return { ok: true, hash };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Compression failed';
    return { ok: false, reason: `Could not encode patch link: ${message}` };
  }
}

export function decodePatchFromHash(
  hash: string,
): { ok: true; doc: PatchDocument } | { ok: false; error: string } {
  try {
    if (typeof hash !== 'string' || hash.trim().length === 0) {
      return { ok: false, error: 'Empty URL hash' };
    }
    const stripped = hash.startsWith('#') ? hash.slice(1) : hash;
    const segments = stripped.split('&');
    const patchSegment = segments.find((seg) => seg.startsWith('patch='));
    if (!patchSegment) {
      return { ok: false, error: 'URL hash does not contain a patch payload' };
    }
    const payload = patchSegment.slice('patch='.length);
    if (!payload) {
      return { ok: false, error: 'Patch payload in URL hash is empty' };
    }
    if (payload.length > MAX_HASH_BYTES) return { ok: false, error: 'Patch link is too large' };
    const bytes = base64UrlToBytes(payload);
    // Bound the inflate destination even when a forged gzip trailer lies about its size.
    const decompressed = gunzipSync(bytes, { out: new Uint8Array(MAX_PATCH_JSON_BYTES + 1) });
    if (decompressed.length > MAX_PATCH_JSON_BYTES) return { ok: false, error: 'Expanded patch is too large' };
    const json = strFromU8(decompressed);
    return parsePatchJson(json);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Corrupt share link';
    return { ok: false, error: `Could not decode patch link: ${message}` };
  }
}
