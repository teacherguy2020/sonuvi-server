# Public iOS-guided Server installation

## Current package pins — 2026-12-19 (receipt-gated)

Sonuvi Server has distinct immutable signed packages for fresh installs and existing-server upgrades. These are the current signed bindings for the reviewed album-membership repair, which removes duplicate album listings while preserving playable/music IDs and distinct editions, alongside the existing display, podcast, and metadata fixes. The signed payload source is `36499635e59ecd3e9089b75f277fbf27916ca9a8`, not this metadata-only documentation refresh commit.

Before use, the manager must check saved `published-release`, `anonymous-verification`, and `downloaded-payload-proof` receipts for actual publication proof. GitHub publication, external CI, and landing remain manager-owned; this document does not claim final external CI, native acceptance, or actual native rollout. Fixed native pins remain pending Local Codex; the live Pi remains on the `d79` display baseline, and rollout is coordinated with Brian. Historical dated packages remain immutable.

| Use | GitHub Release tag | Publication state | Bootstrap |
| --- | --- | --- | --- |
| New, clean supported Debian 13 ARM64 host | [`server-installer-2026.12.19-no-deadline-48ce6e37`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.19-no-deadline-48ce6e37) | Check published-release, anonymous-verification, and downloaded-payload-proof receipts before use | v1 first-install kit |
| Existing supported Server | [`server-upgrade-2026.12.19-no-deadline-48ce6e37`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-upgrade-2026.12.19-no-deadline-48ce6e37) | Check published-release, anonymous-verification, and downloaded-payload-proof receipts before use | v2 existing-install upgrade kit |

The signed artifacts target reviewed Server source `36499635e59ecd3e9089b75f277fbf27916ca9a8`, share release ID `sonuvi-48ce6e37428697bdc19b7f6d2c2e38978ec9208792830b9e3e2621bc1d0d139c`, use signer key ID `sonuvi-lab-gate-c-20261105` / SPKI SHA-256 `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg`, and set `expiresAt: null`. This removes an installation deadline; it does not relax signer, signature, manifest, archive/kit hash, length, SSH host identity, ownership, pairing, or activation protections.

The old LAN listener remains retired. Do not restart it: neither distribution depends on a personal Mac or OpenClaw conversation. Do not substitute one package for the other, unpack a first-install archive over an existing Server, or use GitHub's automatic **Source code** archives.

## Installation boundaries

1. For a first install, prepare a clean supported Debian 13 ARM64 host with reachable SSH and administrator/sudo access. The mobile device must be able to reach that host.
2. For an existing Server, after the required manager-held receipts are checked, use only the exact v2 package through its guarded upgrade path and recovery flow.
3. The one-time v1-to-v2 admission remains pinned to the historical December 1 v1 and December 5 v2 candidate; it is not repinned to December 19. Once admitted, ordinary v2 replacement reaches this December 19 v2 kit. The ordinary replacement capsule remains `53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d` / `89776` bytes; the fresh v1 capsule remains `8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98` / `8516` bytes.
4. Native clients must use their own compiled pins and authenticate the exact release before transfer/activation. Native pins, installed-client confirmation, and full end-to-end first-install/upgrade acceptance remain separate native-owner work. Fixed native pins remain pending Local Codex and are not delivered; the live Pi remains on the `d79` display baseline. Coordinate rollout with Brian.
5. The new-player moOde metadata companion is separately enrolled: generate a dedicated identity, pin the verified host key, install the fixed helper / dispatcher / sudoers rule, then verify bounded protocol readback. Neither package contains a companion private key or automatically provisions one.
6. Optional podcast storage is staged only. Release installation does not install or enable its mount or timer; separate credential enrollment is required and no private key or site credential is packaged. Retention remains off unless an authenticated administrator explicitly opts in, and deletion requires the documented preview/confirmation flow.

## Pinned identity

| Field | v1 first install | v2 existing-install upgrade |
| --- | --- | --- |
| ARM64 archive | `f6937960a65273c31cdae0355bac56a055412b4ad0b33457ba794c06e8bd543a` / `54211072` bytes | same archive / length |
| Manifest | `1bbb715218bf3a6b0d2cd8f0bc35cff390e871654a6123407be045abac73e67e` | same manifest |
| Bootstrap | `36805b43c1213c7b6f2098468ac5bc8a84ff21ae93fab744d2667c53f06bd44d` / `200192` bytes | `2c29c875943eb436f168c2bb149837d3dbb2b57d7b3be0bda75702d093ac4aae` / `293888` bytes (`sonuvi.gate-c-bootstrap-kit.v2`; 28 inventory files) |
| Envelope | `b6ce6b448b207f6bef046fefed4d6967667effef4338a3bd74832c7a94adfbb0` | `b29caa9edbae22b69cb53af2ecd299f63471b3cf6fb055354f8e5f9069425a3c` |
| Envelope issued at | `2026-12-19T13:06:14.640Z` | `2026-12-19T13:06:19.713Z` |
| Ed25519 signer SPKI SHA-256 | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` | same signer |

## Anonymous release verification

From this repository with Node 20 or newer:

```sh
node scripts/verify-public-installer.mjs
node scripts/verify-public-upgrade.mjs
```

Each verifier is pinned to eight exact release assets, accepts only HTTPS GitHub release-CDN redirects, omits credentials/cookies, uses bounded transfer/time limits, verifies the signed envelope against the independently pinned signer, requires exact signed `issuedAt` and `expiresAt: null`, and validates manifest plus exact archive/kit hashes and lengths. Neither verifier contacts an installation target.

A successful anonymous verifier run is distribution evidence only. It does not replace manager-held publication receipts, native-client or clean-host end-to-end acceptance, and it does not enroll a new metadata companion player. See also the [knowledge pointer](../now-playing-knowledge/public-installer.md) and [wiki source](../wiki-source/deployment-storage.md).
