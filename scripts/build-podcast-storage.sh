#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C

if [[ $# != 4 ]]; then
  echo "Usage: bash $0 OUTPUT_DIR //HOST/MUSIC_SHARE SERVICE_UID SERVICE_GID" >&2
  exit 2
fi

output=$1
share=$2
uid=$3
gid=$4
if [[ ! $share =~ ^//[a-zA-Z0-9][a-zA-Z0-9.-]*/[a-zA-Z0-9][a-zA-Z0-9._-]*$ ||
      ! $uid =~ ^[1-9][0-9]{0,9}$ || ! $gid =~ ^[1-9][0-9]{0,9}$ ]]; then
  echo 'Expected a CIFS share root and a non-root service UID and GID.' >&2
  exit 2
fi

templates=$(cd "$(dirname "$0")/../ops/systemd" && pwd)
mount_unit=var-lib-sonuvi-music-Podcasts.mount
drop_in=sonuvi-api.service.d/60-podcast-storage.conf

mkdir -- "$output"
mkdir -- "$output/sonuvi-api.service.d"
sed -e "s|@MUSIC_SHARE@|$share|" -e "s|@SERVICE_UID@|$uid|" -e "s|@SERVICE_GID@|$gid|" \
  "$templates/$mount_unit.in" > "$output/$mount_unit"
cp -- "$templates/$drop_in" "$output/$drop_in"
