#!/bin/bash
# 在暫存目錄組裝與驗證，成功後才換掉可執行的 App。
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC_DIR="$(dirname "$APP_DIR")"
OUT_APP="$(dirname "$SRC_DIR")/Circuit Studio.app"
BUILD="$APP_DIR/.build"
mkdir -p "$BUILD"
STAGE="$(mktemp -d "$BUILD/stage.XXXXXX")"
STAGED_APP="$STAGE/Circuit Studio.app"
CONTENTS="$STAGED_APP/Contents"
mkdir -p "$CONTENTS/MacOS" "$CONTENTS/Resources/web"
trap 'if [[ ! -e "$STAGE/previous" ]]; then rm -rf "$STAGE"; fi' EXIT

echo "▸ Building the macOS app"
swiftc -O -target "$(uname -m)-apple-macos12.0" -framework Cocoa -framework WebKit \
  "$APP_DIR/main.swift" -o "$CONTENTS/MacOS/CircuitStudio"

echo "▸ Rendering app and document icons"
swiftc -framework Cocoa "$APP_DIR/icons.swift" -o "$STAGE/icons"
"$STAGE/icons" "$CONTENTS/Resources"

echo "▸ Assembling app bundle"
cp "$APP_DIR/Info.plist" "$CONTENTS/"
mkdir -p "$CONTENTS/Resources/web/app"
cp "$APP_DIR/icon.svg" "$CONTENTS/Resources/web/app/"
cp "$SRC_DIR/index.html" "$CONTENTS/Resources/web/"
cp -R "$SRC_DIR/css" "$SRC_DIR/js" "$CONTENTS/Resources/web/"

echo "▸ Signing and verifying"
codesign --force --deep -s - "$STAGED_APP"
codesign --verify --strict --deep "$STAGED_APP"
if [[ -e "$OUT_APP" ]]; then mv "$OUT_APP" "$STAGE/previous"; fi
if ! mv "$STAGED_APP" "$OUT_APP"; then
  if [[ -e "$STAGE/previous" ]]; then mv "$STAGE/previous" "$OUT_APP"; fi
  exit 1
fi
if [[ -d "$STAGE/previous" ]]; then rm -rf "$STAGE/previous"; fi
echo "Built $OUT_APP"
