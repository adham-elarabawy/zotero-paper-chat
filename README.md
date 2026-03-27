# Zotero Paper Chat

A Zotero 8 plugin that adds an AI-powered chat panel to the PDF reader, letting you ask questions about papers using Claude or OpenAI.

## Features

- Ask questions about the paper you're reading directly in Zotero
- Supports **Claude** (Sonnet, Opus, Haiku) and **OpenAI** (GPT-4o, GPT-4o Mini)
- Provider and model selection available per-session
- Resizable chat panel that lives inside the PDF reader
- Settings managed via Zotero's built-in Preferences (Edit → Preferences → Paper Chat)

## Installation

1. Download `paper-chat.xpi` from [Releases](../../releases)
2. In Zotero: **Tools → Add-ons → gear icon → Install Add-on From File**
3. Select the `.xpi` file and restart Zotero

## Setup

1. Go to **Edit → Preferences → Paper Chat**
2. Enter your API key for Claude and/or OpenAI
3. Choose your default provider and model

Get API keys:
- Claude: https://console.anthropic.com/
- OpenAI: https://platform.openai.com/api-keys

## Usage

1. Open any PDF in Zotero's reader
2. Click the **"Ask AI"** button in the reader toolbar
3. Select provider and model near the send button
4. Type a question and press **Ctrl+Enter** or click **Send**

> If text extraction fails, right-click the PDF item → **Index Item**, then try again.

## Development

```bash
git clone https://github.com/adham/zotero-paper-chat
cd zotero-paper-chat
npm run build   # produces paper-chat.xpi
```

**Hot-ish reload** — after the first GUI install, create a symlink so rebuilding updates the installed XPI:
```bash
ln -sf "$(pwd)/paper-chat.xpi" \
  ~/Library/Application\ Support/Zotero/Profiles/*.default/extensions/paper-chat@zotero-plugin.xpi
```
Then reinstall via GUI once. Subsequent changes: `npm run build` → reinstall XPI.

## License

MIT
