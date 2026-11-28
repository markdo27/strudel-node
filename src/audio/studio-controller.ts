// SPDX-License-Identifier: AGPL-3.0-or-later

export type OrbitTapHandler = (orbitNum: number, orbitOutput: GainNode) => void;

export interface OrbitLike {
  readonly audioContext: BaseAudioContext;
  readonly output: GainNode;
  readonly summingNode: GainNode;
  connectToOutput(node: AudioNode): void;
  disconnect(): void;
  duck(t: number, onsettime?: number, attacktime?: number, depth?: number): void;
  getDelay(delaytime?: number, feedback?: number, t?: number): AudioNode;
  sendDelay(node: AudioNode, amount: number): GainNode;
  getReverb(
    duration?: number,
    fade?: number,
    lp?: number,
    dim?: number,
    ir?: AudioBuffer,
    irspeed?: number,
    irbegin?: number,
  ): AudioNode;
  sendReverb(node: AudioNode, amount: number): GainNode;
  getDjf(value: number, t?: number): AudioNode;
}

export interface ControllerOutput {
  connectToDestination(input: AudioNode, channels?: number[]): void;
  reset(): void;
  disconnect(): void;
}

export interface StudioControllerOptions {
  onOrbitCreated?: OrbitTapHandler;
  fallbackDestination?: AudioNode;
}

interface AugmentedAudioContext extends BaseAudioContext {
  createFeedbackDelay?: (wet: number, time: number, feedback: number) => AudioNode & {
    delayTime: AudioParam;
    feedback: AudioParam;
    start?: (t?: number) => void;
  };
  createReverb?: (
    duration?: number,
    fade?: number,
    lp?: number,
    dim?: number,
    ir?: AudioBuffer,
    irspeed?: number,
    irbegin?: number,
  ) => ConvolverNode & {
    duration?: number;
    fade?: number;
    lp?: number;
    dim?: number;
    ir?: AudioBuffer;
    irspeed?: number;
    irbegin?: number;
    generate?: (
      duration?: number,
      fade?: number,
      lp?: number,
      dim?: number,
      ir?: AudioBuffer,
      irspeed?: number,
      irbegin?: number,
    ) => void;
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function createStereoGain(ctx: BaseAudioContext, initialGain = 1): GainNode {
  const node = ctx.createGain();
  node.gain.value = initialGain;
  try {
    node.channelCount = 2;
    node.channelCountMode = 'explicit';
  } catch {
    // Some minimal mocks may treat channelCount fields as read-only
  }
  return node;
}

function safeDisconnect(node: AudioNode | undefined | null): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Ignore already-disconnected nodes
  }
}

export class StudioOrbit implements OrbitLike {
  readonly audioContext: BaseAudioContext;
  readonly output: GainNode;
  readonly summingNode: GainNode;

  private delayNode: (AudioNode & {
    delayTime?: AudioParam;
    feedback?: AudioParam;
    start?: (t?: number) => void;
  }) | null = null;
  private reverbNode: (ConvolverNode & {
    duration?: number;
    fade?: number;
    lp?: number;
    dim?: number;
    ir?: AudioBuffer;
    irspeed?: number;
    irbegin?: number;
    generate?: (
      duration?: number,
      fade?: number,
      lp?: number,
      dim?: number,
      ir?: AudioBuffer,
      irspeed?: number,
      irbegin?: number,
    ) => void;
  }) | null = null;
  private djfNode: AudioNode | null = null;
  private djfFilterNode: BiquadFilterNode | null = null;

  constructor(audioContext: BaseAudioContext) {
    this.audioContext = audioContext;
    this.output = createStereoGain(audioContext, 1);
    this.summingNode = createStereoGain(audioContext, 1);
    this.summingNode.connect(this.output);
  }

  connectToOutput(node: AudioNode): void {
    node.connect(this.summingNode);
  }

  disconnect(): void {
    safeDisconnect(this.output);
    safeDisconnect(this.summingNode);
    safeDisconnect(this.delayNode);
    safeDisconnect(this.reverbNode);
    safeDisconnect(this.djfNode);
    safeDisconnect(this.djfFilterNode);
  }

  duck(t: number, onsettime = 0, attacktime = 0.1, depth = 1): void {
    const now = Number.isFinite(this.audioContext.currentTime) ? this.audioContext.currentTime : 0;
    const t0 = Math.max(Number.isFinite(t) ? t : now, now);
    const onset = Math.max(0.001, Number.isFinite(onsettime) ? onsettime : 0);
    const attack = Math.max(0.002, Number.isFinite(attacktime) ? attacktime : 0.1);
    const safeDepth = clamp(depth, 0, 1);
    const duckedVal = clamp(1 - Math.sqrt(safeDepth), 0.01, 1);

    const gainParam = this.output.gain;
    const startVal = clamp(gainParam.value || 1, 0.01, 1);
    gainParam.cancelScheduledValues(t0);
    gainParam.setValueAtTime(startVal, t0);
    gainParam.exponentialRampToValueAtTime(duckedVal, t0 + onset);
    gainParam.exponentialRampToValueAtTime(1, t0 + onset + attack);
  }

  getDelay(delaytime = 0, feedback = 0.5, t?: number): AudioNode {
    const safeTime = clamp(delaytime, 0, 4);
    const safeFeedback = clamp(feedback, 0, 0.98);
    const timeStamp = t ?? (this.audioContext.currentTime || 0);
    const augmented = this.audioContext as AugmentedAudioContext;

    if (!this.delayNode) {
      if (typeof augmented.createFeedbackDelay === 'function') {
        const fbDelay = augmented.createFeedbackDelay(1, safeTime, safeFeedback);
        fbDelay.connect(this.summingNode);
        fbDelay.start?.(timeStamp);
        this.delayNode = fbDelay;
      } else {
        const delay = this.audioContext.createDelay(4);
        const fbGain = this.audioContext.createGain();
        delay.delayTime.value = safeTime;
        fbGain.gain.value = safeFeedback;
        delay.connect(fbGain);
        fbGain.connect(delay);
        delay.connect(this.summingNode);
        this.delayNode = Object.assign(delay, { feedback: fbGain.gain });
      }
    }

    if (this.delayNode.delayTime && this.delayNode.delayTime.value !== safeTime) {
      this.delayNode.delayTime.setValueAtTime(safeTime, timeStamp);
    }
    if (this.delayNode.feedback && this.delayNode.feedback.value !== safeFeedback) {
      this.delayNode.feedback.setValueAtTime(safeFeedback, timeStamp);
    }
    return this.delayNode;
  }

  sendDelay(node: AudioNode, amount: number): GainNode {
    const send = createStereoGain(this.audioContext, clamp(amount, 0, 2));
    node.connect(send);
    if (this.delayNode) {
      send.connect(this.delayNode);
    } else {
      send.connect(this.summingNode);
    }
    return send;
  }

  getReverb(
    duration = 2,
    fade = 0.1,
    lp = 15000,
    dim = 1000,
    ir?: AudioBuffer,
    irspeed?: number,
    irbegin?: number,
  ): AudioNode {
    const augmented = this.audioContext as AugmentedAudioContext;
    if (!this.reverbNode) {
      if (typeof augmented.createReverb === 'function') {
        this.reverbNode = augmented.createReverb(duration, fade, lp, dim, ir, irspeed, irbegin);
      } else {
        const convolver = this.audioContext.createConvolver();
        if (ir) {
          convolver.buffer = ir;
        } else {
          const sampleRate = this.audioContext.sampleRate || 48000;
          const length = Math.max(128, Math.floor(sampleRate * clamp(duration, 0.1, 4)));
          const buffer = this.audioContext.createBuffer(2, length, sampleRate);
          for (let ch = 0; ch < 2; ch++) {
            const data = buffer.getChannelData(ch);
            for (let i = 0; i < length; i++) {
              const decay = Math.exp((-4 * i) / length);
              data[i] = Math.sin(i * 0.137 + ch * 1.1) * decay * 0.25;
            }
          }
          convolver.buffer = buffer;
        }
        this.reverbNode = convolver;
      }
      this.reverbNode.connect(this.summingNode);
    } else if (typeof this.reverbNode.generate === 'function') {
      const changed =
        (duration !== undefined && duration !== this.reverbNode.duration) ||
        (fade !== undefined && fade !== this.reverbNode.fade) ||
        (lp !== undefined && lp !== this.reverbNode.lp) ||
        (dim !== undefined && dim !== this.reverbNode.dim) ||
        (irspeed !== undefined && irspeed !== this.reverbNode.irspeed) ||
        (irbegin !== undefined && irbegin !== this.reverbNode.irbegin) ||
        this.reverbNode.ir !== ir;
      if (changed) {
        this.reverbNode.generate(duration, fade, lp, dim, ir, irspeed, irbegin);
      }
    }

    return this.reverbNode;
  }

  sendReverb(node: AudioNode, amount: number): GainNode {
    const send = createStereoGain(this.audioContext, clamp(amount, 0, 2));
    node.connect(send);
    if (this.reverbNode) {
      send.connect(this.reverbNode);
    } else {
      send.connect(this.summingNode);
    }
    return send;
  }

  getDjf(value: number, t = 0): AudioNode {
    const safeVal = clamp(value, 0, 1);
    const timeStamp = Number.isFinite(t) ? t : 0;

    if (!this.djfNode) {
      if (typeof AudioWorkletNode !== 'undefined') {
        try {
          const worklet = new AudioWorkletNode(this.audioContext, 'djf-processor');
          const param = worklet.parameters.get('value');
          param?.setValueAtTime(safeVal, timeStamp);
          safeDisconnect(this.summingNode);
          this.summingNode.connect(worklet);
          worklet.connect(this.output);
          this.djfNode = worklet;
          return worklet;
        } catch {
          // Fall back to standard BiquadFilterNode when worklet is unavailable (e.g. Offline/test)
        }
      }

      const filter = this.audioContext.createBiquadFilter();
      filter.type = 'allpass';
      safeDisconnect(this.summingNode);
      this.summingNode.connect(filter);
      filter.connect(this.output);
      this.djfFilterNode = filter;
      this.djfNode = filter;
    }

    if (this.djfFilterNode) {
      if (safeVal < 0.48) {
        this.djfFilterNode.type = 'lowpass';
        const norm = safeVal / 0.48;
        this.djfFilterNode.frequency.setTargetAtTime(120 * Math.pow(18000 / 120, norm), timeStamp, 0.02);
      } else if (safeVal > 0.52) {
        this.djfFilterNode.type = 'highpass';
        const norm = (safeVal - 0.52) / 0.48;
        this.djfFilterNode.frequency.setTargetAtTime(30 * Math.pow(8000 / 30, norm), timeStamp, 0.02);
      } else {
        this.djfFilterNode.type = 'allpass';
      }
    } else if (typeof AudioWorkletNode !== 'undefined' && this.djfNode instanceof AudioWorkletNode) {
      this.djfNode.parameters.get('value')?.setValueAtTime(safeVal, timeStamp);
    }

    return this.djfNode;
  }
}

export class StudioAudioController {
  readonly audioContext: BaseAudioContext;
  nodes: Record<number, OrbitLike> = {};
  buses: Record<number, GainNode> = {};
  readonly output: ControllerOutput;

  private onOrbitCreated?: OrbitTapHandler;
  private fallbackDestination: AudioNode;
  private outputGain: GainNode | null = null;

  constructor(
    audioContext: BaseAudioContext,
    onOrbitCreatedOrOptions?: OrbitTapHandler | StudioControllerOptions,
    fallbackDestination?: AudioNode,
  ) {
    this.audioContext = audioContext;

    if (typeof onOrbitCreatedOrOptions === 'function') {
      this.onOrbitCreated = onOrbitCreatedOrOptions;
      this.fallbackDestination = fallbackDestination ?? audioContext.destination;
    } else if (onOrbitCreatedOrOptions && typeof onOrbitCreatedOrOptions === 'object') {
      this.onOrbitCreated = onOrbitCreatedOrOptions.onOrbitCreated;
      this.fallbackDestination =
        onOrbitCreatedOrOptions.fallbackDestination ?? fallbackDestination ?? audioContext.destination;
    } else {
      this.onOrbitCreated = undefined;
      this.fallbackDestination = fallbackDestination ?? audioContext.destination;
    }

    this.initOutputGain();

    this.output = {
      connectToDestination: (input: AudioNode, _channels?: number[]) => {
        if (!this.outputGain) {
          this.initOutputGain();
        }
        if (this.outputGain) {
          input.connect(this.outputGain);
        } else {
          input.connect(this.fallbackDestination);
        }
      },
      reset: () => {
        safeDisconnect(this.outputGain);
        this.outputGain = null;
        this.initOutputGain();
      },
      disconnect: () => {
        safeDisconnect(this.outputGain);
        this.outputGain = null;
      },
    };
  }

  private initOutputGain(): void {
    const gain = createStereoGain(this.audioContext, 1);
    gain.connect(this.fallbackDestination);
    this.outputGain = gain;
  }

  getOrbit(orbitNum: number, _channels?: number[]): OrbitLike {
    const key = Number.isFinite(orbitNum) ? orbitNum : 0;
    if (this.nodes[key] == null) {
      const orbit = new StudioOrbit(this.audioContext);
      this.nodes[key] = orbit;
      if (this.onOrbitCreated) {
        this.onOrbitCreated(key, orbit.output);
      } else {
        orbit.output.connect(this.fallbackDestination);
      }
    }
    return this.nodes[key];
  }

  getBus(busNum: number): GainNode {
    const key = Number.isFinite(busNum) ? busNum : 0;
    if (this.buses[key] == null) {
      this.buses[key] = createStereoGain(this.audioContext, 1);
    }
    return this.buses[key];
  }

  duck(
    targetOrbits: number | readonly number[],
    t: number,
    onsettime = 0,
    attacktime = 0.1,
    depth = 1,
  ): void {
    if (targetOrbits == null) return;
    const targets = Array.isArray(targetOrbits) ? targetOrbits : [targetOrbits];
    for (const target of targets) {
      const orbit = this.nodes[target];
      if (!orbit) continue;
      orbit.duck(t, onsettime, attacktime, depth);
    }
  }

  reset(): void {
    for (const orbit of Object.values(this.nodes)) {
      orbit.disconnect();
    }
    for (const bus of Object.values(this.buses)) {
      safeDisconnect(bus);
    }
    this.nodes = {};
    this.buses = {};
    this.output.reset();
  }
}
