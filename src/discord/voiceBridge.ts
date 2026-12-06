import { PassThrough } from 'node:stream';
import {
  AudioPlayerStatus,
  EndBehaviorType,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
  type AudioPlayer,
  type VoiceConnection,
} from '@discordjs/voice';
import type { VoiceBasedChannel } from 'discord.js';
import prism from 'prism-media';
import { MultiSpeakerMixer } from '../audio/mixer.js';
import { mono24kToStereo48k } from '../audio/pcm.js';
import {
  buildSystemInstruction,
  type AppConfig,
  type BotMode,
  type GeminiVoice,
} from '../config.js';
import { GeminiLiveSession } from '../gemini/liveSession.js';

export interface VoiceBridgeState {
  channelId: string;
  channelName: string;
  mode: BotMode;
  voice: GeminiVoice;
  topic?: string;
  allowInterruption: boolean;
  muted: boolean;
  connectedAt: Date;
}

export class VoiceBridge {
  private readonly config: AppConfig;
  private readonly channel: VoiceBasedChannel;
  private readonly onDestroy: () => void;

  private connection: VoiceConnection | null = null;
  private player: AudioPlayer;
  private outputStream: PassThrough | null = null;
  private mixer: MultiSpeakerMixer;
  private gemini: GeminiLiveSession | null = null;
  private activeReceivers = new Set<string>();
  private autoLeaveTimer: NodeJS.Timeout | null = null;
  private destroyed = false;

  private mode: BotMode;
  private voice: GeminiVoice;
  private topic?: string;
  private readonly allowInterruption: boolean;
  private readonly connectedAt = new Date();

  constructor(params: {
    config: AppConfig;
    channel: VoiceBasedChannel;
    mode: BotMode;
    voice: GeminiVoice;
    topic?: string;
    allowInterruption: boolean;
    onDestroy: () => void;
  }) {
    this.config = params.config;
    this.channel = params.channel;
    this.mode = params.mode;
    this.voice = params.voice;
    this.topic = params.topic;
    this.allowInterruption = params.allowInterruption;
    this.onDestroy = params.onDestroy;

    this.player = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Play },
    });

    this.player.on('error', (err) => {
      console.error(`[Discord] AudioPlayer error in guild ${this.channel.guild.id}:`, err);
      this.resetOutputStream();
    });

    this.mixer = new MultiSpeakerMixer(
      (pcm16kMono) => {
        this.gemini?.sendAudioPcm16k(pcm16kMono);
      },
      this.config.silenceDurationMs + 200,
    );
  }

  getState(): VoiceBridgeState {
    return {
      channelId: this.channel.id,
      channelName: this.channel.name,
      mode: this.mode,
      voice: this.voice,
      topic: this.topic,
      allowInterruption: this.allowInterruption,
      muted: this.mixer.isMuted(),
      connectedAt: this.connectedAt,
    };
  }

  async start(): Promise<void> {
    this.connection = joinVoiceChannel({
      channelId: this.channel.id,
      guildId: this.channel.guild.id,
      adapterCreator: this.channel.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: false,
    });

    this.connection.on(VoiceConnectionStatus.Disconnected, async () => {
      if (this.destroyed || !this.connection) return;
      try {
        await Promise.race([
          entersState(this.connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(this.connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        console.log(`[Discord] Disconnected from guild ${this.channel.guild.id}, cleaning up.`);
        this.destroy();
      }
    });

    await entersState(this.connection, VoiceConnectionStatus.Ready, 20_000);

    this.connection.subscribe(this.player);
    this.resetOutputStream();
    this.attachReceiver();
    this.mixer.start();

    await this.openGeminiSession();
  }

  private async openGeminiSession(): Promise<void> {
    this.gemini?.close();

    const session = new GeminiLiveSession({
      apiKey: this.config.geminiApiKey,
      model: this.config.geminiModel,
      voice: this.voice,
      systemInstruction: buildSystemInstruction(this.mode, this.topic),
      allowInterruption: this.allowInterruption,
      silenceDurationMs: this.config.silenceDurationMs,
      prefixPaddingMs: this.config.prefixPaddingMs,
      onAudio: (pcm24kMono) => {
        if (this.destroyed) return;
        const pcm48kStereo = mono24kToStereo48k(pcm24kMono);
        if (!this.outputStream || this.outputStream.destroyed) {
          this.resetOutputStream();
        }
        this.outputStream?.write(pcm48kStereo);
      },
      onInterrupted: () => {
        // Drop any buffered AI speech immediately when a human interrupts
        this.resetOutputStream();
      },
      onClose: (reason) => {
        if (this.destroyed) return;
        console.warn(`[Bridge] Gemini session closed unexpectedly (${reason}). Reconnecting...`);
        setTimeout(() => {
          if (!this.destroyed) {
            this.openGeminiSession().catch((err) => {
              console.error('[Bridge] Failed to reconnect Gemini session:', err);
            });
          }
        }, 1500);
      },
    });

    this.gemini = session;
    await session.connect();
  }

  private resetOutputStream(): void {
    if (this.outputStream && !this.outputStream.destroyed) {
      this.outputStream.end();
    }

    const stream = new PassThrough({ highWaterMark: 1024 * 64 });
    this.outputStream = stream;

    const resource = createAudioResource(stream, {
      inputType: StreamType.Raw,
    });

    if (this.player.state.status !== AudioPlayerStatus.Idle) {
      this.player.stop(true);
    }
    this.player.play(resource);
  }

  private attachReceiver(): void {
    if (!this.connection) return;
    const receiver = this.connection.receiver;

    receiver.speaking.on('start', (userId) => {
      if (this.destroyed || this.activeReceivers.has(userId)) return;

      const member = this.channel.guild.members.cache.get(userId);
      if (member?.user.bot) return;

      this.activeReceivers.add(userId);

      const opusStream = receiver.subscribe(userId, {
        end: {
          behavior: EndBehaviorType.AfterSilence,
          duration: 500,
        },
      });

      const decoder = new prism.opus.Decoder({
        rate: 48000,
        channels: 2,
        frameSize: 960,
      });

      opusStream.pipe(decoder);

      decoder.on('data', (chunk: Buffer) => {
        this.mixer.pushUserPcm48kStereo(userId, chunk);
      });

      const cleanup = () => {
        this.activeReceivers.delete(userId);
        this.mixer.removeUser(userId);
        opusStream.destroy();
        decoder.destroy();
      };

      opusStream.once('end', cleanup);
      opusStream.once('close', cleanup);
      opusStream.once('error', (err) => {
        console.error(`[Discord] Opus receive error for user ${userId}:`, err);
        cleanup();
      });
      decoder.once('error', (err) => {
        console.error(`[Discord] Opus decode error for user ${userId}:`, err);
        cleanup();
      });
    });
  }

  async switchMode(mode: BotMode, topic?: string): Promise<void> {
    this.mode = mode;
    if (topic !== undefined) {
      this.topic = topic;
    }
    this.resetOutputStream();
    await this.openGeminiSession();
  }

  async resetSession(): Promise<void> {
    this.resetOutputStream();
    await this.openGeminiSession();
  }

  sendText(text: string): void {
    this.gemini?.sendText(text);
  }

  setMuted(muted: boolean): void {
    this.mixer.setMuted(muted);
  }

  checkAutoLeave(): void {
    if (this.destroyed || this.config.autoLeaveSeconds <= 0) return;

    const freshChannel = this.channel.guild.channels.cache.get(this.channel.id);
    if (!freshChannel?.isVoiceBased()) {
      this.destroy();
      return;
    }

    const humanCount = freshChannel.members.filter((m) => !m.user.bot).size;

    if (humanCount === 0) {
      if (!this.autoLeaveTimer) {
        console.log(
          `[Bridge] Voice channel "${freshChannel.name}" is empty. Auto-leaving in ${this.config.autoLeaveSeconds}s...`,
        );
        this.autoLeaveTimer = setTimeout(() => {
          console.log(`[Bridge] Auto-leaving empty voice channel "${freshChannel.name}".`);
          this.destroy();
        }, this.config.autoLeaveSeconds * 1000);
      }
    } else if (this.autoLeaveTimer) {
      clearTimeout(this.autoLeaveTimer);
      this.autoLeaveTimer = null;
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    if (this.autoLeaveTimer) {
      clearTimeout(this.autoLeaveTimer);
      this.autoLeaveTimer = null;
    }

    this.mixer.stop();
    this.gemini?.close();
    this.gemini = null;

    if (this.outputStream && !this.outputStream.destroyed) {
      this.outputStream.end();
    }
    this.outputStream = null;

    this.player.stop(true);

    try {
      this.connection?.destroy();
    } catch {
      // ignore destroy errors
    }
    this.connection = null;
    this.activeReceivers.clear();
    this.onDestroy();
  }
}
