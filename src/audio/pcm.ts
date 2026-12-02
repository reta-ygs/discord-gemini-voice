const INT16_MIN = -32768;
const INT16_MAX = 32767;

function clampInt16(value: number): number {
  if (value > INT16_MAX) return INT16_MAX;
  if (value < INT16_MIN) return INT16_MIN;
  return Math.round(value);
}

/**
 * Downsample 48kHz stereo signed 16-bit LE PCM (Discord)
 * to 16kHz mono signed 16-bit LE PCM (Gemini Live input).
 *
 * 3 stereo frames (12 bytes) -> 1 mono sample (2 bytes),
 * averaging all 6 samples in the block as a lightweight box filter.
 */
export function stereo48kToMono16k(pcm48kStereo: Buffer): Buffer {
  const bytesPerBlock = 12; // 3 frames * 2 channels * 2 bytes
  const outputSamples = Math.floor(pcm48kStereo.length / bytesPerBlock);
  if (outputSamples === 0) {
    return Buffer.alloc(0);
  }

  const output = Buffer.allocUnsafe(outputSamples * 2);
  for (let i = 0; i < outputSamples; i++) {
    const offset = i * bytesPerBlock;
    const sum =
      pcm48kStereo.readInt16LE(offset) +
      pcm48kStereo.readInt16LE(offset + 2) +
      pcm48kStereo.readInt16LE(offset + 4) +
      pcm48kStereo.readInt16LE(offset + 6) +
      pcm48kStereo.readInt16LE(offset + 8) +
      pcm48kStereo.readInt16LE(offset + 10);

    output.writeInt16LE(clampInt16(sum / 6), i * 2);
  }

  return output;
}

/**
 * Upsample 24kHz mono signed 16-bit LE PCM (Gemini Live output)
 * to 48kHz stereo signed 16-bit LE PCM (Discord AudioPlayer raw input).
 *
 * Uses linear interpolation between adjacent samples for smooth 2x upsampling.
 */
export function mono24kToStereo48k(pcm24kMono: Buffer): Buffer {
  const inputSamples = Math.floor(pcm24kMono.length / 2);
  if (inputSamples === 0) {
    return Buffer.alloc(0);
  }

  // Each 24kHz mono sample expands to 2 stereo frames at 48kHz (8 bytes).
  const output = Buffer.allocUnsafe(inputSamples * 8);

  for (let i = 0; i < inputSamples; i++) {
    const current = pcm24kMono.readInt16LE(i * 2);
    const next = i + 1 < inputSamples ? pcm24kMono.readInt16LE((i + 1) * 2) : current;
    const mid = clampInt16((current + next) / 2);

    const outOffset = i * 8;
    // Frame 0 (L, R)
    output.writeInt16LE(current, outOffset);
    output.writeInt16LE(current, outOffset + 2);
    // Frame 1 (L, R)
    output.writeInt16LE(mid, outOffset + 4);
    output.writeInt16LE(mid, outOffset + 6);
  }

  return output;
}

/**
 * Mix multiple mono signed 16-bit LE PCM frames into a single frame
 * of `frameByteLength` bytes with saturation clamping.
 */
export function mixInt16Frames(frames: Buffer[], frameByteLength: number): Buffer {
  const output = Buffer.alloc(frameByteLength);
  if (frames.length === 0) {
    return output;
  }
  if (frames.length === 1 && frames[0].length >= frameByteLength) {
    frames[0].copy(output, 0, 0, frameByteLength);
    return output;
  }

  const sampleCount = Math.floor(frameByteLength / 2);
  for (let i = 0; i < sampleCount; i++) {
    const byteOffset = i * 2;
    let sum = 0;
    for (const frame of frames) {
      if (byteOffset + 2 <= frame.length) {
        sum += frame.readInt16LE(byteOffset);
      }
    }
    output.writeInt16LE(clampInt16(sum), byteOffset);
  }

  return output;
}
