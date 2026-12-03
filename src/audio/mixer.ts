import { mixInt16Frames, stereo48kToMono16k } from './pcm.js';

// 20ms at 16kHz mono signed 16-bit LE = 320 samples = 640 bytes
const FRAME_INTERVAL_MS = 20;
const FRAME_BYTES_16K_MONO = 640;
// Cap per-user buffer to 200ms to prevent latency buildup
const MAX_USER_BUFFER_BYTES = FRAME_BYTES_16K_MONO * 10;
// Default trailing silence sent after speech ends so Gemini's VAD closes the turn cleanly
const DEFAULT_SILENCE_TAIL_MS = 1200;

export class MultiSpeakerMixer {
  private readonly userBuffers = new Map<string, Buffer>();
  private readonly onFrame: (pcm16kMono: Buffer) => void;
  private readonly silenceTailFrames: number;
  private timer: NodeJS.Timeout | null = null;
  private silenceFramesRemaining = 0;
  private muted = false;

  constructor(onFrame: (pcm16kMono: Buffer) => void, silenceTailMs = DEFAULT_SILENCE_TAIL_MS) {
    this.onFrame = onFrame;
    this.silenceTailFrames = Math.max(1, Math.ceil(silenceTailMs / FRAME_INTERVAL_MS));
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), FRAME_INTERVAL_MS);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.userBuffers.clear();
    this.silenceFramesRemaining = 0;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.userBuffers.clear();
      this.silenceFramesRemaining = 0;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  pushUserPcm48kStereo(userId: string, pcm48kStereo: Buffer): void {
    if (this.muted || pcm48kStereo.length === 0) return;

    const mono16k = stereo48kToMono16k(pcm48kStereo);
    if (mono16k.length === 0) return;

    const existing = this.userBuffers.get(userId);
    let combined = existing ? Buffer.concat([existing, mono16k]) : mono16k;

    if (combined.length > MAX_USER_BUFFER_BYTES) {
      combined = combined.subarray(combined.length - MAX_USER_BUFFER_BYTES);
    }

    this.userBuffers.set(userId, combined);
  }

  removeUser(userId: string): void {
    this.userBuffers.delete(userId);
  }

  private tick(): void {
    if (this.muted) return;

    const activeFrames: Buffer[] = [];

    for (const [userId, buf] of this.userBuffers.entries()) {
      if (buf.length === 0) {
        this.userBuffers.delete(userId);
        continue;
      }

      if (buf.length >= FRAME_BYTES_16K_MONO) {
        activeFrames.push(buf.subarray(0, FRAME_BYTES_16K_MONO));
        const rest = buf.subarray(FRAME_BYTES_16K_MONO);
        if (rest.length > 0) {
          this.userBuffers.set(userId, rest);
        } else {
          this.userBuffers.delete(userId);
        }
      } else {
        // Pad short trailing chunk with zeros
        const padded = Buffer.alloc(FRAME_BYTES_16K_MONO);
        buf.copy(padded, 0, 0, buf.length);
        activeFrames.push(padded);
        this.userBuffers.delete(userId);
      }
    }

    if (activeFrames.length > 0) {
      this.silenceFramesRemaining = this.silenceTailFrames;
      const mixed = mixInt16Frames(activeFrames, FRAME_BYTES_16K_MONO);
      this.onFrame(mixed);
      return;
    }

    if (this.silenceFramesRemaining > 0) {
      this.silenceFramesRemaining -= 1;
      this.onFrame(Buffer.alloc(FRAME_BYTES_16K_MONO));
    }
  }
}
