# Natively Community

Ask questions about screenshots and meetings, then continue the conversation in the desktop overlay. For example, take a screenshot of a coding problem, choose **Analyze shot**, and ask "Explain line by line." The next turn can use the original question and solution without uploading the image again.

## Install on Windows 10 or 11 (x64)

Paste this single line into **PowerShell** in a regular user account.

```powershell
irm https://raw.githubusercontent.com/CodesNiAyban/Natively/v2.0.8/install.ps1 | iex
```

This runs the [installer script](install.ps1) from this repository. It downloads the [Windows installer](https://github.com/CodesNiAyban/Natively/releases/download/v2.0.8/Natively-Windows-x64.exe), verifies its SHA-256 checksum and starts per-user setup. You can also download the installer directly. The build is unsigned, so Windows may display an unknown publisher warning. Only run software from a source you trust.

The installer includes Electron, native audio capture, SQLite with vector search, and the local embedding and intent models. No Git, Node.js, Rust or Visual Studio installation is needed to use the app.

## Groq screenshot limits

Version 2.0.8 caps each Groq screenshot response at 900 tokens to accommodate accounts with a 1,000-token output limit per minute. You can ask for more detail in a text follow-up. If you reach the rate limit, wait for it to reset before trying again.

## First launch

1. Open **Natively Community** from the Start menu. Under **Settings > AI Providers**, configure a provider with your own API key. Use a vision-capable provider for screenshots. Cloud providers may charge for use.
2. For voice features, configure a speech provider and grant the necessary microphone or screen permissions. Get permission from participants before recording or sharing meeting content.
3. For optional personalization, create and save a profile in **Settings > Personal Intelligence**. You can start an empty interview library under **RAG Context** and add your own approved facts.

No personal profile, provider keys or local chat model are included. If you use Ollama, install it and download your chosen model separately. Read [Privacy](PRIVACY.md) before using sensitive content.

## Build from source

For developers on Windows x64, use Node.js 22 with npm, Rust stable (MSVC), Python 3 and Visual Studio Build Tools with Desktop development with C++ and a Windows SDK. The model files are included in the repository.

```powershell
git clone https://github.com/CodesNiAyban/Natively.git
cd Natively
npm run setup:dev
```

The setup script installs locked npm dependencies, builds the native audio module, rebuilds SQLite for Electron and starts the development app. Later, use `npm start`. Run `npm test` for the offline test suite and `npm run package:win` for the Windows installer under `release/`. This release targets Windows x64. Other platforms have not been tested for this edition.

## Credits and license

This independent community edition derives from [Natively](https://github.com/BrdgAI/Natively/tree/ea59bcf554c485dcdef0ce50712e3bb9b2976072) by the [upstream Natively contributors](https://github.com/Natively-AI-assistant/natively-cluely-ai-assistant). Changes in 2.0.7 include screenshot follow-ups, provider routing, optional personal context, a blank interview library, disabled upstream analytics, and Windows setup. The source is distributed under the [GNU AGPL v3](LICENSE). Third-party libraries and model files retain their respective licenses.
