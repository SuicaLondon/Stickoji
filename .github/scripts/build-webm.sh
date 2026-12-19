#!/usr/bin/env bash
set -euo pipefail

# The runner's FFmpeg generates the test clip. Ship only the static VP9 decoder.
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends ffmpeg libvpx-dev nasm zlib1g-dev
target="$PWD/apps/api/dist/ffmpeg"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

version=8.1.4
sha256=8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac
curl --fail --silent --show-error --location --retry 3 \
  "https://ffmpeg.org/releases/ffmpeg-$version.tar.xz" -o source.tar.xz
echo "$sha256  source.tar.xz" | sha256sum --check
tar -xf source.tar.xz
cd "ffmpeg-$version"
./configure --disable-autodetect --disable-debug --disable-doc --disable-network \
  --disable-ffplay --disable-ffprobe --disable-everything --enable-ffmpeg \
  --enable-protocol=file --enable-demuxer=matroska --enable-parser=vp9 \
  --enable-libvpx --enable-decoder=libvpx_vp9 --enable-filter=scale \
  --enable-zlib --enable-encoder=png --enable-muxer=image2 \
  --pkg-config-flags=--static --extra-ldflags=-static
make -j"$(nproc)" ffmpeg
if readelf -d ffmpeg | grep -q NEEDED; then
  echo "::error::The WebM decoder must be statically linked."
  exit 1
fi
# Record the actual build configuration and license in the build log.
./ffmpeg -version
./ffmpeg -hide_banner -L
install -Dm755 ffmpeg "$target"
