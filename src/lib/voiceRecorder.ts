export interface RecordedVoiceTurn {
  wavBlob: Blob;
  wavBase64: string;
  durationMs: number;
  peakLevel: number;
  hadSpeech: boolean;
  timedOutNoSpeech: boolean;
  lowVolume: boolean;
}

export interface VoiceRecorderOptions {
  handsFree?: boolean;
  calibrationMs?: number; // First 300ms noise floor calibration
  minSpeechMs?: number; // Minimum speech duration before auto-stop (0.4s)
  silenceStopMs?: number; // Silence after speech before auto-stop (1.2s)
  noSpeechTimeoutMs?: number; // Max wait when hands-free hears no speech (8s)
  maxDurationMs?: number; // Hard cap (45s)
  preRollMs?: number; // Keep 300ms before speech so first word is never clipped
  onLevel?: (level01: number) => void;
  onPhase?: (phase: "calibrating" | "listening") => void;
  onComplete: (result: RecordedVoiceTurn) => void;
  onError: (err: unknown) => void;
}

export interface ActiveVoiceRecorder {
  stop: () => void;
  cancel: () => void;
}

const TARGET_SAMPLE_RATE = 16_000;

function resampleLinear(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function encodeWav16kMono(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function mergeChunks(chunks: Float32Array[]): Float32Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const merged = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

/**
 * Starts the single unified BoloBill voice recorder:
 * - getUserMedia with echoCancellation, noiseSuppression, autoGainControl
 * - Immediate capture with 300ms pre-roll ring buffer (never cuts the first word)
 * - 300ms room-noise calibration for energy-based VAD
 * - Auto-stops ~1.2s after speech ends (min 0.4s speech, max 45s)
 * - Optional 8s no-speech timeout for hands-free mode
 * - Resamples to compact 16 kHz mono 16-bit WAV
 */
export async function startVoiceTurnRecorder(
  options: VoiceRecorderOptions
): Promise<ActiveVoiceRecorder> {
  const calibrationMs = options.calibrationMs ?? 300;
  const minSpeechMs = options.minSpeechMs ?? 400;
  const silenceStopMs = options.silenceStopMs ?? 1_200;
  const noSpeechTimeoutMs = options.handsFree
    ? options.noSpeechTimeoutMs ?? 8_000
    : options.noSpeechTimeoutMs ?? 15_000;
  const maxDurationMs = options.maxDurationMs ?? 45_000;
  const preRollMs = options.preRollMs ?? 300;

  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function"
  ) {
    throw Object.assign(new Error("Microphone API unavailable"), {
      name: "NotSupportedError",
    });
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;

  let ctx: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: ScriptProcessorNode | null = null;
  let silentGain: GainNode | null = null;

  let finished = false;
  let cancelled = false;

  const chunks: Float32Array[] = [];
  const preRollChunks: Array<{ data: Float32Array; ms: number }> = [];
  let preRollTotalMs = 0;

  let elapsedMs = 0;
  let speechMs = 0;
  let silenceAfterSpeechMs = 0;
  let speechStarted = false;
  let noiseSum = 0;
  let noiseCount = 0;
  let noiseFloor = 0.01;
  let calibrated = false;
  let peakLevel = 0;

  const cleanup = () => {
    if (processor) {
      processor.onaudioprocess = null;
      try {
        processor.disconnect();
      } catch {
        // Ignore
      }
      processor = null;
    }
    if (source) {
      try {
        source.disconnect();
      } catch {
        // Ignore
      }
      source = null;
    }
    if (silentGain) {
      try {
        silentGain.disconnect();
      } catch {
        // Ignore
      }
      silentGain = null;
    }
    stream.getTracks().forEach((t) => t.stop());
    if (ctx) {
      const toClose = ctx;
      ctx = null;
      void toClose.close().catch(() => {});
    }
  };

  const finalize = (timedOutNoSpeech: boolean, userStopped: boolean) => {
    if (finished || cancelled) return;
    finished = true;
    const sampleRate = ctx?.sampleRate ?? 48_000;
    const finalChunks =
      speechStarted || userStopped
        ? chunks
        : preRollChunks.map((p) => p.data);
    cleanup();

    const merged = mergeChunks(finalChunks);
    const resampled = resampleLinear(merged, sampleRate, TARGET_SAMPLE_RATE);
    const wavBuffer = encodeWav16kMono(resampled, TARGET_SAMPLE_RATE);
    const wavBlob = new Blob([wavBuffer], { type: "audio/wav" });
    const wavBase64 = arrayBufferToBase64(wavBuffer);
    const durationMs = Math.round((resampled.length / TARGET_SAMPLE_RATE) * 1000);
    const hadSpeech = speechStarted || (userStopped && peakLevel >= 0.018 && durationMs >= 300);

    options.onLevel?.(0);
    options.onComplete({
      wavBlob,
      wavBase64,
      durationMs,
      peakLevel,
      hadSpeech,
      timedOutNoSpeech,
      lowVolume: hadSpeech && peakLevel < 0.032,
    });
  };

  try {
    ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    source = ctx.createMediaStreamSource(stream);
    // 2048 samples @ 48kHz ≈ 42ms frame resolution — crisp VAD without main-thread churn
    processor = ctx.createScriptProcessor(2048, 1, 1);
    silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    options.onPhase?.("calibrating");

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      if (finished || cancelled) return;
      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);

      const frameRate = ctx?.sampleRate ?? 48_000;
      const frameMs = (copy.length / frameRate) * 1000;
      elapsedMs += frameMs;

      // RMS + peak energy
      let sumSq = 0;
      let framePeak = 0;
      for (let i = 0; i < copy.length; i++) {
        const s = copy[i];
        sumSq += s * s;
        const abs = Math.abs(s);
        if (abs > framePeak) framePeak = abs;
      }
      const rms = Math.sqrt(sumSq / Math.max(1, copy.length));
      if (framePeak > peakLevel) peakLevel = framePeak;

      // Normalize meter 0..1 smoothly for UI bar
      const meter = Math.min(1, Math.max(0, (rms - 0.004) / 0.14));
      options.onLevel?.(meter);

      // Maintain 300ms pre-roll ring buffer before speech starts
      if (!speechStarted) {
        preRollChunks.push({ data: copy, ms: frameMs });
        preRollTotalMs += frameMs;
        while (preRollTotalMs > preRollMs && preRollChunks.length > 1) {
          const dropped = preRollChunks.shift();
          if (dropped) preRollTotalMs -= dropped.ms;
        }
      } else {
        chunks.push(copy);
      }

      // Phase 1: 300ms room-noise calibration
      if (!calibrated) {
        noiseSum += rms;
        noiseCount += 1;
        if (elapsedMs >= calibrationMs) {
          calibrated = true;
          noiseFloor = noiseCount > 0 ? noiseSum / noiseCount : 0.01;
          options.onPhase?.("listening");
        }
        return;
      }

      const startThreshold = Math.max(0.014, Math.min(0.08, noiseFloor * 2.8));
      const keepThreshold = Math.max(0.01, startThreshold * 0.72);
      const isVoice = speechStarted ? rms >= keepThreshold : rms >= startThreshold;

      if (isVoice) {
        if (!speechStarted) {
          speechStarted = true;
          // Flush 300ms pre-roll right into main recording so the first syllable is preserved
          for (const pr of preRollChunks) {
            chunks.push(pr.data);
          }
          preRollChunks.length = 0;
        }
        speechMs += frameMs;
        silenceAfterSpeechMs = 0;
      } else if (speechStarted) {
        silenceAfterSpeechMs += frameMs;
      } else {
        // Slowly adapt noise floor while waiting
        noiseFloor = noiseFloor * 0.94 + rms * 0.06;
      }

      // Auto-stop 1.2s after speech ends (provided min 0.4s of speech was captured)
      if (speechStarted && speechMs >= minSpeechMs && silenceAfterSpeechMs >= silenceStopMs) {
        finalize(false, false);
        return;
      }

      // Hands-free / idle no-speech timeout
      if (!speechStarted && elapsedMs >= noSpeechTimeoutMs) {
        finalize(true, false);
        return;
      }

      // Hard max duration cap (45s)
      if (elapsedMs >= maxDurationMs) {
        finalize(false, false);
      }
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
  } catch (err) {
    cleanup();
    throw err;
  }

  return {
    stop: () => {
      if (finished || cancelled) return;
      finalize(false, true);
    },
    cancel: () => {
      if (finished || cancelled) return;
      cancelled = true;
      cleanup();
      options.onLevel?.(0);
    },
  };
}
