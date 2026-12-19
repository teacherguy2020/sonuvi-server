# Public installer distribution

## December 19 package pins — receipt-gated

Reviewed Server source `36499635e59ecd3e9089b75f277fbf27916ca9a8` is the signed payload source for the current immutable package bindings, not this metadata-only pin-refresh commit. It repairs duplicate album membership while preserving playable and music IDs and distinct editions, alongside the existing display, podcast, and metadata fixes.

- v1 first install: `server-installer-2026.12.19-no-deadline-48ce6e37`;
- v2 existing-server upgrade: `server-upgrade-2026.12.19-no-deadline-48ce6e37`.

Both bind signed runtime release `sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c`, the same ARM64 archive, signer key ID `sonuvi-lab-gate-c-20261105`, signer SPKI SHA-256 `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg`, distinct signed envelopes/bootstrap kits, and `expiresAt: null`.

Before use, check the manager's saved `published-release`, `anonymous-verification`, and `downloaded-payload-proof` receipts for actual publication proof. GitHub publication, external CI, and landing are manager-owned. This pointer does not claim final external CI, native acceptance, or actual native rollout. Fixed native pins remain pending Local Codex; the live Pi remains on the `d79` display baseline, and rollout is coordinated with Brian. Historical dated packages remain immutable.

The one-time v1-to-v2 admission stays pinned to its historical December 1 v1 and December 5 v2 candidate. It is not a December 19 repin; ordinary v2 replacement reaches the December 19 kit after admission. The unchanged v2 replacement capsule is `53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d` / `89776` bytes, distinct from that historical admission bridge; the fresh v1 capsule remains `8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98` / `8516` bytes.

The packaged moOde metadata companion is an installation template only. A new player requires separate verified dedicated-identity enrollment and host-key pinning; no private key is included in either package.

Canonical package pins and operational boundaries: [Public iOS-guided installation](../runbooks/public-ios-installer.md). The corresponding wiki source is [Deployment, storage and secure setup](../wiki-source/deployment-storage.md).
