# Public installer distribution

## December 18 packages — published and anonymously verified

Reviewed Server source `1e54338fa647f9b3e9e17ee1dc73a68de89ff169` has these published immutable package identities for fresh installs and ordinary existing-server upgrades:

- v1 first install: `server-installer-2026.12.18-no-deadline-62ea3b11`;
- v2 existing-server upgrade: `server-upgrade-2026.12.18-no-deadline-62ea3b11`.

Both bind signed runtime release `sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4`, the same ARM64 archive, signer key ID `sonuvi-lab-gate-c-20261105`, signer SPKI SHA-256 `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg`, distinct signed envelopes/bootstrap kits, and `expiresAt: null`.

Both immutable tags are published. The publication receipts record anonymous verification that all sixteen assets are byte-identical and pass signature, signer, hash, and length checks; independent OpenSSL 3 signature verification also passed. External final-pins CI remains pending. Native Local Codex validation is pending and not delivered.

The one-time v1-to-v2 admission stays pinned to its historical December 1 v1 and December 5 v2 candidate. It is not a December 18 repin; ordinary v2 replacement reaches the December 18 kit after admission. The unchanged v2 replacement capsule remains distinct from that historical admission bridge.

The packaged moOde metadata companion is an installation template only. A new player requires separate verified dedicated-identity enrollment and host-key pinning; no private key is included in either package.

Canonical package pins and operational boundaries: [Public iOS-guided installation](../runbooks/public-ios-installer.md). The corresponding wiki source is [Deployment, storage and secure setup](../wiki-source/deployment-storage.md).
