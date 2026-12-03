import {
  Client,
  Events,
  GatewayIntentBits,
  GuildMember,
  MessageFlags,
  type ChatInputCommandInteraction,
} from 'discord.js';
import {
  MODE_PRESETS,
  loadConfig,
  type BotMode,
  type GeminiVoice,
} from './config.js';
import { registerCommands } from './discord/commands.js';
import { VoiceBridge } from './discord/voiceBridge.js';

const config = loadConfig();

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

const bridges = new Map<string, VoiceBridge>();

async function handleJoin(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guildId || !(interaction.member instanceof GuildMember)) {
    await interaction.reply({
      content: 'サーバー内のチャンネルから実行してください。',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const voiceChannel = interaction.member.voice.channel;
  if (!voiceChannel) {
    await interaction.reply({
      content: '先にボイスチャンネルに参加してから `/join` を実行してください。',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const mode = (interaction.options.getString('mode') as BotMode | null) ?? 'casual';
  const voice =
    (interaction.options.getString('voice') as GeminiVoice | null) ?? config.defaultVoice;
  const topic = interaction.options.getString('topic') ?? undefined;
  const allowInterruption =
    interaction.options.getBoolean('interrupt') ?? config.allowInterruption;

  await interaction.deferReply();

  // Replace existing bridge in this guild if already connected
  const existing = bridges.get(interaction.guildId);
  if (existing) {
    existing.destroy();
  }

  const guildId = interaction.guildId;
  const bridge = new VoiceBridge({
    config,
    channel: voiceChannel,
    mode,
    voice,
    topic,
    allowInterruption,
    onDestroy: () => {
      if (bridges.get(guildId) === bridge) {
        bridges.delete(guildId);
      }
    },
  });

  bridges.set(guildId, bridge);

  try {
    await bridge.start();
    const topicLine = topic ? `\n- **テーマ**: ${topic}` : '';
    await interaction.editReply(
      [
        `🎙️ **${voiceChannel.name}** に参加しました！`,
        `- **モード**: ${MODE_PRESETS[mode].label} (\`${mode}\`)`,
        `- **声**: \`${voice}\``,
        `- **割り込み中断**: ${allowInterruption ? 'ON（人の発話で中断）' : 'OFF（最後まで言い切る）'}${topicLine}`,
        '話しかけるか、`/say` でカンペを送ってみてください。',
      ].join('\n'),
    );
  } catch (err) {
    bridge.destroy();
    console.error('[Discord] Failed to join voice channel:', err);
    await interaction.editReply(
      `接続に失敗しました: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function handleInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  const guildId = interaction.guildId;
  if (!guildId) return;

  switch (interaction.commandName) {
    case 'join':
      await handleJoin(interaction);
      return;

    case 'leave': {
      const bridge = bridges.get(guildId);
      if (!bridge) {
        await interaction.reply({
          content: '現在ボイスチャンネルに参加していません。',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      bridge.destroy();
      await interaction.reply('👋 ボイスチャンネルから退出しました。');
      return;
    }

    case 'mode': {
      const bridge = bridges.get(guildId);
      if (!bridge) {
        await interaction.reply({
          content: '先に `/join` でボイスチャンネルに呼んでください。',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const mode = interaction.options.getString('mode', true) as BotMode;
      const topic = interaction.options.getString('topic') ?? undefined;
      await interaction.deferReply();
      await bridge.switchMode(mode, topic);
      const topicLine = topic ? `（テーマ: ${topic}）` : '';
      await interaction.editReply(
        `🔄 モードを **${MODE_PRESETS[mode].label}** に切り替えました${topicLine}。`,
      );
      return;
    }

    case 'say': {
      const bridge = bridges.get(guildId);
      if (!bridge) {
        await interaction.reply({
          content: '先に `/join` でボイスチャンネルに呼んでください。',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const text = interaction.options.getString('text', true);
      bridge.sendText(text);
      await interaction.reply({
        content: `💬 カンペを送信しました: 「${text}」`,
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    case 'mute': {
      const bridge = bridges.get(guildId);
      if (!bridge) {
        await interaction.reply({
          content: '現在ボイスチャンネルに参加していません。',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      bridge.setMuted(true);
      await interaction.reply('🔇 AI の聞き取りを一時停止しました（`/unmute` で再開）。');
      return;
    }

    case 'unmute': {
      const bridge = bridges.get(guildId);
      if (!bridge) {
        await interaction.reply({
          content: '現在ボイスチャンネルに参加していません。',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      bridge.setMuted(false);
      await interaction.reply('🎧 AI の聞き取りを再開しました。');
      return;
    }

    case 'reset': {
      const bridge = bridges.get(guildId);
      if (!bridge) {
        await interaction.reply({
          content: '現在ボイスチャンネルに参加していません。',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply();
      await bridge.resetSession();
      await interaction.editReply('🧹 会話履歴をリセットしてセッションを張り直しました。');
      return;
    }

    case 'status': {
      const bridge = bridges.get(guildId);
      if (!bridge) {
        await interaction.reply({
          content: '現在ボイスチャンネルに参加していません。',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      const state = bridge.getState();
      const elapsedMin = Math.floor((Date.now() - state.connectedAt.getTime()) / 60_000);
      await interaction.reply({
        content: [
          `📡 **接続中**: ${state.channelName}`,
          `- **モード**: ${MODE_PRESETS[state.mode].label} (\`${state.mode}\`)`,
          `- **声**: \`${state.voice}\``,
          `- **割り込み中断**: ${state.allowInterruption ? 'ON' : 'OFF'}`,
          `- **聞き取り**: ${state.muted ? '一時停止中 (muted)' : '有効'}`,
          `- **経過時間**: 約 ${elapsedMin} 分`,
          ...(state.topic ? [`- **テーマ**: ${state.topic}`] : []),
        ].join('\n'),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[Discord] Logged in as ${readyClient.user.tag}`);
  try {
    await registerCommands({
      token: config.discordToken,
      applicationId: readyClient.user.id,
      guildId: config.discordGuildId,
    });
  } catch (err) {
    console.error('[Discord] Failed to register slash commands:', err);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;
  try {
    await handleInteraction(interaction);
  } catch (err) {
    console.error(`[Discord] Command /${interaction.commandName} failed:`, err);
    const message = `エラーが発生しました: ${err instanceof Error ? err.message : String(err)}`;
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(message).catch(() => {});
    } else {
      await interaction.reply({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

client.on(Events.VoiceStateUpdate, (oldState, newState) => {
  const guildId = oldState.guild.id || newState.guild.id;
  const bridge = bridges.get(guildId);
  bridge?.checkAutoLeave();
});

function shutdown(signal: string): void {
  console.log(`[System] Received ${signal}, shutting down...`);
  for (const bridge of bridges.values()) {
    bridge.destroy();
  }
  bridges.clear();
  client.destroy();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

client.login(config.discordToken).catch((err) => {
  console.error('[Discord] Login failed:', err);
  process.exit(1);
});
