# Sonuvi Server deployment methods

The signed native Linux ARM64 [installation and upgrade process](public-ios-installer.md)
remains the public path, including iOS Guided Setup. Docker is a candidate
deployment path from the same Server source. It is not a replacement installer
for Guided Setup and must not be represented as a stable distribution yet.

## What has been checked

| Target | Evidence and limits |
| --- | --- |
| Raspberry Pi 5, ARM64 Linux | The A13 predecessor ran on a physical Pi with a scoped private-engine profile, separate moOde, trusted LAN HTTPS and discovery. Boot enablement was checked; a physical reboot of that configuration remains an acceptance gate. This is not acceptance of every later revision. |
| ARM64 Linux image | The local ARM64 container smoke checks inventory, Node ABI, external tools and Sharp. It does not exercise first-run setup or media delivery. |
| AMD64 Linux image | Native AMD64 runner smoke is configured. The local ARM64 build host did not execute the AMD64 image; use native AMD64 runner results for that target. |
| Generic Linux, NAS, Docker Desktop on macOS | Not yet verified for full deployment. Successful image smoke on a build host does not prove host networking, discovery, permissions or media mounts. |
| Clean host without moOde | First-run, app connectivity, and media playback acceptance pending. The Pi profile explicitly requires a separate moOde/MPD topology. |

## Building a candidate

Use a clean, reviewed Git checkout with Node and Docker Buildx on a non-production
host. Run `bash scripts/smoke-docker-image.sh arm64 sonuvi-candidate:local` (or substitute
`amd64` on a compatible host). The script prepares dependencies for the selected
target, builds the immutable artifact and inspects it in an isolated container
with no published ports. There is no supported stable registry image yet.

The [Pi5 adapter runbook](docker-production-pi5.md) describes the host-specific
systemd profile, independent trust and activation inputs, scoped media mounts,
and host Avahi behavior. Do not copy that configuration to a NAS or Docker
Desktop, or run it against an existing native installation without a maintenance
and rollback plan. Do not forward its private service ports directly to the Internet.

## Persistent state and recovery

The image is replaceable. The tested Pi profile keeps config, database and
other application state, logs, media and integration credentials in separate
host paths. Persist the server identity, TLS and pairing state with the database
and configuration. Back up the scoped secrets separately with access restricted;
never put private state into image layers or commit it to Git.

On a **test host**, stop all writers before taking a backup. Record the image
digest, mount paths, ownership and configuration; keep a consistent copy of the
state and verify that it restores into an isolated instance before attempting
an upgrade. Keep music read-only and any writable media directory explicitly
scoped. Do not point two Server instances at the same writable state. If an
upgrade changes the database schema, do not assume the prior image can read it:
restore the matching pre-upgrade state before retrying the previous digest.

A public Docker guide and stable images require physical reboot, off-LAN
playback, version-to-version upgrade and clean no-moOde host acceptance.
