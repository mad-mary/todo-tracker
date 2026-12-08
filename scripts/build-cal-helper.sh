#!/bin/sh
# 맥 캘린더 도우미를 universal 바이너리로 빌드한다
set -e
cd "$(dirname "$0")/.."
mkdir -p build/bin
swiftc -O -target arm64-apple-macos12 native/cal-helper.swift -o build/bin/cal-helper-arm64
swiftc -O -target x86_64-apple-macos12 native/cal-helper.swift -o build/bin/cal-helper-x64
lipo -create build/bin/cal-helper-arm64 build/bin/cal-helper-x64 -output build/bin/cal-helper
rm build/bin/cal-helper-arm64 build/bin/cal-helper-x64
codesign -s - -f build/bin/cal-helper >/dev/null 2>&1 || true
