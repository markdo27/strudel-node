import fs from 'node:fs';
import path from 'node:path';

const SAMPLE_RATE = 44100;
const TWO_PI = Math.PI * 2;
const OUT_DIR = path.resolve('public/samples/techno');

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createBiquad(type, freq, q) {
  const w0 = (TWO_PI * Math.min(freq, SAMPLE_RATE * 0.45)) / SAMPLE_RATE;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(q, 0.05));

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (type === 'lowpass') {
    b0 = (1 - cosW0) / 2;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (type === 'highpass') {
    b0 = (1 + cosW0) / 2;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (type === 'bandpass') {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  }

  const invA0 = 1 / a0;
  const nb0 = b0 * invA0;
  const nb1 = b1 * invA0;
  const nb2 = b2 * invA0;
  const na1 = a1 * invA0;
  const na2 = a2 * invA0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  return (x) => {
    const y = nb0 * x + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

function applyFilter(buf, type, freq, q) {
  const fn = createBiquad(type, freq, q);
  const out = new Float64Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    out[i] = fn(buf[i]);
  }
  return out;
}

function softClip(x, drive) {
  if (drive <= 0) return x;
  const norm = Math.tanh(drive);
  return Math.tanh(x * drive) / (norm || 1);
}

function asymClip(x, drive) {
  const shifted = x + 0.08 * drive * x * x;
  return softClip(shifted, drive);
}

function removeDcAndNormalize(buf, targetPeak = 0.92, fadeOutSec = 0.008) {
  const len = buf.length;
  let mean = 0;
  for (let i = 0; i < len; i++) {
    mean += buf[i];
  }
  mean /= len || 1;

  const hp = createBiquad('highpass', 22, 0.707);
  const out = new Float64Array(len);
  const fadeSamples = Math.min(len, Math.max(32, Math.floor(fadeOutSec * SAMPLE_RATE)));

  let peak = 0;
  for (let i = 0; i < len; i++) {
    let v = hp(buf[i] - mean);
    if (i >= len - fadeSamples) {
      const k = (len - 1 - i) / fadeSamples;
      v *= k * k;
    }
    out[i] = v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
  }

  const scale = peak > 1e-6 ? targetPeak / peak : 1;
  for (let i = 0; i < len; i++) {
    out[i] = Math.max(-1, Math.min(1, out[i] * scale));
  }
  return out;
}

function encodeWavMono16(samples) {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    buffer.writeInt16LE(Math.max(-32768, Math.min(32767, int16)), 44 + i * 2);
  }
  return buffer;
}

function synthKick({
  seed,
  duration,
  fBase,
  fPunch,
  fStart,
  punchTau,
  bodyTau,
  ampTau,
  clickLevel,
  clickFreq,
  drive,
  asym = false,
  lpfCutoff = 0,
  triBlend = 0.08,
  metalFm = 0,
}) {
  const rng = createRng(seed);
  const n = Math.floor(duration * SAMPLE_RATE);
  const buf = new Float64Array(n);
  const clickBp = createBiquad('bandpass', clickFreq, 1.4);
  let phase = 0;
  let fmPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const f =
      fBase +
      (fPunch - fBase) * Math.exp(-t / bodyTau) +
      (fStart - fPunch) * Math.exp(-t / punchTau);
    phase += (TWO_PI * f) / SAMPLE_RATE;

    const sine = Math.sin(phase);
    const tri = (2 / Math.PI) * Math.asin(sine);
    const attackEnv = Math.min(1, t / 0.0012);
    const ampEnv = attackEnv * Math.exp(-t / ampTau);

    let body = ((1 - triBlend) * sine + triBlend * tri) * ampEnv;

    if (metalFm > 0) {
      fmPhase += (TWO_PI * f * 2.73) / SAMPLE_RATE;
      const fmEnv = Math.exp(-t / 0.042);
      body += Math.sin(phase * 1.9 + 1.8 * Math.sin(fmPhase)) * fmEnv * metalFm;
    }

    const noise = rng() * 2 - 1;
    const click =
      clickBp(noise) * Math.exp(-t / 0.0032) * clickLevel +
      Math.sin(TWO_PI * clickFreq * 0.65 * t) * Math.exp(-t / 0.0022) * clickLevel * 0.45;

    let sample = body + click;
    sample = asym ? asymClip(sample, drive) : softClip(sample, drive);
    buf[i] = sample;
  }

  const shaped = lpfCutoff > 0 ? applyFilter(buf, 'lowpass', lpfCutoff, 0.75) : buf;
  return removeDcAndNormalize(shaped, 0.93, 0.012);
}

function synthHat({
  seed,
  duration,
  ampTau,
  pitchScale = 1,
  noiseMix = 0.35,
  hpfFreq = 7200,
  bpFreq = 9800,
  bpMix = 0.35,
  drive = 1.2,
  dualBank = false,
}) {
  const rng = createRng(seed);
  const n = Math.floor(duration * SAMPLE_RATE);
  const buf = new Float64Array(n);
  const baseRatios = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
  const freqs = baseRatios.map((f) => f * pitchScale);
  const phases = new Float64Array(freqs.length);
  const detunePhases = new Float64Array(freqs.length);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t / 0.001) * Math.exp(-t / ampTau);
    let metal = 0;

    for (let k = 0; k < freqs.length; k++) {
      phases[k] += (TWO_PI * freqs[k]) / SAMPLE_RATE;
      const sq = Math.sin(phases[k]) >= 0 ? 1 : -1;
      metal += sq;
      if (dualBank) {
        detunePhases[k] += (TWO_PI * freqs[k] * 1.007) / SAMPLE_RATE;
        metal += (Math.sin(detunePhases[k]) >= 0 ? 1 : -1) * 0.65;
      }
    }
    metal /= dualBank ? freqs.length * 1.65 : freqs.length;

    const noise = rng() * 2 - 1;
    const raw = (1 - noiseMix) * metal + noiseMix * noise;
    buf[i] = softClip(raw * env, drive);
  }

  const hp1 = applyFilter(buf, 'highpass', hpfFreq, 0.85);
  const hp2 = applyFilter(hp1, 'highpass', hpfFreq * 0.9, 0.707);
  const bp = applyFilter(buf, 'bandpass', bpFreq, 1.3);

  const mixed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    mixed[i] = hp2[i] + bp[i] * bpMix;
  }
  return removeDcAndNormalize(mixed, 0.88, 0.008);
}

function synthClap({ seed, duration, burstGapMs, bpFreq, tailTau, drive }) {
  const rng = createRng(seed);
  const n = Math.floor(duration * SAMPLE_RATE);
  const buf = new Float64Array(n);
  const burstStarts = [0, burstGapMs, burstGapMs * 2, burstGapMs * 3].map((ms) => ms / 1000);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    let env = 0;

    for (let b = 0; b < burstStarts.length; b++) {
      const dt = t - burstStarts[b];
      if (dt >= 0) {
        if (b < 3) {
          env += Math.exp(-dt / 0.0048);
        } else {
          env += Math.exp(-dt / tailTau) * 0.95;
        }
      }
    }

    const noise = rng() * 2 - 1;
    buf[i] = noise * env;
  }

  const hp = applyFilter(buf, 'highpass', 580, 0.75);
  const bp1 = applyFilter(hp, 'bandpass', bpFreq, 1.15);
  const bp2 = applyFilter(hp, 'bandpass', bpFreq * 1.9, 1.5);

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = softClip(bp1[i] * 0.85 + bp2[i] * 0.35 + hp[i] * 0.15, drive);
  }
  return removeDcAndNormalize(out, 0.9, 0.01);
}

function synthSnare({
  seed,
  duration,
  bodyFreq,
  bodySweep,
  bodyTau,
  noiseTau,
  noiseBpFreq,
  metalRatio = 0,
  drive,
}) {
  const rng = createRng(seed);
  const n = Math.floor(duration * SAMPLE_RATE);
  const bodyBuf = new Float64Array(n);
  const noiseBuf = new Float64Array(n);
  let phase1 = 0;
  let phase2 = 0;
  let metalPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const f = bodyFreq + bodySweep * Math.exp(-t / 0.018);
    phase1 += (TWO_PI * f) / SAMPLE_RATE;
    phase2 += (TWO_PI * f * 1.54) / SAMPLE_RATE;

    const envB = Math.min(1, t / 0.0008) * Math.exp(-t / bodyTau);
    let body = (Math.sin(phase1) * 0.75 + Math.sin(phase2) * 0.35) * envB;

    if (metalRatio > 0) {
      metalPhase += (TWO_PI * f * metalRatio) / SAMPLE_RATE;
      body += Math.sin(phase1 * 2.1 + 1.6 * Math.sin(metalPhase)) * Math.exp(-t / (bodyTau * 1.25)) * 0.45;
    }

    bodyBuf[i] = body;
    noiseBuf[i] = (rng() * 2 - 1) * Math.min(1, t / 0.0006) * Math.exp(-t / noiseTau);
  }

  const noiseHp = applyFilter(noiseBuf, 'highpass', 1400, 0.8);
  const noiseBp = applyFilter(noiseHp, 'bandpass', noiseBpFreq, 1.1);

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = softClip(bodyBuf[i] * 0.7 + noiseHp[i] * 0.42 + noiseBp[i] * 0.45, drive);
  }
  return removeDcAndNormalize(out, 0.91, 0.01);
}

function synthRim({ seed, duration, f1, f2, tau, fmMod = 0, drive }) {
  const rng = createRng(seed);
  const n = Math.floor(duration * SAMPLE_RATE);
  const buf = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t / 0.0004) * Math.exp(-t / tau);
    const click = (rng() * 2 - 1) * Math.exp(-t / 0.0018) * 0.5;
    const mod = fmMod > 0 ? 1.4 * Math.sin(TWO_PI * fmMod * t) * Math.exp(-t / (tau * 0.8)) : 0;
    const tone =
      Math.sin(TWO_PI * f1 * t + mod) * 0.65 +
      Math.sin(TWO_PI * f2 * t) * 0.45;
    buf[i] = softClip((tone * env + click), drive);
  }

  const bp = applyFilter(buf, 'bandpass', (f1 + f2) * 0.55, 0.9);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = buf[i] * 0.65 + bp[i] * 0.55;
  }
  return removeDcAndNormalize(out, 0.89, 0.006);
}

function synthCrashOrImpact({ seed, duration, isImpact }) {
  const rng = createRng(seed);
  const n = Math.floor(duration * SAMPLE_RATE);
  const buf = new Float64Array(n);

  if (!isImpact) {
    const ratios = [214, 298, 377, 463, 558, 691, 845, 1021];
    const phases = new Float64Array(ratios.length);
    for (let i = 0; i < n; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.003) * Math.exp(-t / 0.24);
      let metal = 0;
      for (let k = 0; k < ratios.length; k++) {
        phases[k] += (TWO_PI * ratios[k]) / SAMPLE_RATE;
        metal += Math.sin(phases[k]) >= 0 ? 1 : -1;
      }
      metal /= ratios.length;
      const noise = rng() * 2 - 1;
      buf[i] = softClip((metal * 0.45 + noise * 0.55) * env, 1.3);
    }
    const hp = applyFilter(buf, 'highpass', 3600, 0.85);
    const air = applyFilter(hp, 'bandpass', 7600, 1.1);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = hp[i] * 0.75 + air[i] * 0.45;
    }
    return removeDcAndNormalize(out, 0.86, 0.03);
  }

  let subPhase = 0;
  let lpState = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / duration;
    const subFreq = 40 + 62 * Math.exp(-t / 0.06);
    subPhase += (TWO_PI * subFreq) / SAMPLE_RATE;
    const sub = Math.sin(subPhase) * Math.min(1, t / 0.003) * Math.exp(-t / 0.28);

    const sweepHz = 4200 * Math.pow(0.14, progress);
    const alpha = Math.min(0.95, (TWO_PI * sweepHz) / SAMPLE_RATE);
    const noise = rng() * 2 - 1;
    lpState += alpha * (noise - lpState);
    const noiseEnv = Math.min(1, t / 0.005) * Math.exp(-t / 0.34);

    buf[i] = softClip(sub * 0.7 + lpState * noiseEnv * 0.95, 1.5);
  }
  return removeDcAndNormalize(buf, 0.9, 0.035);
}

const GENERATORS = {
  't909_bd_01_classic.wav': () =>
    synthKick({
      seed: 101,
      duration: 0.38,
      fBase: 51,
      fPunch: 112,
      fStart: 175,
      punchTau: 0.009,
      bodyTau: 0.055,
      ampTau: 0.145,
      clickLevel: 0.48,
      clickFreq: 2650,
      drive: 1.45,
      triBlend: 0.1,
    }),
  't909_bd_02_warehouse.wav': () =>
    synthKick({
      seed: 102,
      duration: 0.48,
      fBase: 45,
      fPunch: 98,
      fStart: 155,
      punchTau: 0.011,
      bodyTau: 0.072,
      ampTau: 0.195,
      clickLevel: 0.38,
      clickFreq: 2100,
      drive: 1.7,
      triBlend: 0.14,
      lpfCutoff: 4200,
    }),
  't909_bd_03_tight.wav': () =>
    synthKick({
      seed: 103,
      duration: 0.26,
      fBase: 55,
      fPunch: 122,
      fStart: 195,
      punchTau: 0.007,
      bodyTau: 0.042,
      ampTau: 0.092,
      clickLevel: 0.52,
      clickFreq: 2950,
      drive: 1.35,
      triBlend: 0.06,
    }),
  't909_bd_04_driven.wav': () =>
    synthKick({
      seed: 104,
      duration: 0.42,
      fBase: 48,
      fPunch: 108,
      fStart: 168,
      punchTau: 0.009,
      bodyTau: 0.064,
      ampTau: 0.165,
      clickLevel: 0.44,
      clickFreq: 2400,
      drive: 2.4,
      asym: true,
      triBlend: 0.18,
      lpfCutoff: 3200,
    }),
  'tind_bd_01_ebm.wav': () =>
    synthKick({
      seed: 201,
      duration: 0.4,
      fBase: 47,
      fPunch: 128,
      fStart: 205,
      punchTau: 0.008,
      bodyTau: 0.052,
      ampTau: 0.155,
      clickLevel: 0.58,
      clickFreq: 3100,
      drive: 4.1,
      asym: true,
      triBlend: 0.25,
      lpfCutoff: 5600,
    }),
  'tind_bd_02_hammer.wav': () =>
    synthKick({
      seed: 202,
      duration: 0.44,
      fBase: 45,
      fPunch: 118,
      fStart: 190,
      punchTau: 0.009,
      bodyTau: 0.06,
      ampTau: 0.17,
      clickLevel: 0.62,
      clickFreq: 2700,
      drive: 3.4,
      asym: true,
      triBlend: 0.2,
      metalFm: 0.42,
      lpfCutoff: 6200,
    }),
  't909_ch_01_crisp.wav': () =>
    synthHat({
      seed: 301,
      duration: 0.085,
      ampTau: 0.022,
      pitchScale: 1.0,
      noiseMix: 0.34,
      hpfFreq: 7400,
      bpFreq: 10200,
      bpMix: 0.38,
      drive: 1.2,
    }),
  't909_ch_02_dark.wav': () =>
    synthHat({
      seed: 302,
      duration: 0.095,
      ampTau: 0.026,
      pitchScale: 0.78,
      noiseMix: 0.28,
      hpfFreq: 4800,
      bpFreq: 6800,
      bpMix: 0.45,
      drive: 1.35,
    }),
  't909_ch_03_tick.wav': () =>
    synthHat({
      seed: 303,
      duration: 0.05,
      ampTau: 0.011,
      pitchScale: 1.18,
      noiseMix: 0.25,
      hpfFreq: 8800,
      bpFreq: 11500,
      bpMix: 0.32,
      drive: 1.15,
    }),
  't909_ch_04_noisy.wav': () =>
    synthHat({
      seed: 304,
      duration: 0.11,
      ampTau: 0.03,
      pitchScale: 0.94,
      noiseMix: 0.62,
      hpfFreq: 6200,
      bpFreq: 8900,
      bpMix: 0.35,
      drive: 1.65,
    }),
  't909_oh_01_classic.wav': () =>
    synthHat({
      seed: 401,
      duration: 0.36,
      ampTau: 0.11,
      pitchScale: 1.0,
      noiseMix: 0.36,
      hpfFreq: 6800,
      bpFreq: 9600,
      bpMix: 0.4,
      drive: 1.25,
    }),
  't909_oh_02_rideish.wav': () =>
    synthHat({
      seed: 402,
      duration: 0.48,
      ampTau: 0.145,
      pitchScale: 0.87,
      noiseMix: 0.22,
      hpfFreq: 4400,
      bpFreq: 5900,
      bpMix: 0.58,
      drive: 1.3,
    }),
  't909_oh_03_shimmer.wav': () =>
    synthHat({
      seed: 403,
      duration: 0.52,
      ampTau: 0.16,
      pitchScale: 1.09,
      noiseMix: 0.45,
      hpfFreq: 7800,
      bpFreq: 11200,
      bpMix: 0.42,
      drive: 1.15,
      dualBank: true,
    }),
  't909_cp_01_classic.wav': () =>
    synthClap({
      seed: 501,
      duration: 0.24,
      burstGapMs: 11,
      bpFreq: 1350,
      tailTau: 0.048,
      drive: 1.35,
    }),
  't909_cp_02_warehouse.wav': () =>
    synthClap({
      seed: 502,
      duration: 0.34,
      burstGapMs: 14,
      bpFreq: 1080,
      tailTau: 0.075,
      drive: 1.65,
    }),
  'tind_sd_01_snap.wav': () =>
    synthSnare({
      seed: 601,
      duration: 0.22,
      bodyFreq: 185,
      bodySweep: 130,
      bodyTau: 0.045,
      noiseTau: 0.068,
      noiseBpFreq: 3400,
      drive: 1.85,
    }),
  'tind_sd_02_metallic.wav': () =>
    synthSnare({
      seed: 602,
      duration: 0.27,
      bodyFreq: 198,
      bodySweep: 105,
      bodyTau: 0.058,
      noiseTau: 0.082,
      noiseBpFreq: 2800,
      metalRatio: 2.37,
      drive: 2.1,
    }),
  'tind_sd_03_rimsnare.wav': () =>
    synthSnare({
      seed: 603,
      duration: 0.18,
      bodyFreq: 235,
      bodySweep: 145,
      bodyTau: 0.032,
      noiseTau: 0.048,
      noiseBpFreq: 4100,
      metalRatio: 1.72,
      drive: 1.65,
    }),
  't909_rm_01_rim.wav': () =>
    synthRim({
      seed: 701,
      duration: 0.09,
      f1: 470,
      f2: 1650,
      tau: 0.017,
      drive: 1.45,
    }),
  't909_rm_02_metal.wav': () =>
    synthRim({
      seed: 702,
      duration: 0.16,
      f1: 315,
      f2: 1180,
      tau: 0.036,
      fmMod: 487,
      drive: 1.75,
    }),
  't909_cr_01_crash.wav': () =>
    synthCrashOrImpact({
      seed: 801,
      duration: 0.85,
      isImpact: false,
    }),
  't909_cr_02_impact.wav': () =>
    synthCrashOrImpact({
      seed: 802,
      duration: 0.95,
      isImpact: true,
    }),
};

fs.mkdirSync(OUT_DIR, { recursive: true });

let totalBytes = 0;
for (const [filename, fn] of Object.entries(GENERATORS)) {
  const pcm = fn();
  const wav = encodeWavMono16(pcm);
  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, wav);
  totalBytes += wav.length;
}

console.log(
  `Generated ${Object.keys(GENERATORS).length} Techno WAV samples in ${OUT_DIR} (${(totalBytes / 1024).toFixed(1)} KB total)`
);
