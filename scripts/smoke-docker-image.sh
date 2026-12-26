#!/usr/bin/env bash
# Build an immutable candidate and prove its architecture, release inventory,
# runtime ABI, tools and Sharp without exposing ports or using production data.
set -euo pipefail
arch=${1:?usage: smoke-docker-image.sh arm64|amd64 candidate-image-tag}
tag=${2:?candidate image tag required}
case "$arch" in arm64) node_arch=arm64;; amd64) node_arch=x64;; *) exit 64;; esac
root=$(git rev-parse --show-toplevel)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/sonuvi-docker-smoke.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
cd "$root"
node scripts/prepare-target-dependencies.mjs --source-worktree "$root" --output-root "$scratch/deps" --container-arch "$node_arch"
node scripts/build-release.mjs --production --source-worktree "$root" --dependency-root "$scratch/deps" --output-root "$scratch/release" --container-arch "$node_arch"
docker buildx build --load --platform "linux/$arch" --file Dockerfile.production \
  --build-context "sonuvi-release=$scratch/release" \
  --label "org.opencontainers.image.source=https://github.com/teacherguy2020/sonuvi-server" \
  --label "org.opencontainers.image.revision=$(git rev-parse HEAD)" --tag "$tag" .
test "$(docker image inspect "$tag" --format '{{.Os}}/{{.Architecture}}')" = "linux/$arch"
docker run --rm --platform "linux/$arch" --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --entrypoint node "$tag" \
  scripts/verify-release-runtime.mjs --container-runtime
