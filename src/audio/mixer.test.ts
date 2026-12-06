import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultiSpeakerMixer } from './mixer.js';

const FRAME_INTERVAL_MS = 20;
const FRAME_BYTES_16K_MONO = 640;
// 1 frame at 16kHz mono (320 samples) = 960 stereo frames at 48kHz = 3840 bytes
const FRAME_BYTES_48K_STEREO = 3840;

function makeStereo48kBuffer(
  leftSample: number,
  rightSample = leftSample,
  byteLength = FRAME_BYTES_48K_STEREO,
): Buffer {
  const buf = Buffer.alloc(byteLength);
  for (let offset = 0; offset + 4 <= byteLength; offset += 4) {
    buf.writeInt16LE(leftSample, offset);
    buf.writeInt16LE(rightSample, offset + 2);
  }
  return buf;
}

describe('MultiSpeakerMixer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mixes simultaneous speakers into 20ms 16kHz mono frames', () => {
    const frames: Buffer[] = [];
    const mixer = new MultiSpeakerMixer((frame) => frames.push(frame), 40);
    mixer.start();

    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(600, 1400)); // downmix avg = 1000
    mixer.pushUserPcm48kStereo('user-b', makeStereo48kBuffer(2000, 3000)); // downmix avg = 2500

    vi.advanceTimersByTime(FRAME_INTERVAL_MS);

    expect(frames).toHaveLength(1);
    expect(frames[0].length).toBe(FRAME_BYTES_16K_MONO);
    expect(frames[0].readInt16LE(0)).toBe(3500);
    expect(frames[0].readInt16LE(FRAME_BYTES_16K_MONO - 2)).toBe(3500);

    mixer.stop();
  });

  it('emits trailing silence frames after speech ends and then stops', () => {
    const frames: Buffer[] = [];
    // 60ms silence tail = 3 frames
    const mixer = new MultiSpeakerMixer((frame) => frames.push(frame), 60);
    mixer.start();

    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(1200));

    // Tick 1: speech frame; Ticks 2-4: 3 silence frames; Tick 5: nothing
    vi.advanceTimersByTime(FRAME_INTERVAL_MS * 5);

    expect(frames).toHaveLength(4);
    expect(frames[0].readInt16LE(0)).toBe(1200);
    for (let i = 1; i <= 3; i++) {
      expect(frames[i].length).toBe(FRAME_BYTES_16K_MONO);
      expect(frames[i].every((byte) => byte === 0)).toBe(true);
    }

    mixer.stop();
  });

  it('pads short trailing chunks with zeros to a full 640-byte frame', () => {
    const frames: Buffer[] = [];
    const mixer = new MultiSpeakerMixer((frame) => frames.push(frame), 20);
    mixer.start();

    // 24 bytes at 48kHz stereo -> 2 mono samples (4 bytes)
    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(800, 800, 24));
    vi.advanceTimersByTime(FRAME_INTERVAL_MS);

    expect(frames).toHaveLength(1);
    expect(frames[0].length).toBe(FRAME_BYTES_16K_MONO);
    expect(frames[0].readInt16LE(0)).toBe(800);
    expect(frames[0].readInt16LE(2)).toBe(800);
    expect(frames[0].readInt16LE(4)).toBe(0);

    mixer.stop();
  });

  it('drops buffered audio and suppresses emission while muted', () => {
    const frames: Buffer[] = [];
    const mixer = new MultiSpeakerMixer((frame) => frames.push(frame), 40);
    mixer.start();

    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(1500));
    mixer.setMuted(true);
    expect(mixer.isMuted()).toBe(true);

    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(1500));
    vi.advanceTimersByTime(FRAME_INTERVAL_MS * 3);
    expect(frames).toHaveLength(0);

    mixer.setMuted(false);
    expect(mixer.isMuted()).toBe(false);

    // Previously queued audio was cleared on mute, so nothing emits until new audio arrives
    vi.advanceTimersByTime(FRAME_INTERVAL_MS);
    expect(frames).toHaveLength(0);

    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(900));
    vi.advanceTimersByTime(FRAME_INTERVAL_MS);
    expect(frames).toHaveLength(1);
    expect(frames[0].readInt16LE(0)).toBe(900);

    mixer.stop();
  });

  it('caps per-user buffer to 200ms (10 frames) to prevent latency buildup', () => {
    const frames: Buffer[] = [];
    const mixer = new MultiSpeakerMixer((frame) => frames.push(frame), 20);
    mixer.start();

    // Push 12 frames with distinct sample values (1..12); oldest 2 should be dropped
    for (let i = 1; i <= 12; i++) {
      mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(i * 100));
    }

    vi.advanceTimersByTime(FRAME_INTERVAL_MS * 10);

    expect(frames).toHaveLength(10);
    expect(frames[0].readInt16LE(0)).toBe(300);
    expect(frames[9].readInt16LE(0)).toBe(1200);

    mixer.stop();
  });

  it('stops emitting after removeUser or stop', () => {
    const frames: Buffer[] = [];
    const mixer = new MultiSpeakerMixer((frame) => frames.push(frame), 40);
    mixer.start();

    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(1000));
    mixer.removeUser('user-a');

    vi.advanceTimersByTime(FRAME_INTERVAL_MS * 2);
    expect(frames).toHaveLength(0);

    mixer.pushUserPcm48kStereo('user-a', makeStereo48kBuffer(1000));
    mixer.stop();

    vi.advanceTimersByTime(FRAME_INTERVAL_MS * 2);
    expect(frames).toHaveLength(0);
  });
});
