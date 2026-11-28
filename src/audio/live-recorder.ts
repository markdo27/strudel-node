// SPDX-License-Identifier: AGPL-3.0-or-later

export interface LiveWavRecorder {
  start(ctx: AudioContext, sourceNode: AudioNode): void;
  stop(): Blob | null;
  isRecording(): boolean;
}

const SCRIPT_BUFFER_SIZE = 4096;
const NUM_CHANNELS = 2;
const BITS_PER_SAMPLE = 16;
const BYTES_PER_SAMPLE = BITS_PER_SAMPLE / 8;
const BLOCK_ALIGN = NUM_CHANNELS * BYTES_PER_SAMPLE;

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function clampSample(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  return Math.max(-1, Math.min(1, sample));
}

function floatToInt16(sample: number): number {
  const clamped = clampSample(sample);
  const scaled = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  return Math.max(-32768, Math.min(32767, Math.round(scaled)));
}

export function encodeStereoWav(
  leftChunks: readonly Float32Array[],
  rightChunks: readonly Float32Array[],
  sampleRate: number,
): ArrayBuffer {
  const safeSampleRate =
    Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 48000;
  const chunkCount = Math.min(leftChunks.length, rightChunks.length);

  let totalFrames = 0;
  for (let i = 0; i < chunkCount; i++) {
    totalFrames += Math.min(leftChunks[i].length, rightChunks[i].length);
  }

  const dataByteLength = totalFrames * BLOCK_ALIGN;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, NUM_CHANNELS, true);
  view.setUint32(24, safeSampleRate, true);
  view.setUint32(28, safeSampleRate * BLOCK_ALIGN, true);
  view.setUint16(32, BLOCK_ALIGN, true);
  view.setUint16(34, BITS_PER_SAMPLE, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let byteOffset = 44;
  for (let c = 0; c < chunkCount; c++) {
    const left = leftChunks[c];
    const right = rightChunks[c];
    const frames = Math.min(left.length, right.length);
    for (let i = 0; i < frames; i++) {
      view.setInt16(byteOffset, floatToInt16(left[i]), true);
      view.setInt16(byteOffset + 2, floatToInt16(right[i]), true);
      byteOffset += 4;
    }
  }

  return buffer;
}

function safeDisconnectNode(node: AudioNode | null | undefined, target?: AudioNode): void {
  if (!node) return;
  try {
    if (target) {
      node.disconnect(target);
    } else {
      node.disconnect();
    }
  } catch {
    // Ignore already-disconnected nodes
  }
}

export function createLiveWavRecorder(): LiveWavRecorder {
  let recording = false;
  let leftChunks: Float32Array[] = [];
  let rightChunks: Float32Array[] = [];
  let sampleRate = 48000;
  let processorNode: ScriptProcessorNode | null = null;
  let silentSink: GainNode | null = null;
  let connectedSource: AudioNode | null = null;

  const cleanupGraph = (): void => {
    if (processorNode) {
      processorNode.onaudioprocess = null;
    }
    if (connectedSource && processorNode) {
      safeDisconnectNode(connectedSource, processorNode);
    }
    safeDisconnectNode(processorNode);
    safeDisconnectNode(silentSink);
    processorNode = null;
    silentSink = null;
    connectedSource = null;
  };

  return {
    start(ctx: AudioContext, sourceNode: AudioNode): void {
      if (recording) return;

      leftChunks = [];
      rightChunks = [];
      sampleRate = Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 48000;

      const processor = ctx.createScriptProcessor(SCRIPT_BUFFER_SIZE, 2, 2);
      const sink = ctx.createGain();
      sink.gain.value = 0;

      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (!recording) return;
        const inputBuffer = event.inputBuffer;
        const ch0 = inputBuffer.getChannelData(0);
        const ch1 = inputBuffer.numberOfChannels > 1 ? inputBuffer.getChannelData(1) : ch0;

        leftChunks.push(new Float32Array(ch0));
        rightChunks.push(new Float32Array(ch1));

        // Ensure silent monitor output on the script processor node itself
        const outputBuffer = event.outputBuffer;
        if (outputBuffer) {
          for (let ch = 0; ch < outputBuffer.numberOfChannels; ch++) {
            outputBuffer.getChannelData(ch).fill(0);
          }
        }
      };

      sourceNode.connect(processor);
      processor.connect(sink);
      sink.connect(ctx.destination);

      connectedSource = sourceNode;
      processorNode = processor;
      silentSink = sink;
      recording = true;
    },

    stop(): Blob | null {
      if (!recording) {
        return null;
      }
      recording = false;
      cleanupGraph();

      const wavBuffer = encodeStereoWav(leftChunks, rightChunks, sampleRate);
      leftChunks = [];
      rightChunks = [];
      return new Blob([wavBuffer], { type: 'audio/wav' });
    },

    isRecording(): boolean {
      return recording;
    },
  };
}
