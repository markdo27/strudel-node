declare module '@strudel/core' {
  export interface StrudelHapValue {
    s?: string;
    n?: number;
    note?: string | number;
    gain?: number;
    orbit?: number;
    lpenv?: number;
    cutoff?: number;
    resonance?: number;
    hcutoff?: number;
    pan?: number;
    distort?: number;
    _nodeId?: string;
    [key: string]: unknown;
  }

  export interface StrudelTimeSpan {
    begin: { valueOf(): number };
    end: { valueOf(): number };
  }

  export interface StrudelHap {
    whole?: StrudelTimeSpan;
    part: StrudelTimeSpan;
    value: StrudelHapValue;
    context: Record<string, unknown>;
    duration: number | { valueOf(): number };
    hasOnset(): boolean;
    ensureObjectValue?(): void;
  }

  export interface StrudelPattern {
    queryArc(begin: number, end: number, controls?: Record<string, unknown>): StrudelHap[];
    query(state: unknown): StrudelHap[];
    firstCycle(withContext?: boolean): StrudelHap[];
    [key: string]: unknown;
  }

  export interface StrudelQueryState {
    span: StrudelTimeSpan;
    controls: Record<string, unknown>;
  }

  export class Pattern implements StrudelPattern {
    constructor(query: (state: StrudelQueryState) => StrudelHap[], steps?: unknown);
    queryArc(begin: number, end: number, controls?: Record<string, unknown>): StrudelHap[];
    query(state: unknown): StrudelHap[];
    firstCycle(withContext?: boolean): StrudelHap[];
    [key: string]: unknown;
  }

  export interface CyclistOptions {
    interval?: number;
    onTrigger?: (
      hap: StrudelHap,
      deadline: number,
      duration: number,
      cps: number,
      targetTime: number,
    ) => void;
    onToggle?: (started: boolean) => void;
    onError?: (err: unknown) => void;
    getTime: () => number;
    latency?: number;
    setInterval?: typeof setInterval;
    clearInterval?: typeof clearInterval;
    beforeStart?: () => Promise<void> | void;
  }

  export class Cyclist {
    started: boolean;
    cps: number;
    latency: number;
    pattern: StrudelPattern | undefined;
    constructor(options: CyclistOptions);
    now(): number;
    start(): Promise<void>;
    pause(): void;
    stop(): void;
    setPattern(pat: StrudelPattern, autostart?: boolean): Promise<void>;
    setCps(cps?: number): void;
  }
  export const silence: StrudelPattern;
  export const strudelScope: Record<string, unknown>;
  export function isPattern(value: unknown): value is StrudelPattern;
  export function evalScope(...modules: unknown[]): Promise<unknown[]>;
  export function evaluate(
    code: string,
    transpilerFn?: (
      input: string,
      options?: Record<string, unknown>,
    ) => { output: string; miniLocations?: number[][]; widgets?: unknown[] },
    transpilerOptions?: Record<string, unknown>,
  ): Promise<{ mode: string; pattern: unknown; meta: unknown }>;
  export function stack(...pats: unknown[]): StrudelPattern;
  export function arrange(...sections: [number, unknown][]): StrudelPattern;
  export function repl(config: Record<string, unknown>): Record<string, unknown>;
}

declare module '@strudel/mini' {
  export function mini(...strings: string[]): unknown;
  export function m(str: string, offset?: number): unknown;
  export function miniAllStrings(): void;
}

declare module '@strudel/tonal' {
  export function transpose(intervalOrSemitones: string | number, pat?: unknown): unknown;
  export const packageName: string;
}

declare module '@strudel/transpiler' {
  export function transpiler(
    input: string,
    options?: Record<string, unknown>,
  ): { output: string; miniLocations?: number[][]; widgets?: unknown[] };
  export function registerWidgetType(type: string): void;
  export function registerLanguage(type: string, config: Record<string, unknown>): void;
}

declare module '@strudel/webaudio' {
  export function getAudioContext(): AudioContext;
  export function setAudioContext(context: BaseAudioContext | null): BaseAudioContext | null;
  export function getSuperdoughAudioController(): unknown;
  export function setSuperdoughAudioController<T>(newController: T): T;
  export function resetGlobalEffects(): void;
  export function initAudio(options?: {
    maxPolyphony?: number;
    multiChannelOrbits?: boolean;
  }): Promise<void>;
  export function superdough(
    value: Record<string, unknown>,
    t: number,
    hapDuration: number,
    cps?: number,
    begin?: number,
  ): Promise<void> | void;
  export function samples(
    sampleMap: Record<string, readonly string[]> | string,
    baseUrl?: string,
    options?: { prebake?: boolean; tag?: string },
  ): Promise<void>;
  export function webaudioOutput(
    hap: unknown,
    deadline: number,
    hapDuration: number,
    cps: number,
    t: number,
  ): Promise<void> | void;
  export function doughsamples(
    sampleMap: Record<string, readonly string[]> | string,
    baseUrl?: string,
  ): Promise<void>;
  export function registerSynthSounds(): Promise<void>;
}
