# Sidecamp

> Search, download and record music on your own computer.

Sidecamp is an **Electron desktop application** that finds audio on Soulseek, BitTorrent, YouTube, SoundCloud, Bandcamp and the Internet Archive, records what your computer or turntable plays, and saves everything to a local folder. It needs no account and no server.

This repository is an **npm-workspaces monorepo** hosting Sidecamp and its companion CLI:

```
apps/sidecamp        # the desktop app (this README's main subject)
apps/sidecamp-cli    # command-line version (no Electron): search and download
```

## Features

- 🔎 **Unified Search** — Search Soulseek, SoundCloud, Bandcamp, torrents and the Internet Archive (archive.org) from one bar — all sources at once ("All Platforms") or one at a time.
- 🏛️ **Internet Archive** — Search and download free/public-domain audio from archive.org.
- 🧲 **BitTorrent / WebTorrent** — Add magnet links or torrent files; download and seed from your desktop with live progress.
- 🎬 **yt-dlp Audio Ripping** — Rip audio from YouTube, SoundCloud, Bandcamp, and other platforms.
- 📂 **Files Browser** — Navigate your downloads and any local folders you add in Settings, create subfolders, and move or delete files.
- 🎙️ **Native Audio Recorder (Vinyl Mode)** — Record native OS system audio loopback or Line-In / USB turntables directly to **MP3** or **WAV** with live VU metering and automatic silence-based track splitting.
- 🖥️ **Desktop GUI** — A modern, responsive React-based interface running inside Electron, with 5 themes (dark/light/grey/nordic/nordic-dark) and a collapsible sidebar.

## Prerequisites

- **Node.js** 18+ and **npm**
- **yt-dlp** — auto-downloaded on first rip (no manual install needed)

## Quick Start

```bash
# Clone the repository
git clone https://github.com/scobru/sidecamp.git
cd sidecamp

# Install all workspaces
npm install

# Run Sidecamp in development mode (Vite + Electron)
npm run dev --workspace apps/sidecamp
```

### Running Tests

We use **Vitest** and **React Testing Library** for unit and hook testing:

```bash
# From the repo root: every workspace that has tests, single run
npm test

# Or a single workspace
npm test --workspace apps/sidecamp
npm run test:watch --workspace apps/sidecamp   # watch mode
```

### Build for production

```bash
# From the repo root: builds Sidecamp for the current host OS
npm run build --workspace apps/sidecamp
```

This compiles TypeScript, bundles the Vite frontend, and packages the Electron app via `electron-builder` into `apps/sidecamp/release/`.

`npm run build` only produces installers for **the OS you run it on** (electron-builder + native modules build for the host). Per-platform scripts (Sidecamp):

```bash
cd apps/sidecamp
npm run build:win     # NSIS installer (.exe)
npm run build:mac     # DMG (.dmg) + ZIP (.zip)  — macOS host only
npm run build:linux   # AppImage (.AppImage) + Debian (.deb)
```

> **You can't build the macOS installer on Windows or Linux** — it requires Apple tooling. To produce all three at once, use CI.

### Cross-platform releases (CI)

`.github/workflows/release.yml` builds Sidecamp on Windows, macOS, and Linux runners in parallel. Push a version tag to publish a GitHub Release with every installer attached:

```bash
git tag sidecamp-v0.36.0 && git push origin sidecamp-v0.36.0
```

Or trigger the workflow manually (`workflow_dispatch`) to just build and upload the artifacts. CI builds are unsigned (no signing certificates configured).

## Sharing and publishing

Sidecamp only works with local files. To do more with them:

- **Share files peer to peer:** use [Spore](https://github.com/scobru/spore).
- **Publish your own music:** upload it from the web interface of your [TuneCamp](https://github.com/scobru/tunecamp) instance.

## Architecture

- **Providers** (`apps/sidecamp/electron/providers/`): Soulseek, Torrent, yt-dlp, web search and the audio recorder.
- **Frontend** (`apps/sidecamp/src/`): React + Vite UI rendered inside the Electron window.

## License

MIT License — see [LICENSE](LICENSE) for details.
