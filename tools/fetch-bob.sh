#!/bin/bash
# Download Defold's command-line builder (bob.jar) into tools/bob.jar.
#
# ThreeFold pins the Defold version: the compiled resources, shaders and the
# runtime are written for it, and its SHA-256 is part of every build manifest.
# bob.jar is not committed (it is ~230 MB); run this once after cloning.
#
#   tools/fetch-bob.sh            # the pinned version
#   DEFOLD_VERSION=x.y.z tools/fetch-bob.sh   # another version (unverified)
set -euo pipefail

PINNED_VERSION="1.14.2"
PINNED_SHA256="360254ced485cd1ed35c56143acefc3954ee3753745e110699643c9fc9cdf7c9"

VERSION="${DEFOLD_VERSION:-$PINNED_VERSION}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$DIR/bob.jar"
URL="https://github.com/defold/defold/releases/download/${VERSION}/bob.jar"

sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

if [ -f "$DEST" ] && [ "$VERSION" = "$PINNED_VERSION" ] && [ "$(sha256 "$DEST")" = "$PINNED_SHA256" ]; then
  echo "tools/bob.jar is already Defold $VERSION"; exit 0
fi

echo "downloading bob.jar for Defold $VERSION"
TMP="$(mktemp "$DIR/bob.jar.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
curl -fL --progress-bar -o "$TMP" "$URL"

if [ "$VERSION" = "$PINNED_VERSION" ]; then
  GOT="$(sha256 "$TMP")"
  if [ "$GOT" != "$PINNED_SHA256" ]; then
    echo "fetch-bob: SHA-256 mismatch (expected $PINNED_SHA256, got $GOT)" >&2; exit 1
  fi
else
  echo "warning: Defold $VERSION is not the pinned version ($PINNED_VERSION); builds are untested" >&2
fi
mv "$TMP" "$DEST"
trap - EXIT
echo "wrote tools/bob.jar (Defold $VERSION)"
