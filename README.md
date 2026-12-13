# Sidecamp

> The standalone desktop companion app for [TuneCamp](https://github.com/scobru/tunecamp).

Sidecamp is an **Electron desktop application** that handles all P2P content acquisition and peer file-sharing for TuneCamp instances — keeping the core server clean and fully compliant.

This repository is an **npm-workspaces monorepo** hosting Sidecamp and its companion CLI:

```
apps/sidecamp        # the TuneCamp companion app (this README's main subject)
apps/sidecamp-cli    # headless CLI client for Sidecamp (no Electron): search/download/upload/peer daemon
```

## Why Sidecamp?

TuneCamp's core server is a legitimate streaming platform. Features like Soulseek search, BitTorrent, and yt-dlp audio ripping carry legal grey-area risks that shouldn't live on a hosted server. Sidecamp moves all of that to your local desktop, where _you_ control what runs.

- The **server stays clean**: no P2P libraries, no download binaries, no legal exposure.
- **You keep full control**: downloads happen on your PC, then sync to your TuneCamp library.
- **Zero config networking**: Sidecamp connects _outward_ to your server via WebSocket — no port forwarding needed.

## Features

- 🔎 **Unified Search** — Search Soulseek, SoundCloud, Bandcamp, torrents, the Internet Archive (archive.org), and the TuneCamp peer network from one bar — all sources at once ("All Platforms") or one at a time.
- 🏛️ **Internet Archive** — Search and download free/public-domain audio from archive.org (ingestion moved here from the TuneCamp server).
- 🧲 **BitTorrent / WebTorrent** — Add magnet links or torrent files; download and seed from your desktop with live progress.
- 🎬 **yt-dlp Audio Ripping** — Rip audio from YouTube, SoundCloud, Bandcamp, and other platforms.
- 🌐 **Network Explorer** — Browse and download tracks shared by TuneCamp peers and the server catalog. Peer tracks also surface in the unified search and download through the server tunnel. Downloads follow what each instance actually offers: a release on sale, one published as streaming-only, or one pointing at an external store still streams, but is marked (`For sale`, `Stream only`, `External`) and its download button stays disabled.
- 📂 **Shared Files Browser** — Navigate your Downloads and shared folders, create subfolders, and move or delete files/folders — the single place to organize what you keep and share.
- 📁 **Peer File Sharing** — Share local music folders with any TuneCamp instance via a secure reverse WebSocket tunnel. Listeners can stream or download files relayed through the server.
- 🔒 **Granular Permissions** — Allow or restrict downloads per-folder. Toggle permissions in real-time.
- 📤 **Upload to TuneCamp** — Upload directly from the dedicated **Upload** tab, the **Shared Files** browser (single track or whole folder), or completed **Transfers**, with automatic server hash-matching to skip tracks already present on your TuneCamp instance.
- 🎙️ **Native Audio Recorder (Vinyl Mode)** — Record native OS system audio loopback or Line-In / USB turntables directly to **MP3** or **WAV** with live VU metering and automatic silence-based track splitting.
- 🖥️ **Desktop GUI** — A modern, responsive React-based interface running inside Electron, with 5 themes (dark/light/grey/nordic/nordic-dark) and a collapsible sidebar.
- 🎒 **Standalone Mode ("On the Go")** — Use Sidecamp without a TuneCamp account or server: search and download from all P2P/web sources, record audio, manage local files, and browse/stream public federated TuneCamp catalogs via the default public seed node (`sudorecords.scobrudot.dev`).

## Prerequisites

- **Node.js** 18+ and **npm**
- **yt-dlp** — auto-downloaded on first rip (no manual install needed)
- A **TuneCamp** instance to connect to *(optional — Sidecamp also runs in **Standalone Mode** without an account or server)*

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
git tag sidecamp-v0.35.0 && git push origin sidecamp-v0.35.0
```

Or trigger the workflow manually (`workflow_dispatch`) to just build and upload the artifacts. CI builds are unsigned (no signing certificates configured).

## Connecting to TuneCamp

1. Open Sidecamp and go to **Settings**.
2. Enter your TuneCamp instance URL (e.g. `https://your-server.com`).
3. Paste your JWT authentication token (obtainable from TuneCamp's admin panel or API).
4. Select the local directories you want to share.
5. Click **Connect** — Sidecamp establishes a reverse WebSocket tunnel to the server.

## Architecture

```
┌─────────────┐         WebSocket Signaling         ┌──────────────────┐
│  Sidecamp   │ ◄─────── offer/answer/ICE ────────► │  TuneCamp Server │
│  (Desktop)  │                                     │  (Signaling Hub) │
└──────┬──────┘                                     └─────────┬────────┘
       │                                                      │
       │              Direct P2P DataChannel (WebRTC)         │ WebSocket
       │ ◄────────────────────────────────────────────────────┘ Signaling
       │
       ▼
 ┌───────────┐
 │ Listeners │
 └───────────┘
```

- **Providers** (`apps/sidecamp/electron/providers/`): Soulseek, Torrent, yt-dlp, Internet Archive, and network modules.
- **Uploader** (`apps/sidecamp/electron/uploader/`): Uploads files to TuneCamp.
- **Peer** (`apps/sidecamp/electron/peer/`): Reverse tunnel & WebRTC DataChannel engine for zero-config P2P file sharing.
- **Frontend** (`apps/sidecamp/src/`): React + Vite UI rendered inside the Electron window.

## Ecosystem

Sidecamp is part of the [TuneCamp ecosystem](https://github.com/scobru/tunecamp#tunecamp-ecosystem):

- [**tunecamp**](https://github.com/scobru/tunecamp) — The core self-hosted music streaming server.
- [**tunecamp-website**](https://github.com/scobru/tunecamp-website) — Landing page, community directory, and web-based community audio player.
- **Design System** — UI/design-token package has been deprecated; tokens are now inlined in app styles.
- [**sidecamp-cli**](https://github.com/scobru/sidecamp/tree/main/apps/sidecamp-cli) — Headless CLI client for Sidecamp functionality without Electron.

## License

MIT License — see [LICENSE](LICENSE) for details.
