---
title: getting started
page_type: hub
topics:
  - ops
  - runtime
  - config
confidence: high
---

# Getting Started

> For the current ecosystem and implementation boundaries, see
> [architecture](architecture.md), [capabilities](platform-capabilities.md) and
> [deployment/storage](deployment-storage.md). Dated operational examples below
> are not evidence that an old installer or deployment target remains current.


Sonuvi Server provides shared catalog, metadata/artwork, authorized media delivery,
playback integrations, and web controllers/displays. The common Home configuration
uses a separate moOde/MPD player; native Apple playback and network-renderer paths
have their own requirements and authorities. This page introduces the moOde topology;
see [capabilities](platform-capabilities.md) for the broader ecosystem.

## Recommended topology

Run Sonuvi on a separate Linux/Raspberry Pi host from the moOde player.
The split keeps UI/API work independent from the audio host while allowing the
API host to reach moOde over the LAN.

| Role | Typical service | Default port |
| --- | --- | --- |
| Sonuvi UI | static HTML/CSS/JavaScript | `8101` |
| Sonuvi API | Node/Express service | `3101` |
| moOde MPD | MPD on the player host | `6600` |

## Install

Use the [Sonuvi Server operations guide](../runbooks/sonuvi-server-operations.md).
The production model is systemd (`sonuvi-api.service`, `sonuvi-web.service`),
immutable releases under `/opt/sonuvi`, and writable state under `/var/lib/sonuvi`.
PM2 and the legacy installer are not the current production startup mechanism.
The old installer and file-push helper fail without making changes.

For a new supported Debian 13 ARM64 host, the native iOS Guided Setup first-install
preview is documented in [public installation](../runbooks/public-ios-installer.md).
It requires a compatible app with matching fixed package pins and existing SSH/sudo
access. Public download verification does not establish clean-install/reboot acceptance.
For existing installations, use their reviewed update/recovery procedure rather than
extracting a first-install archive over live state. A main checkout or unit templates
are not a complete installation bundle. Historical validation notes remain in
[install-and-validation.md](install-and-validation.md).

## Configure the first connection

1. Open `config.html` on the Sonuvi UI host.
2. Set the moOde/MPD host and port.
3. Preserve the approved operator authentication and separate native-device pairing.
4. Use the release's validated configuration/protected environment and managed SSH paths.
5. Config Save edits only supported non-secret settings and verifies media-path
   readback after authentication. It is not an installation/migration mechanism.
   Restart requires the separately configured narrow Sonuvi-pair policy; when
   unavailable, an administrator must restart the pair and verify health.
   Never weaken the sandbox or restart legacy units.

Use [config-interface.md](config-interface.md) for the page model and
[config-network-and-runtime.md](config-network-and-runtime.md) for connection
and path verification details.

## Verify the first run

Check these in order:

1. `GET /now-playing` returns JSON from the API.
2. `GET /next-up` returns the current queue view.
3. `app.html` or a controller page loads from the UI host.
4. MPD transport changes from the controller reach moOde.
5. The display route loads if moOde is configured to use Sonuvi.

The operator-facing checks are collected in
[configuration-and-administration.md](configuration-and-administration.md) and
[install-and-validation.md](install-and-validation.md).

## Choose the next path

- Learn the user-facing features → [using-now-playing.md](using-now-playing.md)
- Configure displays → [displays.md](displays.md)
- Connect external systems → [integrations.md](integrations.md)
- Understand the code and API → [developer-reference.md](developer-reference.md)
- Diagnose a failure → [troubleshooting-and-technical-notes.md](troubleshooting-and-technical-notes.md)

*Last reviewed: 2026-10-28 America/Chicago*
