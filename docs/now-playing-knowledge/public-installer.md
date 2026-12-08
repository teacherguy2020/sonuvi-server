# Public installer distribution

## December 8 packages — published and anonymously verified

Reviewed Server source `d99a437e3c5cc131e9934a4ac49846ba832abbdb` has published immutable package identities for
fresh installs and ordinary existing-server upgrades:

- v1 first install: `server-installer-2026.12.08-no-deadline-89ac715c`;
- v2 existing-server upgrade: `server-upgrade-2026.12.08-no-deadline-89ac715c`.

Both use signed runtime release `sonuvi-89ac715cd730145ffe668741ee2063cfcea0e1285beb022d4ec428aeb4c6d8cf`, the same ARM64 archive and signer,
distinct signed envelopes/bootstrap kits, and `expiresAt: null`. Both releases are public. All sixteen assets passed anonymous exact-byte,
signature, signer, hash and length verification. External Ubuntu CI is pending
at this documentation revision; native rollout remains separate.

The verifier workflow checks each public flavor off-LAN without credentials or
an installation target only after that flavor is published. Native-client pins,
installed-client confirmation, and first-install/upgrade E2E acceptance remain
separate native-owner work. The historical LAN listener remains retired; do not
restart it for these packages.

The one-time v1-to-v2 admission stays pinned to its historical December 1 v1
and December 5 v2 candidate. It is not a December 8 repin; ordinary v2
replacement reaches the refreshed December 8 kit after admission.

The packaged moOde metadata companion is an installation template only. A new
player requires separate verified dedicated-identity enrollment and host-key
pinning; no private key is included in either package.

Canonical package pins and operational boundaries:
[Public iOS-guided installation](../runbooks/public-ios-installer.md).
