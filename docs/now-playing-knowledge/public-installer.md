# Public installer distribution

The signed first-install Server package is published as a GitHub prerelease,
with a fixed public URL for the native installer to consume after its
Apple/Codex-owned pins are updated. It no longer needs the maintainer LAN
download endpoint. This publication does not make a native release or prove a
native installation; existing installed LAN-bound clients need an app update.
The existing-server upgrade v2 package is separate and remains LAN-bound.

The current immutable first-install package is
`server-installer-2026.12.01-no-deadline-db47bc6a`, release ID
`sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee`,
from Server runtime source `04128096907cd562d38eff2d99cda43412bed42c`. Both
its v1 envelope and the separate v2 upgrade envelope explicitly sign
`expiresAt: null`: no installation deadline or monthly renewal.

The published Server package is distinct from remaining native pin work. No
clean-VM install, reboot, or physical rollout is recorded for this publication,
and this documentation/verifier-pin update does not require another Server
runtime package.

Canonical instructions, package pins, and validation boundaries:
[Public iOS-guided installation](../runbooks/public-ios-installer.md).

Updated: 2026-12-01
