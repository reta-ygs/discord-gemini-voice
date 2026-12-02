import { describe, expect, it } from 'vitest';
import { mixInt16Frames, mono24kToStereo48k, stereo48kToMono16k } from './pcm.js';

describe('PCM audio utilities', () => {
  it('downsamples 48kHz stereo to 16kHz mono by averaging 3 stereo frames', () => {
    // 3 stereo frames (12 bytes) with constant sample value 1200 -> 1 mono sample = 1200
    const input = Buffer.alloc(12);
    for (let i = 0; i < 6; i++) {
      input.writeInt16LE(1200, i * 2);
    }

    const out = stereo48kToMono16k(input);
    expect(out.length).toBe(2);
    expect(out.readInt16LE(0)).toBe(1200);
  });

  it('upsamples 24kHz mono to 48kHz stereo with linear interpolation', () => {
    const input = Buffer.alloc(4);
    input.writeInt16LE(1000, 0);
    input.writeInt16LE(2000, 2);

    const out = mono24kToStereo48k(input);
    expect(out.length).toBe(16); // 2 input samples -> 4 stereo frames -> 16 bytes
    // Frame 0: (1000, 1000)
    expect(out.readInt16LE(0)).toBe(1000);
    expect(out.readInt16LE(2)).toBe(1000);
    // Frame 1 (interpolated midpoint): (1500, 1500)
    expect(out.readInt16LE(4)).toBe(1500);
    expect(out.readInt16LE(6)).toBe(1500);
    // Frame 2: (2000, 2000)
    expect(out.readInt16LE(8)).toBe(2000);
    expect(out.readInt16LE(10)).toBe(2000);
    // Frame 3 (last sample holds): (2000, 2000)
    expect(out.readInt16LE(12)).toBe(2000);
    expect(out.readInt16LE(14)).toBe(2000);
  });

  it('mixes multiple mono frames and clamps clipping safely', () => {
    const a = Buffer.alloc(4);
    a.writeInt16LE(25000, 0);
    a.writeInt16LE(-25000, 2);

    const b = Buffer.alloc(4);
    b.writeInt16LE(20000, 0);
    b.writeInt16LE(-20000, 2);

    const mixed = mixInt16Frames([a, b], 4);
    expect(mixed.readInt16LE(0)).toBe(32767);
    expect(mixed.readInt16LE(2)).toBe(-32768);
  });
});
