#!/usr/bin/env bash
# Disposable-only first-v2 admission fixture. It mounts immutable fixture data
# read-only and never contacts a live Server, VM, listener, or credential store.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
fixture_root="${SONUVI_FIRST_V2_FIXTURE_ROOT:-/workspace/task-fixtures/first-v2-20261205}"
dockerfile="$repo_root/test/fixtures/systemd-upgrade/Dockerfile.first-v2-admission"
integration="$repo_root/test/fixtures/systemd-upgrade/first-v2-admission-integration.mjs"
tag="sonuvi-first-v2-admission-fixture:$(date -u +%Y%m%d%H%M%S)-$$"
name="sonuvi-first-v2-admission-fixture-$$"
built=0
started=0

fail() {
  printf 'test_linux_first_v2_admission_fixture:%s\n' "$1" >&2
  exit "${2:-1}"
}

command -v docker >/dev/null 2>&1 || fail docker_required 69
docker info >/dev/null || fail docker_unavailable 69
architecture="$(docker info --format '{{.Architecture}}')"
case "$architecture" in
  aarch64|arm64) ;;
  *) fail arm64_docker_required 69 ;;
esac
[ -f "$fixture_root/artifact-manifest.json" ] && [ ! -L "$fixture_root/artifact-manifest.json" ] || fail fixture_manifest_missing 66
[ -f "$dockerfile" ] && [ -f "$integration" ] || fail fixture_source_missing 66

# Verify every mounted byte against the supplied immutable-manifest before
# Docker gets a chance to see it. The integration repeats the critical kit
# length/hash checks in-container.
FIXTURE_ROOT="$fixture_root" node --input-type=module --eval '
  import crypto from "node:crypto";
  import fs from "node:fs/promises";
  import path from "node:path";
  const root = process.env.FIXTURE_ROOT;
  const manifest = JSON.parse(await fs.readFile(path.join(root, "artifact-manifest.json"), "utf8"));
  for (const [relative, expected] of Object.entries(manifest)) {
    if (!expected || !Number.isSafeInteger(expected.bytes) || !/^[a-f0-9]{64}$/.test(expected.sha256 || "")) throw new Error("fixture manifest entry invalid: " + relative);
    const file = path.join(root, relative);
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== expected.bytes) throw new Error("fixture byte length mismatch: " + relative);
    const actual = crypto.createHash("sha256").update(await fs.readFile(file)).digest("hex");
    if (actual !== expected.sha256) throw new Error("fixture digest mismatch: " + relative);
  }
  for (const relative of [
    "fresh/sonuvi-bootstrap-kit-v1.tar",
    "fresh/sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee-linux-arm64.tar",
    "upgrade/sonuvi-bootstrap-kit-v2.tar",
    "upgrade/sonuvi-7353655ad9f24f03943e6d52add33213ac2bd66941d0bb312487320588ea3354-linux-arm64.tar",
  ]) if (!Object.hasOwn(manifest, relative)) throw new Error("required fixture artifact absent: " + relative);
'

if docker image inspect "$tag" >/dev/null 2>&1; then fail fixture_image_collision 73; fi
if docker container inspect "$name" >/dev/null 2>&1; then fail fixture_container_collision 73; fi

cleanup() {
  if [ "$started" -eq 1 ]; then docker stop --time 10 "$name" >/dev/null 2>&1 || true; fi
  if [ "$built" -eq 1 ]; then docker image rm "$tag" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT HUP INT TERM

docker build --pull=false --tag "$tag" --file "$dockerfile" "$repo_root"
built=1
docker run --detach --rm --privileged --cgroupns=host \
  --tmpfs /run --tmpfs /run/lock \
  --volume /sys/fs/cgroup:/sys/fs/cgroup:rw \
  --volume "$repo_root:/sonuvi:ro" \
  --volume "$fixture_root/fresh:/artifacts/fresh:ro" \
  --volume "$fixture_root/upgrade:/artifacts/upgrade:ro" \
  --network none --name "$name" "$tag" >/dev/null
started=1

for attempt in $(seq 1 30); do
  if docker exec "$name" systemctl show --property=Version --value >/dev/null 2>&1; then
    docker exec --workdir /sonuvi "$name" node test/fixtures/systemd-upgrade/first-v2-admission-integration.mjs
    exit 0
  fi
  sleep 1
done
fail disposable_systemd_unavailable 70
