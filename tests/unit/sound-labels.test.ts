import { describe, expect, it } from 'vitest';
import { ALL_SOUND_LABELS, SOUND_BAR_LABELS, SOUND_CARD_LABELS, SOUND_MASTER_LABELS } from '../../src/components/sound-labels';

/** Every string the SOUND labels can produce, with sample arguments for the functions. */
function allStrings(): string[] {
  return Object.values(ALL_SOUND_LABELS).flatMap((group) =>
    Object.values(group).flatMap((value) => {
      if (typeof value === 'function') return [(value as (arg: never) => string)('Main' as never), (value as (arg: never) => string)(true as never)];
      return [value];
    }),
  );
}

describe('SOUND labels', () => {
  it('pins the header words: Part and Fit, no ARRANGE', () => {
    expect(SOUND_BAR_LABELS.part).toBe('Part');
    expect(SOUND_BAR_LABELS.fit).toBe('Fit');
    expect(allStrings().join(' ')).not.toMatch(/arrange/i);
  });

  it('captions cards outside the current part', () => {
    expect(SOUND_CARD_LABELS.notInPart('Main')).toBe('Not in Main');
    expect(SOUND_CARD_LABELS.muted).toBe('Muted');
  });

  it('uses sentence case outside the short micro tags', () => {
    const micro = new Set<string>([SOUND_MASTER_LABELS.idle, SOUND_MASTER_LABELS.live, SOUND_MASTER_LABELS.hot]);
    for (const text of allStrings().filter((value) => !micro.has(value))) {
      expect(text, text).toMatch(/^[A-Z][^A-Z]/);
      expect(text, text).not.toMatch(/\b[A-Z]{3,}\b/);
    }
  });

  it('never uses the em dash', () => {
    for (const text of allStrings()) expect(text).not.toContain('—');
  });
});
