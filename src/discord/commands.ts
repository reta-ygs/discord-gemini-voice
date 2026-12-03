import { REST, Routes, SlashCommandBuilder } from 'discord.js';
import { MODE_PRESETS, VOICE_OPTIONS, type BotMode } from '../config.js';

const modeChoices = (Object.keys(MODE_PRESETS) as BotMode[]).map((key) => ({
  name: `${MODE_PRESETS[key].label} (${key})`,
  value: key,
}));

const voiceChoices = VOICE_OPTIONS.map((v) => ({ name: v, value: v }));

export const commandDefinitions = [
  new SlashCommandBuilder()
    .setName('join')
    .setDescription('自分が参加しているボイスチャンネルに AI を呼びます')
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('AI の役割モード（既定: casual）')
        .addChoices(...modeChoices),
    )
    .addStringOption((opt) =>
      opt
        .setName('voice')
        .setDescription('AI の声（Gemini Live プリセット）')
        .addChoices(...voiceChoices),
    )
    .addStringOption((opt) =>
      opt.setName('topic').setDescription('今日のテーマ・お題（任意）').setMaxLength(300),
    )
    .addBooleanOption((opt) =>
      opt
        .setName('interrupt')
        .setDescription('人の発話で AI の発話を中断するか（既定: false / 最後まで言い切る）'),
    ),

  new SlashCommandBuilder()
    .setName('leave')
    .setDescription('AI をボイスチャンネルから退出させます'),

  new SlashCommandBuilder()
    .setName('mode')
    .setDescription('会話中に AI の役割モードやテーマを切り替えます')
    .addStringOption((opt) =>
      opt
        .setName('mode')
        .setDescription('切り替え先のモード')
        .setRequired(true)
        .addChoices(...modeChoices),
    )
    .addStringOption((opt) =>
      opt.setName('topic').setDescription('新しいテーマ・お題（任意）').setMaxLength(300),
    ),

  new SlashCommandBuilder()
    .setName('say')
    .setDescription('テキストで AI に指示やカンペを送って喋らせます')
    .addStringOption((opt) =>
      opt
        .setName('text')
        .setDescription('AI への指示や問いかけ（例: 次の話題に振って！）')
        .setRequired(true)
        .setMaxLength(500),
    ),

  new SlashCommandBuilder()
    .setName('mute')
    .setDescription('AI の聞き取りを一時停止します（トークン節約・人間だけで話したい時）'),

  new SlashCommandBuilder()
    .setName('unmute')
    .setDescription('AI の聞き取りを再開します'),

  new SlashCommandBuilder()
    .setName('reset')
    .setDescription('AI の会話履歴をリセットしてセッションを張り直します（長時間利用時の節約に）'),

  new SlashCommandBuilder()
    .setName('status')
    .setDescription('現在の AI の接続状態とモードを確認します'),
];

export async function registerCommands(params: {
  token: string;
  applicationId: string;
  guildId?: string;
}): Promise<void> {
  const rest = new REST({ version: '10' }).setToken(params.token);
  const body = commandDefinitions.map((cmd) => cmd.toJSON());

  if (params.guildId) {
    await rest.put(Routes.applicationGuildCommands(params.applicationId, params.guildId), {
      body,
    });
    console.log(`[Discord] Registered ${body.length} guild commands (guild=${params.guildId}).`);
  } else {
    await rest.put(Routes.applicationCommands(params.applicationId), { body });
    console.log(`[Discord] Registered ${body.length} global commands.`);
  }
}
