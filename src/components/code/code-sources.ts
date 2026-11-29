import { compileFullSongPatternCode, compileStageForLive } from '../../compiler/strudel-compiler';
import { stageSpans } from '../../model/arrangement';
import type { PatchDocument } from '../../model/schema';
import { TECHNO_SAMPLE_BASE_URL, TECHNO_SAMPLE_MAP } from '../../presets/sample-manifest';

/** What the CODE panel shows: the part that plays now, one fixed part, or the whole song. */
export type CodeTarget = { kind: 'follow' } | { kind: 'part'; stageId: string } | { kind: 'song' };

export interface PartTab {
  id: string;
  label: string;
}

export const STRUDEL_REPL_URL = 'https://strudel.cc/';

export function partTabs(doc: PatchDocument): PartTab[] {
  return stageSpans(doc).spans.map((span) => ({ id: span.id, label: span.label }));
}

/** The part a target points at, or null for the full song. */
export function targetStageId(target: CodeTarget, focusStageId: string): string | null {
  if (target.kind === 'song') return null;
  return target.kind === 'part' ? target.stageId : focusStageId;
}

/**
 * A part's code as the nodes make it, from the start of the part, written to be read: a comment
 * per sound and one method per line. It plays the same notes as the engine's own code.
 */
export function partCode(doc: PatchDocument, stageId: string): string {
  return compileStageForLive(doc, stageId, 0, { display: true }).code;
}

/** The whole song, readable, with a numbered header and bar range for each part. */
export function songCode(doc: PatchDocument): string {
  return compileFullSongPatternCode(doc, { display: true });
}

/** The bytes of the text as base64, the same way Strudel's own `code2hash` does it. */
function unicodeToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

/** Strudel's share format: `https://strudel.cc/#` + encodeURIComponent(base64(utf8 code)). */
export function strudelHash(code: string): string {
  return encodeURIComponent(unicodeToBase64(code));
}

/** The samples line the REPL needs so the drum names in the code find their sounds. */
export function samplesLine(origin: string): string {
  const base = new URL(TECHNO_SAMPLE_BASE_URL, origin).href;
  return `samples(${JSON.stringify(TECHNO_SAMPLE_MAP)}, ${JSON.stringify(base)});`;
}

/**
 * A complete REPL program: samples, tempo, then the pattern. The full song already sets the
 * tempo itself, so `setcps` is only added for one part.
 */
export function strudelProgram(code: string, bpm: number, origin: string, isSong: boolean): string {
  const lines = [samplesLine(origin)];
  if (!isSong) lines.push(`setcps(${bpm}/60/4);`);
  return [...lines, '', code].join('\n');
}

export function strudelUrl(program: string): string {
  return `${STRUDEL_REPL_URL}#${strudelHash(program)}`;
}
