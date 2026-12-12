#!/bin/sh
# Satoshi (ITF Free Font License) may be embedded in the app but not
# redistributed from a public repo, so each checkout fetches its own copy.
set -e
cd "$(dirname "$0")/.."
[ -f src/assets/fonts/Satoshi-Bold.woff2 ] && exit 0
tmp=$(mktemp -d)
curl -sSL -o "$tmp/s.zip" https://api.fontshare.com/v2/fonts/download/satoshi
unzip -qo "$tmp/s.zip" -d "$tmp"
mkdir -p src/assets/fonts
for w in Regular Medium Bold; do cp "$tmp/Satoshi_Complete/Fonts/WEB/fonts/Satoshi-$w.woff2" src/assets/fonts/; done
rm -rf "$tmp"
