import { describe, expect, it } from 'vitest';
import { MODE_PRESETS, VOICE_OPTIONS } from '../config.js';
import { commandDefinitions } from './commands.js';

describe('Discord slash command definitions', () => {
  it('defines all expected slash commands', () => {
    const names = commandDefinitions.map((cmd) => cmd.toJSON().name);
    expect(names).toEqual(['join', 'leave', 'mode', 'say', 'mute', 'unmute', 'reset', 'status']);
  });

  it('exposes all mode presets and voice options on /join', () => {
    const joinCmd = commandDefinitions.find((cmd) => cmd.name === 'join')?.toJSON();
    expect(joinCmd).toBeDefined();

    const modeOption = joinCmd?.options?.find((opt) => opt.name === 'mode');
    const voiceOption = joinCmd?.options?.find((opt) => opt.name === 'voice');

    expect(modeOption && 'choices' in modeOption ? modeOption.choices?.map((c) => c.value) : []).toEqual(
      Object.keys(MODE_PRESETS),
    );
    expect(
      voiceOption && 'choices' in voiceOption ? voiceOption.choices?.map((c) => c.value) : [],
    ).toEqual([...VOICE_OPTIONS]);
  });

  it('marks required options on /mode and /say', () => {
    const modeCmd = commandDefinitions.find((cmd) => cmd.name === 'mode')?.toJSON();
    const sayCmd = commandDefinitions.find((cmd) => cmd.name === 'say')?.toJSON();

    const modeOption = modeCmd?.options?.find((opt) => opt.name === 'mode');
    const textOption = sayCmd?.options?.find((opt) => opt.name === 'text');

    expect(modeOption?.required).toBe(true);
    expect(textOption?.required).toBe(true);
  });
});
