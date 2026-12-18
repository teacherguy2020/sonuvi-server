# Public iOS-guided Server installation

## Current package pins — 2026-12-18 (receipt check required)

Sonuvi Server has distinct immutable signed package candidates for fresh installs and existing-server upgrades. Before use, check the published-release and anonymous-verification receipts; these pins do not themselves establish public availability or anonymous proof. Native Local Codex validation is pending and not delivered.

| Use | GitHub Release tag | Publication state | Bootstrap |
| --- | --- | --- | --- |
| New, clean supported Debian 13 ARM64 host | [`server-installer-2026.12.18-no-deadline-62ea3b11`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.18-no-deadline-62ea3b11) | Check published-release and anonymous-verification receipts before use | v1 first-install kit |
| Existing supported Server | [`server-upgrade-2026.12.18-no-deadline-62ea3b11`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-upgrade-2026.12.18-no-deadline-62ea3b11) | Check published-release and anonymous-verification receipts before use | v2 existing-install upgrade kit |

The signed artifacts target reviewed Server source `1e54338fa647f9b3e9e17ee1dc73a68de89ff169`, share release ID `sonuvi-62ea3b11df2b4987ac80b2c8723d5c8cbd2d7d406b997fd69eba8dde574871d4`, use signer key ID `sonuvi-lab-gate-c-20261105` / SPKI SHA-256 `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg`, and set `expiresAt: null`. This removes an installation deadline; it does not relax signer, signature, manifest, archive/kit hash, length, SSH host identity, ownership, pairing, or activation protections.

The old LAN listener remains retired. Do not restart it: neither distribution depends on a personal Mac or OpenClaw conversation. Do not substitute one package for the other, unpack a first-install archive over an existing Server, or use GitHub's automatic **Source code** archives.

## Installation boundaries

1. For a first install, prepare a clean supported Debian 13 ARM64 host with reachable SSH and administrator/sudo access. The mobile device must be able to reach that host.
2. For an existing Server, use only the exact published v2 package through its guarded upgrade path and recovery flow.
3. The one-time v1-to-v2 admission remains pinned to the historical December 1 v1 and December 5 v2 candidate; it is not repinned to December 18. Once admitted, ordinary v2 replacement reaches this December 18 v2 kit. The ordinary replacement capsule is unchanged.
4. Native clients must use their own compiled pins and authenticate the exact release before transfer/activation. Native pin updates, installed-client confirmation, and full end-to-end first-install/upgrade acceptance remain separate native-owner work; publication alone is not that acceptance. Native Local Codex work remains pending and not delivered.
5. The new-player moOde metadata companion is separately enrolled: generate a dedicated identity, pin the verified host key, install the fixed helper / dispatcher / sudoers rule, then verify bounded protocol readback. Neither package contains a companion private key or automatically provisions one.
6. Optional podcast storage is staged only. Release installation does not install or enable its mount or timer; separate credential enrollment is required and no private key or site credential is packaged. Retention remains off unless an authenticated administrator explicitly opts in, and deletion requires the documented preview/confirmation flow.

## Pinned identity

| Field | v1 first install | v2 existing-install upgrade |
| --- | --- | --- |
| ARM64 archive | `c456bbef7792f75cc39358569b7dd3c2f8aac006b292c727f3447aec9352c979` / `54205952` bytes | same archive / length |
| Manifest | `12cbb472a33ccb972d9caedc1fa9f4f25e68af402c6feea5b11f8ae8b94fb437` | same manifest |
| Bootstrap | `23df1550ca53a441e9b2cfdac07a694f560a00b901446934ffa029719f3aa7b3` / `200192` bytes | `3850bdcb436f1160b586b2872167b43bb929e0852366fc581bcce1288bbecfa1` / `293888` bytes (`sonuvi.gate-c-bootstrap-kit.v2`) |
| Envelope | `5e56f4f91b47947441384e6b9bc5bae047e38837a6f60ec9cd63be28fc6b4d26` | `8d8a6f4b595dc1bf2db4f2f02c60c4d2b668500f4d6cd047aa35bd4959280e64` |
| Envelope issued at | `2026-12-18T12:14:47.517Z` | `2026-12-18T12:14:51.598Z` |
| Ed25519 signer SPKI SHA-256 | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` | same signer |

## Anonymous release verification

From this repository with Node 20 or newer, and only after the matching release has both required receipts:

```sh
node scripts/verify-public-installer.mjs
node scripts/verify-public-upgrade.mjs
```

Each verifier is pinned to eight exact release assets, accepts only HTTPS GitHub release-CDN redirects, omits credentials/cookies, uses bounded transfer/time limits, verifies the signed envelope against the independently pinned signer, requires `expiresAt: null`, and validates manifest plus exact archive/kit hashes and lengths. Neither verifier contacts an installation target.

A successful anonymous verifier run is distribution evidence only. It does not replace native-client or clean-host end-to-end acceptance, and it does not enroll a new metadata companion player. See also the [knowledge pointer](../now-playing-knowledge/public-installer.md) and [wiki source](../wiki-source/deployment-storage.md).
