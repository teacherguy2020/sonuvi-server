# Public iOS-guided Server installation

## Current package pins — 2026-12-23 (receipt-gated)

Sonuvi Server has distinct immutable signed packages for fresh installs and existing-server upgrades. These current bindings cover the Qobuz/PiBuZ retirement: historical identifiers and stored data are preserved but inert, not a runtime feature. Generic UPnP/OpenHome remains independently supported. They also carry Alexa artwork/current-source updates and the prior radio, display, album, podcast, and metadata fixes. The signed payload source is `90cc40ebd768a8beef778c562ef1042a26455437`, not this metadata-only documentation refresh commit.

Publication proof is distinct from native delivery, installation, and Pi activation. When manager task `installer-refresh-20261223` is complete, check `fresh/published-release.json`, `upgrade/published-release.json`, `anonymous-verification.json`, and `downloaded-payload-proof.json` before use. GitHub publication, external CI, native acceptance, and landing remain manager-owned; this document does not claim any of those results. Native pins remain pending Local Codex and are not delivered; the existing live Pi `release 783d` / `source 587` remains unchanged by this request. Historical dated packages remain immutable.

| Use | GitHub Release tag | Publication state | Bootstrap |
| --- | --- | --- | --- |
| New, clean supported Debian 13 ARM64 host | [`server-installer-2026.12.23-no-deadline-82b09870`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-installer-2026.12.23-no-deadline-82b09870) | Check manager task receipts before use | v1 first-install kit |
| Existing supported Server | [`server-upgrade-2026.12.23-no-deadline-82b09870`](https://github.com/teacherguy2020/sonuvi-server/releases/tag/server-upgrade-2026.12.23-no-deadline-82b09870) | Check manager task receipts before use | v2 existing-install upgrade kit |

The signed artifacts target reviewed Server source `90cc40ebd768a8beef778c562ef1042a26455437`, share release ID `sonuvi-82b098704d664c0a26db633515a1a398cd1189ede6d26f6959c24eaa31a96835`, use signer key ID `sonuvi-lab-gate-c-20261105` / SPKI SHA-256 `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg`, and set `expiresAt: null`. This removes an installation deadline; it does not relax signer, signature, manifest, archive/kit hash, length, SSH host identity, ownership, pairing, or activation protections.

The old LAN listener remains retired. Do not restart it: neither distribution depends on a personal Mac or OpenClaw conversation. Do not substitute one package for the other, unpack a first-install archive over an existing Server, or use GitHub's automatic **Source code** archives.

## Installation boundaries

1. For a first install, prepare a clean supported Debian 13 ARM64 host with reachable SSH and administrator/sudo access. The mobile device must be able to reach that host.
2. For an existing Server, after the required manager-held receipts are checked, use only the exact v2 package through its guarded upgrade path and recovery flow.
3. The exact historical December 1 v1 → December 5 v2 FIRST-admission bridge remains separate and unchanged; it is not repinned to December 23. Once admitted, ordinary v2 replacement reaches this December 23 v2 kit. The ordinary replacement capsule remains exactly `53b3411ec29e300dc30c0a2e207705c594e6721052a29f7d1eeef5478265455d` / `89776` bytes; the fresh v1 capsule remains `8cf9c308f6cea901f77ad6b44b41062b481987e79370d7022eeee2444815ef98` / `8516` bytes.
4. Native clients must use their own compiled pins and authenticate the exact release before transfer/activation. Native pins, installed-client confirmation, and full end-to-end first-install/upgrade acceptance remain separate native-owner work. Fixed native pins remain pending Local Codex and are not delivered; the existing live Pi `release 783d` / `source 587` remains unchanged. Coordinate rollout with Brian.
5. The new-player moOde metadata companion is separately enrolled: generate a dedicated identity, pin the verified host key, install the fixed helper / dispatcher / sudoers rule, then verify bounded protocol readback. Neither package contains a companion private key or automatically provisions site-specific Avahi, mounts, or keys.
6. Optional podcast storage is staged only. Release installation does not install or enable its mount or timer; separate credential enrollment is required and no private key or site credential is packaged. Retention remains off unless an authenticated administrator explicitly opts in, and deletion requires the documented preview/confirmation flow.

## Pinned identity

| Field | v1 first install | v2 existing-install upgrade |
| --- | --- | --- |
| ARM64 archive | `7c313eb67f3c3ca03f42c9aa54eee9c4cdc4a9915c0f8cd4668621b0b79b9514` / `54175744` bytes | same archive / length |
| Manifest | `c63ccc68cd8cc5e2f55bea7a7ed632d3252e4da15f30772800be9aa1eedfae33` | same manifest |
| Bootstrap | `862d64f3c5bdc5ba43091f6659a8eb5733deddab334572b51557b256a6e13d09` / `199680` bytes | `c696974f1b7b6395abeace74451642f13b61828336c16972c31d59612e46ae7d` / `293376` bytes (`sonuvi.gate-c-bootstrap-kit.v2`; 28 inventory files) |
| Envelope | `9f066e666b01ecae7bc0e66c8e0a6f83b2c8304e83f5ac315bc1e408b9bcf3b4` | `384c586fcf03d95d24a21c437c7add21fb1feb1cae24360bc8f3a79bd6bfc40e` |
| Envelope issued at | `2026-12-23T19:07:27.817Z` | `2026-12-23T19:07:32.779Z` |
| Ed25519 signer SPKI SHA-256 | `w7kQBpYG5LGnoJvbAdiN1O7pde8QZkdEoJU0sIFjYkg` | same signer |

## Anonymous release verification

From this repository with Node 20 or newer:

```sh
node scripts/verify-public-installer.mjs
node scripts/verify-public-upgrade.mjs
```

Each verifier is pinned to eight exact release assets, accepts only HTTPS GitHub release-CDN redirects, omits credentials/cookies, uses bounded transfer/time limits, verifies the signed envelope against the independently pinned signer, requires exact signed `issuedAt` and `expiresAt: null`, and validates manifest plus exact archive/kit hashes and lengths. Neither verifier contacts an installation target.

A successful anonymous verifier run is distribution evidence only. It does not replace manager-held publication receipts, native-client or clean-host end-to-end acceptance, Pi activation, or a new metadata companion enrollment. See also the [knowledge pointer](../now-playing-knowledge/public-installer.md) and [wiki source](../wiki-source/deployment-storage.md).
