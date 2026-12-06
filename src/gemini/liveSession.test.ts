import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityHandling, type LiveServerMessage } from '@google/genai';

const mockConnect = vi.fn();

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  class MockGoogleGenAI {
    live = {
      connect: mockConnect,
    };
  }
  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

import { GeminiLiveSession } from './liveSession.js';

describe('GeminiLiveSession', () => {
  beforeEach(() => {
    mockConnect.mockReset();
  });

  it('connects with configured VAD and activity handling, and dispatches audio/interrupted callbacks', async () => {
    const mockSession = {
      sendRealtimeInput: vi.fn(),
      sendClientContent: vi.fn(),
      close: vi.fn(),
    };

    let capturedCallbacks: {
      onmessage?: (msg: LiveServerMessage) => void;
      onclose?: (event: CloseEvent) => void;
    } = {};

    mockConnect.mockImplementation(async (params: { callbacks: typeof capturedCallbacks }) => {
      capturedCallbacks = params.callbacks;
      return mockSession;
    });

    const onAudio = vi.fn();
    const onInterrupted = vi.fn();
    const onClose = vi.fn();

    const liveSession = new GeminiLiveSession({
      apiKey: 'test-key',
      model: 'gemini-4-live',
      voice: 'Aoede',
      systemInstruction: 'test instruction',
      allowInterruption: false,
      silenceDurationMs: 1000,
      prefixPaddingMs: 250,
      onAudio,
      onInterrupted,
      onClose,
    });

    await liveSession.connect();

    expect(liveSession.isOpen()).toBe(true);
    expect(mockConnect).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gemini-4-live',
        config: expect.objectContaining({
          realtimeInputConfig: expect.objectContaining({
            activityHandling: ActivityHandling.NO_INTERRUPTION,
          }),
        }),
      }),
    );

    // Audio inlineData is decoded from base64 and passed to onAudio
    const pcm = Buffer.from([1, 2, 3, 4]);
    capturedCallbacks.onmessage?.({
      serverContent: {
        modelTurn: {
          parts: [{ inlineData: { data: pcm.toString('base64'), mimeType: 'audio/pcm;rate=24000' } }],
        },
      },
    } as LiveServerMessage);
    expect(onAudio).toHaveBeenCalledTimes(1);
    expect(onAudio).toHaveBeenCalledWith(pcm);

    // Interrupted event invokes onInterrupted
    capturedCallbacks.onmessage?.({
      serverContent: { interrupted: true },
    } as LiveServerMessage);
    expect(onInterrupted).toHaveBeenCalledTimes(1);

    // Sending audio and text forwards to underlying session
    const inputPcm = Buffer.from([5, 6]);
    liveSession.sendAudioPcm16k(inputPcm);
    expect(mockSession.sendRealtimeInput).toHaveBeenCalledWith({
      audio: {
        data: inputPcm.toString('base64'),
        mimeType: 'audio/pcm;rate=16000',
      },
    });

    liveSession.sendText('hello');
    expect(mockSession.sendClientContent).toHaveBeenCalledWith({
      turns: [{ role: 'user', parts: [{ text: 'hello' }] }],
      turnComplete: true,
    });

    // Explicit close marks session closed and prevents onClose reconnect callback
    liveSession.close();
    expect(liveSession.isOpen()).toBe(false);
    expect(mockSession.close).toHaveBeenCalledTimes(1);

    capturedCallbacks.onclose?.({ code: 1000, reason: 'normal' } as CloseEvent);
    expect(onClose).not.toHaveBeenCalled();

    // Sending after close is a no-op
    liveSession.sendAudioPcm16k(inputPcm);
    liveSession.sendText('ignored');
    expect(mockSession.sendRealtimeInput).toHaveBeenCalledTimes(1);
    expect(mockSession.sendClientContent).toHaveBeenCalledTimes(1);
  });

  it('uses START_OF_ACTIVITY_INTERRUPTS when allowInterruption is true and notifies on unexpected close', async () => {
    const mockSession = {
      sendRealtimeInput: vi.fn(),
      sendClientContent: vi.fn(),
      close: vi.fn(),
    };

    let capturedCallbacks: { onclose?: (event: CloseEvent) => void } = {};
    mockConnect.mockImplementation(async (params: { callbacks: typeof capturedCallbacks }) => {
      capturedCallbacks = params.callbacks;
      return mockSession;
    });

    const onClose = vi.fn();
    const liveSession = new GeminiLiveSession({
      apiKey: 'test-key',
      model: 'gemini-4-live',
      voice: 'Puck',
      systemInstruction: 'test instruction',
      allowInterruption: true,
      silenceDurationMs: 800,
      prefixPaddingMs: 200,
      onAudio: vi.fn(),
      onInterrupted: vi.fn(),
      onClose,
    });

    await liveSession.connect();

    expect(mockConnect).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          realtimeInputConfig: expect.objectContaining({
            activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
          }),
        }),
      }),
    );

    capturedCallbacks.onclose?.({ code: 1006, reason: 'abnormal' } as CloseEvent);
    expect(liveSession.isOpen()).toBe(false);
    expect(onClose).toHaveBeenCalledWith('code=1006 reason=abnormal');
  });
});
