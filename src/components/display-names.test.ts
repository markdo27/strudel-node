import { describe, expect, it } from 'vitest';
import { partDisplayName } from './display-names';

describe('partDisplayName', () => {
  it('turns stored upper-case part labels into title case', () => {
    expect(partDisplayName('INTRO')).toBe('Intro');
    expect(partDisplayName('BUILD 2')).toBe('Build 2');
    expect(partDisplayName('MAIN 2')).toBe('Main 2');
  });

  it('keeps a label the user typed in mixed case', () => {
    expect(partDisplayName('Drop B')).toBe('Drop B');
  });

  it('handles empty input', () => {
    expect(partDisplayName('  ')).toBe('');
  });
});
