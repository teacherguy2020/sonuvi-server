# Public iOS-guided Server installation

## Current package pins — 2026-12-18 (receipt-gated)

Sonuvi Server has distinct immutable signed packages for fresh installs and existing-server upgrades. These are the current signed bindings after the deployed `7001814` repair that cancels unread unsuccessful Alexa response bodies while preserving podcast/storage and metadata features. The signed payload source is `bb366f1acc233f62da5ea7f37f7ec5ddc29ce983`, not this metadata-only documentation refresh commit.

Before use, the manager must check saved published-release and anonymous-verification receipts. GitHub publication, external CI, and landing remain manager-owned; this document does not claim final external CI, actual native rollout, or long-duration artwork stability. Historical dated packages remain immutable.

| Use | GitHub Release tag | Publication state | Bootstrap |
| --- | --- | --- | --- |
| New, clean supported Debian 13 ARM64 host | [`server-installer-2026.12.18-no-deadline-b30644b2`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.18-no-deadline-b30644b2) | Check published-release and anonymous-verification receipts before use | v1 first-install kit |
| Existing supported Server | [`server-upgrade-2026.12.18-no-deadline-b30644b2`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-upgrade-2026.12.18-no-deadline-b30644b2) | Check published-release and anonymous-verification receipts before use | v2 existing-install upgrade kit |

The signed artifacts target reviewed Server source `bb366f1acc233f62da5ea7f37f7ec5ddc29ce983`, share release ID `sonuvi-b30644b22a396a7d09310bdfa273bb1b678d3f09b79873e4c775d60354d1ca6b`, use signer key ID `sonuvi-lab-gate-c-20261105` / SPKI SHA-256 `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg`, and set `expiresAt: null`. This removes an installation deadline; it does not relax signer, signature, manifest, archive/kit hash, length, SSH host identity, ownership, pairing, or activation protections.

The old LAN listener remains retired. Do not restart it: neither distribution depends on a personal Mac or OpenClaw conversation. Do not substitute one package for the other, unpack a first-install archive over an existing Server, or use GitHub's automatic **Source code** archives.

## Installation boundaries

1. For a first install, prepare a clean supported Debian 13 ARM64 host with reachable SSH and administrator/sudo access. The mobile device must be able to reach that host.
2. For an existing Server, after the required manager-held receipts are checked, use only the exact v2 package through its guarded upgrade path and recovery flow.
3. The one-time v1-to-v2 admission remains pinned to the historical December 1 v1 and December 5 v2 candidate; it is not repinned to December 18. Once admitted, ordinary v2 replacement reaches this December 18 v2 kit. The ordinary replacement capsule remains `53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d` / `89776` bytes; the fresh v1 capsule remains `8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98` / `8516` bytes.
4. Native clients must use their own compiled pins and authenticate the exact release before transfer/activation. Native pins, installed-client confirmation, and full end-to-end first-install/upgrade acceptance remain separate native-owner work. Native Local Codex work is pending and not delivered.
5. The new-player moOde metadata companion is separately enrolled: generate a dedicated identity, pin the verified host key, install the fixed helper / dispatcher / sudoers rule, then verify bounded protocol readback. Neither package contains a companion private key or automatically provisions one.
6. Optional podcast storage is staged only. Release installation does not install or enable its mount or timer; separate credential enrollment is required and no private key or site credential is packaged. Retention remains off unless an authenticated administrator explicitly opts in, and deletion requires the documented preview/confirmation flow.

## Pinned identity

| Field | v1 first install | v2 existing-install upgrade |
| --- | --- | --- |
| ARM64 archive | `59eeabe35d804a81df3749e183f4d9b04bb3e997620f0aea762efcf024dde12b` / `54206464` bytes | same archive / length |
| Manifest | `11b816598a9e7a6cb2f28e75de9a76531cc89a01250ed8afcaf5753d6a7a2a0c` | same manifest |
| Bootstrap | `4d60311e1d7ebbe4cc4eec1581caadd8db663346b0b50bdb8e69fa7aa54cebfe` / `200192` bytes | `b262de2fc7e40a1b7d15297fee43855e55c80060998b249496f89b722e5e61c7` / `293888` bytes (`sonuvi.gate-c-bootstrap-kit.v2`; 28 inventory files) |
| Envelope | `d4b643fbde2b04ca83e4ae75ed3955d396d4d9a9d8d2bde0c5283f7e4e96aa44` | `71ea51313bc087f2c8e42a19f602d3105f564a230179b68ded19c44fafe39284` |
| Envelope issued at | `2026-12-19T00:27:29.083Z` | `2026-12-19T00:27:32.527Z` |
| Ed25519 signer SPKI SHA-256 | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` | same signer |

## Anonymous release verification

From this repository with Node 20 or newer:

```sh
node scripts/verify-public-installer.mjs
node scripts/verify-public-upgrade.mjs
```

Each verifier is pinned to eight exact release assets, accepts only HTTPS GitHub release-CDN redirects, omits credentials/cookies, uses bounded transfer/time limits, verifies the signed envelope against the independently pinned signer, requires exact signed `issuedAt` and `expiresAt: null`, and validates manifest plus exact archive/kit hashes and lengths. Neither verifier contacts an installation target.

A successful anonymous verifier run is distribution evidence only. It does not replace manager-held publication receipts, native-client or clean-host end-to-end acceptance, and it does not enroll a new metadata companion player. See also the [knowledge pointer](../now-playing-knowledge/public-installer.md) and [wiki source](../wiki-source/deployment-storage.md).
