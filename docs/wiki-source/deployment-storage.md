# Deployment, storage and secure setup

**Status: immutable Linux ARM64 runtime and iOS-guided first-install preview;
NAS hosting is potential deployment work, not production support.**

## Separate Server, music source and playback hardware

A Raspberry Pi/ARM64 host can run catalog, media and web/API services separately
from the moOde/MPD player. A Server library can use supported local storage or a
mounted network library. The path must be readable by the Server service account
and consistent with the configured source mapping; a path only available on the
player does not automatically become streamable from Server.

Native attached-storage playback is client functionality, not Server mounting
that disk. Server manifests can associate canonical IDs with relative client
availability, while the approved native canonical catalog/merge architecture is
still planned. DLNA direct-original delivery and TV media delivery require the
actual indexed file to be readable at Server.

A NAS could potentially host Node/services and mount storage, but CPU architecture,
service management, native dependencies, permissions, multicast, TLS and installer
assumptions need validation. No production NAS appliance, container package or
AMD64 Guided Setup acceptance is asserted.

## Installation and Guided Setup boundaries

The native iOS Guided Setup uses a fixed, reviewed SSH/bootstrap contract on a
supported clean Debian 13 ARM64 host. It verifies host identity and signed package
identities, then handles ownership, first-controller pairing and music setup.
The host OS and reachable SSH/sudo access are prerequisites, not supplied by Server.
See [public installation instructions](../runbooks/public-ios-installer.md).
This is a preview, not an App Store availability claim or a generic shell/Docker
installer. Preview fixtures, successful download checks and simulator tests are
not end-to-end clean-machine acceptance.

The current package identities are fixed in release publication and verifier
pins. Do not choose an older package merely because an old runbook says
“current.” The December 18 v1 first-install tag
[`server-installer-2026.12.18-no-deadline-62ea3b11`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.18-no-deadline-62ea3b11)
and paired v2 existing-install tag `server-upgrade-2026.12.18-no-deadline-62ea3b11` bind reviewed
source `1e54338fa647f9b3e9e17ee1dc73a68de89ff169` and release `sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4`.
Both immutable tags are published. The publication receipts record anonymous
verification that all sixteen assets are byte-identical and pass signature,
signer, hash, and length checks; independent OpenSSL 3 signature verification
also passed. External final-pins CI remains pending. Native Local Codex
validation is pending and not delivered.
[`verify-public-installer.mjs`](../../scripts/verify-public-installer.mjs) and
[`verify-public-upgrade.mjs`](../../scripts/verify-public-upgrade.mjs) carry the
separate exact pins; their matching publication and anonymous-verification
receipts are recorded. A runtime update does not automatically update either
native-client pin. Signed `expiresAt: null` means no installation deadline;
hashes, signature, independent signer pin, lengths, SSH trust and ownership
checks remain mandatory. Pairing/session expiration is separate. The historical
LAN listener remains retired; do not restart it. Neither package depends on a
personal Mac or OpenClaw conversation. The moOde metadata companion requires
separate verified enrollment with a dedicated identity and host-key pin; no
private key is packaged. Native pins, installed clients, and clean-host/upgrade
E2E remain separate native-owner acceptance work. Optional podcast storage is staged only: release installation does not install or enable its mount or timer. It requires separate credential enrollment, carries no private key or site credential, and leaves retention/deletion opt-in with the documented preview and confirmation flow.

The one-time v1-to-v2 admission remains pinned to the historical December 1 v1
and December 5 v2 candidate. It is not repinned to December 18; ordinary v2
replacement reaches the December 18 kit after admission, using its unchanged
replacement capsule. The authoritative operational pointer is the [public
installation runbook](../runbooks/public-ios-installer.md), with the matching
[knowledge pointer](../now-playing-knowledge/public-installer.md).

## Runtime, update, rollback and recovery

Current layout is immutable releases under `/opt/sonuvi/releases`, active pointer
`/opt/sonuvi/current`, and writable state/configuration/protected material beneath
`/var/lib/sonuvi`. API/web are the coupled `sonuvi-api.service` and
`sonuvi-web.service`; plain upstream ports are not independent trusted HTTPS.
The existing proxy/TLS and enrolled native trust paths remain separate controls.

Build/release verification, exact source/artifact binding, checkpointed activation,
health readback and protected-state preservation are required. Rollback is a
verified prior-release/state operation, not copying a dirty checkout into the
live tree. See [operations](../runbooks/sonuvi-server-operations.md) and
[source/tooling history](../runbooks/sonuvi-source-baseline.md). Dated operator
records describe their exact release, not all later packages. Do not revive the
retired `/opt/now-playing` file-push installer or interpret Config Save/Restart
as a fresh-install/migration procedure.

## Authentication and device management

Browser/integration Track-Key authorization, approved mobile bearer sessions,
media tickets, administrator authority, SSH host identity and native TV direct
controller grants have different scopes. Pairing approval establishes a device
session, not unconditional administrator access. Use authenticated device/session
management and preserve credential redaction. Never publish a library mount's
private path, login, key, token or site-specific address as a setup example.

DLNA resources deliberately support renderer fetches without mobile bearer
credentials and must remain on a trusted network. Do not expose the DLNA listener
as though it were the authenticated public mobile API. See
[OpenHome/DLNA security](openhome-dlna.md#security-and-interoperability-limitations).

## Remaining acceptance questions

Exact-package clean-target installation, reboot/recovery and optional companion
acceptance are separately tracked; do not close them on anonymous download or
signature verification alone. Existing update distribution, public first install
and native package pins have different delivery lifecycles. Confirm the actual
package and target instead of assuming runtime/source freshness proves all three.
