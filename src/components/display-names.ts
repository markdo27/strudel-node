/**
 * Display forms of stored labels. Data keeps its own strings (saved sets, share links and the
 * Ableton export read them); only what the eye sees is reformatted here.
 */

const SMALL_WORDS = new Set(['and', 'or', 'of', 'the', 'to', 'in']);

/** "BUILD 2" -> "Build 2", "MAIN" -> "Main". Mixed-case labels a user typed are left alone. */
export function partDisplayName(label: string): string {
  const trimmed = label.trim();
  if (trimmed === '' || trimmed !== trimmed.toUpperCase()) return trimmed;
  return trimmed
    .toLowerCase()
    .split(/(\s+)/)
    .map((word, i) => (i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join('');
}
