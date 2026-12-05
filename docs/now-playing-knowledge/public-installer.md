# Public installer distribution

As of 2026-12-05, the reviewed Server source
`4250069a337465aa389afc2ebe0076bbcc0fc7a1` is distributed through two immutable,
anonymous public GitHub Release packages: v1 first install
`server-installer-2026.12.05-no-deadline-7353655a` and distinct v2 existing-server
upgrade `server-upgrade-2026.12.05-no-deadline-7353655a`. They share the signed
runtime archive and signer, but use different signed envelopes and bootstrap kits.
Both signed envelopes set `expiresAt: null`.

The release verifier workflow checks both flavors off-LAN without credentials or
an installation target. Native-client pins, installed-client confirmation, and
first-install/upgrade E2E acceptance remain pending the native-owner handoff.
The historical LAN listener remains only for old-client compatibility; it is
neither the dependency for these public packages nor retired/accepted yet.

Canonical package pins and operational boundaries:
[Public iOS-guided installation](../runbooks/public-ios-installer.md).
