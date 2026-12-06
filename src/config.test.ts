import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MODE_PRESETS, buildSystemInstruction, loadConfig } from './config.js';

const MANAGED_ENV_KEYS = [
  'DISCORD_TOKEN',
  'DISCORD_GUILD_ID',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'GEMINI_VOICE',
  'GEMINI_ALLOW_INTERRUPTION',
  'GEMINI_SILENCE_DURATION_MS',
  'GEMINI_PREFIX_PADDING_MS',
  'AUTO_LEAVE_SECONDS',
] as const;

describe('buildSystemInstruction', () => {
  it('returns the base system instruction when topic is omitted or blank', () => {
    expect(buildSystemInstruction('casual')).toBe(MODE_PRESETS.casual.systemInstruction);
    expect(buildSystemInstruction('facilitator', '   ')).toBe(
      MODE_PRESETS.facilitator.systemInstruction,
    );
  });

  it('appends trimmed topic when provided', () => {
    const instruction = buildSystemInstruction('radio', '  最近ハマっている技術  ');
    expect(instruction).toContain(MODE_PRESETS.radio.systemInstruction);
    expect(instruction).toMatch(/今回のテーマ・お題:\n最近ハマっている技術$/);
  });
});

describe('loadConfig', () => {
  const originalEnv: Partial<Record<(typeof MANAGED_ENV_KEYS)[number], string>> = {};

  beforeEach(() => {
    for (const key of MANAGED_ENV_KEYS) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of MANAGED_ENV_KEYS) {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    }
  });

  it('throws when DISCORD_TOKEN is missing', () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    expect(() => loadConfig()).toThrow('DISCORD_TOKEN is required');
  });

  it('throws when GEMINI_API_KEY is missing', () => {
    process.env.DISCORD_TOKEN = 'test-discord-token';
    expect(() => loadConfig()).toThrow('GEMINI_API_KEY is required');
  });

  it('returns sensible defaults when only required env vars are set', () => {
    process.env.DISCORD_TOKEN = '  discord-token  ';
    process.env.GEMINI_API_KEY = '  gemini-key  ';

    expect(loadConfig()).toEqual({
      discordToken: 'discord-token',
      discordGuildId: undefined,
      geminiApiKey: 'gemini-key',
      geminiModel: 'gemini-4-live',
      defaultVoice: 'Aoede',
      allowInterruption: false,
      silenceDurationMs: 1000,
      prefixPaddingMs: 250,
      autoLeaveSeconds: 15,
    });
  });

  it('parses custom env vars and falls back on invalid values', () => {
    process.env.DISCORD_TOKEN = 'discord-token';
    process.env.DISCORD_GUILD_ID = ' 123456789 ';
    process.env.GEMINI_API_KEY = 'gemini-key';
    process.env.GEMINI_MODEL = 'gemini-custom-live';
    process.env.GEMINI_VOICE = 'Puck';
    process.env.GEMINI_ALLOW_INTERRUPTION = 'yes';
    process.env.GEMINI_SILENCE_DURATION_MS = '1500';
    process.env.GEMINI_PREFIX_PADDING_MS = '0';
    process.env.AUTO_LEAVE_SECONDS = '30';

    expect(loadConfig()).toEqual({
      discordToken: 'discord-token',
      discordGuildId: '123456789',
      geminiApiKey: 'gemini-key',
      geminiModel: 'gemini-custom-live',
      defaultVoice: 'Puck',
      allowInterruption: true,
      silenceDurationMs: 1500,
      prefixPaddingMs: 0,
      autoLeaveSeconds: 30,
    });

    // Invalid voice, boolean, and out-of-range integers fall back to defaults
    process.env.GEMINI_VOICE = 'UnknownVoice';
    process.env.GEMINI_ALLOW_INTERRUPTION = 'maybe';
    process.env.GEMINI_SILENCE_DURATION_MS = '50'; // min is 100
    process.env.GEMINI_PREFIX_PADDING_MS = '-10'; // min is 0
    process.env.AUTO_LEAVE_SECONDS = 'not-a-number';

    const fallbackConfig = loadConfig();
    expect(fallbackConfig.defaultVoice).toBe('Aoede');
    expect(fallbackConfig.allowInterruption).toBe(false);
    expect(fallbackConfig.silenceDurationMs).toBe(1000);
    expect(fallbackConfig.prefixPaddingMs).toBe(250);
    expect(fallbackConfig.autoLeaveSeconds).toBe(15);
  });
});
