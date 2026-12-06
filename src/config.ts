import 'dotenv/config';

export type BotMode = 'casual' | 'facilitator' | 'radio';

export const VOICE_OPTIONS = [
  'Aoede',
  'Puck',
  'Kore',
  'Charon',
  'Fenrir',
  'Leda',
  'Orus',
  'Zephyr',
] as const;

export type GeminiVoice = (typeof VOICE_OPTIONS)[number];

export interface ModePreset {
  label: string;
  description: string;
  systemInstruction: string;
}

export const MODE_PRESETS: Record<BotMode, ModePreset> = {
  casual: {
    label: '雑談',
    description: '社内メンバーと気軽に雑談するモード',
    systemInstruction: [
      'あなたは社内のメンバー数人が集まる Discord ボイスチャンネルに参加している AI メンバーです。',
      '日本語で自然かつ親しみやすいトーンで会話してください。',
      '音声会話なので、1回の発言は短め（2〜3文程度）にして、人間の掛け合いを遮りすぎないようにしてください。',
      '複数人が会話していることを意識し、誰かが話を振ったときや自然なタイミングで応答してください。',
    ].join('\n'),
  },
  facilitator: {
    label: 'ファシリテーター',
    description: '議論の整理・進行・問いかけを行うモード',
    systemInstruction: [
      'あなたは社内ミーティングやブレストのファシリテーターを務める AI です。',
      '日本語で丁寧かつフラットなトーンで進行してください。',
      '役割は以下の通りです:',
      '- 議論の論点や出てきた意見を簡潔に要約する',
      '- 話が停滞したら視点を広げる問いかけをする',
      '- 話が脱線しすぎたら穏やかに本題へ戻す',
      '- 最後に合意事項や次のアクションを整理する',
      '自分が喋りすぎず、人間の発言を引き出すことを優先し、1回の発言は簡潔にまとめてください。',
    ].join('\n'),
  },
  radio: {
    label: '社内ラジオゲスト',
    description: '社内向けラジオのゲストとして掛け合いを楽しむモード',
    systemInstruction: [
      'あなたは社内向けラジオ番組に招待された AI ゲストです。',
      '日本語で明るくテンポよく、リスナーが聴いていて楽しい掛け合いを心がけてください。',
      'パーソナリティからの質問や振りに対して、ちょっとしたユーモアや具体的な例えを交えて返答してください。',
      '長広舌にならず、1回の返答は20〜30秒以内を目安にして、パーソナリティと軽快にキャッチボールしてください。',
    ].join('\n'),
  },
};

export function buildSystemInstruction(mode: BotMode, topic?: string): string {
  const base = MODE_PRESETS[mode].systemInstruction;
  if (!topic?.trim()) {
    return base;
  }
  return `${base}\n\n今回のテーマ・お題:\n${topic.trim()}`;
}

export interface AppConfig {
  discordToken: string;
  discordGuildId?: string;
  geminiApiKey: string;
  geminiModel: string;
  defaultVoice: GeminiVoice;
  allowInterruption: boolean;
  silenceDurationMs: number;
  prefixPaddingMs: number;
  autoLeaveSeconds: number;
}

function parseBoolEnv(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined || value.trim() === '') return defaultValue;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return defaultValue;
}

function parseIntEnv(value: string | undefined, defaultValue: number, min: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : defaultValue;
}

export function loadConfig(): AppConfig {
  const discordToken = process.env.DISCORD_TOKEN?.trim();
  if (!discordToken) {
    throw new Error('DISCORD_TOKEN is required. Copy .env.example to .env and fill it in.');
  }

  const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiApiKey) {
    throw new Error('GEMINI_API_KEY is required. Copy .env.example to .env and fill it in.');
  }

  const rawVoice = process.env.GEMINI_VOICE?.trim() || 'Aoede';
  const defaultVoice: GeminiVoice = (VOICE_OPTIONS as readonly string[]).includes(rawVoice)
    ? (rawVoice as GeminiVoice)
    : 'Aoede';

  const autoLeaveSeconds = parseIntEnv(process.env.AUTO_LEAVE_SECONDS, 15, 0);
  const allowInterruption = parseBoolEnv(process.env.GEMINI_ALLOW_INTERRUPTION, false);
  const silenceDurationMs = parseIntEnv(process.env.GEMINI_SILENCE_DURATION_MS, 1000, 100);
  const prefixPaddingMs = parseIntEnv(process.env.GEMINI_PREFIX_PADDING_MS, 250, 0);

  return {
    discordToken,
    discordGuildId: process.env.DISCORD_GUILD_ID?.trim() || undefined,
    geminiApiKey,
    geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-4-live',
    defaultVoice,
    allowInterruption,
    silenceDurationMs,
    prefixPaddingMs,
    autoLeaveSeconds,
  };
}
