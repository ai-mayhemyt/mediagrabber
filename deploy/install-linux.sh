#!/usr/bin/env bash
set -euo pipefail

# MediaGrabber v2.2 — Linux Server Auto-Installer (Ubuntu/Debian)
# Usage:
#   ./deploy/install-linux.sh [--stable | --nightly]
#   RELEASE_CHANNEL=stable ./deploy/install-linux.sh

APP_DIR="${APP_DIR:-/opt/mediagrabber}"
DATA_DIR="${MEDIAGRABBER_DATA_DIR:-/var/lib/mediagrabber}"
PORT="${PORT:-3000}"
REPO_URL="${REPO_URL:-https://github.com/ai-mayhemyt/mediagrabber.git}"
DEFAULT_BRANCH="${DEFAULT_BRANCH:-mediagrabber}"
NIGHTLY_BRANCH="${NIGHTLY_BRANCH:-mediagrabber-nightly}"
RELEASE_CHANNEL="${RELEASE_CHANNEL:-}"

TARGET_USER="${SUDO_USER:-$(whoami)}"
TARGET_GROUP="$(id -gn "$TARGET_USER" 2>/dev/null || id -gn)"

for arg in "$@"; do
  case "$arg" in
    --stable|--full)
      RELEASE_CHANNEL="stable"
      ;;
    --nightly|--pre)
      RELEASE_CHANNEL="nightly"
      ;;
    -h|--help)
      echo "Usage: $0 [--stable | --nightly]"
      echo "  --stable   Track full stable releases only (${DEFAULT_BRANCH} branch, default)"
      echo "  --nightly  Track nightly pre-releases and ${NIGHTLY_BRANCH} branch"
      exit 0
      ;;
  esac
done

if [ -z "$RELEASE_CHANNEL" ]; then
  if [ -t 0 ]; then
    echo ""
    echo "Select MediaGrabber release channel:"
    echo "  1) Full Releases (Stable - recommended)"
    echo "  2) Nightly Pre-Releases"
    read -r -p "Choose [1/2] (default: 1): " channel_choice || true
    case "${channel_choice:-1}" in
      2) RELEASE_CHANNEL="nightly" ;;
      *) RELEASE_CHANNEL="stable" ;;
    esac
  else
    RELEASE_CHANNEL="stable"
  fi
fi

echo "==> Selected release channel: ${RELEASE_CHANNEL}"
echo "==> Installing system prerequisites (curl, git, ffmpeg, jq, unzip, python3, pip, venv)..."
if command -v apt-get >/dev/null 2>&1; then
  sudo apt-get update -y
  sudo apt-get install -y curl git ffmpeg jq unzip ca-certificates python3 python3-pip python3-venv
fi

if ! command -v node >/dev/null 2>&1 || [ "$(node -v | sed 's/v//' | cut -d. -f1)" -lt 20 ]; then
  echo "==> Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

echo "==> Preparing directories ($APP_DIR & $DATA_DIR)..."
sudo mkdir -p "$APP_DIR" "$DATA_DIR"
sudo chown -R "${TARGET_USER}:${TARGET_GROUP}" "$APP_DIR" "$DATA_DIR"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
APP_DIR_REAL="$(cd "$APP_DIR" && pwd -P)"

if [ -f "$SCRIPT_DIR/package.json" ] && [ "$SCRIPT_DIR" != "$APP_DIR_REAL" ]; then
  echo "==> Syncing project files from $SCRIPT_DIR to $APP_DIR..."
  tar --exclude=.git --exclude=.env --exclude=.venv --exclude=node_modules --exclude=dist --exclude=dist-server --exclude=dist-exe --exclude=dist-deb -cf - -C "$SCRIPT_DIR" . | tar -xf - -C "$APP_DIR"
  sudo chown -R "${TARGET_USER}:${TARGET_GROUP}" "$APP_DIR"
elif [ ! -f "$APP_DIR/package.json" ]; then
  echo "==> Cloning MediaGrabber from $REPO_URL..."
  if [ "$RELEASE_CHANNEL" = "nightly" ]; then
    git clone -b "$NIGHTLY_BRANCH" "$REPO_URL" "$APP_DIR" \
      || git clone -b "$DEFAULT_BRANCH" "$REPO_URL" "$APP_DIR" \
      || git clone "$REPO_URL" "$APP_DIR"
  else
    git clone -b "$DEFAULT_BRANCH" "$REPO_URL" "$APP_DIR" \
      || git clone "$REPO_URL" "$APP_DIR"
  fi
fi

cd "$APP_DIR"

if [ -d .git ]; then
  LOCAL_PKG_VER="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' package.json 2>/dev/null | head -n 1 || true)"
  if [ -n "$(git status --porcelain 2>/dev/null || true)" ]; then
    echo "==> Uncommitted local changes detected in $APP_DIR (v${LOCAL_PKG_VER:-unknown}); keeping local files without git checkout."
  else
    git fetch --all --tags || true
    if [ "$RELEASE_CHANNEL" = "stable" ]; then
      LATEST_STABLE_TAG="$(git tag --sort=-v:refname | grep -viE 'pre|nightly|rc|alpha|beta|dev' | head -n 1 || true)"
      BRANCH_PKG_VER="$(git show "origin/${DEFAULT_BRANCH}:package.json" 2>/dev/null | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1 || true)"
      TAG_VER="${LATEST_STABLE_TAG#v}"
      REMOTE_TARGET_VER="${BRANCH_PKG_VER:-$TAG_VER}"
      USE_TAG=0
      if [ -n "$LATEST_STABLE_TAG" ]; then
        if [ -z "$BRANCH_PKG_VER" ] || [ "$(printf '%s\n%s\n' "$BRANCH_PKG_VER" "$TAG_VER" | sort -V | tail -n 1)" = "$TAG_VER" ]; then
          USE_TAG=1
          REMOTE_TARGET_VER="$TAG_VER"
        fi
      fi
      if [ -n "$LOCAL_PKG_VER" ] && [ -n "$REMOTE_TARGET_VER" ] && [ "$LOCAL_PKG_VER" != "$REMOTE_TARGET_VER" ] && [ "$(printf '%s\n%s\n' "$LOCAL_PKG_VER" "$REMOTE_TARGET_VER" | sort -V | tail -n 1)" = "$LOCAL_PKG_VER" ]; then
        echo "==> Local MediaGrabber v${LOCAL_PKG_VER} is newer than origin (${REMOTE_TARGET_VER}); keeping local files."
      elif [ "$USE_TAG" -eq 1 ]; then
        echo "==> Checking out latest full release tag: $LATEST_STABLE_TAG"
        git checkout "$LATEST_STABLE_TAG" || true
      else
        echo "==> Updating ${DEFAULT_BRANCH} branch (${BRANCH_PKG_VER:-latest})..."
        git checkout "$DEFAULT_BRANCH" 2>/dev/null || true
        git pull --ff-only origin "$DEFAULT_BRANCH" 2>/dev/null || true
      fi
    else
      echo "==> Tracking nightly channel (${NIGHTLY_BRANCH} / latest nightly pre-release)..."
      git checkout "$NIGHTLY_BRANCH" 2>/dev/null \
        || git checkout -b "$NIGHTLY_BRANCH" "origin/$NIGHTLY_BRANCH" 2>/dev/null \
        || git checkout "$DEFAULT_BRANCH" 2>/dev/null \
        || true
      git pull --ff-only origin "$NIGHTLY_BRANCH" 2>/dev/null \
        || git pull --ff-only origin "$DEFAULT_BRANCH" 2>/dev/null \
        || true
    fi
  fi
fi

echo "==> Installing mandatory downloaders (yt-dlp, spotdl, gallery-dl) into ${APP_DIR}/.venv..."
VENV_DIR="${APP_DIR}/.venv"
if [ ! -x "$VENV_DIR/bin/pip" ]; then
  rm -rf "$VENV_DIR"
  python3 -m venv "$VENV_DIR" || true
fi
if [ ! -x "$VENV_DIR/bin/pip" ] && [ -x "$VENV_DIR/bin/python3" ]; then
  "$VENV_DIR/bin/python3" -m ensurepip --upgrade || true
fi
"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install --upgrade yt-dlp spotdl gallery-dl

for tool in yt-dlp spotdl gallery-dl; do
  if [ -x "$VENV_DIR/bin/$tool" ]; then
    sudo ln -sf "$VENV_DIR/bin/$tool" "/usr/local/bin/$tool"
  fi
done

for tool in ffmpeg jq yt-dlp spotdl gallery-dl; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Error: Mandatory media tool '$tool' failed to install or is not in PATH." >&2
    exit 1
  fi
done
echo "==> Verified mandatory tools: ffmpeg, jq, yt-dlp, spotdl, gallery-dl"

if [ -f "grab" ]; then
  echo "==> Installing/updating grab wrapper to /usr/local/bin/grab..."
  sudo install -m 755 grab /usr/local/bin/grab
fi
sudo mkdir -p /tmp/mediagrabber
sudo chmod 1777 /tmp/mediagrabber

if [ ! -f .env ]; then
  cat > .env <<EOF
NODE_ENV=production
PORT=${PORT}
MEDIAGRABBER_DATA_DIR=${DATA_DIR}
MEDIAGRABBER_UPDATE_CHANNEL=${RELEASE_CHANNEL}
EOF
elif grep -q '^MEDIAGRABBER_UPDATE_CHANNEL=' .env; then
  sed -i "s/^MEDIAGRABBER_UPDATE_CHANNEL=.*/MEDIAGRABBER_UPDATE_CHANNEL=${RELEASE_CHANNEL}/" .env
else
  echo "MEDIAGRABBER_UPDATE_CHANNEL=${RELEASE_CHANNEL}" >> .env
fi

echo "==> Installing Node dependencies & building MediaGrabber..."
npm install --no-package-lock --legacy-peer-deps
npm run build
npm run build:server
if [ -f "dist-server/server.cjs" ]; then
  echo "==> Installing/updating mediagrabber CLI to /usr/local/bin/mediagrabber..."
  sudo ln -sf "${APP_DIR}/dist-server/server.cjs" /usr/local/bin/mediagrabber
fi
sudo chown -R "${TARGET_USER}:${TARGET_GROUP}" "$APP_DIR" "$DATA_DIR"

if command -v systemctl >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
  echo "==> Installing systemd service (mediagrabber.service)..."
  sudo tee /etc/systemd/system/mediagrabber.service >/dev/null <<EOF
[Unit]
Description=MediaGrabber — Self-Hosted Media Ingestion, Queue & Jellyfin Companion Service
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${TARGET_USER}
WorkingDirectory=${APP_DIR}
EnvironmentFile=-${APP_DIR}/.env
Environment=NODE_ENV=production
ExecStart=${NODE_BIN} ${APP_DIR}/dist-server/server.cjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

  if command -v snap >/dev/null 2>&1 && snap list mediagrabber >/dev/null 2>&1; then
    echo "==> Stopping conflicting Snap mediagrabber daemon so systemd mediagrabber.service owns port ${PORT}..."
    sudo snap stop --disable mediagrabber 2>/dev/null || true
  fi
  if systemctl list-unit-files | grep -q '^mediagrabber\.service'; then
    sudo systemctl stop mediagrabber || true
  fi
  sudo pkill -f "dist-server/server\.cjs" 2>/dev/null || true
  sudo pkill -f "tsx server\.ts" 2>/dev/null || true
  sudo pkill -f "mediagrabber-linux-x64" 2>/dev/null || true
  if command -v fuser >/dev/null 2>&1; then
    sudo fuser -k "${PORT}/tcp" 2>/dev/null || true
  fi
  sleep 1
  sudo systemctl daemon-reload
  sudo systemctl enable mediagrabber
  sudo systemctl restart mediagrabber
  sudo systemctl status mediagrabber --no-pager || true
  sleep 2
  LIVE_HEALTH="$(curl -fsS "http://127.0.0.1:${PORT}/healthz" 2>/dev/null || true)"
  if [ -n "$LIVE_HEALTH" ]; then
    echo "==> Live /healthz response: ${LIVE_HEALTH}"
  fi
  echo "==> MediaGrabber (${RELEASE_CHANNEL} channel) is running on http://127.0.0.1:${PORT}."
  echo "==> First Run: open http://127.0.0.1:${PORT} in your browser to create your Administrator account."
else
  echo "==> systemd not detected. Start manually with: ./deploy/start.sh"
fi
