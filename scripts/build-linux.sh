#!/usr/bin/env bash
# Builds the Linux AppImage and .deb inside WSL Ubuntu (run: wsl -e bash scripts/build-linux.sh).
# Needs once: sudo apt-get install -y build-essential curl wget file pkg-config patchelf \
#   libwebkit2gtk-4.1-dev libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev \
#   gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-libav
# and Rust via rustup. Builds from a clone in ~/folio-build (Windows node_modules do not work on Linux).
set -e
SRC="$(cd "$(dirname "$0")/.." && pwd)"
if [ ! -d ~/folio-build/.git ]; then git clone -q "$SRC" ~/folio-build; fi
cd ~/folio-build
git pull -q "$SRC" HEAD
npm ci --no-audit --no-fund
source ~/.cargo/env
export APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=true
npx tauri build --bundles appimage,deb
B=src-tauri/target/release/bundle
mkdir -p "$SRC/release/linux"
cp "$B/appimage/"*.AppImage "$B/deb/"*.deb "$SRC/release/linux/"
echo "Fertig: $SRC/release/linux"
