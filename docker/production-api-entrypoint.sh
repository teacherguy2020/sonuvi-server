#!/bin/sh
set -eu
fail() { echo "production API container refused to start: $*" >&2; exit 64; }
[ "${SONUVI_DOCKER_PRODUCTION_ACK:-}" = "I_HAVE_COMPLETED_THE_SONUVI_DOCKER_CUTOVER_CHECKLIST" ] || fail 'cutover acknowledgement is required'
[ "${SONUVI_EXECUTION_MODE:-}" = production ] || fail 'execution mode must be production'
[ "${SONUVI_RELEASE_ROOT:-}" = /app ] || fail 'release root must be /app'
[ "${SONUVI_RELEASE_MANIFEST:-}" = /app/release-manifest.json ] || fail 'release manifest must be immutable /app metadata'
[ "${SONUVI_STATE_ROOT:-}" = /var/lib/sonuvi ] || fail 'state root must be /var/lib/sonuvi'
[ "${SONUVI_API_LISTEN_HOST:-}" = 127.0.0.1 ] || fail 'API HTTP must remain loopback-only'
[ "${SONUVI_LOCAL_HTTPS_ENABLED:-}" = 1 ] || fail 'native API local HTTPS must remain enabled'
[ "${SONUVI_SERVICE_RESTART_POLICY:-}" = sonuvi-docker-host-proxy-v1 ] || fail 'host restart proxy policy is required'
[ "${SONUVI_RESTART_PROXY_SOCKET:-}" = /run/sonuvi-restart/restart.sock ] || fail 'host restart proxy socket must be fixed'
[ -r /var/lib/sonuvi/docker-activation/release-activation-state.json ] || fail 'root-controlled activation checkpoint is unreadable'
node /app/scripts/verify-current-release.mjs --container-runtime
exec node /usr/local/lib/sonuvi/production-api-launcher.mjs
