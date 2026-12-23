# Public installer distribution

## December 23 package pins — receipt-gated

Reviewed Server source `90cc40ebd768a8beef778c562ef1042a26455437` is the signed payload source for the current immutable package bindings, not this metadata-only pin-refresh commit. It includes the Qobuz/PiBuZ retirement: historical Qobuz identifiers and stored data remain preserved but inert, not a runtime feature. Generic UPnP/OpenHome remains independently supported. The package also includes Alexa artwork/current-source updates and the prior radio, display, album, podcast, and metadata fixes.

- v1 first install: `server-installer-2026.12.23-no-deadline-82b09870`;
- v2 existing-server upgrade: `server-upgrade-2026.12.23-no-deadline-82b09870`.

Both bind signed runtime release `sonuvi-82b098704d664c0a26db633515a1a398cd1189ede6d26f6959c24eaa31a96835`, the same ARM64 archive, signer key ID `sonuvi-lab-gate-c-20261105`, signer SPKI SHA-256 `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg`, distinct signed envelopes/bootstrap kits, and `expiresAt: null`.

Publication proof is not native delivery, installation, or Pi activation. When manager task `installer-refresh-20261223` is complete, check its `fresh/published-release.json`, `upgrade/published-release.json`, `anonymous-verification.json`, and `downloaded-payload-proof.json` receipts before use. This pointer makes no claim that those receipts, external CI, native acceptance, or actual rollout are complete. Native pins remain pending Local Codex; the existing live Pi `release 783d` / `source 587` remains unchanged by this request. Historical dated packages remain immutable.

The exact historical December 1 v1 → December 5 v2 FIRST-admission bridge remains separate and unchanged; it is not a December 23 repin. After that one-time admission, ordinary v2 replacement reaches the December 23 kit. The ordinary replacement capsule remains exactly `53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d` / `89776` bytes; the fresh v1 capsule remains `8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98` / `8516` bytes.

The packaged moOde metadata companion is an installation template only. A new player requires separate verified dedicated-identity enrollment and host-key pinning; no private key or site-specific Avahi, mount, or key provisioning is included in either source package.

Canonical package pins and operational boundaries: [Public iOS-guided installation](../runbooks/public-ios-installer.md). The corresponding wiki source is [Deployment, storage and secure setup](../wiki-source/deployment-storage.md).
