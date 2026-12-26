#!/bin/sh
set -eu
fail() { echo "production web container refused to start: $*" >&2; exit 64; }
[ "${SONUVI_DOCKER_PRODUCTION_ACK:-}" = "I_HAVE_COMPLETED_THE_SONUVI_DOCKER_CUTOVER_CHECKLIST" ] || fail 'cutover acknowledgement is required'
[ "${SONUVI_EXECUTION_MODE:-}" = production ] || fail 'execution mode must be production'
[ "${SONUVI_RELEASE_ROOT:-}" = /app ] || fail 'release root must be /app'
[ "${SONUVI_RELEASE_MANIFEST:-}" = /app/release-manifest.json ] || fail 'release manifest must be immutable /app metadata'
[ "${SONUVI_STATE_ROOT:-}" = /var/lib/sonuvi ] || fail 'state root must be /var/lib/sonuvi'
[ "${SONUVI_WEB_HOST:-}" = 0.0.0.0 ] || fail 'web must retain its native IPv4 listener'
[ "${SONUVI_LOCAL_HTTPS_ENABLED:-}" = 1 ] || fail 'native web local HTTPS must remain enabled'
[ "${SONUVI_FRESH_BROWSER_HTTPS:-}" = 0 ] || fail 'native web fresh browser HTTPS must remain disabled'
[ -r /var/lib/sonuvi/docker-activation/release-activation-state.json ] || fail 'root-controlled activation checkpoint is unreadable'
node /app/scripts/verify-current-release.mjs --container-runtime
node /usr/local/lib/sonuvi/production-listener-contract.mjs web
exec node /app/scripts/serve-public-web.mjs
