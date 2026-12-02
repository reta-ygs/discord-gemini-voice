# discord-gemini-voice

Discord のボイスチャンネルで、複数人＋ **Gemini Live API**（Native Audio）とリアルタイムに会話するための Bot です。
雑談・ミーティングのファシリテーション・社内ラジオのゲストなどの用途を想定しています。

## 主な機能

- **複数人音声のリアルタイムミキシング**: 20ms フレーム単位で発話中のメンバーの音声をミックスして Gemini Live API（16kHz mono PCM）へ送信
- **無音時の送信スキップ**: 誰も喋っていない間は送信しない（発話終了後の 300ms テールのみ送信）ため入力トークンを節約
- **割り込み（Barge-in）対応**: 人間が話しかけて Gemini 側が `interrupted` を返した瞬間に再生バッファを破棄
- **役割モード切替**: `casual`（雑談）/ `facilitator`（ファシリテーター）/ `radio`（社内ラジオゲスト）
- **テキストカンペ（`/say`）**: 画面から AI にこっそり進行指示を送れる（他の人には見えない Ephemeral 応答）
- **自動退出**: ボイスチャンネルから人間が全員いなくなると一定時間後（既定 15 秒）に自動退出してセッションを閉じる
- **DAVE (E2EE) 対応**: `@discordjs/voice` v0.19+ と `@snazzah/davey` に対応

## セットアップ手順

### 1. Discord Bot の作成

1. [Discord Developer Portal](https://discord.com/developers/applications) で **New Application** を作成
2. **Bot** タブで Token を発行し、控えておく（`DISCORD_TOKEN`）
3. **OAuth2 → URL Generator** で以下を選択して生成された URL から社内サーバーに招待:
   - Scopes: `bot`, `applications.commands`
   - Bot Permissions: `Connect`, `Speak`, `Use Voice Activity`, `View Channels`, `Send Messages`

### 2. Gemini API キーの用意（Google AI Ultra クレジットを使う場合）

1. [Google AI Studio](https://aistudio.google.com/) を開く
2. Billing / Google Developer Program の特典画面から、Google AI Ultra 付属の月次開発者クレジット（$40/月〜）を Google Cloud 請求先アカウントに紐づけて有効化（*"Auto-apply future Google Developer Program credits"* を ON にすると毎月自動適用されます）
3. 請求先に紐づいたプロジェクトで **API キー** を発行（`GEMINI_API_KEY`）

### 3. ローカル起動

```bash
cp .env.example .env
# .env に DISCORD_TOKEN と GEMINI_API_KEY（開発中は DISCORD_GUILD_ID も推奨）を設定

npm install
npm run dev
```

ビルドして本番起動する場合:

```bash
npm run build
npm start
```

## スラッシュコマンド

| コマンド | 説明 |
| :--- | :--- |
| `/join [mode] [voice] [topic]` | 自分が参加中の VC に AI を呼ぶ（モード・声・テーマ指定可） |
| `/leave` | AI を VC から退出させる |
| `/mode <mode> [topic]` | 通話中に役割モードやテーマを切り替える |
| `/say <text>` | テキストで AI に指示・カンペを送って喋らせる |
| `/mute` / `/unmute` | AI の聞き取りを一時停止 / 再開（トークン節約や人間だけで話したい時に） |
| `/reset` | 会話履歴をリセットしてセッションを張り直す（長時間利用時のコスト節約） |
| `/status` | 現在の接続状態・経過時間・モードを確認 |

## テスト・型チェック

```bash
npm run typecheck
npm test
npm run build
```
