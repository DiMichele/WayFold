#!/bin/bash
# Publishes the staged relay build. Requires sudo. Restores the previous
# release if the public pages do not answer.
set -euo pipefail
SRC=/home/wayfold/tak-lab-release/dist
WEB=/var/www/transfer
STAMP=$(date -u +%Y%m%d%H%M%S)
REL="$WEB/releases/$STAMP"
PREV=$(readlink -f "$WEB/current")
echo "Previous release: $PREV"
sudo mkdir -p "$REL"
sudo cp -a "$SRC/." "$REL/"
sudo chown -R root:www-data "$REL"
sudo find "$REL" -type d -exec chmod 755 {} \;
sudo find "$REL" -type f -exec chmod 644 {} \;
TMP="$WEB/.current-$STAMP"
sudo rm -f "$TMP"
sudo ln -s "$REL" "$TMP"
sudo mv -Tf "$TMP" "$WEB/current"
rollback() {
  echo "Smoke test failed; restoring $PREV" >&2
  RB="$WEB/.rollback-$STAMP"
  sudo rm -f "$RB"
  sudo ln -s "$PREV" "$RB"
  sudo mv -Tf "$RB" "$WEB/current"
  sudo nginx -t
  sudo systemctl reload nginx
}
sudo nginx -t
sudo systemctl reload nginx
fail=0
for url in \
  "https://transfer.wayfold.xyz/" \
  "https://transfer.wayfold.xyz/send/" \
  "https://transfer.wayfold.xyz/receive/" \
  "https://wayfold.xyz/"
do
  if ! curl --fail --silent --show-error --retry 4 --retry-delay 2 --output /dev/null "$url"; then
    fail=1
    break
  fi
done
if [ "$fail" -ne 0 ]; then
  rollback
  exit 1
fi
grep -q lab-sim-01 "$REL"/assets/main-*.js
echo "Published $REL"
echo "Rollback target: $PREV"
