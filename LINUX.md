<div align="center">

<img src="public/logo.png" alt="MediaGrabber" width="320" />

# MediaGrabber `v2.3` — Linux & Ubuntu Guide

Complete installation, Ubuntu App Store (Snap), `.deb` package, npm CLI, `systemd`, `/usr/local/bin/grab`, and SSH/SFTP deployment guide for **Ubuntu 22.04/24.04 LTS**, **Debian 11/12**, and **Proxmox LXC**.

</div>

---

## Option 1: Automated Linux Installer (`deploy/install-linux.sh`)

Recommended for **Ubuntu Server**, **Debian**, and **Proxmox LXC** deployments into `/opt/mediagrabber` with `systemd`:

```bash
git clone -b mediagrabber https://github.com/ai-mayhemyt/mediagrabber.git /opt/mediagrabber && \
cd /opt/mediagrabber && \
sudo bash deploy/install-linux.sh --stable
```

Pass `--nightly` instead of `--stable` if you want to track `mediagrabber-nightly` pre-releases.

`install-linux.sh` mandatorily installs `ffmpeg`, `jq`, `python3`, `python3-venv`, `yt-dlp`, `spotdl`, and `gallery-dl` (linked into `/usr/local/bin/`) and starts cleanly with no pre-saved accounts so you create your own Administrator account in the Setup Guide.

Manual extractor upgrade command (optional):

```bash
/opt/mediagrabber/.venv/bin/pip install --upgrade yt-dlp spotdl gallery-dl
```

---

## Option 2: Ubuntu App Store (Snap Package)

Install directly from **[Snapcraft (`https://snapcraft.io/mediagrabber`)](https://snapcraft.io/mediagrabber)** (`core22`, strict confinement):

```bash
sudo snap install mediagrabber
sudo snap connect mediagrabber:removable-media
mediagrabber --open
```

The Snap bundles Node.js 22, FFmpeg, `jq`, `yt-dlp`, `spotdl`, `gallery-dl`, and a background daemon:
- **Launch desktop Web UI**: `mediagrabber --open` (or click **MediaGrabber** in Ubuntu Applications)
- **Background service**: `mediagrabber.daemon` (runs on port `3000`, stores data in `$SNAP_USER_COMMON` / `$SNAP_COMMON`)
- **CLI wrapper**: `mediagrabber.grab "<url>"`

### Build & Publish Snap Locally
```bash
sudo snap install snapcraft --classic
snapcraft
sudo snap install ./mediagrabber_2.3.0_amd64.snap --dangerous
snapcraft login
snapcraft upload --release=stable mediagrabber_2.3.0_amd64.snap
```

---

## Option 3: Ubuntu / Debian `.deb` Package

Build an installable `.deb` with systemd service, `/usr/bin/mediagrabber`, `/usr/local/bin/grab`, and desktop launcher icon:

```bash
npm install --no-package-lock --legacy-peer-deps
npm run build:deb
sudo apt install -y ./dist-deb/mediagrabber_2.3.0_amd64.deb
```

---

## Option 4: Global npm Package or `npx` (`mediagrabber@2.3.0`)

Install mandatory extractors once, then install or launch via npm:

```bash
sudo apt update && sudo apt install -y ffmpeg jq python3 python3-pip
python3 -m pip install --upgrade yt-dlp spotdl gallery-dl

# Option A: Install globally
sudo npm install -g mediagrabber
mediagrabber --open

# Option B: Run directly via npx
npx mediagrabber --open
```

Check version or customize port/data directory:

```bash
mediagrabber --version
MEDIAGRABBER_DATA_DIR=/var/lib/mediagrabber mediagrabber --port 3000
```

---

## Option 5: Unified Release Zip (`mediagrabber-v2.3.zip` via Download or SFTP & SSH)

1. Download **`mediagrabber-v2.3.zip`** from [GitHub Releases (`v2.3`)](https://github.com/ai-mayhemyt/mediagrabber/releases/tag/v2.3) (or in **Utilities → Server Manager → Download Bundle (.zip)**).
2. Extract and run the Linux installer over SSH:

```bash
curl -fsSL -o ~/mediagrabber-v2.3.zip https://github.com/ai-mayhemyt/mediagrabber/releases/download/v2.3/mediagrabber-v2.3.zip
sudo unzip -o ~/mediagrabber-v2.3.zip -d /opt/mediagrabber && \
cd /opt/mediagrabber && \
sudo bash deploy/install-linux.sh --stable && \
sudo systemctl restart mediagrabber && \
curl -s http://127.0.0.1:3000/healthz
```

---

## Option 6: Standalone Linux Binary (`mediagrabber-linux-x64` — No Node.js Required)

Install mandatory extractors (`sudo apt install -y ffmpeg jq python3 python3-pip && python3 -m pip install --upgrade yt-dlp spotdl gallery-dl`), then download **`mediagrabber-linux-x64`** from [GitHub Releases (`v2.3`)](https://github.com/ai-mayhemyt/mediagrabber/releases/tag/v2.3):

```bash
curl -fsSL -o mediagrabber-linux-x64 https://github.com/ai-mayhemyt/mediagrabber/releases/download/v2.3/mediagrabber-linux-x64
chmod +x mediagrabber-linux-x64
./mediagrabber-linux-x64 --port 3000 --data-dir /var/lib/mediagrabber --open
```

---

## Default Linux Paths

| Purpose | Default Location |
| --- | --- |
| Source / Binary Install | `/opt/mediagrabber` |
| Systemd Data Directory | `/var/lib/mediagrabber` (set via `MEDIAGRABBER_DATA_DIR`) |
| Snap App Data | `$SNAP_USER_COMMON/workspace` or `$SNAP_COMMON/workspace` |
| Global npm Data | `~/.local/share/mediagrabber` (or `/tmp/mediagrabber-workspace`) |
| Standalone Grab Wrapper | `/usr/local/bin/grab` |
| Systemd Unit | `/etc/systemd/system/mediagrabber.service` |

---

## Keyboard Shortcuts in the Web UI

Press **`?`** anywhere inside MediaGrabber to open the Keyboard Shortcuts reference:
- **`/`** or **`Ctrl/Cmd + K`** — Focus Global Search bar
- **`N`** — Jump to Queue & focus the URL batch box
- **`Ctrl/Cmd + Enter`** *(in URL box)* — Submit batch grab immediately
- **`1`** / **`2`** / **`3`** / **`4`** — Switch between Queue, History, Utilities, and Settings
- **`R`** — Refresh Queue, History, and Storage metrics
- **`?`** — Open Keyboard Shortcuts modal
- **`Esc`** — Close topmost modal
