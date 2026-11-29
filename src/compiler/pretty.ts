// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Layout for the readable CODE panel. It only moves whitespace between tokens: a long method
 * chain gets one `.method(...)` per line, and a multi-line `stack(...)` gets each voice on its
 * own lines. Strings (the mini-notation), numbers and names are never touched, so the code
 * plays exactly as the compact version does.
 */

/** A chain that fits on one line this wide stays on one line. */
export const MAX_LINE = 72;

const STEP = '  ';
const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);
const QUOTES = new Set(["'", '"', '`']);

interface Scan {
  /** Offsets of `.` that start a top-level method call (right after a `)`). */
  chainDots: number[];
  /** Offsets of commas at depth 1, inside the outermost call. */
  argCommas: number[];
}

/** The end of the string that starts at `start` (the offset of its closing quote). */
function stringEnd(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length && text[i] !== quote) {
    i += text[i] === '\\' ? 2 : 1;
  }
  return i;
}

/** The last offset of a `//` comment, or of a block comment. */
function commentEnd(text: string, start: number): number {
  if (text[start + 1] === '/') {
    const newline = text.indexOf('\n', start);
    return newline === -1 ? text.length - 1 : newline - 1;
  }
  const close = text.indexOf('*/', start + 2);
  return close === -1 ? text.length - 1 : close + 1;
}

function lastCodeChar(text: string, before: number): string {
  for (let i = before - 1; i >= 0; i -= 1) {
    if (!/\s/u.test(text[i])) return text[i];
  }
  return '';
}

/** One pass over the code, outside strings and comments, tracking bracket depth. */
function scan(text: string): Scan {
  const chainDots: number[] = [];
  const argCommas: number[] = [];
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (QUOTES.has(ch)) {
      i = stringEnd(text, i);
    } else if (ch === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
      i = commentEnd(text, i);
    } else if (OPENERS.has(ch)) {
      depth += 1;
    } else if (CLOSERS.has(ch)) {
      depth -= 1;
    } else if (ch === '.' && depth === 0 && lastCodeChar(text, i) === ')' && /[A-Za-z_$]/u.test(text[i + 1] ?? '')) {
      chainDots.push(i);
    } else if (ch === ',' && depth === 1) {
      argCommas.push(i);
    }
  }
  return { chainDots, argCommas };
}

function splitAt(text: string, offsets: readonly number[], skip: number): string[] {
  const pieces: string[] = [];
  let from = 0;
  for (const at of offsets) {
    pieces.push(text.slice(from, at));
    from = at + skip;
  }
  pieces.push(text.slice(from));
  return pieces;
}

/** `stack(a, b)` spread over lines, each voice formatted on its own. */
function formatStackHead(head: string, indent: string): string | null {
  if (!head.startsWith('stack(') || !head.endsWith(')')) return null;
  const { chainDots, argCommas } = scan(head);
  if (chainDots.length > 0) return null;
  const inner = head.slice('stack('.length, -1);
  const args = splitAt(inner, argCommas.map((at) => at - 'stack('.length), 1)
    .map((arg) => arg.trim())
    .filter((arg) => arg.length > 0);
  if (args.length === 0) return null;
  const inside = indent + STEP;
  const lines = args.map((arg) => `${inside}${formatChain(arg, inside)}`);
  return `stack(\n${lines.join(',\n')}\n${indent})`;
}

/**
 * One expression laid out for reading. `indent` is the indent of the line it starts on, so
 * continuation lines line up under it.
 */
export function formatChain(expr: string, indent = ''): string {
  const code = expr.trim();
  const fitsOnOneLine = !code.includes('\n') && indent.length + code.length <= MAX_LINE;
  if (fitsOnOneLine) return code;
  const { chainDots } = scan(code);
  const [head, ...calls] = splitAt(code, chainDots, 0).map((piece) => piece.trim());
  const shapedHead = head.includes('\n') ? (formatStackHead(head, indent) ?? head) : head;
  if (calls.length === 0) return shapedHead;
  const inside = indent + STEP;
  return `${shapedHead}${calls.map((call) => `\n${inside}${call}`).join('')}`;
}
