/**
 * A tiny tokenizer for the CODE panel's colours. It only tells strings, numbers, method names
 * and comments apart; everything else is plain text. Joining the tokens gives the code back.
 */

export type TokenKind = 'comment' | 'string' | 'number' | 'method' | 'plain';

export interface CodeToken {
  kind: TokenKind;
  text: string;
}

const IDENT_START = /[A-Za-z_$]/u;
const IDENT_PART = /[A-Za-z0-9_$]/u;
const DIGIT = /[0-9]/u;
const QUOTES = new Set(["'", '"', '`']);

function readWhile(code: string, from: number, test: (ch: string) => boolean): number {
  let end = from;
  while (end < code.length && test(code[end] ?? '')) end += 1;
  return end;
}

/** End of a quoted string starting at `from`; an unclosed string runs to the line end. */
function stringEnd(code: string, from: number): number {
  const quote = code[from];
  let end = from + 1;
  while (end < code.length) {
    const ch = code[end];
    if (ch === '\\') {
      end += 2;
      continue;
    }
    if (ch === quote) return end + 1;
    if (ch === '\n' && quote !== '`') return end;
    end += 1;
  }
  return code.length;
}

function commentEnd(code: string, from: number): number {
  if (code[from + 1] === '/') {
    const newline = code.indexOf('\n', from);
    return newline < 0 ? code.length : newline;
  }
  const close = code.indexOf('*/', from + 2);
  return close < 0 ? code.length : close + 2;
}

function numberEnd(code: string, from: number): number {
  const whole = readWhile(code, from, (ch) => DIGIT.test(ch));
  if (code[whole] === '.' && DIGIT.test(code[whole + 1] ?? '')) {
    return readWhile(code, whole + 1, (ch) => DIGIT.test(ch));
  }
  return whole;
}

/** The previous character that is not blank space. */
function previousSolid(code: string, before: number): string {
  for (let i = before - 1; i >= 0; i -= 1) {
    const ch = code[i] ?? '';
    if (!/\s/u.test(ch)) return ch;
  }
  return '';
}

function nextSolid(code: string, from: number): string {
  const at = readWhile(code, from, (ch) => /\s/u.test(ch));
  return code[at] ?? '';
}

interface Scan {
  kind: TokenKind;
  end: number;
}

function scanAt(code: string, at: number): Scan {
  const ch = code[at] ?? '';
  const next = code[at + 1] ?? '';
  if (ch === '/' && (next === '/' || next === '*')) return { kind: 'comment', end: commentEnd(code, at) };
  if (QUOTES.has(ch)) return { kind: 'string', end: stringEnd(code, at) };
  if (DIGIT.test(ch) && !IDENT_PART.test(code[at - 1] ?? '')) return { kind: 'number', end: numberEnd(code, at) };
  if (ch === '.' && DIGIT.test(next) && !IDENT_PART.test(code[at - 1] ?? '')) {
    return { kind: 'number', end: numberEnd(code, at + 1) };
  }
  if (IDENT_START.test(ch)) {
    const end = readWhile(code, at, (c) => IDENT_PART.test(c));
    const called = previousSolid(code, at) === '.' || nextSolid(code, end) === '(';
    return { kind: called ? 'method' : 'plain', end };
  }
  return { kind: 'plain', end: at + 1 };
}

/** Split code into coloured runs. Plain neighbours merge, so the list stays short. */
export function tokenize(code: string): CodeToken[] {
  const tokens: CodeToken[] = [];
  let at = 0;
  while (at < code.length) {
    const { kind, end } = scanAt(code, at);
    const text = code.slice(at, Math.max(end, at + 1));
    const last = tokens[tokens.length - 1];
    if (kind === 'plain' && last?.kind === 'plain') {
      tokens[tokens.length - 1] = { kind, text: last.text + text };
    } else {
      tokens.push({ kind, text });
    }
    at = Math.max(end, at + 1);
  }
  return tokens;
}
