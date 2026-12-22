# Sidecamp CLI

Search and download music from your terminal, without the desktop app. It needs no account and no server.

---

## 🚀 Installation & Setup

### Prerequisites
- Node.js 20+
- `npm`

### Global Installation
Inside the `apps/sidecamp-cli` directory, run:

```bash
npm install -g .
```

Verify installation:

```bash
sidecamp --help
```

---

## 🔍 Multi-Source Search & Downloading

Search across multiple providers or download the top result automatically.

### Supported Sources
- `youtube` *(default)*
- `soundcloud`
- `bandcamp`
- `archive`
- `torrent`
- `soulseek`

### Search
```bash
sidecamp search [options] <query>
```
*Options:* `-s, --source <source>` (default: `youtube`)

**Examples:**
```bash
sidecamp search "Daft Punk One More Time"
sidecamp search -s soundcloud "Aphex Twin"
```

### Quick Download Top Result (`get`)
```bash
sidecamp get [options] <query>
```

**Examples:**
```bash
sidecamp get "Radiohead Karma Police"
sidecamp get -s bandcamp "Kavinsky Nightcall"
```

---

## 📂 Local Downloads

List files downloaded to your local Sidecamp downloads folder:

```bash
sidecamp downloads
```

---

## ⚙️ Configuration

`sidecamp-cli` reads its configuration (`downloadDir`) from:
- `~/.config/sidecamp-cli/config.json` (Linux/macOS)
- `%APPDATA%/sidecamp-cli/config.json` (Windows)

Default download folder: `~/sidecamp-downloads`
