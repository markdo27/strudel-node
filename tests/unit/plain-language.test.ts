import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COMPACT_KNOBS,
  DEEP_CONTROLS,
  FX_CONTROLS,
  ROLE_BADGES,
  type ControlDef,
} from '../../src/components/nodes/knob-defs';
import { ALL_UI_LABELS } from '../../src/components/ui-labels';
import { SOUND_PRESETS } from '../../src/presets/sound-presets';
import { STARTER_RIGS } from '../../src/presets/starter-rigs';
import { TRANSITION_KITS } from '../../src/presets/transition-kits';

/** Code and DSP words players should never have to read. Whole words, any case. */
const DENIED_WORDS = [
  'bypass',
  'resonance',
  'hz',
  'lpf',
  'hpf',
  'lpq',
  'pdecay',
  'struct',
  'cps',
  'orbit',
  'lpenv',
  'gain',
  'cutoff',
  'q',
  'db',
];
const DENIED = DENIED_WORDS.map((word) => ({ word, pattern: new RegExp(`\\b${word}\\b`, 'i') }));

function findJargon(texts: readonly string[]): string[] {
  return texts.flatMap((text) => DENIED.filter((d) => d.pattern.test(text)).map((d) => `"${d.word}" in "${text}"`));
}

type LabelFn = (...args: unknown[]) => string;

/** Every string in a label group; label functions are called with sample words and numbers. */
function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') {
    const fn = value as LabelFn;
    return [fn('Kick', 1, 16), fn(false, 1, 16)].filter((text) => typeof text === 'string');
  }
  if (Array.isArray(value)) return value.flatMap(collectStrings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(collectStrings);
  return [];
}

function controlLabels(def: ControlDef): string[] {
  if (def.kind === 'choice') return [def.label, ...def.options.map((option) => option.label)];
  return [def.label];
}

function knobDefLabels(): string[] {
  const compact = Object.values(COMPACT_KNOBS).flat().flatMap(controlLabels);
  const deep = Object.values(DEEP_CONTROLS).flat().flatMap(controlLabels);
  const fx = Object.values(FX_CONTROLS).flatMap((card) => [
    card.badge,
    ...(card.choice ? controlLabels(card.choice) : []),
    ...card.knobs.flatMap(controlLabels),
  ]);
  return [...compact, ...deep, ...fx, ...Object.values(ROLE_BADGES)];
}

function presetAndRigNames(): string[] {
  const rigs = STARTER_RIGS.flatMap((rig) => [rig.name, ...rig.build().nodes.map((node) => node.label)]);
  return [...SOUND_PRESETS.map((preset) => preset.name), ...TRANSITION_KITS.map((kit) => kit.name), ...rigs];
}

// Vitest runs from the project root (the jsdom environment has no file: URL for this module).
const COMPONENTS_DIR = join(process.cwd(), 'src', 'components');

function componentFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return componentFiles(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

/** Words typed straight into markup instead of coming from a label constant. */
const INLINE_TEXT_PATTERNS = [
  // title="Mute", aria-label="Tempo"
  /\b(?:title|aria-label|placeholder|alt)="([^"]*[A-Za-z][^"]*)"/g,
  // <span>BPM</span>, <span>Powered by{' '}
  /(?<![=\-])>([ \t]*[A-Za-z+][^<>{}\n]*)[<{]/g,
  // a line of words between tags: "FIT VIEW", "+" (a single camelCase word is a JSX prop)
  /^\s*((?:[A-Z+]|[a-z]+\s)[^<>{}=;,()'"`|?:.\n]*)$/gm,
];

function inlineMarkupText(): string[] {
  return componentFiles(COMPONENTS_DIR).flatMap((path) => {
    const source = stripComments(readFileSync(path, 'utf8'));
    const file = path.slice(COMPONENTS_DIR.length + 1);
    return INLINE_TEXT_PATTERNS.flatMap((pattern) =>
      [...source.matchAll(pattern)].map((match) => `${file}: ${match[1].trim()}`),
    );
  });
}

describe('plain-language labels', () => {
  it('the jargon check catches whole words in any case and nothing else', () => {
    expect(findJargon(['Bypass', 'Low Cut 120 Hz', 'Q', 'GAIN', 'Sub', 'Dub Minor', 'Queue', 'Hzx'])).toEqual([
      '"bypass" in "Bypass"',
      '"hz" in "Low Cut 120 Hz"',
      '"q" in "Q"',
      '"gain" in "GAIN"',
    ]);
  });

  it('knob, choice, badge and FX labels use no code or DSP words', () => {
    const labels = knobDefLabels();
    expect(labels.length).toBeGreaterThan(80);
    expect(findJargon(labels)).toEqual([]);
  });

  it('button texts, titles, stage and master labels use no code or DSP words', () => {
    const labels = collectStrings(ALL_UI_LABELS);
    expect(labels).toContain('SMOOTH + SAFE');
    expect(labels).toContain('Off');
    expect(findJargon(labels)).toEqual([]);
  });

  it('preset, kit, starter set and card names use no code or DSP words', () => {
    expect(findJargon(presetAndRigNames())).toEqual([]);
  });

  it('components take every visible word from a label constant', () => {
    expect(inlineMarkupText()).toEqual([]);
  });
});
