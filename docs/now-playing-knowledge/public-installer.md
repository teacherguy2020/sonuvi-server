# Public installer distribution

As of 2026-12-07, reviewed Server source
`b3cf3d5fd8fda15726e972088a24fa93909ca55a` has a public immutable v1
first-install GitHub Release package:
`server-installer-2026.12.07-no-deadline-54bb9c8d`. Its distinct v2
existing-server upgrade package is publicly published as
`server-upgrade-2026.12.07-no-deadline-54bb9c8d`. All sixteen assets passed
anonymous exact-byte, signature and hash verification. External Ubuntu CI
remains pending at this documentation revision. Both package metadata sets use the same signed runtime archive and
signer, distinct envelopes/bootstrap kits, and `expiresAt: null`.

The verifier workflow checks each public flavor off-LAN without credentials or
an installation target only after that flavor is published. Native-client pins,
installed-client confirmation, and first-install/upgrade E2E acceptance remain
pending the native-owner handoff. The historical LAN listener was retired after the previous client migration
and acceptance. Do not restart it; these public packages do not depend on it.

The one-time v1-to-v2 admission stays pinned to its historical December 1 v1
and December 5 v2 candidate. It is not a December 7 repin; ordinary v2
replacement reaches the refreshed v2 kit after admission.

Canonical package pins and operational boundaries:
[Public iOS-guided installation](../runbooks/public-ios-installer.md).
