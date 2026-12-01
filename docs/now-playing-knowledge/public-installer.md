# Public installer distribution

The signed first-install Server package is published as a GitHub prerelease,
with a fixed public URL used by Sonuvi iOS development build 517. Older
installed clients retain their original package pins until updated.
The existing-server upgrade v2 package is separate and remains LAN-bound.

The current immutable first-install package is
`server-installer-2026.12.01-no-deadline-db47bc6a`, release ID
`sonuvi-db47bc6a3b0a7ae53527628916e9ab5cfe6eae1b19cc3741f33c425ca260e7ee`,
from Server runtime source `04128096907cd562d38eff2d99cda43412bed42c`. Both
its v1 envelope and the separate v2 upgrade envelope explicitly sign
`expiresAt: null`: no installation deadline or monthly renewal.

Build 517 verified both acquisition paths and was installed on an iPhone and
iPad. Clean-host installation, reboot and an actual existing-Server upgrade
still await acceptance. The verifier refresh uses the published runtime package.

Canonical instructions, package pins, and validation boundaries:
[Public iOS-guided installation](../runbooks/public-ios-installer.md).

Updated: 2026-12-01
